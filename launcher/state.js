'use strict';
// Which installed OneTask version to run. Shared by the loader (outside the
// versions, so a broken version can't break the choice) and the updater.
//
// Install folder (Linux ~/onetask, Windows %LOCALAPPDATA%\OneTask):
//   versions/<x.y.z>/      one folder per version; ".onetask-version" inside marks it complete
//   state.json             { current, previous, pending, tries, skip[], rolledBack }
// Windows also ships one version next to OneTask.exe (<exe folder>\versions\<x.y.z>).
//
// A version that was just switched to is "pending" until it reports healthy.
// If it fails to get there twice, the loader goes back to the previous one
// and never picks the failed one again by itself.
const fs = require('fs');
const path = require('path');

const MARK = '.onetask-version';
const MAX_TRIES = 2;

function parse(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v || '').trim());
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' } : null;
}

// <0 if a is older than b, 0 if the same, >0 if newer. A pre-release (1.2.0-beta.1) is older than 1.2.0.
function compare(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) throw new Error(`not a version: ${!x ? a : b}`);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

// A complete version folder: its marker names the same version as its folder.
function versionIn(dir) {
  try {
    const v = fs.readFileSync(path.join(dir, MARK), 'utf8').trim();
    return parse(v) && path.basename(dir) === v && fs.existsSync(path.join(dir, 'electron', 'main.js')) ? v : null;
  } catch { return null; }
}

// Every complete version in these folders: { "1.2.0": "/abs/dir" }. Earlier folders win.
function available(roots) {
  const out = {};
  for (const root of roots) {
    let names = [];
    try { names = fs.readdirSync(root); } catch { continue; }
    for (const n of names) {
      if (out[n]) continue;
      const v = versionIn(path.join(root, n));
      if (v) out[v] = path.join(root, v);
    }
  }
  return out;
}

const stateFile = (home) => path.join(home, 'state.json');

function readState(home) {
  try { return { skip: [], ...JSON.parse(fs.readFileSync(stateFile(home), 'utf8')) }; } catch { return { skip: [] }; }
}

function writeState(home, st) {
  fs.mkdirSync(home, { recursive: true });
  const tmp = stateFile(home) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2));
  fs.renameSync(tmp, stateFile(home));
}

const newest = (list) => list.slice().sort(compare).pop() || null;

// The loader's decision, as a pure function: (state, available versions) -> { version, state, note }.
function choose(st, avail, now = new Date().toISOString()) {
  st = { skip: [], ...st };
  const have = Object.keys(avail);
  const ok = (v) => !!v && have.includes(v) && !st.skip.includes(v);
  let note = '';
  if (st.pending && (st.tries || 0) >= MAX_TRIES) {
    const bad = st.current;
    const back = ok(st.previous) ? st.previous : newest(have.filter((v) => v !== bad && !st.skip.includes(v)));
    st = { ...st, skip: [...new Set([...st.skip, bad])], current: back, previous: null, pending: false, tries: 0, rolledBack: { from: bad, to: back, at: now } };
    note = `rolled back from ${bad} to ${back}: it did not start properly`;
  } else if (st.pending) {
    st = { ...st, tries: (st.tries || 0) + 1 };
  }
  const best = newest(have.filter((v) => !st.skip.includes(v)));
  if (!ok(st.current)) {
    if (st.current && !note) note = `${st.current} is missing, using ${best}`;
    st = { ...st, previous: ok(st.current) ? st.current : st.previous, current: best, pending: false, tries: 0 };
  } else if (best && compare(best, st.current) > 0 && !st.pending) {
    // A newer full package was installed over this one (Windows: re-extracted zip).
    note = note || `found newer ${best}, switching from ${st.current}`;
    st = { ...st, previous: st.current, current: best, pending: true, tries: 1 };
  }
  return { version: st.current, state: st, note };
}

module.exports = { MARK, MAX_TRIES, parse, compare, versionIn, available, readState, writeState, choose, stateFile };
