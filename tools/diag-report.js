#!/usr/bin/env node
'use strict';
// Reads OneTask's diagnostics logs (data/logs/onetask-YYYY-MM-DD.jsonl) and prints a
// readable report: each call with its problems, a timeline of warnings, errors and
// "Report a problem" marks, and the system state around them.
//
//   node tools/diag-report.js                 last 24 hours
//   node tools/diag-report.js --since 3h      last 3 hours (also 30m, 2d, or 2026-12-23T14:00)
//   node tools/diag-report.js --at 14:05      10 minutes either side of 14:05 today, with samples
//   node tools/diag-report.js --samples       include the 5-second call samples
//   node tools/diag-report.js --json          matching entries as JSON lines
//   node tools/diag-report.js --app outlook   only one app (its id or name), plus system context
//   node tools/diag-report.js --kind ticketing  only apps of one kind: chat, mail, ticketing, hr, tasks, web
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] || '') : null; };
const has = (name) => args.includes(name);
const dir = opt('--dir') || path.join(__dirname, '..', 'data', 'logs');

function parseWhen(v, fallbackMs) {
  if (!v) return Date.now() - fallbackMs;
  const m = v.match(/^(\d+)\s*(m|h|d)$/);
  if (m) return Date.now() - Number(m[1]) * { m: 60e3, h: 3600e3, d: 86400e3 }[m[2]];
  if (/^\d{1,2}:\d{2}$/.test(v)) { const d = new Date(); const [h, mi] = v.split(':').map(Number); d.setHours(h, mi, 0, 0); return d.getTime(); }
  const t = Date.parse(v);
  return Number.isNaN(t) ? Date.now() - fallbackMs : t;
}
let from = parseWhen(opt('--since'), 86400e3);
let to = Date.now() + 60e3;
const at = opt('--at');
if (at) { const c = parseWhen(at, 0); from = c - 10 * 60e3; to = c + 10 * 60e3; }
const showSamples = has('--samples') || !!at;

let files = [];
try { files = fs.readdirSync(dir).filter((f) => /^onetask-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort(); } catch { console.error(`No logs in ${dir}`); process.exit(1); }
const entries = [];
for (const f of files) {
  const day = Date.parse(f.slice(8, 18) + 'T00:00:00');
  if (day + 86400e3 * 1.1 < from || day - 86400e3 > to) continue;
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    if (!line) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const t = Date.parse(e.ts);
    if (t >= from && t <= to) { e.t = t; entries.push(e); }
  }
}
// Each app's name and kind, from OneTask's settings (older log lines carry no kind).
const APPS = new Map();
try {
  const { loadSettings } = require('../server/server');
  const { kindOf } = require('../electron/appwatch');
  for (const p of loadSettings().portals) APPS.set(p.id, { name: p.name || p.id, kind: kindOf(p) });
} catch { /* settings unreadable: names and kinds come from the log lines only */ }
const baseId = (p) => String(p || '').replace(/(\s|-)pop-?up$/, '');
const kindOfEntry = (e) => e.kind || (APPS.get(baseId(e.portal)) || {}).kind || '';
const appQ = (opt('--app') || '').toLowerCase();
const kindQ = (opt('--kind') || '').toLowerCase();
if (appQ || kindQ) {
  const keep = (e) => {
    if (!e.portal || e.portal === 'OneTask') return e.cat === 'system' && (e.level === 'warn' || e.level === 'error');
    const a = APPS.get(baseId(e.portal));
    if (appQ && baseId(e.portal).toLowerCase() !== appQ && (!a || a.name.toLowerCase() !== appQ)) return false;
    if (kindQ && kindOfEntry(e) !== kindQ) return false;
    return true;
  };
  for (let i = entries.length - 1; i >= 0; i--) if (!keep(entries[i])) entries.splice(i, 1);
}

if (has('--json')) { entries.forEach((e) => { delete e.t; console.log(JSON.stringify(e)); }); process.exit(0); }

