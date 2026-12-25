'use strict';
// Diagnostics for every app in OneTask, built in or added in Settings: whether it is
// reachable and signed in, whether its dashboard read works, whether its own requests to
// its servers fail (sending mail, saving a ticket, uploading an attachment), downloads,
// slow page loads, script errors and memory. Calls are watched by callwatch.js.
//
// Each app has a kind, from its "Dashboard data" setting or, for other apps, its address:
//   chat (Teams…), mail (Outlook…), ticketing (Jira, ServiceOps…), hr (Keka…), tasks (Asana, Trello…), web
// The kind picks the wording ("mail may not sync", "saving or uploading failed") and groups
// apps in the knowledge graph. Every log line about an app carries its kind.
//
// Privacy: request results are counted by site, status code, method and request type only;
// never paths, query strings, request or response bodies.

const KIND_INFO = {
  chat: 'Chat & calls',
  mail: 'Mail',
  ticketing: 'Ticketing',
  hr: 'HR',
  tasks: 'Tasks',
  web: 'Web app',
};
const PROBE_KIND = { teams: 'chat', outlook: 'mail', jira: 'ticketing', serviceops: 'ticketing' };
const HOST_KIND = [
  [/keka|darwinbox|greythr|zohopeople|people\.zoho|bamboohr|workday|successfactors|hrms|payroll/i, 'hr'],
  [/outlook|gmail|mail\.|webmail|zoho\.com\/mail|roundcube/i, 'mail'],
  [/jira|atlassian|servicenow|freshservice|freshdesk|zendesk|serviceops|servicedesk|helpdesk|youtrack|redmine|gitlab|github|clickup|asana|trello|monday\.com/i, 'ticketing'],
  [/teams|slack|zoom|meet\.|webex|whatsapp|discord|chat\./i, 'chat'],
  [/todo|tasks|notion|asana|trello|clickup/i, 'tasks'],
];
function kindOf(p) {
  if (!p) return 'web';
  if (PROBE_KIND[p.probe]) return PROBE_KIND[p.probe];
  const s = `${p.url || ''} ${p.name || ''}`;
  for (const [re, k] of HOST_KIND) if (re.test(s)) return k;
  return 'web';
}

// Sites that belong to the app: its own address's domain, plus the services big suites use.
const SUITES = {
  microsoft: /(^|\.)(microsoft\.com|office\.com|office\.net|office365\.com|cloud\.microsoft|live\.com|microsoftonline\.com|skype\.com|sharepoint\.com|teams\.cdn\.office\.net|msauth\.net|msftauth\.net|outlook\.com|svc\.ms)$/i,
  atlassian: /(^|\.)(atlassian\.net|atlassian\.com|atl-paas\.net|jira\.com)$/i,
  google: /(^|\.)(google\.com|googleapis\.com|gstatic\.com)$/i,
};
const baseDomain = (host) => {
  const h = String(host || '').replace(/:\d+$/, '');
  if (/^[\d.]+$/.test(h)) return h;
  const parts = h.split('.');
  const n = parts.length >= 3 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2 ? 3 : 2; // co.in, com.au
  return parts.slice(-n).join('.');
};
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };

const IGNORE_NET = /ERR_ABORTED|ERR_BLOCKED_BY_CLIENT|ERR_BLOCKED_BY_RESPONSE|ERR_CACHE_MISS|ERR_UNKNOWN_URL_SCHEME|ERR_BLOCKED_BY_ORB|ERR_INSUFFICIENT_RESOURCES/;
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const STATE_TEXT = { offline: 'not reachable', signin: 'waiting for sign-in', error: 'dashboard read failing', stale: 'dashboard data stale' };

class AppWatch {
  constructor(diag, { portals, appRef, webContents, portalOf }) {
    this.diag = diag;
    this.portalsFn = portals;
    this.app = appRef;
    this.webContents = webContents;
    this.portalOf = portalOf;
    this.cache = { at: 0, list: [] };
    this.sessions = new WeakSet();
    this.win = new Map();     // pid → counters for the current minute
    this.states = new Map();  // pid → { code, since }
    this.scripts = new Map(); // pid → { n, top: Map(msg → n) }
    this.timers = [];
  }

