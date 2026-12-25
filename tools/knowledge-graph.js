#!/usr/bin/env node
'use strict';
// OneTask knowledge graph: one HTML page that ties together
//   - every diagnostics log event (data/logs/*.jsonl): what happened, when, how often, in which app
//   - every event the code can log, and the file and line that logs it
//   - every fix and feature (docs/fixes.json): symptom, cause, fix, how it was checked
//   - the code that changed for each one (git history of the OneTask repository, --repo)
//
// Usage:
//   node tools/knowledge-graph.js            writes data/reports/knowledge-graph.html
//   node tools/knowledge-graph.js --open     …and opens it
//   options: --dir <logs dir>  --fixes <fixes.json>  --repo <git repo>  --out <file.html>
//
// The page is self-contained (no internet), readable only by you, and holds only what the
// logs already hold: numbers, states, device names, hosts and redacted error texts.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const DATA = process.env.ONETASK_DATA || path.join(ROOT, 'data');
const LOG_DIR = opt('--dir', path.join(DATA, 'logs'));
const FIXES = opt('--fixes', path.join(ROOT, 'docs', 'fixes.json'));
const OUT = opt('--out', path.join(DATA, 'reports', 'knowledge-graph.html'));
const REPO = opt('--repo', [ROOT].find((d) => fs.existsSync(path.join(d, '.git'))) || '');
const CATS = ['app', 'status', 'http', 'download', 'call', 'audio', 'share', 'video', 'net', 'system', 'perm', 'renderer', 'gpu', 'user'];
const LV = { trace: 0, debug: 1, info: 2, warn: 3, error: 4 };
const CAT_INFO = {
  app: 'OneTask itself: start, close, page errors, failed loads, processes',
  status: 'Every app: not reachable, sign-in needed, dashboard read failing or stale, working again, auto sign-in',
  http: "Every app's own requests to its servers: failed saves, sends and uploads, expired sessions, server errors, lost connection",
  download: 'Downloads from every app: finished, cancelled, failed part-way',
  call: 'Call start, end and 5-second statistics samples',
  audio: 'Your microphone (in the call and in the OS) and incoming sound',
  share: 'Your screen share',
  video: 'Incoming video',
  net: 'Call connection: delay, loss, jitter, bandwidth, drops',
  system: 'The laptop: memory, swap, CPU pressure, sleep, power',
  perm: 'Permissions apps asked for and OneTask refused',
  renderer: 'App pages: crashes, hangs, freezes, slow loads, script errors, memory',
  gpu: 'Graphics acceleration',
  user: 'Moments you marked with Report a problem',
};

/* ----------------------------------------------------------------- apps */
// Each configured app's name and kind (chat, mail, ticketing, hr, tasks, web).
function readApps() {
  const apps = new Map();
  let KIND_INFO = {};
  try {
    const aw = require('../electron/appwatch');
    KIND_INFO = aw.KIND_INFO;
    const { loadSettings } = require('../server/server');
    for (const p of loadSettings().portals) {
      let host = '';
      try { host = new URL(p.url).host; } catch { /* none */ }
      apps.set(p.id, { id: p.id, name: p.name || p.id, kind: aw.kindOf(p), host, probe: p.probe || 'generic', enabled: p.enabled !== false });
    }
  } catch { /* settings unreadable: apps come from the logs only */ }
  return { apps, KIND_INFO };
}
const baseId = (p) => String(p || '').replace(/(\s|-)pop-?up$/, '');

