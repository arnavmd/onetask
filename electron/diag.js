'use strict';
// OneTask diagnostics: structured logs that let a problem be found afterwards even
// without a screenshot, e.g. "the mic cut out at 14:05" or "screen share froze".
//
// Where:   data/logs/onetask-YYYY-MM-DD.jsonl  (one JSON object per line, readable only by you)
// Kept:    14 days, at most 25 MB a day and 150 MB in all (oldest days go first)
// Format:  {"ts":"2026-12-23T14:05:01.123+05:30","level":"warn","cat":"audio","event":"mic.silent",
//           "portal":"teams","msg":"…","data":{…}}
// Levels:  trace (call samples every 5 s), debug, info, warn, error
// Cats:    app, call, audio, share, video, net, system, perm, renderer, gpu, user,
//          status (app reachable / signed in / dashboard read), http (an app's own requests), download
// Kind:    lines about an app also carry "kind": chat, mail, ticketing, hr, tasks or web
//
// Privacy: only numbers, states, device names, hosts and short error texts with
// addresses, e-mail addresses and tokens removed. Never message text, chat names,
// page content or full URLs.
const fs = require('fs');
const path = require('path');

const KEEP_DAYS = 14;
const MAX_DAY_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const LEVELS = { trace: 0, debug: 1, info: 2, warn: 3, error: 4 };

function localIso(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const p = (n, w = 2) => String(Math.abs(n)).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
}
const ymd = (d = new Date()) => localIso(d).slice(0, 10);