  /* ------------------------------------------------------------ apps */
  list() {
    if (Date.now() - this.cache.at > 30000) {
      try { this.cache = { at: Date.now(), list: this.portalsFn() || [] }; } catch { this.cache.at = Date.now(); }
    }
    return this.cache.list;
  }
  base(pid) { return String(pid || '').replace(/(\s|-)pop-?up$/, ''); }
  portal(pid) { const id = this.base(pid); return this.list().find((p) => p.id === id) || null; }
  kind(pid) {
    if (!pid || pid === 'OneTask') return null;
    return kindOf(this.portal(pid));
  }
  name(pid) { const p = this.portal(pid); return (p && p.name) || this.base(pid); }
  firstParty(pid, host) {
    const p = this.portal(pid);
    const own = hostOf(p && p.url);
    if (!host) return false;
    const h = host.replace(/:\d+$/, '');
    if (own && baseDomain(own) === baseDomain(h)) return true;
    return Object.values(SUITES).some((re) => re.test(h) && re.test(own.replace(/:\d+$/, '')));
  }

  start() {
    this.timers.push(setInterval(() => this.flush(), 60000));
    this.timers.push(setInterval(() => this.resources(), 60000));
    this.timers.push(setInterval(() => this.flushScripts(), 10 * 60000));
    this.timers.forEach((t) => t.unref && t.unref());
  }