/* ------------------------------------------------------------------ logs */
function readLogs() {
  let files = [];
  try { files = fs.readdirSync(LOG_DIR).filter((f) => /^onetask-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort(); } catch { /* no logs yet */ }
  const out = [];
  let bad = 0;
  for (const f of files) {
    for (const line of fs.readFileSync(path.join(LOG_DIR, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const e = JSON.parse(line); if (e && e.ts && e.event) out.push(e); else bad++; } catch { bad++; }
    }
  }
  out.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  return { entries: out, files, bad };
}

/* ------------------------------------------- events the code can log */
function scanSource() {
  const dirs = [path.join(ROOT, 'electron')];
  const found = new Map();
  const add = (cat, ev, level, file, line) => {
    const key = `${cat}:${ev}`;
    const e = found.get(key) || { cat, event: ev, levels: new Set(), src: [] };
    if (level) e.levels.add(level);
    if (!e.src.some((s) => s.file === file && s.line === line)) e.src.push({ file, line });
    found.set(key, e);
  };
  for (const dir of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.js')); } catch { continue; }
    for (const name of names) {
      const rel = path.relative(ROOT, path.join(dir, name)).split(path.sep).join('/');
      fs.readFileSync(path.join(dir, name), 'utf8').split('\n').forEach((text, i) => {
        if (!/\b(log|trace|debug|info|warn|error|issue)\(/.test(text)) return;
        const re = new RegExp(`'(${CATS.join('|')})',\\s*[\`']([a-z][\\w.]*(?:\\$\\{ev\\})?)[\`']`, 'g');
        for (const m of text.matchAll(re)) {
          // the level is the method name (diag.warn('cat', …)) or, for log()/issue(), the quoted level argument(s)
          const before = text.slice(0, m.index);
          const direct = before.match(/\b(trace|debug|info|warn|error)\(\s*$/);
          const call = before.lastIndexOf('log(') > before.lastIndexOf('issue(') ? before.lastIndexOf('log(') : before.lastIndexOf('issue(');
          const quoted = call >= 0 ? [...before.slice(call).matchAll(/'(trace|debug|info|warn|error)'/g)].map((x) => x[1]) : [];
          const lv = direct ? [direct[1]] : quoted.length ? quoted : ['info'];
          if (m[2].includes('${ev}')) {
            const opts = (text.match(/\[([^\]]+)\]\.forEach/) || [])[1];
            (opts ? opts.match(/'([\w-]+)'/g).map((s) => s.slice(1, -1)) : []).forEach((v) => lv.forEach((l) => add(m[1], m[2].replace('${ev}', v), l, rel, i + 1)));
          } else lv.forEach((l) => add(m[1], m[2], l, rel, i + 1));
        }
      });
    }
  }
  return found;
}

/* ------------------------------------------------------------------ git */
function git(...a) {
  return execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}
const MAX_DIFF_LINES = 2500;
const MAX_FILE_LINES = 600;
function commitInfo(hash) {
  if (!REPO) return { hash, missing: true };
  try {
    const [full, date, subject] = git('show', '-s', '--format=%H%n%ad%n%s', '--date=format:%Y-%m-%d %H:%M', hash).split('\n');
    const stat = git('show', '--format=', '--numstat', hash).trim().split('\n').filter(Boolean).map((l) => {
      const [add, del, file] = l.split('\t');
      return { file, add: add === '-' ? 0 : +add, del: del === '-' ? 0 : +del };
    });
    const total = stat.reduce((s, f) => s + f.add + f.del, 0);
    let files = [];
    let skipped = '';
    if (total > MAX_DIFF_LINES) skipped = `This change touches ${total} lines, too many to show here. In the repository, run: git show ${hash.slice(0, 7)}`;
    else {
      const diff = git('show', '--format=', '-U3', hash, '--', '.', ':(exclude)package-lock.json');
      files = diff.split(/^diff --git /m).filter(Boolean).map((chunk) => {
        const head = chunk.split('\n', 1)[0];
        const file = (head.match(/ b\/(.+)$/) || [])[1] || head;
        let lines = chunk.split('\n');
        const start = lines.findIndex((l) => l.startsWith('@@'));
        lines = start >= 0 ? lines.slice(start) : [];
        const more = Math.max(0, lines.length - MAX_FILE_LINES);
        return { file, lines: lines.slice(0, MAX_FILE_LINES), more };
      });
    }
    return { hash: full.slice(0, 7), date, subject, stat, files, skipped };
  } catch {
    return { hash, missing: true };
  }
}

/* ---------------------------------------------------------------- build */
function build() {
  const { entries, files: logFiles, bad } = readLogs();
  const catalog = scanSource();
  let fixDoc = { entries: [] };
  try { fixDoc = JSON.parse(fs.readFileSync(FIXES, 'utf8')); } catch (e) { console.error(`could not read ${FIXES}: ${e.message}`); }
  const fixes = fixDoc.entries || [];
  const { apps, KIND_INFO } = readApps();
  const appOf = (portal, kind) => {
    const id = baseId(portal);
    if (!apps.has(id)) apps.set(id, { id, name: id, kind: kind || 'web', host: '', probe: '', enabled: true, fromLogs: true });
    return apps.get(id);
  };

  // events: catalog first, then anything seen in the logs
  const events = new Map();
  const evOf = (cat, event) => {
    const key = `${cat}:${event}`;
    if (!events.has(key)) events.set(key, { key, cat, event, levels: {}, count: 0, logged: 0, first: null, last: null, portals: {}, hosts: {}, msgs: [], lastData: null, times: [], src: [], canLevels: [] });
    return events.get(key);
  };
  for (const c of catalog.values()) { const e = evOf(c.cat, c.event); e.src = c.src; e.canLevels = [...c.levels]; }

  const timeline = [];
  let traceCount = 0;
  for (const x of entries) {
    const e = evOf(x.cat || 'app', x.event);
    const n = 1 + ((x.data && +x.data.repeats) || 0);
    e.count += n;
    e.logged += 1;
    e.levels[x.level] = (e.levels[x.level] || 0) + n;
    e.first = e.first || x.ts;
    e.last = x.ts;
    if (x.portal && x.portal !== 'OneTask') { const a = appOf(x.portal, x.kind); e.portals[a.id] = (e.portals[a.id] || 0) + n; a.count = (a.count || 0) + n; if (LV[x.level] >= 3) a.issues = (a.issues || 0) + n; }
    else if (x.portal) e.portals.OneTask = (e.portals.OneTask || 0) + n;
    if (x.data && x.data.host) e.hosts[x.data.host] = (e.hosts[x.data.host] || 0) + n;
    if (x.msg && !e.msgs.includes(x.msg)) { e.msgs.push(x.msg); if (e.msgs.length > 6) e.msgs.shift(); }
    if (x.data && x.event !== 'call.sample') e.lastData = x.data;
    e.times.push(x.ts);
    if (e.times.length > 40) e.times.shift();
    if (x.level === 'trace') { traceCount++; continue; }
    const a = x.portal && x.portal !== 'OneTask' ? appOf(x.portal, x.kind) : null;
    timeline.push({ ts: x.ts, level: x.level, cat: x.cat, event: x.event, portal: a ? a.name : x.portal || '', kind: a ? a.kind : '', msg: x.msg || '', repeats: (x.data && x.data.repeats) || 0 });
  }

  // calls: call.start … call.end per app
  const calls = [];
  const open = new Map();
  for (const x of entries) {
    const p = baseId(x.portal) || '?';
    if (x.event === 'call.start') {
      const c = { id: `call${calls.length + 1}`, portal: p, start: x.ts, end: null, summary: null, issues: [] };
      calls.push(c);
      open.set(p, c);
    } else if (x.event === 'call.end' && open.get(p)) {
      const c = open.get(p);
      c.end = x.ts;
      c.summary = x.data || null;
      open.delete(p);
    } else if (LV[x.level] >= 3 || x.event === 'user.report') {
      const c = open.get(p) || [...open.values()].find(() => x.cat === 'system' || x.cat === 'user');
      if (c) c.issues.push({ ts: x.ts, level: x.level, event: x.event, cat: x.cat, msg: x.msg || '' });
    }
  }

  // fixes with their code
  const fixOut = fixes.map((f) => ({ ...f, commitInfo: (f.commits || []).map(commitInfo) }));

  /* graph */
  const nodes = [];
  const links = [];
  const ids = new Set();
  const node = (id, type, label, extra = {}) => { if (!ids.has(id)) { ids.add(id); nodes.push({ id, type, label, ...extra }); } return id; };
  const link = (a, b, rel) => { if (ids.has(a) && ids.has(b) && a !== b) links.push({ source: a, target: b, rel }); };

  node('hub', 'hub', 'OneTask');
  node('g:logs', 'group', 'Logs');
  node('g:changes', 'group', 'Fixes & changes');
  link('hub', 'g:logs', 'has');
  link('hub', 'g:changes', 'has');
  if (calls.length) { node('g:calls', 'group', 'Calls'); link('hub', 'g:calls', 'has'); }
  if (apps.size) { node('g:apps', 'group', 'Apps by kind'); link('hub', 'g:apps', 'has'); }
  for (const a of apps.values()) {
    node(`kind:${a.kind}`, 'kind', KIND_INFO[a.kind] || a.kind, { kind: a.kind });
    link('g:apps', `kind:${a.kind}`, 'kind');
    node(`p:${a.id}`, 'portal', a.name, { kind: a.kind, host: a.host, probe: a.probe, enabled: a.enabled, count: a.count || 0, issues: a.issues || 0, fromLogs: !!a.fromLogs });
    link(`kind:${a.kind}`, `p:${a.id}`, 'app');
  }

  const usedCats = new Set([...events.values()].map((e) => e.cat));
  for (const c of CATS.filter((c) => usedCats.has(c))) {
    const evs = [...events.values()].filter((e) => e.cat === c);
    node(`c:${c}`, 'category', c, { info: CAT_INFO[c] || '', count: evs.reduce((s, e) => s + e.count, 0) });
    link('g:logs', `c:${c}`, 'category');
  }
  const fileNode = (f) => node(`f:${f}`, 'file', f.split('/').pop(), { path: f });
  for (const e of events.values()) {
    const worst = Object.keys(e.levels).sort((a, b) => LV[b] - LV[a])[0] || null;
    node(`e:${e.key}`, 'event', e.event, { cat: e.cat, count: e.count, worst, seen: e.count > 0 });
    link(`c:${e.cat}`, `e:${e.key}`, 'event');
    for (const s of e.src) { fileNode(s.file); link(`e:${e.key}`, `f:${s.file}`, `logged at line ${s.line}`); }
    for (const p of Object.keys(e.portals)) { node(`p:${p}`, 'portal', p === 'OneTask' ? 'OneTask (itself)' : p); link(`e:${e.key}`, `p:${p}`, 'seen in'); }
  }
  for (const f of fixOut) {
    node(`x:${f.id}`, 'fix', f.label || f.title, { kind: f.kind, status: f.status });
    link('g:changes', `x:${f.id}`, f.kind);
    for (const file of f.files || []) { fileNode(file); link(`x:${f.id}`, `f:${file}`, 'changed'); }
    for (const ev of f.events || []) {
      for (const e of events.values()) if (e.event === ev) link(`x:${f.id}`, `e:${e.key}`, f.kind === 'feature' ? 'logs' : 'related log event');
    }
  }
  for (const c of calls) {
    const cn = (apps.get(c.portal) || {}).name || c.portal;
    c.name = cn;
    node(`k:${c.id}`, 'call', `${cn} call ${c.start.slice(11, 16)}`, { worst: c.issues.some((i) => i.level === 'error') ? 'error' : c.issues.length ? 'warn' : 'info' });
    link('g:calls', `k:${c.id}`, 'call');
    if (ids.has(`p:${c.portal}`)) link(`k:${c.id}`, `p:${c.portal}`, 'in');
    for (const ev of new Set(c.issues.map((i) => `${i.cat}:${i.event}`))) link(`k:${c.id}`, `e:${ev}`, 'during call');
  }

  const t = entries.length ? { from: entries[0].ts, to: entries[entries.length - 1].ts } : null;
  return {
    generated: new Date().toISOString(),
    logDir: LOG_DIR, logFiles, badLines: bad, repo: REPO, range: t,
    totals: {
      entries: entries.length, trace: traceCount,
      warn: entries.filter((x) => x.level === 'warn').length, error: entries.filter((x) => x.level === 'error').length,
      calls: calls.length, reports: entries.filter((x) => x.event === 'user.report').length,
      fixes: fixes.filter((f) => f.kind === 'fix').length, features: fixes.filter((f) => f.kind !== 'fix').length,
      eventsKnown: events.size, eventsSeen: [...events.values()].filter((e) => e.count > 0).length,
    },
    catInfo: CAT_INFO,
    kindInfo: KIND_INFO,
    apps: [...apps.values()],
    events: [...events.values()],
    timeline: timeline.slice(-4000),
    calls, fixes: fixOut, nodes, links,
  };
}

/* ---------------------------------------------------------------- write */
function main() {
  const data = build();
  const tpl = fs.readFileSync(path.join(__dirname, 'knowledge-graph.html'), 'utf8');
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const html = tpl.replace('/*__DATA__*/null', () => json);
  fs.mkdirSync(path.dirname(OUT), { recursive: true, mode: 0o700 });
  const tmp = `${OUT}.tmp`;
  fs.writeFileSync(tmp, html, { mode: 0o600 });
  fs.renameSync(tmp, OUT);
  fs.chmodSync(OUT, 0o600);
  const T = data.totals;
  console.log(`wrote ${OUT}`);
  console.log(`  ${T.entries} log lines (${T.warn} warnings, ${T.error} errors, ${T.trace} call samples) from ${data.logFiles.length} day(s)`);
  console.log(`  ${T.eventsSeen} of ${T.eventsKnown} known events seen, ${T.calls} call(s), ${T.reports} report(s)`);
  console.log(`  ${T.fixes} fixes and ${T.features} features/changes${data.repo ? '' : ' (no git repo found: code diffs left out)'}`);
  if (args.includes('--open')) execFileSync('xdg-open', [OUT], { stdio: 'ignore' });
}

if (require.main === module) main();
module.exports = { build, scanSource, readLogs };