const hhmmss = (t) => new Date(t).toTimeString().slice(0, 8);
const day = (t) => new Date(t).toDateString().slice(4, 10);
const mark = { error: '✖', warn: '▲', info: '·', debug: ' ', trace: ' ' };
console.log(`OneTask diagnostics ${new Date(from).toLocaleString()} → ${new Date(Math.min(to, Date.now())).toLocaleString()}  (${entries.length} entries)\n`);

// Calls
const calls = [];
let open = {};
for (const e of entries) {
  if (e.event === 'call.start') { open[e.portal] = { portal: e.portal, start: e.t, startData: e.data, issues: {}, end: null, endData: null }; calls.push(open[e.portal]); }
  else if (e.event === 'call.end' && open[e.portal]) { open[e.portal].end = e.t; open[e.portal].endData = e.data; delete open[e.portal]; }
  else if ((e.level === 'warn' || e.level === 'error') && open[e.portal]) { const c = open[e.portal]; c.issues[e.event] = (c.issues[e.event] || 0) + 1 + ((e.data && e.data.repeats) || 0); }
}
console.log('CALLS');
if (!calls.length) console.log('  none in this period');
for (const c of calls) {
  const dur = c.end ? Math.round((c.end - c.start) / 1000) : null;
  const ed = c.endData || {};
  console.log(`  ${day(c.start)} ${hhmmss(c.start)}${c.end ? '–' + hhmmss(c.end) : ' (still running or OneTask closed)'}  ${c.portal}  ${dur != null ? `${Math.floor(dur / 60)}m${dur % 60}s` : ''}`);
  if (c.startData && c.startData.mic) console.log(`      mic: ${c.startData.mic.name || '?'} at ${c.startData.mic.vol != null ? Math.round(c.startData.mic.vol * 100) + '%' : '?'}${c.startData.mic.muted ? ' MUTED' : ''}`);
  if (c.end) console.log(`      delay avg ${ed.avgRttMs ?? '?'} ms / max ${ed.maxRttMs ?? '?'} ms · worst incoming-audio fill-in ${ed.maxConcealPct ?? 0}% · incoming video freezes ${ed.incomingFreezes ?? 0} · screen share ${ed.shareSec ?? 0}s`);
  const iss = Object.entries(c.issues).sort((a, b) => b[1] - a[1]);
  console.log(`      problems: ${iss.length ? iss.map(([k, v]) => `${k}×${v}`).join(', ') : 'none'}`);
}

// Apps: problems per app, grouped by kind
console.log('\nAPPS (warnings and errors per app, by kind)');
const perApp = new Map();
for (const e of entries) {
  if (!e.portal || e.portal === 'OneTask' || !(e.level === 'warn' || e.level === 'error')) continue;
  const id = baseId(e.portal);
  const a = perApp.get(id) || { kind: kindOfEntry(e) || 'web', events: {} };
  a.events[e.event] = (a.events[e.event] || 0) + 1 + ((e.data && e.data.repeats) || 0);
  perApp.set(id, a);
}
for (const [id, a] of APPS) if (!perApp.has(id) && (!appQ || id === appQ || a.name.toLowerCase() === appQ) && (!kindQ || a.kind === kindQ)) perApp.set(id, { kind: a.kind, events: {} });
if (!perApp.size) console.log('  none');
for (const [id, a] of [...perApp.entries()].sort((x, y) => x[1].kind.localeCompare(y[1].kind) || x[0].localeCompare(y[0]))) {
  const ev = Object.entries(a.events).sort((x, y) => y[1] - x[1]);
  console.log(`  ${a.kind.padEnd(10)} ${((APPS.get(id) || {}).name || id).padEnd(14)} ${ev.length ? ev.map(([k, v]) => `${k}×${v}`).join(', ') : 'no problems'}`);
}