// Removes anything that could identify people or carry secrets from free text.
function redact(s, max = 240) {
  return String(s == null ? '' : s)
    .replace(/https?:\/\/([^\s/'"?#]+)[^\s'"]*/gi, 'https://$1/…')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/\b(bearer|token|auth|sig|key|code|session|password|pwd)([=:\s"']+)[^\s&"',;]+/gi, '$1$2<hidden>')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '<id>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

class Diag {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'logs');
    this.prefsFile = path.join(dataDir, 'diag-settings.json');
    this.recentList = [];      // last warn/error/user events, newest first
    this.listeners = new Set();
    this.lastByKey = new Map(); // repeat suppression
    this.day = '';
    this.dayBytes = 0;
    this.capped = false;
    try { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); fs.chmodSync(this.dir, 0o700); } catch { /* logged nowhere */ }
    this.enabled = this.loadPrefs().enabled;
    this.prune();
    this.loadRecent();
  }

  loadPrefs() {
    try { const p = JSON.parse(fs.readFileSync(this.prefsFile, 'utf8')); return { enabled: p.enabled !== false }; } catch { return { enabled: true }; }
  }
  setEnabled(on) {
    this.enabled = !!on;
    try { fs.writeFileSync(this.prefsFile, JSON.stringify({ enabled: this.enabled }), { mode: 0o600 }); } catch { /* ignore */ }
    this.write({ ts: localIso(), level: 'info', cat: 'app', event: 'diag.' + (on ? 'on' : 'off'), msg: on ? 'Diagnostics turned on' : 'Diagnostics turned off' }, true);
  }

  file(d) { return path.join(this.dir, `onetask-${d}.jsonl`); }

  write(entry, force) {
    if (!this.enabled && !force) return;
    const d = entry.ts.slice(0, 10);
    if (d !== this.day) {
      this.day = d;
      try { this.dayBytes = fs.statSync(this.file(d)).size; } catch { this.dayBytes = 0; }
      this.capped = false;
      this.prune();
    }
    // Over the daily size: keep warnings and errors, drop samples.
    if (this.dayBytes > MAX_DAY_BYTES && LEVELS[entry.level] < LEVELS.warn) {
      if (!this.capped) { this.capped = true; this.write({ ts: entry.ts, level: 'warn', cat: 'app', event: 'log.capped', msg: 'Daily log size reached; samples paused until tomorrow' }, true); }
      return;
    }
    const line = JSON.stringify(entry) + '\n';
    try { fs.appendFileSync(this.file(d), line, { mode: 0o600 }); this.dayBytes += Buffer.byteLength(line); } catch { /* disk full etc. */ }
  }

  // log('warn', 'audio', 'mic.silent', 'Your microphone…', { level: 0 }, { portal: 'teams', every: 60000 })
  // every: suppress the same event (key) for this many ms; the next one carries "repeats".
  log(level, cat, event, msg, data, opt = {}) {
    if (!this.enabled) return;
    const key = opt.key || `${cat}.${event}.${opt.portal || ''}`;
    const now = Date.now();
    if (opt.every) {
      const last = this.lastByKey.get(key);
      if (last && now - last.at < opt.every) { last.suppressed++; return; }
      const repeats = last ? last.suppressed : 0;
      this.lastByKey.set(key, { at: now, suppressed: 0 });
      if (repeats) data = { ...(data || {}), repeats };
    }
    const entry = { ts: localIso(), level, cat, event };
    if (opt.portal) {
      entry.portal = opt.portal;
      // the app's kind (chat, mail, ticketing, hr, tasks, web), when main.js can tell
      try { const k = this.describe && this.describe(opt.portal); if (k) entry.kind = k; } catch { /* ignore */ }
    }
    if (msg) entry.msg = redact(msg, 300);
    if (data && Object.keys(data).length) entry.data = data;
    this.write(entry);
    if (LEVELS[level] >= LEVELS.warn || cat === 'user') {
      this.recentList.unshift(entry);
      if (this.recentList.length > 100) this.recentList.length = 100;
      for (const fn of this.listeners) { try { fn(entry); } catch { /* ignore */ } }
    }
  }
  trace(cat, event, data, opt) { this.log('trace', cat, event, '', data, opt); }
  debug(cat, event, msg, data, opt) { this.log('debug', cat, event, msg, data, opt); }
  info(cat, event, msg, data, opt) { this.log('info', cat, event, msg, data, opt); }
  warn(cat, event, msg, data, opt) { this.log('warn', cat, event, msg, data, opt); }
  error(cat, event, msg, data, opt) { this.log('error', cat, event, msg, data, opt); }
  onIssue(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  recent(n = 30) { return this.recentList.slice(0, n); }

  // Warnings and errors from today and yesterday, so the Settings list survives a restart.
  loadRecent() {
    const days = [ymd(new Date(Date.now() - 86400000)), ymd()];
    const out = [];
    for (const d of days) {
      let text = '';
      try { text = fs.readFileSync(this.file(d), 'utf8'); } catch { continue; }
      for (const line of text.split('\n')) {
        if (!line || (line.indexOf('"warn"') < 0 && line.indexOf('"error"') < 0 && line.indexOf('"user"') < 0)) continue;
        try { const e = JSON.parse(line); if (LEVELS[e.level] >= LEVELS.warn || e.cat === 'user') out.push(e); } catch { /* partial line */ }
      }
    }
    this.recentList = out.reverse().slice(0, 100);
  }

  prune() {
    let files;
    try { files = fs.readdirSync(this.dir).filter((f) => /^onetask-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort(); } catch { return; }
    const cutoff = ymd(new Date(Date.now() - KEEP_DAYS * 86400000));
    let total = 0;
    const sizes = files.map((f) => { let s = 0; try { s = fs.statSync(path.join(this.dir, f)).size; } catch { /* ignore */ } total += s; return s; });
    files.forEach((f, i) => {
      const d = f.slice(8, 18);
      const today = d === ymd();
      if (!today && (d < cutoff || total > MAX_TOTAL_BYTES)) {
        try { fs.unlinkSync(path.join(this.dir, f)); total -= sizes[i]; } catch { /* ignore */ }
      }
    });
  }
}

module.exports = { Diag, redact, localIso, ymd };