  /* ---------------------------------------------- requests of each app */
  watchSession(ses, pid) {
    if (!pid || this.sessions.has(ses)) return;
    this.sessions.add(ses);
    const filter = { urls: ['http://*/*', 'https://*/*'] };
    try {
      ses.webRequest.onCompleted(filter, (d) => { try { this.onDone(pid, d); } catch { /* never break the app */ } });
      ses.webRequest.onErrorOccurred(filter, (d) => { try { this.onFail(pid, d); } catch { /* ignore */ } });
    } catch (e) {
      this.diag.warn('app', 'appwatch.failed', `Request checks unavailable for ${pid}: ${e.message}`, {}, { portal: pid });
    }
  }
  counters(pid) {
    let w = this.win.get(pid);
    if (!w) { w = { total: 0, auth: [], server: [], throttled: [], net: [] }; this.win.set(pid, w); }
    return w;
  }
  onDone(pid, d) {
    const w = this.counters(pid);
    w.total++;
    const code = d.statusCode || 0;
    if (code < 400) return;
    const host = hostOf(d.url);
    const own = this.firstParty(pid, host);
    const type = d.resourceType || 'other';
    if (type === 'mainFrame') {
      this.issue('warn', 'http', 'page.http.error', `${this.name(pid)} page returned HTTP ${code}${code >= 500 ? " (the app's server is failing)" : code === 401 || code === 403 ? ' (not signed in or no access)' : ''}`, { status: code, host }, pid, `${pid}.page.${code}`);
      return;
    }
    if (!own) return;
    const rec = { host, code, method: d.method, type };
    if (WRITE.has(d.method) && (code >= 500 || code === 413 || code === 408 || code === 429)) this.writeFailed(pid, rec);
    if (code === 401 || code === 403) w.auth.push(rec);
    else if (code >= 500) w.server.push(rec);
    else if (code === 429 || code === 408) w.throttled.push(rec);
  }
  onFail(pid, d) {
    const err = String(d.error || '');
    if (!err || IGNORE_NET.test(err)) return;
    const host = hostOf(d.url);
    const type = d.resourceType || 'other';
    if (type === 'mainFrame') return; // did-fail-load in main.js logs these
    if (!this.firstParty(pid, host)) return;
    const rec = { host, code: err.replace(/^net::/, ''), method: d.method, type };
    this.counters(pid).net.push(rec);
    if (WRITE.has(d.method)) this.writeFailed(pid, rec);
  }
  writeFailed(pid, r) {
    const n = this.name(pid);
    const why = typeof r.code === 'number'
      ? (r.code === 413 ? 'HTTP 413: too large' : r.code === 429 ? 'HTTP 429: too many requests' : r.code === 408 ? 'HTTP 408: timed out' : `HTTP ${r.code}: server error`)
      : r.code;
    const what = {
      mail: `${n} could not send or save (${why})`,
      ticketing: `${n} could not save, comment or upload an attachment (${why})`,
      chat: `${n} could not send or save (${why}); a message may not have gone out`,
      hr: `${n} could not save or submit (${why})`,
      tasks: `${n} could not save (${why})`,
      web: `${n} could not save or upload (${why})`,
    }[this.kind(pid)];
    this.issue('warn', 'http', 'request.write.failed', what, { status: r.code, method: r.method, host: r.host, type: r.type }, pid, `${pid}.write.${r.host}.${r.code}`);
  }
  flush() {
    for (const [pid, w] of this.win) {
      const n = this.name(pid);
      const k = this.kind(pid);
      const sum = (list) => {
        const by = {};
        list.forEach((r) => { const key = `${r.host} ${r.code}`; by[key] = (by[key] || 0) + 1; });
        return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, c]) => { const [host, code] = key.split(' '); return { host, code, count: c }; });
      };
      if (w.auth.length >= 3) {
        this.issue('warn', 'http', 'http.auth', `${n} got ${w.auth.length} "not signed in / no access" replies in a minute; it has probably been signed out`, { count: w.auth.length, of: w.total, top: sum(w.auth) }, pid, `${pid}.auth`, 5 * 60000);
      }
      if (w.server.length >= 3) {
        const effect = { mail: 'mail may not sync or send', ticketing: 'queries and saves may fail', chat: 'messages may be delayed', hr: 'pages and submissions may fail', tasks: 'lists may not update', web: 'parts of it may not work' }[k];
        this.issue('warn', 'http', 'http.server', `${n}'s server returned ${w.server.length} errors in a minute; ${effect}`, { count: w.server.length, of: w.total, top: sum(w.server) }, pid, `${pid}.server`, 5 * 60000);
      }
      if (w.throttled.length >= 3) {
        this.issue('warn', 'http', 'http.throttled', `${n} is being slowed down by its server (${w.throttled.length} "too many requests" or timeouts in a minute)`, { count: w.throttled.length, top: sum(w.throttled) }, pid, `${pid}.throttled`, 5 * 60000);
      }
      if (w.net.length >= 3) {
        const effect = { mail: 'mail sync interrupted', ticketing: 'issues and tickets may not load', chat: 'chat and presence interrupted', hr: 'pages may not load', tasks: 'lists may not load', web: 'parts may not load' }[k];
        this.issue('warn', 'http', 'request.failed', `${n} lost its connection: ${w.net.length} requests failed in a minute (${w.net[0].code}); ${effect}`, { count: w.net.length, of: w.total, top: sum(w.net) }, pid, `${pid}.net`, 5 * 60000);
      }
    }
    this.win.clear();
  }
  issue(level, cat, ev, msg, data, pid, key, every = 60000) {
    this.diag.log(level, cat, ev, msg, data, { portal: this.base(pid), every, key });
  }

  /* -------------------------------------- status from the OneTask page */
  state(pid, code, detail) {
    const p = this.portal(pid);
    if (!p) return;
    const n = p.name || pid;
    const k = kindOf(p);
    const prev = this.states.get(pid) || { code: null, since: Date.now() };
    if (prev.code === code) return;
    this.states.set(pid, { code, since: Date.now() });
    const d = detail ? String(detail).slice(0, 200) : '';
    const opt = { portal: pid };
    if (code === 'offline') this.diag.warn('status', 'app.offline', `${n} is not reachable from this network (office network or VPN?)`, {}, opt);
    else if (code === 'signin') this.diag.warn('status', 'app.signin', `${n} needs you to sign in again${d ? `; auto sign-in paused: ${d}` : ''}`, {}, opt);
    else if (code === 'error') {
      const what = { chat: 'chats', mail: 'unread mail', ticketing: p.probe === 'serviceops' ? 'tickets' : 'issues', tasks: 'challenges and tasks', hr: 'unread count', web: 'unread count' }[k];
      this.diag.warn('status', 'app.read.failed', `Couldn't read ${n}'s ${what} for the dashboard${d ? `: ${d}` : ''}`, {}, opt);
    } else if (code === 'stale') this.diag.warn('status', 'app.read.stale', `${n}'s dashboard data is getting old; new reads aren't arriving`, {}, opt);
    else if (code === 'ok' && STATE_TEXT[prev.code]) {
      const sec = Math.round((Date.now() - prev.since) / 1000);
      this.diag.info('status', 'app.restored', `${n} is working again after ${sec >= 120 ? `${Math.round(sec / 60)} min` : `${sec} s`} (was ${STATE_TEXT[prev.code]})`, { was: prev.code, seconds: sec }, opt);
    }
  }
  autoLogin(pid, r) {
    if (!r) return;
    const n = this.name(pid);
    const opt = { portal: this.base(pid) };
    // steps: what OneTask did (username, password, stay-signed-in, ...); page: the sign-in page's own title where it stopped.
    const data = {};
    if (r.steps && r.steps.length) data.steps = r.steps.join(' > ');
    if (r.page) data.page = String(r.page).slice(0, 80);
    if (r.ok) this.diag.info('status', 'autologin.ok', `${n}: signed in automatically with your saved login`, data, opt);
    else if (r.paused) this.diag.warn('status', 'autologin.paused', `${n}: auto sign-in paused: ${r.message || ''}`, data, opt);
    else if (r.error) this.diag.warn('status', 'autologin.failed', `${n}: auto sign-in failed: ${r.error}`, {}, opt);
    else if (r.skipped && r.skipped !== 'running') this.diag.debug('status', 'autologin.skipped', `${n}: auto sign-in skipped (${r.skipped})`, { reason: r.skipped }, { ...opt, every: 10 * 60000, key: `${pid}.autologin.${r.skipped}` });
  }

  /* -------------------------------------------------------- downloads */
  download(d) {
    if (!d) return;
    const pid = d.portal || '';
    const n = pid ? this.name(pid) : 'OneTask';
    const data = { host: d.host || '', sizeKB: Math.round((d.received || 0) / 1024), seconds: d.done && d.at ? Math.round((d.done - d.at) / 1000) : null };
    const opt = pid ? { portal: pid } : {};
    if (d.state === 'completed') this.diag.info('download', 'download.done', `Downloaded a file from ${n} (${data.sizeKB} KB)`, data, opt);
    else if (d.state === 'cancelled') this.diag.info('download', 'download.cancelled', `A download from ${n} was cancelled`, data, opt);
    else if (d.state === 'interrupted') this.diag.warn('download', 'download.failed', `A download from ${n} failed part-way (network dropped or the site stopped sending)`, { ...data, totalKB: Math.round((d.total || 0) / 1024) }, opt);
  }

  /* ------------------------------------- page loads and script errors */
  watchLoads(contents, pid) {
    let t0 = 0;
    contents.on('did-start-loading', () => { t0 = Date.now(); });
    contents.on('did-stop-loading', () => {
      if (!t0) return;
      const sec = (Date.now() - t0) / 1000;
      t0 = 0;
      let host = '';
      try { host = hostOf(contents.getURL()); } catch { /* gone */ }
      if (sec >= 30) this.diag.warn('renderer', 'page.load.slow', `${this.name(pid)} took ${Math.round(sec)} s to load`, { seconds: Math.round(sec), host }, { portal: this.base(pid), every: 5 * 60000 });
      else if (sec >= 8) this.diag.debug('renderer', 'page.load', `${this.name(pid)} took ${Math.round(sec)} s to load`, { seconds: Math.round(sec), host }, { portal: this.base(pid), every: 5 * 60000 });
    });
  }
  scriptError(pid, text) {
    const id = this.base(pid);
    const s = this.scripts.get(id) || { n: 0, top: new Map() };
    s.n++;
    const key = String(text || '').slice(0, 120);
    if (s.top.has(key) || s.top.size < 30) s.top.set(key, (s.top.get(key) || 0) + 1);
    this.scripts.set(id, s);
  }
  flushScripts() {
    for (const [id, s] of this.scripts) {
      const top = [...s.top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([msg, count]) => ({ msg, count }));
      this.diag.debug('renderer', 'script.errors', `${this.name(id)} logged ${s.n} script error(s) in the last 10 min`, { count: s.n, top }, { portal: id });
    }
    this.scripts.clear();
  }

  /* ---------------------------------------------- memory and CPU per app */
  resources() {
    let metrics = [];
    try { metrics = this.app().getAppMetrics(); } catch { return; }
    const byPid = new Map();
    for (const wc of this.webContents.getAllWebContents()) {
      try {
        if (wc.isDestroyed() || wc.getType() !== 'webview') continue;
        const pid = this.portalOf(wc.session);
        if (pid) byPid.set(wc.getOSProcessId(), pid);
      } catch { /* gone */ }
    }
    const apps = {};
    for (const m of metrics) {
      const pid = byPid.get(m.pid);
      if (!pid) continue;
      const a = apps[pid] || (apps[pid] = { mb: 0, cpu: 0 });
      a.mb += m.memory ? Math.round(m.memory.workingSetSize / 1024) : 0;
      a.cpu += m.cpu ? m.cpu.percentCPUUsage : 0;
    }
    for (const [pid, a] of Object.entries(apps)) {
      a.cpu = Math.round(a.cpu * 10) / 10;
      if (a.mb >= 1500) this.diag.warn('renderer', 'app.memory.high', `${this.name(pid)} is using ${(a.mb / 1024).toFixed(1)} GB of memory; reloading it frees memory`, { mb: a.mb }, { portal: pid, every: 30 * 60000 });
    }
    this.tick = (this.tick || 0) + 1;
    if (this.tick % 5 === 0 && Object.keys(apps).length) this.diag.trace('renderer', 'apps.sample', { apps });
  }
}

module.exports = { AppWatch, kindOf, KIND_INFO, baseDomain };