// Timeline
console.log('\nTIMELINE (warnings, errors, your reports, calls, crashes, sleep/wake)');
const interesting = entries.filter((e) => e.level === 'warn' || e.level === 'error' || e.cat === 'user' || /^(call\.(start|end)|start|quit|power\.|responsive|app\.restored|autologin\.ok|download\.done|mic\.(device|volume)\.changed|mic\.recovered|connection\.restored|process\.gone)/.test(e.event));
if (!interesting.length) console.log('  nothing notable');
let lastDay = '';
for (const e of interesting) {
  const d = day(e.t);
  if (d !== lastDay) { console.log(`  ${d}`); lastDay = d; }
  const rep = e.data && e.data.repeats ? ` (+${e.data.repeats} more like this)` : '';
  const who = e.portal ? ((APPS.get(baseId(e.portal)) || {}).name || e.portal) + (e.portal !== baseId(e.portal) ? ' pop-up' : '') : '';
  console.log(`  ${hhmmss(e.t)} ${e.cat === 'user' ? '★' : mark[e.level]} ${(who ? who + ': ' : '')}${e.msg || e.event}${rep}`);
  if (e.cat === 'user' && e.data) {
    const s = e.data.system || {};
    console.log(`             system: RAM free ${s.availMB} MB, swap free ${s.swapFreeMB} MB, memory stall ${s.psiMem}%, CPU wait ${s.psiCpu}%, OneTask CPU ${s.onetaskCpu}%`);
    if (e.data.mic) console.log(`             mic: ${e.data.mic.name} ${Math.round((e.data.mic.vol || 0) * 100)}%${e.data.mic.muted ? ' MUTED' : ''}`);
    for (const [p, c] of Object.entries(e.data.calls || {})) {
      const l = c.last || {};
      console.log(`             ${p} call: delay ${l.rttMs} ms, audio in loss ${l.audioIn && l.audioIn.lossPct}% fill-in ${l.audioIn && l.audioIn.concealPct}%, mic level ${l.mic && l.mic.level} sending ${l.mic && l.mic.sending}, share ${l.share ? `${l.share.fps ?? '-'} fps, ${l.share.sent ?? '-'} frames sent in 5 s${l.share.res ? ', ' + l.share.res : ''}${l.share.lim && l.share.lim !== 'none' ? ', limited by ' + l.share.lim : ''}` : 'off'}`);
    }
  }
}

// System pressure overview
const sys = entries.filter((e) => e.cat === 'system' && (e.level === 'warn' || e.level === 'error'));
if (sys.length) {
  const by = {};
  sys.forEach((e) => { by[e.event] = (by[e.event] || 0) + 1 + ((e.data && e.data.repeats) || 0); });
  console.log(`\nSYSTEM: ${Object.entries(by).map(([k, v]) => `${k}×${v}`).join(', ')}`);
}

if (showSamples) {
  console.log('\nCALL SAMPLES (every 5 s)');
  console.log('  time      app       delay  aIn-loss fill-in jitter | mic-lvl sending | share fps/sent/lim      | memStall cpuWait RAMfree');
  for (const e of entries.filter((x) => x.event === 'call.sample')) {
    const d = e.data || {};
    const sh = d.share ? `${d.share.fps ?? '-'}/${d.share.sent ?? '-'}/${d.share.lim || '-'}` : 'off';
    const s = d.system || {};
    console.log(`  ${hhmmss(e.t)}  ${(e.portal || '').padEnd(8)} ${String(d.rttMs ?? '-').padStart(5)}ms ${String(d.audioIn ? d.audioIn.lossPct : '-').padStart(6)}% ${String(d.audioIn ? d.audioIn.concealPct : '-').padStart(6)}% ${String(d.audioIn ? d.audioIn.jitterMs : '-').padStart(5)}ms | ${String(d.mic ? d.mic.level : '-').padStart(7)} ${String(d.mic ? d.mic.sending : '-').padStart(7)} | ${sh.padEnd(22)} | ${String(s.psiMem ?? '-').padStart(7)}% ${String(s.psiCpu ?? '-').padStart(6)}% ${String(s.availMB ?? '-').padStart(6)}MB`);
  }
}
