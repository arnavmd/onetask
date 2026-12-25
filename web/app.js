'use strict';
/* OneTask front end. Runs in the desktop app (portals in <webview>) or in a
   normal browser tab (portals open in new tabs, because every portal refuses
   to be embedded in another page). Pure logic lives in core.js. */

const C = window.OTCore;
const D = !!window.onetask;            // inside the desktop app
const SIM = window.ONETASK_SIM || null; // only set by the mock/test harness
const LIVE = D || !!SIM;               // dashboard data can be read
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('onetask.' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('onetask.' + k, JSON.stringify(v)); },
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  today: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  tasks: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12.5l2.7 2.7L16.5 9"/>'),
  notes: svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
  gear: svg('<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
  side: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  fwd: svg('<path d="M9 18l6-6-6-6"/>'),
  reload: svg('<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>'),
  home: svg('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
  ext: svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  pen: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  pin: svg('<path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
  hist: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  check: svg('<path d="M5 12l5 5 9-10"/>'),
  x: svg('<path d="M18 6L6 18M6 6l12 12"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  cal: svg('<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  bell: svg('<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1 1M17.4 17.4l1 1M5.6 18.4l1-1M17.4 6.6l1-1"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>'),
  monitor: svg('<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>'),
  alert: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>'),
  wifi: svg('<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><path d="M3 3l18 18"/>'),
  lock: svg('<rect x="4" y="10.5" width="16" height="10.5" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>'),
  dl: svg('<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>'),
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  copy: svg('<rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'),
};

const S = {
  cfg: null,
  view: 'today',
  P: {},                                     // portal id -> runtime state
  notes: [],                                 // every note and task not in trash
  tags: [],
  today: C.ymd(),
  lastRefresh: null,
  awake: LS.get('awake', false),
  downloads: [],
  dlSeen: LS.get('dlSeen', 0),
  dlFilter: 'all',
  privacy: LS.get('privacy', false),
  side: LS.get('side', 'expanded'),
  feed: { filter: LS.get('feedFilter', 'all'), sub: LS.get('feedSub', {}), shown: {} },
  cal: { open: LS.get('calOpen', false), month: C.ymd().slice(0, 7), sel: C.ymd() },
  tasks: { view: 'open', q: '', flash: null },
  notesUi: { filter: LS.get('notesFilter', 'notes'), q: '', tags: [], sel: null, dirty: false, trash: [] },
  settings: { tab: 'general', edit: null, dirty: false, editAcct: null },
};

/* ------------------------------------------------------------------ utils */
async function api(path, opts = {}) {
  const init = { ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } };
  if (opts.body && typeof opts.body !== 'string') init.body = JSON.stringify(opts.body);
  const r = await fetch(path, init);
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// A short message at the bottom, optionally with actions (Undo, View...).
function toast(msg, actions = [], ms) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${actions.map((a, i) => `<button class="tbtn" data-i="${i}">${esc(a.label)}</button>`).join('')}`;
  t.classList.add('show');
  $$('.tbtn', t).forEach((b) => b.addEventListener('click', () => { t.classList.remove('show'); actions[Number(b.dataset.i)].fn(); }));
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), ms || (actions.length ? 7000 : 2600));
}

function rel(t) {
  if (t == null) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86400) { const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : `${d} days ago`; }
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
const fullTime = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const longDate = (s) => C.parseYmd(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = (s) => C.fmtDay(s);
const plural = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;

// Re-render a container, keeping keyboard focus on the same row/control.
function patch(el, html) {
  if (!el) return;
  const a = document.activeElement;
  let fk = null;
  let ff = null;
  if (a && el.contains(a)) {
    const row = a.closest('[data-fkey]');
    fk = row && row.dataset.fkey;
    ff = a.dataset.focus || null;
  }
  el.innerHTML = html;
  if (fk) {
    const row = el.querySelector(`[data-fkey="${CSS.escape(fk)}"]`);
    const target = row && (ff ? row.querySelector(`[data-focus="${CSS.escape(ff)}"]`) || row : row);
    if (target) target.focus({ preventScroll: true });
  }
}

const portals = () => S.cfg.portals.filter((p) => p.enabled !== false);
function portalForUrl(url) {
  try {
    const o = new URL(url).origin;
    const p = portals().find((x) => new URL(x.url).origin === o);
    return p ? p.id : '';
  } catch { return ''; }
}
const byProbe = (probe) => portals().find((p) => p.probe === probe);
const origin = (u) => { try { return new URL(u).origin; } catch { return ''; } };
const host = (u) => { try { return new URL(u).host; } catch { return u; } };

/* ------------------------------------------------------------- app icons */
function appIcon(p, cls = '') {
  const st = S.P[p.id];
  const src = p.icon || (st && st.favicon);
  const letter = `<b style="background:${esc(p.color)}">${esc(p.short || p.name[0])}</b>`;
  return src ? `<span class="appicon ${cls}"><img src="${esc(src)}" alt="" onerror="this.parentNode.classList.add('noimg');this.remove()">${letter}</span>`
    : `<span class="appicon noimg ${cls}">${letter}</span>`;
}

/* --------------------------------------------------- source state & counts */
const LIST_PROBES = ['jira', 'serviceops', 'outlook', 'teams'];
const SUBLISTS = {
  jira: [['assigned', 'Assigned'], ['recent', 'Updated recently']],
  serviceops: [['assigned', 'Assigned to you']],
  outlook: [['unread', 'Unread']],
  teams: [['chats', 'Chats']],
};
const GROUP = { jira: 'work', serviceops: 'work', outlook: 'messages', teams: 'messages' };
const BAD = ['offline', 'signin', 'error'];

const staleMs = () => Math.max(3 * (Number(S.cfg.refreshSeconds) || 60) * 1000, 10 * 60000);

// One state per source: what the dashboard knows about it right now.
function sourceState(st) {
  const name = st.p.name;
  if (!LIVE) return { code: 'browser', short: 'Opens in browser', text: `${name} opens in a new browser tab. Dashboard data needs the OneTask desktop app.` };
  if (st.status === 'offline') return { code: 'offline', short: 'Not reachable', text: `Not reachable from this network. Connect to the office network or VPN; it reconnects by itself.`, action: 'retry' };
  if (st.status === 'login' || st.authFalse) return { code: 'signin', short: 'Sign-in required', text: st.autoMsg ? `Sign-in required. Auto sign-in paused: ${st.autoMsg}` : 'Sign-in required to read it.', action: 'signin' };
  if (st.readErr) return { code: 'error', short: 'Read failed', text: `Couldn't read it: ${st.readErr}`, action: 'retry' };
  if (st.p.probe === 'generic') return st.loadedAt ? { code: 'ok', short: 'Open', text: 'Open.' } : { code: 'never', short: 'Loading', text: 'Loading.' };
  if (!st.dataAt) return { code: 'never', short: 'Not synced yet', text: 'Not synced yet.' };
  if (Date.now() - st.dataAt > staleMs()) return { code: 'stale', short: `Stale · ${rel(st.dataAt)}`, text: `Data is from ${rel(st.dataAt)}; newer reads haven't arrived.`, action: 'retry' };
  return { code: 'ok', short: `Updated ${rel(st.dataAt)}`, text: `Updated ${rel(st.dataAt)}.` };
}

// The one count for a source, from its latest snapshot. null = unknown.
function metric(st) {
  const d = st.data;
  const p = st.p.probe;
  let n = null;
  let unit = '';
  if (p === 'jira' && d && d.mine && d.mine.total != null) { n = d.mine.total; unit = 'assigned'; }
  else if (p === 'serviceops' && d && d.total != null) { n = d.total; unit = 'assigned'; }
  else if (p === 'outlook' && d && (d.inboxUnread != null || d.visibleUnread != null)) { n = d.inboxUnread != null ? d.inboxUnread : d.visibleUnread; unit = 'unread'; }
  else if (p === 'teams' && ((d && d.unreadChats != null) || st.titleCount != null)) {
    // The tab title ("(3) Chat | Microsoft Teams") is Teams' own live count; the
    // chat-list read can miss an unread chat or be minutes old. Take the larger.
    const chats = d && d.unreadChats != null ? d.unreadChats : 0;
    const title = st.titleCount != null ? st.titleCount : 0;
    n = Math.max(chats, title);
    unit = title > chats ? 'unread' : (n === 1 ? 'unread chat' : 'unread chats');
  }
  else if (p === 'generic' && st.titleCount != null) { n = st.titleCount; unit = 'unread'; }
  if (n == null) return null;
  const f = C.fmtCount(n);
  return { n, unit, short: f.short, full: `${f.full} ${unit}`, alert: unit.includes('unread') || unit === 'assigned' };
}

/* -------------------------------------------------------------- sidebar */
function renderSide() {
  const side = $('#side');
  const myDay = C.myDay(S.notes, S.today).length;
  const sys = [
    { view: 'today', label: 'Today', ico: I.today, key: 'Ctrl+1' },
    { view: 'tasks', label: 'Tasks', ico: I.tasks, badge: myDay ? { short: String(myDay), full: `${myDay} in My day` } : null },
    { view: 'notes', label: 'Notes', ico: I.notes, key: 'Ctrl+2' },
  ];
  const item = (s) => `<button class="nav-item" data-fkey="nav:${s.view}" data-view="${s.view}" aria-label="${esc(s.label)}${s.badge ? ', ' + esc(s.badge.full) : ''}" data-tip="${esc(s.label)}${s.badge ? ' · ' + esc(s.badge.full) : ''}${s.key ? ' · ' + s.key : ''}">
      <span class="ico">${s.ico}</span><span class="label">${esc(s.label)}</span>${s.badge ? `<span class="nbadge plain" aria-hidden="true">${esc(s.badge.short)}</span>` : ''}</button>`;
  const apps = portals().map((p, i) => {
    const st = S.P[p.id];
    const m = st ? metric(st) : null;
    const ss = st ? sourceState(st) : { code: 'never' };
    const warn = BAD.includes(ss.code);
    const aria = [p.name, m ? m.full : '', warn ? ss.short : ''].filter(Boolean).join(', ');
    return `<button class="nav-item app" data-fkey="nav:${esc(p.id)}" data-view="portal:${esc(p.id)}" aria-label="${esc(aria)}" data-tip="${esc(aria)}${i < 7 ? ' · Ctrl+' + (i + 3) : ''}">
      <span class="ico">${appIcon(p)}${m && m.n > 0 && (p.probe === 'teams' || p.probe === 'generic') ? '<i class="cdot" aria-hidden="true"></i>' : ''}${warn ? `<i class="sdot ${ss.code}" aria-hidden="true"></i>` : ''}</span><span class="label">${esc(p.name)}</span>
      ${m && m.n > 0 ? `<span class="nbadge${m.alert ? '' : ' plain'}" aria-hidden="true">${esc(m.short)}</span>` : ''}</button>`;
  }).join('');
  patch(side, `
    <div class="side-top">
      <button class="brand" data-view="today" aria-label="OneTask, go to Today"><img src="icon.svg" alt=""><span class="label">One<b>Task</b></span></button>
      <button class="icon-btn collapse" data-fkey="collapse" data-act="side" aria-label="${S.side === 'compact' ? 'Expand sidebar' : 'Collapse sidebar'}" aria-expanded="${S.side !== 'compact'}" title="${S.side === 'compact' ? 'Expand sidebar' : 'Collapse sidebar'}">${I.side}</button>
    </div>
    <nav class="side-nav" aria-label="Views">${sys.map(item).join('')}</nav>
    <div class="side-sep" role="separator"></div>
    <div class="side-label">Apps</div>
    <nav class="side-apps" aria-label="Apps">${apps}</nav>
    <nav class="side-bottom" aria-label="Settings">${item({ view: 'settings', label: 'Settings', ico: I.gear })}</nav>`);
  markActive();
}

function markActive() {
  $$('#side .nav-item').forEach((b) => {
    const on = b.dataset.view === S.view;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}

function applySide() {
  document.documentElement.classList.toggle('side-compact', S.side === 'compact');
}
const railCompact = () => S.side === 'compact' || window.innerWidth <= 1100;

// Names for the compact rail's icons, on hover and on keyboard focus.
function wireTips() {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tip);
  const side = $('#side');
  const on = (b) => {
    if (!b || !railCompact()) { tip.classList.remove('show'); return; }
    const r = b.getBoundingClientRect();
    tip.textContent = b.dataset.tip;
    tip.style.top = `${r.top + r.height / 2}px`;
    tip.style.left = `${r.right + 10}px`;
    tip.classList.add('show');
  };
  side.addEventListener('mouseover', (e) => on(e.target.closest('.nav-item[data-tip]')));
  side.addEventListener('mouseleave', () => tip.classList.remove('show'));
  side.addEventListener('focusin', (e) => on(e.target.closest('.nav-item[data-tip]')));
  side.addEventListener('focusout', () => tip.classList.remove('show'));
  side.addEventListener('click', () => tip.classList.remove('show'));
}

/* --------------------------------------------------------------- header */
function renderTop() {
  const top = $('#top');
  const pid = S.view.startsWith('portal:') ? S.view.slice(7) : null;
  const st = pid && S.P[pid];
  let left = '';
  if (st) {
    const p = st.p;
    const nav = D || SIM ? `<div class="pnavs" role="group" aria-label="${esc(p.name)} navigation">
        <button class="icon-btn" data-pact="back" aria-label="Back" title="Back">${I.back}</button>
        <button class="icon-btn" data-pact="fwd" aria-label="Forward" title="Forward">${I.fwd}</button>
        <button class="icon-btn" data-pact="reload" aria-label="Reload ${esc(p.name)}" title="Reload (F5)">${I.reload}</button>
        <button class="icon-btn" data-pact="home" aria-label="${esc(p.name)} home page" title="Home page">${I.home}</button></div>` : '';
    left = `${nav}<div class="ptitle">${appIcon(p, 'sm')}<b>${esc(p.name)}</b><span class="pt" id="ptitle" title="${esc(st.title || '')}">${esc(st.title && st.title !== p.name ? st.title : '')}</span><span id="ppill"></span></div>
      <button class="icon-btn" data-pact="addr" aria-label="Show page address" title="Show address" aria-expanded="false">${I.link}</button>
      <button class="icon-btn" data-pact="ext" aria-label="Open this page in your web browser" title="Open in your web browser">${I.ext}</button>`;
  } else {
    left = '';
  }
  const light = document.documentElement.classList.contains('light');
  top.innerHTML = `
    <div class="top-left">${left}</div>
    <div class="search" id="search">
      <span class="s-ico">${I.search}</span>
      <input id="q" type="text" role="combobox" aria-expanded="false" aria-controls="search-list" aria-autocomplete="list" autocomplete="off" spellcheck="false"
        placeholder="Search or jump to…" aria-label="Search tasks, notes, tags, apps and items on Today, or jump to a view (Alt+/)">
      <kbd class="s-kbd" aria-hidden="true">Alt+/</kbd>
      <div class="search-pop" id="search-pop" hidden></div>
    </div>
    <div class="top-right">
      ${D ? '<button class="upd-pill" id="upd-pill" data-act="updates" hidden></button>' : ''}
      <button class="status-btn" id="status-btn" aria-haspopup="dialog" aria-expanded="false"></button>
      ${D ? `<button class="icon-btn dl-btn" id="dl-btn" data-act="downloads" aria-haspopup="dialog" aria-expanded="false"></button>` : ''}
      <button class="icon-btn" data-act="refresh" aria-label="Read your apps again now" title="Read your apps again now">${I.reload}</button>
      ${D ? `<button class="icon-btn ${S.awake ? 'on' : ''}" data-act="awake" aria-pressed="${S.awake}" aria-label="Keep the screen on" title="${S.awake ? 'Screen stays on (click to allow sleep)' : 'Keep the screen on'}">${I.monitor}</button>` : ''}
      <button class="icon-btn" data-act="theme" aria-label="Switch to ${light ? 'dark' : 'light'} theme" title="Switch to ${light ? 'dark' : 'light'} theme">${light ? I.moon : I.sun}</button>
      <button class="btn primary capture" data-act="capture" title="Capture a note or task (N, or Ctrl+Shift+Space from anywhere)">${I.plus}<span>Capture</span></button>
    </div>`;
  wireSearch();
  renderStatus();
  renderPortalPill();
  renderDlBtn();
}

/* ------------------------------------------------------------ downloads */
// Files saved from any app land in ~/Downloads; this lists them per app.
function fmtBytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let v = n / 1024; let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
}
const dlBusy = (d) => d.state === 'progressing' || d.state === 'paused';
function dlApp(d) {
  const p = d.portal ? (S.cfg.portals || []).find((x) => x.id === d.portal) : null;
  return p || null;
}
function dlAppName(d) { const p = dlApp(d); return p ? p.name : d.portal ? d.portal : 'OneTask'; }

function renderDlBtn() {
  const b = $('#dl-btn');
  if (!b) return;
  const busy = S.downloads.filter(dlBusy).length;
  const fresh = S.downloads.filter((d) => d.state === 'completed' && (d.done || d.at) > S.dlSeen).length;
  const label = busy ? `Downloads, ${busy} in progress` : fresh ? `Downloads, ${fresh} new` : 'Downloads';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.innerHTML = `${I.dl}${busy ? '<i class="dl-dot busy" aria-hidden="true"></i>' : fresh ? '<i class="dl-dot" aria-hidden="true"></i>' : ''}`;
}

function dlRow(d) {
  const p = dlApp(d);
  const ic = p ? appIcon(p, 'sm') : `<span class="appicon noimg sm"><b style="background:var(--accent)">O</b></span>`;
  let sub;
  let bar = '';
  if (dlBusy(d)) {
    const pct = d.total ? Math.min(100, Math.round((d.received / d.total) * 100)) : null;
    sub = d.state === 'paused' ? 'Paused' : pct != null ? `${pct}% · ${fmtBytes(d.received)} of ${fmtBytes(d.total)}` : `${fmtBytes(d.received)} so far`;
    bar = `<div class="dl-bar" role="progressbar" aria-label="${esc(d.name)}" ${pct != null ? `aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"` : ''}><i style="width:${pct != null ? pct : 30}%"></i></div>`;
  } else if (d.state === 'completed') {
    sub = d.exists === false ? 'Moved or deleted' : fmtBytes(d.total || d.received);
  } else {
    sub = d.state === 'cancelled' ? 'Cancelled' : 'Failed';
  }
  const when = rel(d.done || d.at);
  const canOpen = d.state === 'completed' && d.exists !== false;
  const acts = dlBusy(d)
    ? `<button class="icon-btn sm" data-dl="cancel" data-id="${esc(d.id)}" aria-label="Cancel download of ${esc(d.name)}" title="Cancel">${I.x}</button>`
    : `${canOpen ? `<button class="btn sm ghost" data-dl="open" data-id="${esc(d.id)}" aria-label="Open ${esc(d.name)}">Open</button>` : ''}
       <button class="icon-btn sm" data-dl="show" data-id="${esc(d.id)}" aria-label="Show ${esc(d.name)} in its folder" title="Show in folder">${I.folder}</button>
       <button class="icon-btn sm" data-dl="remove" data-id="${esc(d.id)}" aria-label="Remove ${esc(d.name)} from this list (the file stays)" title="Remove from list (the file stays)">${I.x}</button>`;
  return `<div class="dl-row ${esc(d.state)}${d.exists === false ? ' gone' : ''}" role="listitem">
    <span class="src-ic">${ic}</span>
    <div class="grow"><div class="dl-name" title="${esc(d.path)}">${esc(d.name)}</div>
      <div class="sub ${d.state === 'interrupted' ? 'error' : ''}">${esc(dlAppName(d))} · ${esc(sub)}${dlBusy(d) ? '' : ' · ' + esc(when)}</div>${bar}</div>
    <div class="dl-acts">${acts}</div></div>`;
}

function dlPopBody() {
  const apps = [];
  S.downloads.forEach((d) => { const k = d.portal || 'onetask'; if (!apps.includes(k)) apps.push(k); });
  if (S.dlFilter !== 'all' && !apps.includes(S.dlFilter)) S.dlFilter = 'all';
  const list = S.downloads.filter((d) => S.dlFilter === 'all' || (d.portal || 'onetask') === S.dlFilter);
  const chip = (k, label) => `<button class="chip${S.dlFilter === k ? ' on' : ''}" data-dlf="${esc(k)}" aria-pressed="${S.dlFilter === k}">${esc(label)}</button>`;
  const chips = apps.length > 1 ? `<div class="dl-chips" role="group" aria-label="Show downloads from">${chip('all', 'All')}${apps.map((k) => chip(k, k === 'onetask' ? 'OneTask' : dlAppName({ portal: k }))).join('')}</div>` : '';
  const rows = list.length ? `<div class="dl-list" role="list">${list.slice(0, 60).map(dlRow).join('')}</div>`
    : `<div class="dl-empty">Nothing downloaded yet. Files you download in any app are listed here. Where they're saved is under Settings → General.</div>`;
  return `<div class="pop-h dl-h"><span>Downloads</span><span class="grow"></span>
      <button class="btn sm ghost" data-dl="folder">${I.folder}<span>Open folder</span></button></div>
    ${chips}${rows}
    ${S.downloads.some((d) => !dlBusy(d)) ? `<div class="pop-f dl-f"><span>Where files go: Settings → General.</span><button class="linkbtn" data-dl="clear">Clear list</button></div>` : ''}`;
}

/* ---------------------------------------------------------- diagnostics */
// Marks "something went wrong now" in the diagnostics log, with a snapshot of the call,
// the microphone and the system at that moment.
async function reportProblem(note) {
  if (!D) return;
  await window.onetask.diag.report(note || '');
  const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  toast(`Problem marked at ${t}. Mention the time when you describe it; the details are in the log.`, [], 6000);
  if ($('#diag-settings')) renderDiagSettings();
}

const diagLabel = (e) => ({ error: 'Error', warn: 'Warning', info: 'Info' }[e.level] || e.level);
async function renderDiagSettings(focusKey) {
  const box = $('#diag-settings');
  if (!box) return;
  const st = await window.onetask.diag.state();
  if (!$('#diag-settings')) return;
  const rows = st.recent.length ? st.recent.slice(0, 25).map((e) => {
    const d = new Date(e.ts);
    const when = `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    return `<li class="diag-row ${esc(e.cat === 'user' ? 'user' : e.level)}"><span class="diag-when">${esc(when)}</span><span class="diag-lvl">${esc(e.cat === 'user' ? 'Marked' : diagLabel(e))}</span><span class="diag-msg">${e.portal ? `<b>${esc(e.portal)}</b> · ` : ''}${esc(e.msg || e.event)}</span></li>`;
  }).join('') : '<li class="diag-empty">No problems recorded in the last two days.</li>';
  box.innerHTML = `<h2>Diagnostics</h2>
    <p class="lead">OneTask records what happens during calls (delay, packet loss, choppy audio, a silent or disconnected microphone, a frozen or slow screen share), page crashes and freezes, and when the computer runs short of memory or CPU. Only numbers, states and device names are kept, never what is said, shown or written. Logs stay on this computer for 14 days.</p>
    <div class="set-row"><div><b>Record diagnostics</b><p>Uses almost no CPU: a few numbers every 5 s during a call, and a quick system check every 30 s otherwise.</p></div>
      <label class="switch"><input type="checkbox" id="s-diag" ${st.enabled ? 'checked' : ''}><span aria-hidden="true"></span><span class="sr">Record diagnostics</span></label></div>
    <div class="set-row"><div><b>Report a problem now</b><p>When something goes wrong (people can't hear you, the share froze), click this, or use "Report a problem now" in the status menu or the search box. It marks the moment and saves everything OneTask knows at that point.</p>
      <input type="text" id="diag-note" maxlength="200" placeholder="Optional: what happened, e.g. they can't hear me" aria-label="What happened (optional)"></div>
      <div class="inline"><button class="btn sm primary" data-diag="report" ${st.enabled ? '' : 'disabled'}>${I.alert}<span>Report</span></button></div></div>
    <div class="set-row diag-recent"><div><b>Recent problems</b>${st.inCall ? ' <span class="pill ok">In a call now</span>' : ''}
      <ul class="diag-list" aria-label="Recent problems">${rows}</ul></div></div>
    <div class="set-actions"><button class="btn sm ghost" data-diag="open">${I.folder}<span>Open logs folder</span></button><span class="sp"></span><span class="faint">${esc(st.dir)}</span></div>`;
  if (focusKey) { const el = box.querySelector(`[data-diag="${focusKey}"]`) || box.querySelector('#s-diag'); if (el) el.focus(); }
}

async function renderDlSettings(focusKey) {
  const box = $('#dl-settings');
  if (!box) return;
  const p = await window.onetask.downloads.prefs();
  if (!$('#dl-settings')) return;
  const custom = !!p.dir;
  box.innerHTML = `
    <div class="set-row"><div><b>Ask where to save each download</b><p>On: a Save dialog opens for every file you download in an app, starting in your default folder. Off: files go straight to your default folder.</p></div>
      <label class="switch"><input type="checkbox" id="s-dlask" ${p.ask ? 'checked' : ''}><span aria-hidden="true"></span><span class="sr">Ask where to save each download</span></label></div>
    <div class="set-row"><div><b>Default download folder</b><p class="dl-path" title="${esc(p.folder)}">${esc(p.folder)}${custom ? '' : ' <span class="faint">(your Downloads folder)</span>'}</p>
      ${p.missing ? `<p class="warn-text">The folder you chose (${esc(p.dir)}) is missing, so files go to your Downloads folder until it's back or you pick another.</p>` : ''}</div>
      <div class="inline"><button class="btn sm" data-dlset="pick">Change…</button>${custom ? '<button class="btn sm ghost" data-dlset="reset">Use Downloads</button>' : ''}<button class="btn sm ghost" data-dlset="open" aria-label="Open the default download folder">${I.folder}</button></div></div>`;
  if (focusKey) { const el = box.querySelector(`[data-dlset="${focusKey}"]`) || box.querySelector('[data-dlset="pick"]'); if (el) el.focus(); }
}

function openDownloadsPop() {
  const b = $('#dl-btn');
  if (!b) return;
  if (popover.cur && popover.cur.el.classList.contains('dl-pop')) { closePopover(); return; }
  popover(b, `<div id="dl-body">${dlPopBody()}</div>`, 'dl-pop');
  S.dlSeen = Date.now(); LS.set('dlSeen', S.dlSeen); renderDlBtn();
  popover.cur.el.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-dlf]');
    if (f) { S.dlFilter = f.dataset.dlf; refreshDlPop(); return; }
    const a = e.target.closest('[data-dl]');
    if (!a) return;
    const act = a.dataset.dl;
    const id = a.dataset.id || '';
    const r = await window.onetask.downloads.act(id, act);
    if (act === 'open' && r !== true) toast(typeof r === 'string' && r ? `Couldn't open it: ${r}` : "Couldn't open that file. It may have been moved or deleted.");
    if (act === 'remove' && r) S.downloads = S.downloads.filter((d) => d.id !== id);
    if (act === 'clear') S.downloads = S.downloads.filter(dlBusy);
    if (act === 'open' || act === 'show' || act === 'folder') closePopover();
    else refreshDlPop();
    renderDlBtn();
  });
}
function refreshDlPop() {
  const body = $('#dl-body');
  if (!body) return;
  const fk = document.activeElement && body.contains(document.activeElement) ? [document.activeElement.dataset.dl, document.activeElement.dataset.id, document.activeElement.dataset.dlf] : null;
  body.innerHTML = dlPopBody();
  if (fk) {
    const sel = fk[2] != null ? `[data-dlf="${CSS.escape(fk[2])}"]` : `[data-dl="${CSS.escape(fk[0] || '')}"]${fk[1] ? `[data-id="${CSS.escape(fk[1])}"]` : ''}`;
    const el = body.querySelector(sel) || popover.cur.el.querySelector('button');
    if (el) el.focus();
  }
}
function onDownload(d) {
  const i = S.downloads.findIndex((x) => x.id === d.id);
  const before = i >= 0 ? S.downloads[i] : null;
  if (i >= 0) S.downloads[i] = d; else S.downloads.unshift(d);
  if (!before) toast(`Downloading ${d.name}…`);
  if (d.state === 'completed' && (!before || before.state !== 'completed')) {
    const open = $('#dl-body');
    if (open) { S.dlSeen = Date.now(); LS.set('dlSeen', S.dlSeen); }
    const folder = (d.path || '').split('/').slice(-2, -1)[0] || 'your folder';
    toast(`Downloaded ${d.name} to ${folder}`, [
      { label: 'Open', fn: () => window.onetask.downloads.act(d.id, 'open') },
      { label: 'Show in folder', fn: () => window.onetask.downloads.act(d.id, 'show') },
    ]);
  } else if (d.state === 'interrupted' && before && before.state !== 'interrupted') toast(`Download of ${d.name} failed`);
  renderDlBtn();
  refreshDlPop();
}

// The strip above an app that needs signing in: what auto sign-in is doing,
// or why it stopped and what to do about it.
const credKeyOf = (p) => (p.probe === 'teams' || p.probe === 'outlook' ? 'microsoft' : p.id);
function renderSignBars() {
  for (const st of Object.values(S.P)) {
    const bar = st.bar;
    if (!bar) continue;
    const ss = sourceState(st);
    let html = '';
    let cls = 'signbar';
    if (ss.code === 'signin' && st.autoBusy) {
      cls += ' busy';
      html = `<span class="sb-ico">${I.reload}</span><span class="grow">Signing in to ${esc(st.p.name)} with your saved login…</span>`;
    } else if (ss.code === 'signin' && st.autoMsg) {
      html = `<span class="sb-ico">${I.lock}</span><span class="grow"><b>Auto sign-in stopped.</b> ${esc(st.autoMsg.charAt(0).toUpperCase() + st.autoMsg.slice(1))}${/[.!?"]$/.test(st.autoMsg) ? '' : '.'}</span>
        <button class="btn sm" data-sb="retry">Try again</button><button class="btn sm ghost" data-sb="login">Saved login</button>`;
    }
    if (bar.dataset.html === html) continue;
    bar.dataset.html = html;
    bar.className = cls;
    bar.innerHTML = html;
    bar.hidden = !html;
    bar.onclick = (e) => {
      const b = e.target.closest('[data-sb]');
      if (!b) return;
      if (b.dataset.sb === 'retry') tryAutoLogin(st, true);
      else { show('settings'); S.settings.tab = 'accounts'; S.settings.editAcct = credKeyOf(st.p); renderSettings(); }
    };
  }
}

function renderPortalPill() {
  const el = $('#ppill');
  if (!el) return;
  const st = S.P[S.view.slice(7)];
  const ss = st && sourceState(st);
  el.innerHTML = ss && ['offline', 'signin'].includes(ss.code) ? `<span class="pill ${ss.code}">${esc(ss.short)}</span>` : '';
  const t = $('#ptitle');
  if (t && st) { t.textContent = st.title && st.title !== st.p.name ? st.title : ''; t.title = st.title || ''; }
}

function renderStatus() {
  const b = $('#status-btn');
  if (!b) return;
  const sts = Object.values(S.P).map((st) => ({ st, ss: sourceState(st) }));
  const bad = sts.filter((x) => BAD.includes(x.ss.code));
  const stale = sts.filter((x) => x.ss.code === 'stale');
  let txt;
  let cls = '';
  if (!LIVE) { txt = 'Browser mode'; cls = 'muted'; }
  else if (!S.lastRefresh) { txt = 'Reading apps…'; cls = 'muted'; }
  else txt = `Updated ${rel(S.lastRefresh.getTime())}`;
  const full = txt;
  if (LIVE && bad.length) { txt = `${bad.length} app${bad.length === 1 ? ' needs' : 's need'} attention`; cls = 'warn'; }
  else if (LIVE && stale.length) { txt = `${stale.length} app${stale.length === 1 ? ' has' : 's have'} stale data`; cls = 'warn'; }
  b.className = 'status-btn ' + cls;
  b.innerHTML = `<i class="sd" aria-hidden="true"></i><span>${esc(txt)}</span>`;
  b.title = txt === full ? 'Show data status for each app' : `${full}. ${txt}.`;
  b.setAttribute('aria-label', `Data status: ${txt === full ? txt : full + ', ' + txt}. Show details for each app.`);
}

function openStatusPop() {
  const b = $('#status-btn');
  const rows = Object.values(S.P).map((st) => {
    const ss = sourceState(st);
    const m = metric(st);
    const act = ss.action === 'signin' ? `<button class="btn sm" data-go="portal:${esc(st.p.id)}">Sign in</button>` : ss.action === 'retry' ? `<button class="btn sm ghost" data-retry="${esc(st.p.id)}">Retry</button>` : '';
    return `<div class="srow"><span class="src-ic">${appIcon(st.p, 'sm')}</span><div class="grow"><b>${esc(st.p.name)}</b><div class="sub ${ss.code}">${esc(ss.short)}${m ? ' · ' + esc(m.full) : ''}</div></div>${act}</div>`;
  }).join('');
  popover(b, `<div class="pop-h">Data from your apps</div>${rows}<div class="pop-f">${LIVE ? `Read every ${esc(S.cfg.refreshSeconds)} s from apps that are already open. Apps are never reloaded just to update Today.` : 'Open OneTask from its app icon to read data from your apps.'}</div>${D ? `<div class="pop-f"><button class="btn sm" data-diagreport="1">${I.alert}<span>Report a problem now</span></button> <span class="faint">Marks this moment in the diagnostics log</span></div>` : ''}`, 'status-pop');
}

// Small anchored popover (status, address). Closes on outside click / Esc.
function popover(anchor, html, cls) {
  closePopover();
  const el = document.createElement('div');
  el.className = 'popover ' + (cls || '');
  el.setAttribute('role', 'dialog');
  el.innerHTML = html;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  el.style.top = `${r.bottom + 6}px`;
  el.style.left = `${Math.min(window.innerWidth - el.offsetWidth - 10, Math.max(10, r.left))}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const off = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const key = (e) => { if (e.key === 'Escape') { closePopover(); anchor.focus(); } };
  setTimeout(() => document.addEventListener('mousedown', off), 0);
  document.addEventListener('keydown', key);
  el.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { closePopover(); show(g.dataset.go); }
    const rt = e.target.closest('[data-retry]');
    if (rt) { closePopover(); retry(rt.dataset.retry); }
    if (e.target.closest('[data-diagreport]')) { closePopover(); reportProblem(); }
  });
  popover.cur = { el, anchor, off, key };
  const f = el.querySelector('button, input');
  if (f) f.focus();
}
function closePopover() {
  const c = popover.cur;
  if (!c) return;
  c.el.remove();
  if (document.contains(c.anchor)) c.anchor.setAttribute('aria-expanded', 'false');
  document.removeEventListener('mousedown', c.off);
  document.removeEventListener('keydown', c.key);
  popover.cur = null;
}

function onTopClick(e) {
  const pa = e.target.closest('[data-pact]');
  if (pa) return portalAction(pa.dataset.pact, pa);
  if (e.target.closest('#status-btn')) return popover.cur ? closePopover() : openStatusPop();
  const a = e.target.closest('[data-act]');
  if (a) return shellAct(a.dataset.act);
}

function portalAction(act, anchor) {
  const pid = S.view.startsWith('portal:') ? S.view.slice(7) : null;
  const st = pid && S.P[pid];
  if (!st) return;
  const wv = st.wv;
  const ready = wv && st.wcId;
  try {
    if (act === 'back' && ready && wv.canGoBack()) wv.goBack();
    if (act === 'fwd' && ready && wv.canGoForward()) wv.goForward();
    if (act === 'reload') { if (ready) wv.reload(); else if (wv) loadIn(st, st.p.url); else if (SIM) SIM.reload(pid); }
  } catch { /* page not ready */ }
  if (act === 'home') { if (wv) loadIn(st, st.p.url); else if (SIM) { SIM.navigate(pid, st.p.url); st.url = st.p.url; } }
  if (act === 'ext') openExternal(st.url);
  if (act === 'addr') {
    if (popover.cur && popover.cur.anchor === anchor) return closePopover();
    popover(anchor, `<div class="pop-h">Page address</div><input class="addr" readonly value="${esc(st.url)}" aria-label="Page address">
      <div class="pop-row"><button class="btn sm" data-copy>${I.copy} Copy</button><button class="btn sm ghost" data-ext>${I.ext} Open in your browser</button></div>`, 'addr-pop');
    const el = popover.cur.el;
    const inp = $('.addr', el);
    inp.focus();
    inp.select();
    $('[data-copy]', el).addEventListener('click', () => { inp.select(); navigator.clipboard.writeText(st.url).then(() => toast('Address copied'), () => toast('Select the address and copy it')); });
    $('[data-ext]', el).addEventListener('click', () => { closePopover(); openExternal(st.url); });
  }
}

function shellAct(act) {
  if (act === 'side') { S.side = S.side === 'compact' ? 'expanded' : 'compact'; LS.set('side', S.side); applySide(); renderSide(); }
  if (act === 'refresh') { toast('Reading your apps…'); refreshAll(); }
  if (act === 'awake') { S.awake = !S.awake; LS.set('awake', S.awake); window.onetask.keepAwake(S.awake); toast(S.awake ? 'Screen will stay on' : 'Screen may sleep again'); renderTop(); }
  if (act === 'theme') { toggleTheme(); renderTop(); }
  if (act === 'capture') openCapture({ origin: 'general' });
  if (act === 'downloads') openDownloadsPop();
  if (act === 'updates') openUpdates();
}

function toggleTheme(force) {
  const light = force ? force === 'light' : !document.documentElement.classList.contains('light');
  document.documentElement.classList.toggle('light', light);
  LS.set('theme', light ? 'light' : 'dark');
}

function openExternal(url) {
  if (!/^https?:\/\//i.test(url || '')) return;
  if (D) window.onetask.openExternal(url); else window.open(url, '_blank', 'noopener');
}

/* --------------------------------------------------------------- search */
function searchEntries() {
  const out = [];
  [['today', 'Today', I.today], ['tasks', 'Tasks', I.tasks], ['notes', 'Notes', I.notes], ['settings', 'Settings', I.gear]]
    .forEach(([v, l, ic]) => out.push({ group: 'Go to', title: l, text: l, run: () => show(v), icon: ic }));
  if (D) out.push({ group: 'Go to', title: 'Downloads', text: 'downloads files', run: () => setTimeout(openDownloadsPop, 0), icon: I.dl });
  if (D) out.push({ group: 'Go to', title: 'Report a problem now', text: 'report problem issue call mic audio screen share stuck lag diagnostics log', run: () => reportProblem(), icon: I.alert });
  [['apps', 'Apps'], ['accounts', 'Accounts'], ['shortcuts', 'Shortcuts'], ['data', 'Data & backup']]
    .forEach(([t, l]) => out.push({ group: 'Go to', title: `Settings · ${l}`, text: `settings ${l}`, run: () => { S.settings.tab = t; show('settings'); }, icon: I.gear, deep: true }));
  for (const p of portals()) {
    const st = S.P[p.id];
    const m = st && metric(st);
    out.push({ group: 'Apps', title: p.name, sub: m ? m.full : host(p.url), text: `${p.name} ${host(p.url)}`, run: () => show('portal:' + p.id), iconHtml: appIcon(p, 'sm') });
  }
  for (const n of S.notes) {
    const t = C.firstLine(n.text);
    const d = n.kind === 'task' ? C.dueLabel(n, S.today) : null;
    out.push({ group: n.kind === 'task' ? 'Tasks' : 'Notes', title: t, sub: n.kind === 'task' ? (n.done ? 'Completed' : d ? d.text : n.plannedFor === S.today ? 'In My day' : 'Open') : n.tags.map((x) => '#' + x).join(' '),
      text: `${n.text} ${n.tags.join(' ')} ${n.source && !S.privacy ? n.source.title : ''}`, run: () => (n.kind === 'task' ? viewTask(n.id) : openNote(n.id)), icon: n.kind === 'task' ? I.tasks : I.notes });
  }
  for (const t of S.tags) out.push({ group: 'Tags', title: '#' + t.tag, sub: plural(t.count, 'item'), text: '#' + t.tag, run: () => { S.notesUi.filter = 'all'; S.notesUi.tags = [t.tag]; S.notesUi.sel = null; show('notes'); }, icon: I.notes });
  for (const it of allFeedItems()) {
    const p = S.P[it.source].p;
    const hide = S.privacy && it.sensitive;
    out.push({ group: 'From your apps', title: hide ? hiddenTitle(it) : it.title, sub: `${p.name} · ${it.reasons.join(' · ')}`,
      text: hide ? `${p.name} ${hiddenTitle(it)}` : `${it.title} ${it.meta.join(' ')} ${p.name}`, run: () => openItem(it), iconHtml: appIcon(p, 'sm') });
  }
  return out;
}

function wireSearch() {
  const q = $('#q');
  const pop = $('#search-pop');
  let results = [];
  let sel = 0;
  const draw = () => {
    const term = q.value.trim();
    const entries = searchEntries();
    results = term ? C.search(entries, term) : entries.filter((e) => (e.group === 'Go to' && !e.deep) || e.group === 'Apps');
    sel = Math.min(sel, Math.max(0, results.length - 1));
    let h = `<div class="scope">${term ? 'Searching tasks, notes, tags, app names and items loaded on Today. Not inside the apps.' : 'Jump to a view or app, or type to search.'}</div>`;
    if (!results.length) h += `<div class="s-empty">No matches for “${esc(term)}”. <button class="btn sm ghost" data-clear>Clear search</button></div>`;
    let g = '';
    h += '<div role="listbox" id="search-list" aria-label="Results">';
    results.forEach((r, i) => {
      if (r.group !== g) { g = r.group; h += `<div class="s-group" role="presentation">${esc(g)}</div>`; }
      h += `<div class="s-opt${i === sel ? ' on' : ''}" role="option" id="sopt-${i}" aria-selected="${i === sel}" data-i="${i}">
        <span class="s-oi">${r.iconHtml || r.icon || ''}</span><span class="s-ot">${esc(r.title)}</span>${r.sub ? `<span class="s-os">${esc(r.sub)}</span>` : ''}</div>`;
    });
    h += '</div>';
    pop.innerHTML = h;
    pop.hidden = false;
    q.setAttribute('aria-expanded', 'true');
    if (results.length) q.setAttribute('aria-activedescendant', `sopt-${sel}`); else q.removeAttribute('aria-activedescendant');
    const on = $('.s-opt.on', pop);
    if (on) on.scrollIntoView({ block: 'nearest' });
  };
  const close = () => { pop.hidden = true; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); };
  const run = (i) => { const r = results[i]; if (!r) return; close(); q.value = ''; q.blur(); r.run(); };
  q.addEventListener('focus', () => { sel = 0; draw(); });
  q.addEventListener('input', () => { sel = 0; draw(); });
  q.addEventListener('blur', () => setTimeout(() => { const s = $('#search'); if (s && !s.contains(document.activeElement)) close(); }, 120));
  q.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); if (q.value) { q.value = ''; draw(); } else { close(); q.blur(); restoreFocus(); } }
  });
  pop.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (e.target.closest('[data-clear]')) { q.value = ''; draw(); return; }
    const o = e.target.closest('[data-i]');
    if (o) run(Number(o.dataset.i));
  });
}

function focusSearch() {
  const q = $('#q');
  if (!q) return;
  S.returnFocus = captureFocus();
  q.focus();
  q.select();
}

/* ------------------------------------------------------------- navigation */
function show(view) {
  if (view.startsWith('portal:') && !S.P[view.slice(7)]) view = 'today';
  if (S.view === 'settings' && view !== 'settings' && S.settings.dirty && !confirm('You have unsaved changes in Settings. Leave without saving?')) return;
  if (S.view === 'notes' && view !== 'notes' && S.notesUi.dirty && !confirm('This note has unsaved changes. Leave without saving?')) return;
  if (S.view === 'settings' && view !== 'settings') {
    S.settings.dirty = false; S.settings.edit = null; S.settings.editAcct = null;
    S.cfg.portals = S.cfg.portals.filter((p) => !p._new);
  }
  if (S.view === 'notes' && view !== 'notes') S.notesUi.dirty = false;
  closePopover();
  S.view = view;
  markActive();
  ['today', 'tasks', 'notes', 'settings'].forEach((v) => $('#view-' + v).classList.toggle('active', v === view));
  const pid = view.startsWith('portal:') ? view.slice(7) : null;
  Object.values(S.P).forEach((st) => st.el.classList.toggle('active', st.p.id === pid));
  document.documentElement.classList.toggle('in-portal', !!pid);
  renderTop();
  // Leaving an app for a OneTask page: take the keyboard out of the now hidden app.
  if (!pid && document.activeElement && document.activeElement.tagName === 'WEBVIEW') document.activeElement.blur();
  if (pid) {
    const st = S.P[pid];
    st.lastShown = Date.now();
    if (st.wv) setTimeout(() => st.wv.focus(), 30);
    else if (SIM) SIM.focus(pid);
  }
  if (view === 'today') renderToday();
  if (view === 'tasks') renderTasks();
  if (view === 'notes') renderNotesView();
  if (view === 'settings') renderSettings();
}

function openUrl(url) {
  if (!/^https?:\/\//i.test(url)) return;
  const pid = portalForUrl(url);
  if (pid && D && S.P[pid] && S.P[pid].wv) { loadIn(S.P[pid], url); show('portal:' + pid); }
  else if (pid && SIM && S.P[pid]) { SIM.navigate(pid, url); S.P[pid].url = url; show('portal:' + pid); }
  else openExternal(url);
}

// Loads an address in an app. Before the app's page is ready, Electron refuses
// loadURL(), so set the src instead; later navigation errors (aborted, offline) are
// expected and handled by the page's own load events.
function loadIn(st, url) {
  if (!st || !st.wv) return;
  if (!st.wcId) { st.pending = false; st.wv.setAttribute('src', url); return; }
  try { const r = st.wv.loadURL(url); if (r && r.catch) r.catch(() => {}); } catch { st.wv.setAttribute('src', url); }
}
// Runs a script in an app once its page is ready; never throws.
async function execIn(st, js) {
  if (!st || !st.wv || !st.wcId) return null;
  try { return await st.wv.executeJavaScript(js); } catch { return null; }
}

// Opens a portal and runs a small action inside it (switch a tab, open a chat).
function openPortalWith(pid, js, simAction) {
  const st = S.P[pid];
  if (!st) return;
  if (!D && !SIM) { openExternal(st.p.url); return; }
  show('portal:' + pid);
  if (js && st.wv) execIn(st, js);
  if (SIM && simAction) SIM.open(pid, simAction);
}

/* ---------------------------------------------------------------- portals */
const LOGIN_RE = /login|signin|sign-in|oauth|authorize|\/auth\b|saml|sso/i;

function buildPortals() {
  const root = $('#portals');
  root.innerHTML = '';
  S.P = {};
  for (const p of portals()) {
    const el = document.createElement('div');
    el.className = 'portal';
    el.id = 'portal-' + p.id;
    const st = { p, el, wv: null, wcId: null, title: '', url: p.url, status: 'loading', loadedAt: 0, lastShown: 0, favicon: null, data: null, dataAt: 0, readErr: null, titleCount: null, account: '' };
    if (D) {
      const bar = document.createElement('div');
      bar.className = 'signbar';
      bar.hidden = true;
      bar.setAttribute('role', 'status');
      el.appendChild(bar);
      st.bar = bar;
      const wv = document.createElement('webview');
      wv.setAttribute('partition', 'persist:' + p.id);
      wv.setAttribute('allowpopups', '');
      el.appendChild(wv);
      st.wv = wv;
      // Check the site answers before loading it: off VPN, internal sites would
      // otherwise sit on "loading" for minutes. Unreachable ones load later by themselves.
      st.pending = true;
      window.onetask.reachable(p.url).then((ok) => {
        if (ok) { st.pending = false; wv.setAttribute('src', p.url); }
        else { st.status = 'offline'; onPortalChange(st); }
      });
      wv.addEventListener('dom-ready', () => {
        st.wcId = wv.getWebContentsId();
        if (!st.loadedAt) { st.loadedAt = Date.now(); if (st.status === 'loading') st.status = 'ok'; onPortalChange(st); }
        clearTimeout(st.probeT);
        st.probeT = setTimeout(() => runProbe(st), 5000);
      });
      wv.addEventListener('page-title-updated', (e) => { st.title = e.title; onPortalChange(st); });
      wv.addEventListener('page-favicon-updated', (e) => {
        if (p.icon || !e.favicons || !e.favicons[0] || st.favicon) return;
        st.favicon = e.favicons[0];
        renderSide();
      });
      const nav = (e) => { st.url = e.url; onPortalChange(st); };
      wv.addEventListener('did-navigate', nav);
      wv.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) { nav(e); clearTimeout(st.probeT); st.probeT = setTimeout(() => runProbe(st), 3000); } });
      // A failed load is followed at once by Chromium's error page "finishing"; that must not
      // turn "Not reachable" back into "ok" (found with the per-app diagnostics).
      wv.addEventListener('did-start-loading', () => { st.loadFailed = false; });
      wv.addEventListener('did-finish-load', () => {
        if (st.loadFailed) return;
        st.status = 'ok';
        st.loadedAt = Date.now();
        onPortalChange(st);
        clearTimeout(st.probeT);
        st.probeT = setTimeout(() => runProbe(st), 4000);
      });
      wv.addEventListener('did-fail-load', (e) => {
        if (!e.isMainFrame || e.errorCode === -3) return;      // -3 = aborted by a redirect
        st.loadFailed = true;
        st.status = 'offline';
        onPortalChange(st);
      });
    } else if (SIM) {
      el.appendChild(SIM.surface(p));
      st.loadedAt = Date.now();
      st.title = SIM.title(p.id);
      st.status = SIM.status(p.id);
    } else {
      const b = document.createElement('div');
      b.className = 'blocked';
      b.innerHTML = `<div><div class="big-ico">${appIcon(p)}</div>
        <h2>${esc(p.name)}</h2>
        <p>${esc(host(p.url))} can't be shown inside another web page.<br>The OneTask desktop app keeps it in this window.</p>
        <button class="btn primary" data-ext>${I.ext} Open ${esc(p.name)} in a new tab</button></div>`;
      b.querySelector('[data-ext]').addEventListener('click', () => openExternal(p.url));
      el.appendChild(b);
      st.status = 'browser';
    }
    root.appendChild(el);
    S.P[p.id] = st;
  }
}

function onPortalChange(st) {
  // Unread count from the tab title, e.g. "(3) Chat | Microsoft Teams".
  const m = (st.title || '').match(/^\s*\((\d+)\+?\)/) || (st.title || '').match(/\((\d+)\+?\)\s*$/);
  if (st.p.probe === 'teams' || st.p.probe === 'generic') st.titleCount = st.loadedAt && st.title ? (m ? Number(m[1]) : 0) : null;
  let login = false;
  try { const u = new URL(st.url); login = LOGIN_RE.test(u.host + u.pathname); } catch { /* ignore */ }
  if (st.status !== 'offline') st.status = login ? 'login' : (st.loadedAt ? 'ok' : 'loading');
  if (login) { clearTimeout(st.autoT); st.autoT = setTimeout(() => { if (st.status === 'login') tryAutoLogin(st); }, 2500); }
  reportAppStates(); // now, not on the next frame: frames stop while OneTask is minimized
  scheduleRender();
}

// Ask the desktop app to sign this portal in with your saved login. The app
// itself checks reachability, the login page's host, throttling and pauses.
async function tryAutoLogin(st, retry) {
  if (!D || !st.wcId || st.autoBusy) return;
  st.autoBusy = true;
  scheduleRender();
  try {
    const r = await window.onetask.autoLogin(st.p.id, st.wcId, retry === true);
    if (r && r.ok) { st.status = 'ok'; st.autoMsg = ''; setTimeout(() => runProbe(st), 4000); }
    else if (r && r.paused) {
      const fresh = r.message !== st.autoMsg;
      st.autoMsg = r.message;
      // The bar above the app says it when you're looking at it; elsewhere, a toast.
      if (fresh && S.view !== 'portal:' + st.p.id) toast(`${st.p.name}: auto sign-in stopped. ${r.message}`, [{ label: 'Open', fn: () => show('portal:' + st.p.id) }], 9000);
    }
    else if (r && r.skipped === 'throttled' && retry) toast(`${st.p.name}: auto sign-in already tried 3 times this hour. Sign in yourself, or try again later`);
    else if (r && r.skipped === 'unreachable') st.status = 'offline';
  } finally {
    st.autoBusy = false;
    reportAppStates();
    scheduleRender();
  }
}

async function runProbe(st) {
  if (!LIVE) return;
  if (SIM) { st.title = SIM.title(st.p.id); onPortalChange(st); st.status = SIM.status(st.p.id); }
  if (st.status === 'offline') return;
  let res;
  if (SIM) res = await SIM.read(st.p);
  else {
    if (!st.wv || !st.wcId) return;
    const make = window.PROBES[st.p.probe];
    const code = make && make(st.p, S.cfg);
    if (!code) return;
    try { res = await st.wv.executeJavaScript(code); } catch (e) { res = { error: String(e.message || e).slice(0, 200) }; }
  }
  onRead(st, res);
  reportAppStates();
  scheduleRender();
}

// One reader result. The last good snapshot stays visible through loading,
// sign-out and failed reads; its time is kept for the freshness label.
function onRead(st, res) {
  if (!res) return;
  const probe = st.p.probe;
  if (res.auth === false) { st.authFalse = true; st.status = 'login'; tryAutoLogin(st); return; }
  if (res.auth === true) {
    if ((st.status === 'login' || st.autoMsg) && D) { st.autoMsg = ''; window.onetask.loginOk(st.p.id); }
    st.authFalse = false;
    if (st.status === 'login') st.status = 'ok';
  }
  if (res.user) st.account = res.user;
  if (res.error) { st.readErr = res.error; return; }
  if (probe === 'serviceops' && !res.tickets) {
    // On a ticket page or still drawing: keep the last list; go back to the list when idle.
    if (res.elsewhere && st.wv && S.view !== 'portal:' + st.p.id && Date.now() - st.lastShown > 120000) loadIn(st, st.p.url);
    return;
  }
  if (res.loading) { if (!st.data) { st.data = res; st.dataAt = Date.now(); } st.readErr = null; return; }
  st.readErr = null;
  st.data = res;
  st.dataAt = Date.now();
}

function retry(pid) {
  const st = S.P[pid];
  if (!st) return;
  if (st.status === 'offline' && st.wv) {
    window.onetask.reachable(st.p.url).then((ok) => {
      if (!ok) return toast(`${st.p.name} still isn't reachable`);
      st.status = 'loading';
      loadIn(st, st.p.url);
    });
  } else runProbe(st).then(() => { const ss = sourceState(st); toast(ss.code === 'ok' ? `${st.p.name} read again` : `${st.p.name}: ${ss.short}`); });
}

let renderQueued = false;
// Tells the diagnostics log when an app's status changes (not reachable, sign-in needed,
// dashboard read failing or stale, working again), for every app including custom ones.
const loggedState = new Map();
function reportAppStates() {
  const d = D && window.onetask && window.onetask.diag;
  if (!d || !d.appState) return;
  for (const st of Object.values(S.P)) {
    const code = sourceState(st).code;
    if (loggedState.get(st.p.id) === code) continue;
    loggedState.set(st.p.id, code);
    d.appState(st.p.id, code, code === 'error' ? st.readErr || '' : code === 'signin' ? st.autoMsg || '' : '');
  }
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    reportAppStates();
    renderSide();
    renderStatus();
    renderPortalPill();
    renderSignBars();
    if (S.view === 'today') { renderFeed(); renderAgenda(); }
  });
}

/* --------------------------------------------------------- refresh cycle */
async function loadNotes() {
  try {
    const [all, tags] = await Promise.all([api('/api/notes?status=all'), api('/api/tags')]);
    S.notes = all;
    S.tags = tags;
  } catch (e) { console.warn('notes', e); }
}

async function refreshAll() {
  const jobs = [loadNotes()];
  if (LIVE) for (const st of Object.values(S.P)) jobs.push(runProbe(st));
  await Promise.allSettled(jobs);
  S.lastRefresh = new Date();
  if (D) {
    for (const st of Object.values(S.P)) {
      if (!st.wv) continue;
      if (st.status === 'offline') {
        // Off VPN / home Wi-Fi: only reload once the site answers again.
        if (await window.onetask.reachable(st.p.url)) {
          st.status = 'loading';
          loadIn(st, st.p.url);
        }
        continue;
      }
      // Portals that only show new data on reload go back to their home page now and then
      // (never the one you're using, never on a sign-in page).
      const mins = Number(st.p.autoReloadMinutes) || 0;
      if (!mins || S.view === 'portal:' + st.p.id || st.status === 'login') continue;
      if (Date.now() - Math.max(st.loadedAt, st.lastShown) > mins * 60000) { st.loadedAt = Date.now(); loadIn(st, st.p.url); }
    }
  }
  renderAfterNotes();
}

function renderAfterNotes() {
  renderSide();
  renderStatus();
  if (S.view === 'today') { renderMyDay(); renderFeed(); renderAgenda(); renderRecent(); }
  if (S.view === 'tasks') renderTaskList();
  if (S.view === 'notes') drawNotesList();
}

/* ------------------------------------------------------------ feed items */
function itemsFor(st, list) {
  const lists = C.normalize(st.p.probe, st.data, { source: st.p.id, portalUrl: st.p.url, account: st.account });
  return list ? lists[list] || [] : C.mergeLists(lists, (SUBLISTS[st.p.probe] || []).map((x) => x[0]));
}
const feedSources = () => Object.values(S.P).filter((st) => LIST_PROBES.includes(st.p.probe));
function allFeedItems() {
  const out = [];
  for (const st of feedSources()) out.push(...itemsFor(st));
  return out;
}
const findItem = (key) => allFeedItems().find((x) => x.key === key);
const hiddenTitle = (it) => (it.kind === 'mail' ? 'Unread email' : it.kind === 'chat' ? (it.unread ? 'Unread Teams chat' : 'Teams chat') : it.label);

function openItem(it) {
  const st = S.P[it.source];
  if (!st) return;
  if (!D && !SIM) return openExternal(it.url || st.p.url);
  const probe = st.p.probe;
  if (probe === 'outlook') return openPortalWith(st.p.id, outlookOpenJs(it.id), { item: it.id });
  if (probe === 'teams') return openPortalWith(st.p.id, teamsOpenJs(it.id), { item: it.id });
  if (it.url) return openUrl(it.url);
  show('portal:' + st.p.id);
}
const teamsOpenJs = (id) => `(() => { const r = document.querySelector('[role=treeitem][data-fui-tree-item-value=' + ${JSON.stringify(JSON.stringify(id))} + ']'); if (r) { r.scrollIntoView({ block: 'center' }); (r.querySelector('[data-testid], a, button') || r).click(); r.click(); } })()`;
const outlookOpenJs = (id) => `(() => { const r = document.querySelector('[data-convid=' + ${JSON.stringify(JSON.stringify(id))} + ']'); if (r) r.click(); })()`;

// "Open in Jira" when the exact page is known, "Open Jira" otherwise;
// in a browser tab, say it opens there.
function openLabel(st, exact) {
  if (!D && !SIM) return `Open ${st.p.name} in browser`;
  return exact ? `Open in ${st.p.name}` : `Open ${st.p.name}`;
}
const itemExact = (st, it) => (st.p.probe === 'outlook' || st.p.probe === 'teams' ? !!it.id && it.exact : !!it.url);

function itemSource(st, it) {
  return { portal: st.p.id, itemId: it.id, account: st.account || '', title: it.title, url: it.url || C.safeUrl(st.p.url, st.p.url).url, label: it.label };
}

/* Add to My day: one click makes a local task linked to the item. The same
   item again reuses the open task. Nothing is changed in the app itself. */
async function addToMyDay(it) {
  const st = S.P[it.source];
  const src = itemSource(st, it);
  if (st.p.probe === 'teams' && !it.exact) {
    // No stable chat id: confirm the title and link in Capture instead.
    return openCapture({ kind: 'task', origin: 'task', text: it.title, source: { portal: st.p.id, title: it.title, url: src.url, label: it.label }, plannedFor: S.today });
  }
  const linked = C.linkedTask(S.notes, src);
  if (linked) return reuseLinked(linked);
  try {
    const n = await api('/api/notes', { method: 'POST', body: { text: it.title, kind: 'task', plannedFor: S.today, source: src, dedupe: true, reqId: uid() } });
    await loadNotes();
    if (n.existing) return reuseLinked(S.notes.find((x) => x.id === n.id) || n);
    renderAfterNotes();
    toast('Added to My day', [{ label: 'Undo', fn: () => undoCreate(n.id) }, { label: 'View', fn: () => viewTask(n.id) }]);
  } catch (e) { toast(`Couldn't add: ${e.message}`); }
}

async function reuseLinked(n) {
  if (n.plannedFor === S.today || n.due === S.today || (n.due && n.due < S.today)) {
    renderAfterNotes();
    return toast('Already in My day', [{ label: 'View task', fn: () => viewTask(n.id) }]);
  }
  const prev = n.plannedFor || null;
  await api('/api/notes/' + n.id, { method: 'PATCH', body: { plannedFor: S.today } });
  await loadNotes();
  renderAfterNotes();
  toast('You already had this task. Added it to My day', [{ label: 'Undo', fn: () => patchNote(n.id, { plannedFor: prev }, 'Removed from My day') }, { label: 'View task', fn: () => viewTask(n.id) }]);
}

async function undoCreate(id) {
  try {
    await api('/api/notes/' + id, { method: 'PATCH', body: { archived: true } });
    await api('/api/notes/' + id, { method: 'DELETE' });
    toast('Undone');
  } catch (e) { toast(e.message); }
  await loadNotes();
  renderAfterNotes();
}

function viewTask(id) {
  const n = S.notes.find((x) => x.id === id);
  S.tasks.view = n && n.done ? 'done' : 'open';
  S.tasks.q = '';
  S.tasks.flash = id;
  show('tasks');
}

/* -------------------------------------------------------------- Today */
function renderToday() {
  const v = $('#view-today');
  if (!$('.today', v)) {
    v.innerHTML = `<div class="page today">
      <div class="page-h"><h1>Today</h1><span class="date" id="today-date"></span></div>
      <div class="today-grid">
        <div class="work">
          <section class="block" aria-labelledby="myday-h">
            <div class="block-h"><h2 id="myday-h">My day</h2><span class="count" id="myday-count"></span><span class="sp"></span><button class="link-btn" data-go="tasks">View all tasks</button></div>
            <div id="myday-list"></div>
            <form class="quick-add" id="myday-add" autocomplete="off">
              <span class="qa-ico">${I.plus}</span>
              <input type="text" id="myday-input" placeholder="Add a task for today" aria-label="Add a task for today" maxlength="500">
              <kbd aria-hidden="true">Enter</kbd>
            </form>
          </section>
          <section class="block" aria-labelledby="feed-h">
            <div class="block-h"><h2 id="feed-h">From your apps</h2><span class="sp"></span></div>
            <div class="filters" id="feed-filters" role="toolbar" aria-label="Filter app items"></div>
            <div id="feed-body"></div>
          </section>
        </div>
        <aside class="side-col" aria-label="Agenda and notes">
          <section class="block" aria-labelledby="agenda-h" id="agenda"></section>
          <section class="block" aria-labelledby="recent-h" id="recent"></section>
        </aside>
      </div></div>`;
    $('#myday-add', v).addEventListener('submit', onQuickAdd);
    v.addEventListener('click', onTodayClick);
    v.addEventListener('dblclick', (e) => { const d = e.target.closest('[data-day]'); if (d) openCapture({ kind: 'task', origin: 'reminder', remindAt: d.dataset.day }); });
    v.addEventListener('submit', (e) => { if (e.target.id === 'rem-add') onReminderAdd(e); });
  }
  $('#today-date').textContent = longDate(S.today);
  renderMyDay();
  renderFeed();
  renderAgenda();
  renderRecent();
}

const MYDAY_PREVIEW = 5;
function taskRow(n, { showPlan = false, inDay = false } = {}) {
  const d = C.dueLabel(n, S.today);
  const t = C.firstLine(n.text);
  const metas = [];
  if (d) metas.push(`<span class="due ${d.tone}">${esc(d.text)}</span>`);
  if (!inDay && !n.done && n.plannedFor === S.today) metas.push('<span class="plan">In My day</span>');
  else if (n.plannedFor && n.plannedFor < S.today && !n.done) metas.push(`<span class="plan old">Planned for ${esc(shortDate(n.plannedFor))}</span>`);
  if (n.remindAt) { const rt = C.remindTime(n.remindAt); const rd = C.remindDate(n.remindAt); metas.push(`<span class="rem">${I.bell}${esc(rd === S.today ? 'Today' : shortDate(rd))}${rt ? ' ' + esc(rt) : ''}</span>`); }
  if (n.done && n.doneAt) metas.push(`<span>Done ${esc(rel(Date.parse(n.doneAt)))}</span>`);
  n.tags.slice(0, 3).forEach((g) => metas.push(`<span class="hash">#${esc(g)}</span>`));
  const src = n.source && sourceInfo(n.source);
  return `<div class="row task${n.done ? ' done' : ''}${S.tasks.flash === n.id ? ' flash' : ''}" data-fkey="t:${n.id}" data-task="${n.id}">
    <button class="check${n.done ? ' on' : ''}" role="checkbox" aria-checked="${n.done}" data-focus="check" data-done="${n.id}" aria-label="${n.done ? 'Reopen' : 'Complete'}: ${esc(t)}">${I.check}</button>
    <div class="row-main" tabindex="-1"><div class="row-title" title="${esc(t)}">${esc(t)}</div>${metas.length ? `<div class="row-meta">${metas.join('')}</div>` : ''}</div>
    <div class="row-acts">
      ${src ? `<button class="btn sm ghost src-btn" data-focus="src" data-opensrc="${n.id}" title="${esc(src.title)}">${src.icon}<span>${esc(src.label)}</span></button>` : ''}
      ${showPlan && !n.done ? (n.plannedFor === S.today ? `<button class="btn sm ghost on" data-focus="plan" data-unplan="${n.id}" aria-label="Remove from My day: ${esc(t)}" title="Remove from My day">${I.sun}<span>In My day</span></button>` : `<button class="btn sm ghost" data-focus="plan" data-plan="${n.id}" aria-label="Plan for today: ${esc(t)}">${I.sun}<span>Plan for today</span></button>`) : ''}
      <button class="icon-btn sm" data-focus="edit" data-edit="${n.id}" aria-label="Edit task: ${esc(t)}" title="Edit">${I.pen}</button>
    </div></div>`;
}

// How a task's source link reads: "Open in Jira" (exact) or "Open Jira".
function sourceInfo(src) {
  if (src.portal === 'onetask') return { label: 'Open note', title: 'The note this task came from', icon: I.notes };
  const st = S.P[src.portal];
  if (!st) return src.url ? { label: 'Open link', title: src.url, icon: I.ext } : null;
  const probe = st.p.probe;
  const exact = !!src.itemId || (!!src.url && src.url !== st.p.url && C.safeUrl(src.url).exact);
  return { label: openLabel(st, exact), title: `${src.label || st.p.name}${src.title && !S.privacy ? ': ' + src.title : ''}`, icon: appIcon(st.p, 'xs') };
}

function openSource(n) {
  const src = n.source;
  if (!src) return;
  if (src.portal === 'onetask' && src.itemId && src.itemId.startsWith('note:')) return openNote(src.itemId.slice(5));
  const st = S.P[src.portal];
  if (!st) return src.url ? openExternal(src.url) : null;
  if (!D && !SIM) return openExternal(src.url || st.p.url);
  const probe = st.p.probe;
  if (src.itemId && probe === 'teams') return openPortalWith(st.p.id, teamsOpenJs(src.itemId), { item: src.itemId });
  if (src.itemId && probe === 'outlook') return openPortalWith(st.p.id, outlookOpenJs(src.itemId), { item: src.itemId });
  if (src.url) return openUrl(src.url);
  show('portal:' + st.p.id);
}

function renderMyDay() {
  const list = $('#myday-list');
  if (!list) return;
  const day = C.myDay(S.notes, S.today);
  const carried = C.carriedOver(S.notes, S.today);
  $('#myday-count').textContent = day.length ? `${day.length} open` : '';
  let h = '';
  if (!day.length) {
    h = `<div class="empty-line">${I.sun}<span>Nothing planned yet. Add a task below, or use <b>+ My day</b> on anything from your apps.</span></div>`;
  } else {
    h = day.slice(0, MYDAY_PREVIEW).map((x) => taskRow(x.n, { inDay: true })).join('');
    if (day.length > MYDAY_PREVIEW) h += `<button class="more" data-fkey="md-more" data-go="tasks">View all ${day.length} tasks for today</button>`;
  }
  if (carried.length) h += `<div class="carry">${I.hist}<span>${plural(carried.length, 'task')} planned for an earlier day ${carried.length === 1 ? "isn't" : "aren't"} done yet.</span><button class="link-btn" data-fkey="md-carry" data-go="tasks">Review and bring forward</button></div>`;
  patch(list, h);
}

async function onQuickAdd(e) {
  e.preventDefault();
  const inp = $('#myday-input');
  const text = inp.value.trim();
  if (!text || inp.dataset.busy) return;
  inp.dataset.busy = '1';
  const reqId = inp.dataset.req || (inp.dataset.req = uid());
  try {
    const n = await api('/api/notes', { method: 'POST', body: { text, kind: 'task', plannedFor: S.today, reqId } });
    inp.value = '';
    delete inp.dataset.req;
    await loadNotes();
    renderAfterNotes();
    toast('Added to My day', [{ label: 'Undo', fn: () => undoCreate(n.id) }]);
  } catch (err) { toast(`Not saved: ${err.message}. Press Enter to retry.`); }
  delete inp.dataset.busy;
  inp.focus();
}

async function completeTask(id, done) {
  const n = S.notes.find((x) => x.id === id);
  const t = n ? C.firstLine(n.text) : 'Task';
  try {
    await api('/api/notes/' + id, { method: 'PATCH', body: { done } });
    await loadNotes();
    renderAfterNotes();
    if (done) toast(`Completed “${t.slice(0, 60)}”`, [{ label: 'Undo', fn: () => completeTask(id, false) }]);
    else toast('Reopened');
  } catch (e) { toast(e.message); }
}

async function patchNote(id, body, msg) {
  try {
    await api('/api/notes/' + id, { method: 'PATCH', body });
    if (msg) toast(msg);
    await loadNotes();
    renderAfterNotes();
  } catch (e) { toast(e.message); }
}

/* ----------------------------------------------------------------- feed */
const FEED_PREVIEW = 8;
const FEED_STEP = 10;

function feedFilters() {
  const srcs = feedSources();
  const f = [{ k: 'all', label: 'All' }];
  if (srcs.some((st) => GROUP[st.p.probe] === 'work')) f.push({ k: 'work', label: 'Work' });
  if (srcs.some((st) => GROUP[st.p.probe] === 'messages')) f.push({ k: 'messages', label: 'Messages' });
  for (const st of srcs) f.push({ k: 'src:' + st.p.id, label: st.p.name, st });
  return f;
}

function renderFeed() {
  const fl = $('#feed-filters');
  const body = $('#feed-body');
  if (!fl || !body) return;
  const filters = feedFilters();
  if (!filters.some((x) => x.k === S.feed.filter)) S.feed.filter = 'all';
  const cur = S.feed.filter;
  patch(fl, filters.map((x) => {
    const on = cur === x.k;
    if (!x.st) return `<button class="fchip${on ? ' on' : ''}" data-fkey="ff:${esc(x.k)}" data-filter="${esc(x.k)}" aria-pressed="${on}">${esc(x.label)}</button>`;
    const m = LIVE ? metric(x.st) : null;
    const ss = sourceState(x.st);
    const warn = LIVE && BAD.includes(ss.code);
    const cnt = warn ? `<i class="fdot ${ss.code}" aria-hidden="true"></i>` : m ? `<span class="fc">${esc(m.short)}</span>` : '';
    const aria = `${x.label}${m ? ', ' + m.full : ''}${warn ? ', ' + ss.short : ''}`;
    return `<button class="fchip${on ? ' on' : ''}" data-fkey="ff:${esc(x.k)}" data-filter="${esc(x.k)}" aria-pressed="${on}" aria-label="${esc(aria)}" title="${esc(aria)}">${appIcon(x.st.p, 'xs')}<span>${esc(x.label)}</span>${cnt}</button>`;
  }).join(''));

  if (!LIVE) {
    patch(body, `<div class="notice">${I.monitor}<div><b>App data shows here in the OneTask desktop app.</b><br>In a browser tab, apps open in new tabs and their data can't be read. Tasks, notes and reminders work here as usual.</div></div>`);
    return;
  }

  let h = '';
  if (cur.startsWith('src:')) {
    const st = S.P[cur.slice(4)];
    const subs = SUBLISTS[st.p.probe] || [];
    const sub = subs.some((s) => s[0] === S.feed.sub[st.p.id]) ? S.feed.sub[st.p.id] : subs[0][0];
    const ss = sourceState(st);
    const m = metric(st);
    const all = itemsFor(st, sub);
    h += `<div class="src-head">
      ${subs.length > 1 ? `<div class="seg" role="tablist" aria-label="${esc(st.p.name)} lists">${subs.map(([k, l]) => { const c = subCount(st, k); return `<button role="tab" data-fkey="sub:${k}" aria-selected="${k === sub}" class="${k === sub ? 'on' : ''}" data-sub="${esc(st.p.id)}:${k}">${esc(l)}${c != null ? `<span>${esc(C.fmtCount(c).full)}</span>` : ''}</button>`; }).join('')}</div>`
        : `<span class="src-title">${esc(subs[0][1])}${m ? ` · <b>${esc(m.full)}</b>` : ''}</span>`}
      <span class="sp"></span><span class="fresh ${ss.code}">${esc(ss.short)}</span>
      <button class="btn sm ghost" data-fkey="src-open" data-go="portal:${esc(st.p.id)}">${appIcon(st.p, 'xs')}<span>${esc(openLabel(st, false))}</span></button></div>`;
    if (['offline', 'signin', 'error', 'stale'].includes(ss.code)) h += noticeHtml(st, ss);
    const key = `${cur}:${sub}`;
    const shown = S.feed.shown[key] || FEED_STEP;
    if (!st.data) h += ss.code === 'never' ? skeleton() : '';
    else if (st.data.loading && !all.length) h += `<div class="empty-line">${esc(st.p.name)} is still drawing its list. Items appear on the next read.</div>`;
    else if (!all.length) h += `<div class="empty-line ok">${esc(emptyText(st.p.probe, sub))}</div>`;
    else {
      h += `<div class="rows" role="list">${all.slice(0, shown).map((it) => feedRow(it, st, false)).join('')}</div>`;
      if (all.length > shown) h += `<button class="more" data-fkey="more:${esc(key)}" data-more="${esc(key)}">Show ${Math.min(FEED_STEP, all.length - shown)} more · ${all.length - shown} not shown</button>`;
    }
  } else {
    const srcs = feedSources().filter((st) => cur === 'all' || GROUP[st.p.probe] === cur);
    h += srcs.map((st) => ({ st, ss: sourceState(st) })).filter((x) => x.ss.code !== 'ok').map((x) => noticeHtml(x.st, x.ss, true)).join('');
    const bySrc = {};
    for (const st of srcs) bySrc[st.p.id] = itemsFor(st);
    const items = C.buildAll(bySrc, srcs.map((st) => st.p.id));
    const shown = S.feed.shown[cur] || FEED_PREVIEW;
    if (!items.length) {
      const waiting = srcs.some((st) => !st.data && sourceState(st).code === 'never');
      h += waiting ? skeleton() : `<div class="empty-line ok">Nothing from your ${cur === 'messages' ? 'messages' : cur === 'work' ? 'work apps' : 'apps'} right now.</div>`;
    } else {
      h += `<div class="rows" role="list">${items.slice(0, shown).map((it) => feedRow(it, S.P[it.source], true)).join('')}</div>`;
      if (items.length > shown) h += `<button class="more" data-fkey="more:${esc(cur)}" data-more="${esc(cur)}">Show ${Math.min(FEED_STEP, items.length - shown)} more · ${items.length - shown} not shown</button>`;
    }
  }
  patch(body, h);
}

function subCount(st, k) {
  const d = st.data;
  if (!d) return null;
  if (st.p.probe === 'jira') return k === 'assigned' ? d.mine && d.mine.total : d.recent && d.recent.total;
  return null;
}

function emptyText(probe, sub) {
  return { jira: sub === 'assigned' ? 'No open Jira issues assigned to you.' : 'No Jira updates in the last 24 hours.', serviceops: 'No tickets assigned to you.', outlook: 'No unread mail in the Outlook list.', teams: 'No recent chats.' }[probe] || 'Nothing here.';
}

function noticeHtml(st, ss, compact) {
  const act = ss.action === 'signin' ? `<button class="btn sm" data-fkey="sn:${esc(st.p.id)}" data-go="portal:${esc(st.p.id)}">Sign in</button>` : ss.action === 'retry' ? `<button class="btn sm ghost" data-fkey="sn:${esc(st.p.id)}" data-retry="${esc(st.p.id)}">Retry</button>` : '';
  const ico = ss.code === 'offline' ? I.wifi : ss.code === 'signin' ? I.lock : ss.code === 'never' ? I.reload : I.alert;
  const kept = st.dataAt && ss.code !== 'stale' && ss.code !== 'never' ? ` Showing what was read ${rel(st.dataAt)}.` : '';
  return `<div class="snotice ${ss.code}${compact ? ' compact' : ''}"><span class="sn-ico">${ico}</span><span class="grow"><b>${esc(st.p.name)}</b> · ${esc(ss.text)}${esc(kept)}</span>${act}</div>`;
}

const skeleton = () => `<div class="skel" role="status" aria-label="Loading">${'<div><i></i><i></i></div>'.repeat(3)}</div>`;

function feedRow(it, st, showSrc) {
  const hide = S.privacy && it.sensitive;
  const title = hide ? hiddenTitle(it) : it.title;
  const meta = hide ? it.meta.filter((m) => m !== it.who) : it.meta;
  const reason = it.reasons.join(' · ');
  const when = it.time != null ? `<time datetime="${new Date(it.time).toISOString()}" title="${esc(fullTime(it.time))}">${esc(rel(it.time))}</time>` : it.timeText ? `<span title="As shown in ${esc(st.p.name)}">${esc(it.timeText)}</span>` : '';
  const linked = C.linkedTask(S.notes, itemSource(st, it));
  const inDay = linked && (linked.plannedFor === S.today || linked.due === S.today || (linked.due && linked.due < S.today));
  const exact = itemExact(st, it);
  const ol = openLabel(st, exact);
  return `<div class="row feed${it.unread ? ' unread' : ''}" role="listitem" data-fkey="f:${esc(it.key)}">
    ${showSrc ? `<span class="src-ic" title="${esc(st.p.name)}">${appIcon(st.p, 'sm')}</span>` : ''}
    <div class="row-main" tabindex="0" data-focus="main" aria-label="${esc(`${st.p.name}: ${title}. ${reason}.`)}">
      <div class="row-title" title="${esc(title)}">${it.unread ? '<i class="udot" aria-hidden="true"></i>' : ''}${esc(title)}</div>
      <div class="row-meta"><span class="reason">${esc(reason)}</span>${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</div>
    </div>
    <span class="when">${when}</span>
    <div class="row-acts">
      ${linked ? `<button class="btn sm ghost on" data-focus="add" data-viewtask="${linked.id}" aria-label="${inDay ? 'In My day' : 'View task'}: ${esc(title)}">${I.check}<span>${inDay ? 'In My day' : 'View task'}</span></button>`
        : `<button class="btn sm ghost add" data-focus="add" data-add="${esc(it.key)}" aria-label="Add to My day: ${esc(title)}" title="Add to My day">${I.plus}<span>My day</span></button>`}
      <button class="btn sm ghost" data-focus="open" data-openitem="${esc(it.key)}" aria-label="${esc(ol)}: ${esc(title)}" title="${esc(ol)}">${I.ext}<span>${esc(ol)}</span></button>
    </div></div>`;
}

/* --------------------------------------------------------------- agenda */
function calItems(day) {
  return C.agendaFor(S.notes, day).map((e) => ({ ...e, type: 'note' }));
}

function renderAgenda() {
  const el = $('#agenda');
  if (!el) return;
  // Keep what you're typing in the reminder form across refreshes.
  const keep = { text: $('#rem-text') ? $('#rem-text').value : '', time: $('#rem-time') ? $('#rem-time').value : '', focus: document.activeElement && el.contains(document.activeElement) ? document.activeElement.id : '' };
  const sel = S.cal.sel;
  const isToday = sel === S.today;
  const entries = calItems(sel);
  const next = isToday ? C.nextEntry(entries.filter((e) => e.type === 'note'), nowHM()) : null;
  const selShort = C.parseYmd(sel).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const rows = entries.map((e) => {
    if (e.type === 'note') {
      const n = e.n;
      const t = C.firstLine(n.text);
      const past = isToday && e.time && e.time < nowHM() && !e.done;
      return `<div class="arow${e === next ? ' next' : ''}${e.done ? ' done' : ''}${past ? ' past' : ''}" data-fkey="a:${n.id}">
        <span class="atime">${e.time ? esc(e.time) : 'Any time'}</span>
        ${n.kind === 'task' ? `<button class="check sm${e.done ? ' on' : ''}" role="checkbox" aria-checked="${e.done}" data-focus="check" data-done="${n.id}" aria-label="${e.done ? 'Reopen' : 'Complete'}: ${esc(t)}">${I.check}</button>` : `<span class="adot">${I.bell}</span>`}
        <button class="atext" data-focus="open" data-edit="${n.id}" title="${esc(t)}${e.kind === 'due' ? ' (deadline)' : ''}"><span class="at-t">${esc(t)}</span>${e === next ? '<span class="next-tag">Next</span>' : ''}${e.kind === 'due' ? '<span class="at-k">Deadline</span>' : ''}</button></div>`;
    }
    return '';
  }).join('');
  patch(el, `
    <div class="block-h"><h2 id="agenda-h">Agenda</h2><span class="sp"></span>
      <div class="cal-nav" role="group" aria-label="Choose day">
        <button class="icon-btn sm" data-fkey="ag:prev" data-shift="-1" aria-label="Previous day" title="Previous day">${I.back}</button>
        <button class="btn sm ghost${isToday ? ' on' : ''}" data-fkey="ag:today" data-shift="0" ${isToday ? 'aria-current="date"' : ''}>Today</button>
        <button class="icon-btn sm" data-fkey="ag:next" data-shift="1" aria-label="Next day" title="Next day">${I.fwd}</button>
      </div>
      <button class="icon-btn sm${S.cal.open ? ' on' : ''}" data-fkey="ag:cal" data-act="cal-toggle" aria-expanded="${S.cal.open}" aria-label="${S.cal.open ? 'Hide' : 'Show'} month calendar" title="Month calendar">${I.cal}</button>
    </div>
    <div class="sel-day ${isToday ? 'is-today' : 'is-other'}">${isToday ? `<b>Today</b><span>${esc(selShort)}</span>` : `<b>${esc(C.parseYmd(sel).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }))}</b><span class="other-tag">Not today</span>`}</div>
    ${S.cal.open ? calendarHtml() : ''}
    <div class="alist">${rows || `<div class="empty-line">${isToday ? 'No reminders today.' : 'Nothing on this day.'}</div>`}</div>
    <form class="rem-add" id="rem-add" autocomplete="off">
      <input type="text" id="rem-text" placeholder="Add reminder" aria-label="Reminder for ${esc(isToday ? 'today' : selShort)}" maxlength="300">
      <input type="time" id="rem-time" aria-label="Reminder time (optional)">
      <button class="btn sm" type="submit">${I.plus}<span>Add</span></button>
    </form>
    <div class="rem-hint">Goes on <b>${esc(isToday ? 'today, ' + selShort : selShort)}</b>. Shown here only, no pop-ups.</div>`);
  $('#rem-text').value = keep.text;
  $('#rem-time').value = keep.time;
  if (keep.focus === 'rem-text' || keep.focus === 'rem-time') { const f = $('#' + keep.focus); f.focus({ preventScroll: true }); }
}

function calendarHtml() {
  const [y, m] = S.cal.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startPad = (first.getDay() + 6) % 7;
  const start = new Date(y, m - 1, 1 - startPad);
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = C.ymd(d);
    const items = calItems(k);
    const open = items.filter((it) => !it.done);
    const overdue = k < S.today && open.some((it) => it.type === 'note' && it.n.kind === 'task');
    const kinds = [...new Set(open.map((it) => it.type))];
    const dots = kinds.map((kd) => `<i class="cd ${overdue && kd === 'note' ? 'over' : kd}"></i>`).join('');
    const cls = [d.getMonth() !== m - 1 ? 'out' : '', k === S.today ? 'today' : '', k === S.cal.sel ? 'sel' : ''].join(' ');
    const label = `${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${k === S.today ? ', today' : ''}${items.length ? `, ${plural(items.length, 'item')}` : ''}`;
    cells += `<button class="cal-d ${cls}" data-fkey="cd:${k}" data-day="${k}" aria-label="${esc(label)}" aria-pressed="${k === S.cal.sel}"><span>${d.getDate()}</span><b>${dots}</b></button>`;
    if (i === 34 && new Date(start.getFullYear(), start.getMonth(), start.getDate() + 35).getMonth() !== m - 1) break;
  }
  return `<div class="cal">
    <div class="cal-h"><button class="icon-btn sm" data-fkey="cm:prev" data-cal="-1" aria-label="Previous month">${I.back}</button><b>${esc(first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }))}</b><button class="icon-btn sm" data-fkey="cm:next" data-cal="1" aria-label="Next month">${I.fwd}</button></div>
    <div class="cal-w" aria-hidden="true">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => `<span>${w}</span>`).join('')}</div>
    <div class="cal-g">${cells}</div>
    <div class="cal-legend"><span><i class="cd note"></i>Yours</span><span><i class="cd over"></i>Overdue</span></div></div>`;
}

async function onReminderAdd(e) {
  e.preventDefault();
  const f = e.target;
  const text = $('#rem-text').value.trim();
  const time = $('#rem-time').value;
  if (!text) { $('#rem-text').focus(); return; }
  if (onReminderAdd.busy) return;
  onReminderAdd.busy = true;
  onReminderAdd.req = onReminderAdd.req || uid();
  const day = S.cal.sel;
  try {
    const n = await api('/api/notes', { method: 'POST', body: { text, kind: 'task', remindAt: day + (time ? 'T' + time : ''), reqId: onReminderAdd.req } });
    onReminderAdd.req = null;
    $('#rem-text').value = '';
    $('#rem-time').value = '';
    await loadNotes();
    renderAfterNotes();
    toast(`Reminder added for ${day === S.today ? 'today' : shortDate(day)}${time ? ' at ' + time : ''}`, [{ label: 'Undo', fn: () => undoCreate(n.id) }]);
    $('#rem-text').focus();
  } catch (err) { toast(`Not saved: ${err.message}. Press Add to retry.`); }
  onReminderAdd.busy = false;
  void f;
}

/* --------------------------------------------------------- recent notes */
function renderRecent() {
  const el = $('#recent');
  if (!el) return;
  const notes = S.notes.filter((n) => n.kind === 'note');
  const pinned = notes.filter((n) => n.pinned).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const rest = notes.filter((n) => !n.pinned).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const pick = pinned.concat(rest).slice(0, 3);
  patch(el, `<div class="block-h"><h2 id="recent-h">Notes</h2><span class="sp"></span><button class="link-btn" data-fkey="rn:all" data-go="notes">All notes</button></div>
    ${pick.length ? `<div class="nrows">${pick.map((n) => `<button class="nrow" data-fkey="n:${n.id}" data-opennote="${n.id}">
        <span class="nt">${n.pinned ? `<span class="pinned" aria-label="Pinned">${I.pin}</span>` : ''}${esc(C.firstLine(n.text))}</span>
        <span class="nm">${esc(rel(Date.parse(n.updatedAt)))}${n.tags.length ? ' · ' + n.tags.slice(0, 2).map((t) => '#' + esc(t)).join(' ') : ''}</span></button>`).join('')}</div>`
      : '<div class="empty-line">No notes yet.</div>'}
    <button class="btn sm ghost wide" data-fkey="rn:new" data-act="new-note">${I.plus}<span>New note</span></button>`);
}

/* ----------------------------------------------------- Today click router */
function onTodayClick(e) {
  const t = e.target;
  const done = t.closest('[data-done]');
  if (done) { const id = done.dataset.done; const n = S.notes.find((x) => x.id === id); return completeTask(id, !(n && n.done)); }
  const add = t.closest('[data-add]');
  if (add) { const it = findItem(add.dataset.add); if (it) addToMyDay(it); return; }
  const vt = t.closest('[data-viewtask]');
  if (vt) return viewTask(vt.dataset.viewtask);
  const oi = t.closest('[data-openitem]');
  if (oi) { const it = findItem(oi.dataset.openitem); if (it) openItem(it); return; }
  const os = t.closest('[data-opensrc]');
  if (os) { const n = S.notes.find((x) => x.id === os.dataset.opensrc); if (n) openSource(n); return; }
  const ed = t.closest('[data-edit]');
  if (ed) { const n = S.notes.find((x) => x.id === ed.dataset.edit); if (n) openCapture({ note: n }); return; }
  const on = t.closest('[data-opennote]');
  if (on) return openNote(on.dataset.opennote);
  const fl = t.closest('[data-filter]');
  if (fl) { S.feed.filter = fl.dataset.filter; LS.set('feedFilter', S.feed.filter); return renderFeed(); }
  const sub = t.closest('[data-sub]');
  if (sub) { const [pid, k] = sub.dataset.sub.split(':'); S.feed.sub[pid] = k; LS.set('feedSub', S.feed.sub); return renderFeed(); }
  const more = t.closest('[data-more]');
  if (more) { const k = more.dataset.more; S.feed.shown[k] = (S.feed.shown[k] || (k.startsWith('src:') ? FEED_STEP : FEED_PREVIEW)) + FEED_STEP; return renderFeed(); }
  const rt = t.closest('[data-retry]');
  if (rt) return retry(rt.dataset.retry);
  const sh = t.closest('[data-shift]');
  if (sh) {
    const step = Number(sh.dataset.shift);
    S.cal.sel = step ? C.addDays(S.cal.sel, step) : S.today;
    S.cal.month = S.cal.sel.slice(0, 7);
    return renderAgenda();
  }
  const day = t.closest('[data-day]');
  if (day) { S.cal.sel = day.dataset.day; S.cal.month = day.dataset.day.slice(0, 7); return renderAgenda(); }
  const cal = t.closest('[data-cal]');
  if (cal) { const [y, m] = S.cal.month.split('-').map(Number); S.cal.month = C.ymd(new Date(y, m - 1 + Number(cal.dataset.cal), 1)).slice(0, 7); return renderAgenda(); }
  const go = t.closest('[data-go]');
  if (go) return show(go.dataset.go);
  const a = t.closest('[data-act]');
  if (!a) return;
  if (a.dataset.act === 'cal-toggle') { S.cal.open = !S.cal.open; LS.set('calOpen', S.cal.open); renderAgenda(); }
  if (a.dataset.act === 'new-note') openCapture({ kind: 'note', origin: 'note' });
}

/* -------------------------------------------------------------- Capture */
function modal(html, { onEscape, label, cls } = {}) {
  const root = $('#modal-root');
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `<div class="modal ${cls || ''}" role="dialog" aria-modal="true" aria-label="${esc(label || 'Dialog')}">${html}</div>`;
  root.appendChild(bd);
  const close = () => { bd.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    if (root.lastElementChild !== bd) return;
    if (e.key === 'Escape' && !e.isComposing) {
      if (e.target.closest && e.target.closest('.tagbox') && $('.suggest.show', bd)) return;
      e.preventDefault(); e.stopPropagation(); (onEscape || close)();
    }
    if (e.key === 'Tab') {                         // keep Tab inside the dialog
      const f = $$('button, input, textarea, select, [tabindex]:not([tabindex="-1"])', bd).filter((x) => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', onKey, true);
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) (onEscape || close)(); });
  return { el: bd, close };
}

// Where focus was, so it can go back there after Capture (including a portal).
function captureFocus() {
  const pid = S.view.startsWith('portal:') ? S.view.slice(7) : null;
  return { el: document.activeElement, pid, view: S.view };
}
function restoreFocus(f = S.returnFocus) {
  if (!f) return;
  if (f.pid && S.view === f.view && S.P[f.pid]) {
    const st = S.P[f.pid];
    if (st.wv) setTimeout(() => st.wv.focus(), 20);
    else if (SIM) SIM.focus(f.pid);
    return;
  }
  if (f.el && document.contains(f.el) && f.el !== document.body) f.el.focus();
}

// What you're looking at in a portal: a verified item (chat, mail, issue,
// ticket) when the page tells us, otherwise a safe link to the page.
async function portalContext() {
  const pid = S.view.startsWith('portal:') ? S.view.slice(7) : null;
  const st = pid && S.P[pid];
  if (!st) return null;
  const p = st.p;
  let ctx = null;
  try {
    if (SIM) ctx = SIM.context(pid);
    else if (D && st.wv && st.wcId && window.PROBE_CONTEXT[p.probe]) ctx = await execIn(st, window.PROBE_CONTEXT[p.probe]);
  } catch { ctx = null; }
  const safe = C.safeUrl(st.url, p.url);
  if (ctx && ctx.id) {
    const url = p.probe === 'jira' ? `${origin(p.url)}/browse/${encodeURIComponent(ctx.id)}` : p.probe === 'serviceops' ? origin(p.url) + ctx.id : safe.url;
    return { portal: pid, itemId: ctx.id, account: st.account || '', title: p.probe === 'outlook' ? C.maskCodes(ctx.title) : ctx.title, url, label: { teams: 'Teams chat', outlook: 'Email', jira: `Jira ${ctx.id}`, serviceops: 'ServiceOps ticket' }[p.probe] || p.name };
  }
  return { portal: pid, title: safe.exact ? (st.title || p.name) : `${p.name} home`, url: safe.url, label: p.name };
}

/* One composer for notes and tasks.
   opts: { origin: 'general'|'shortcut'|'task'|'note'|'selection'|'reminder',
           kind, text, source, plannedFor, due, remindAt, note (edit) } */
async function openCapture(opts = {}) {
  if ($('#modal-root .composer')) { $('#cap-text').focus(); return; }
  if ($('#modal-root .backdrop')) return;
  const editing = opts.note || null;
  const focusBack = captureFocus();
  const ctxSource = !editing && opts.source === undefined && opts.origin !== 'task' && opts.origin !== 'note' ? await portalContext() : null;
  const draft = LS.get('draft2', null);
  const hasPreset = !!(opts.text || opts.source || opts.plannedFor || opts.due || opts.remindAt);
  const useDraft = !editing && !hasPreset && draft && draft.text;
  let kind = editing ? editing.kind : opts.kind || (useDraft ? draft.kind : null) || (opts.origin === 'shortcut' || opts.origin === 'selection' ? 'note' : LS.get('captureKind', 'note'));
  const base = editing ? {
    text: editing.text, tags: editing.tags, source: editing.source, pinned: editing.pinned, due: editing.due || '', dueTime: editing.dueTime || '',
    planned: !!editing.plannedFor, plannedOther: editing.plannedFor && editing.plannedFor !== S.today ? editing.plannedFor : null,
    remDate: C.remindDate(editing.remindAt) || '', remTime: C.remindTime(editing.remindAt) || '',
  } : useDraft ? { ...draft } : {
    text: opts.text || '', tags: [], source: opts.source !== undefined ? opts.source : ctxSource, pinned: false, due: opts.due || '', dueTime: '',
    planned: opts.plannedFor === S.today || (!opts.remindAt && !opts.due),
    remDate: opts.remindAt ? C.remindDate(opts.remindAt) : '', remTime: opts.remindAt ? C.remindTime(opts.remindAt) || '' : '',
  };
  let source = base.source || null;
  let reqId = useDraft && draft.reqId ? draft.reqId : uid();
  let saving = false;
  let failed = false;
  const otherDraft = !editing && !useDraft && draft && draft.text && draft.text !== base.text ? draft : null;

  const m = modal(`<div class="composer">
    <div class="cap-h">
      <h2 id="cap-title">${editing ? (editing.kind === 'task' ? 'Edit task' : 'Edit note') : 'Capture'}</h2>
      <div class="kind" role="radiogroup" aria-label="Save as">
        <button type="button" role="radio" data-k="note">${I.notes}<span>Note</span></button>
        <button type="button" role="radio" data-k="task">${I.tasks}<span>Task</span></button>
      </div>
      <span class="sp"></span>
      <button class="icon-btn" data-x aria-label="Close${editing ? '' : ' and keep draft'} (Esc)" title="Close (Esc)${editing ? '' : '. An unfinished draft is kept.'}">${I.x}</button>
    </div>
    ${otherDraft ? `<div class="draft-note">${I.hist}<span>Unsaved draft: “${esc(C.firstLine(otherDraft.text).slice(0, 60))}”</span><button class="link-btn" data-restore>Restore it</button></div>` : ''}
    <label class="sr" for="cap-text" id="cap-label">Text</label>
    <textarea id="cap-text" rows="4"></textarea>
    <div class="cap-src" id="cap-src"></div>
    <div class="cap-opts">
      <div class="tagbox" id="cap-tags"></div>
      <div class="opt-row task-only">
        <label class="tgl"><input type="checkbox" id="cap-plan"> <span>${I.sun}My day <span class="faint" id="cap-plan-lbl"></span></span></label>
        <label class="fld"><span>Deadline</span><input type="date" id="cap-due" aria-label="Deadline date"><input type="time" id="cap-due-t" aria-label="Deadline time (optional)"></label>
      </div>
      <div class="opt-row">
        <label class="fld"><span>${I.bell}Reminder</span><input type="date" id="cap-rem" aria-label="Reminder date"><input type="time" id="cap-rem-t" aria-label="Reminder time (optional)"></label>
        <label class="tgl"><input type="checkbox" id="cap-pin"> <span>${I.pin}Pin</span></label>
      </div>
    </div>
    <div class="cap-err" id="cap-err" role="alert" hidden></div>
    <div class="cap-f">
      <span class="hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> save · <kbd>Esc</kbd> close${editing ? '' : ', draft kept'}</span>
      <span class="sp"></span>
      ${editing ? '<button class="btn ghost" data-x>Cancel</button>' : '<button class="btn ghost" data-discard>Discard</button>'}
      <button class="btn primary" data-save id="cap-save">Save</button>
    </div></div>`, { label: editing ? 'Edit' : 'Capture', cls: 'cap-modal', onEscape: () => close(true) });
  const el = m.el;
  const ta = $('#cap-text', el);
  const due = $('#cap-due', el);
  const dueT = $('#cap-due-t', el);
  const plan = $('#cap-plan', el);
  const rem = $('#cap-rem', el);
  const remT = $('#cap-rem-t', el);
  const pin = $('#cap-pin', el);
  const fill = (b) => {
    ta.value = b.text || '';
    due.value = b.due || '';
    dueT.value = b.dueTime || '';
    plan.checked = !!b.planned;
    $('#cap-plan-lbl', el).textContent = b.plannedOther ? `(planned for ${shortDate(b.plannedOther)})` : '(plan for today)';
    rem.value = b.remDate || '';
    remT.value = b.remTime || '';
    pin.checked = !!b.pinned;
  };
  fill(base);
  const tb = tagBox($('#cap-tags', el), base.tags || []);

  const drawKind = () => {
    $$('[data-k]', el).forEach((b) => { const on = b.dataset.k === kind; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    $$('.task-only', el).forEach((x) => { x.hidden = kind !== 'task'; });
    $('#cap-label', el).textContent = kind === 'task' ? 'Task' : 'Note';
    ta.setAttribute('aria-label', kind === 'task' ? 'Task title' : 'Note text');
    ta.placeholder = kind === 'task' ? 'What do you need to do?' : 'Write anything you want to keep. #tags work in the text.';
    $('#cap-save', el).textContent = saving ? 'Saving…' : failed ? 'Retry' : kind === 'task' ? 'Save task' : 'Save note';
    $('#cap-save', el).disabled = saving;
  };
  const drawSrc = () => {
    const box = $('#cap-src', el);
    if (!source) { box.innerHTML = ''; return; }
    const st = S.P[source.portal];
    const name = st ? st.p.name : source.portal === 'onetask' ? 'note' : 'link';
    box.innerHTML = `<span class="src-chip" title="${esc(source.url || '')}">${st ? appIcon(st.p, 'xs') : I.link}<span>From ${esc(name)}${source.title ? ': ' + esc(source.title) : ''}</span>
      <button type="button" class="chip-x" data-unlink aria-label="Remove source link">${I.x}</button></span>
      ${source.itemId || source.portal === 'onetask' ? '' : `<span class="faint small">Links to ${source.title && source.title.endsWith(' home') ? 'the app\'s home page' : 'this page'}, not a specific item.</span>`}`;
  };
  const values = () => ({ text: ta.value, kind, tags: tb.peek(), source, pinned: pin.checked, due: due.value, dueTime: dueT.value, planned: plan.checked, plannedOther: base.plannedOther || null, remDate: rem.value, remTime: remT.value, reqId });
  const saveDraft = () => { if (!editing) LS.set('draft2', ta.value.trim() ? values() : null); };
  const close = (keep) => {
    if (!editing) {
      if (keep && ta.value.trim()) { saveDraft(); toast('Draft kept. Open Capture to continue.'); }
      else if (!keep) LS.set('draft2', null);
    }
    m.close();
    restoreFocus(focusBack);
  };

  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]');
    if (k) { kind = k.dataset.k; if (!editing) LS.set('captureKind', kind); drawKind(); saveDraft(); ta.focus(); }
    if (e.target.closest('[data-unlink]')) { source = null; drawSrc(); saveDraft(); ta.focus(); }
    if (e.target.closest('[data-x]')) close(true);
    if (e.target.closest('[data-discard]')) {
      if (ta.value.trim() && !confirm('Discard this draft? It will not be saved.')) return;
      close(false);
    }
    if (e.target.closest('[data-restore]')) {
      const d = otherDraft;
      kind = d.kind || kind; source = d.source || null; reqId = d.reqId || reqId;
      fill(d);
      tb.set(d.tags || []);
      $('.draft-note', el).remove();
      drawKind(); drawSrc(); ta.focus();
    }
    if (e.target.closest('[data-save]')) save();
  });
  $('.kind', el).addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    kind = kind === 'note' ? 'task' : 'note';
    if (!editing) LS.set('captureKind', kind);
    drawKind();
    $(`[data-k="${kind}"]`, el).focus();
  });
  [ta, due, dueT, plan, rem, remT, pin].forEach((x) => x.addEventListener('input', saveDraft));
  plan.addEventListener('change', () => { plan.dataset.touched = '1'; saveDraft(); });
  $('#cap-tags', el).addEventListener('change', saveDraft);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); save(); } });
  drawKind();
  drawSrc();
  setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 10);

  async function save() {
    if (saving) return;                       // one save at a time: no duplicates
    const text = ta.value.trim();
    const err = $('#cap-err', el);
    const fail = (msg, at) => { err.hidden = false; err.textContent = msg; at.focus(); };
    if (!text) return fail(kind === 'task' ? 'A task needs a title.' : 'Write something first.', ta);
    if (remT.value && !rem.value) return fail('Pick a date for the reminder time.', rem);
    if (kind === 'task' && dueT.value && !due.value) return fail('Pick a deadline date for that time.', due);
    err.hidden = true;
    saving = true;
    drawKind();
    const body = {
      text, kind, tags: tb.get(), pinned: pin.checked,
      due: kind === 'task' ? due.value || null : null,
      dueTime: kind === 'task' && due.value ? dueT.value || null : null,
      plannedFor: kind === 'task' && plan.checked ? (base.plannedOther && !plan.dataset.touched ? base.plannedOther : S.today) : null,
      remindAt: rem.value ? rem.value + (remT.value ? 'T' + remT.value : '') : null,
      source,
    };
    try {
      const n = editing ? await api('/api/notes/' + editing.id, { method: 'PATCH', body }) : await api('/api/notes', { method: 'POST', body: { ...body, reqId } });
      LS.set('draft2', null);
      m.close();
      restoreFocus(focusBack);
      await loadNotes();
      renderAfterNotes();
      const word = n.kind === 'task' ? 'Task' : 'Note';
      const where = n.kind === 'task' && n.plannedFor === S.today ? ' to My day' : '';
      toast(editing ? `${word} saved. The previous version is in its history.` : `${word} saved${where}`, [{ label: 'View', fn: () => (n.kind === 'task' ? viewTask(n.id) : openNote(n.id)) }]);
    } catch (e2) {
      saving = false;
      failed = true;
      drawKind();
      saveDraft();
      fail(`Couldn't save: ${e2.message}. Your text is kept. Retry when ready.`, $('#cap-save', el));
    }
  }
}

function tagBox(el, initial) {
  let tags = [...initial];
  let sel = -1;
  el.innerHTML = '<span class="tb-ico" aria-hidden="true">#</span><input type="text" placeholder="Add tags (Enter or comma after each)" aria-label="Tags"><div class="suggest" role="listbox"></div>';
  const input = $('input', el);
  const sug = $('.suggest', el);
  const draw = () => {
    $$('.chip', el).forEach((c) => c.remove());
    tags.forEach((t, i) => {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'chip on';
      c.setAttribute('aria-label', `Remove tag ${t}`);
      c.innerHTML = `#${esc(t)} <span class="x" aria-hidden="true">✕</span>`;
      c.addEventListener('click', () => { tags.splice(i, 1); draw(); el.dispatchEvent(new Event('change')); });
      el.insertBefore(c, input);
    });
  };
  const options = () => {
    const q = input.value.trim().replace(/^#/, '').toLowerCase();
    return S.tags.map((t) => t.tag).filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase()) && (!q || t.toLowerCase().includes(q))).slice(0, 8);
  };
  const drawSug = () => {
    const o = options();
    sug.innerHTML = o.map((t, i) => `<div class="${i === sel ? 'sel' : ''}" role="option" data-t="${esc(t)}">#${esc(t)}</div>`).join('');
    sug.classList.toggle('show', o.length > 0 && document.activeElement === input);
  };
  const add = (t) => {
    t = String(t).replace(/^#+/, '').trim();
    if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
    input.value = '';
    sel = -1;
    draw();
    drawSug();
    el.dispatchEvent(new Event('change'));
  };
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const o = options();
    if (e.key === 'ArrowDown' && o.length) { e.preventDefault(); sel = (sel + 1) % o.length; drawSug(); }
    else if (e.key === 'ArrowUp' && o.length) { e.preventDefault(); sel = (sel - 1 + o.length) % o.length; drawSug(); }
    else if (e.key === 'Escape' && sug.classList.contains('show')) { e.preventDefault(); e.stopPropagation(); sug.classList.remove('show'); }
    else if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === ',') {
      if (!input.value.trim() && sel < 0) return;
      e.preventDefault();
      if (sel >= 0 && o[sel]) add(o[sel]); else input.value.split(',').forEach(add);
    } else if (e.key === 'Tab' && sel >= 0 && o[sel]) { e.preventDefault(); add(o[sel]); }
    else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); draw(); el.dispatchEvent(new Event('change')); }
  });
  input.addEventListener('input', () => {
    if (input.value.includes(',')) {
      const parts = input.value.split(',');
      const rest = parts.pop();
      parts.forEach(add);
      input.value = rest.trimStart();
    }
    sel = -1;
    drawSug();
  });
  input.addEventListener('focus', drawSug);
  input.addEventListener('blur', () => setTimeout(() => sug.classList.remove('show'), 150));
  sug.addEventListener('mousedown', (e) => { const d = e.target.closest('[data-t]'); if (d) { e.preventDefault(); add(d.dataset.t); } });
  draw();
  return {
    get: () => { if (input.value.trim()) input.value.split(',').forEach(add); return [...tags]; },
    peek: () => [...tags],
    set: (t) => { tags = [...t]; draw(); },
  };
}

/* ---------------------------------------------------------------- Tasks */
function renderTasks() {
  const v = $('#view-tasks');
  if (!$('.tasks-page', v)) {
    v.innerHTML = `<div class="page tasks-page">
      <div class="page-h"><h1>Tasks</h1>
        <div class="seg" role="tablist" aria-label="Task lists" id="task-tabs"></div>
        <span class="sp"></span>
        <div class="field-search">${I.search}<input type="search" id="task-q" placeholder="Search tasks" aria-label="Search tasks"></div>
      </div>
      <form class="quick-add" id="task-add" autocomplete="off">
        <span class="qa-ico">${I.plus}</span>
        <input type="text" id="task-input" placeholder="Add a task" aria-label="Add a task" maxlength="500">
        <label class="tgl small"><input type="checkbox" id="task-today"> <span>${I.sun}My day</span></label>
        <kbd aria-hidden="true">Enter</kbd>
      </form>
      <div id="task-list"></div></div>`;
    const q = $('#task-q', v);
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.tasks.q = q.value; renderTaskList(); }, 120); });
    $('#task-add', v).addEventListener('submit', onTaskAdd);
    v.addEventListener('click', onTasksClick);
  }
  $('#task-q', v).value = S.tasks.q;
  renderTaskList();
}

function renderTaskList() {
  const el = $('#task-list');
  if (!el) return;
  const tasks = S.notes.filter((n) => n.kind === 'task');
  const open = tasks.filter((n) => !n.done);
  const done = tasks.filter((n) => n.done);
  patch($('#task-tabs'), [['open', 'Open', open.length], ['done', 'Completed', done.length]].map(([k, l, n]) => `<button role="tab" data-fkey="tv:${k}" aria-selected="${S.tasks.view === k}" class="${S.tasks.view === k ? 'on' : ''}" data-tview="${k}">${l}<span>${n}</span></button>`).join(''));
  const q = S.tasks.q.trim().toLowerCase();
  const match = (n) => !q || `${n.text} ${n.tags.join(' ')} ${n.source && !S.privacy ? n.source.title : ''}`.toLowerCase().includes(q);
  let h = '';
  if (S.tasks.view === 'open') {
    const g = C.groupOpenTasks(S.notes.filter(match), S.today);
    const groups = [
      ['earlier', 'From earlier days', 'Planned for an earlier day, not done yet'],
      ['overdue', 'Overdue'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Later this week'], ['later', 'Later'], ['none', 'No date'],
    ];
    for (const [k, l, sub] of groups) {
      if (!g[k].length) continue;
      h += `<section class="tgroup ${k}" aria-label="${esc(l)}"><div class="tg-h"><h2>${esc(l)}</h2><span class="count">${g[k].length}</span>${sub ? `<span class="faint small">${esc(sub)}</span>` : ''}<span class="sp"></span>
        ${k === 'earlier' ? `<button class="btn sm" data-fkey="planall" data-planall>${I.sun}<span>Move all to today</span></button>` : ''}</div>
        ${g[k].map((n) => taskRow(n, { showPlan: true })).join('')}</section>`;
    }
    if (!h) h = q ? emptyState('No matches', `No open tasks match “${S.tasks.q}”.`, 'Clear search', 'clear-q') : emptyState('No open tasks', 'Add the next thing you need to do.', 'Add task', 'focus-add');
  } else {
    const list = done.filter(match).sort((a, b) => ((a.doneAt || '') < (b.doneAt || '') ? 1 : -1));
    let cur = null;
    for (const n of list) {
      const d = n.doneAt ? dayName(C.ymd(new Date(n.doneAt))) : 'Earlier';
      if (d !== cur) { if (cur !== null) h += '</section>'; cur = d; h += `<section class="tgroup" aria-label="Completed ${esc(d)}"><div class="tg-h"><h2>${esc(d)}</h2></div>`; }
      h += taskRow(n);
    }
    if (cur !== null) h += '</section>';
    if (!h) h = q ? emptyState('No matches', `No completed tasks match “${S.tasks.q}”.`, 'Clear search', 'clear-q') : emptyState('No completed tasks yet', 'Tasks you check off show up here.', null, null);
  }
  patch(el, h);
  if (S.tasks.flash) {
    const row = $(`[data-task="${CSS.escape(S.tasks.flash)}"]`, el);
    if (row) { row.scrollIntoView({ block: 'center' }); row.querySelector('.check').focus({ preventScroll: true }); }
    const id = S.tasks.flash;
    setTimeout(() => { if (S.tasks.flash === id) S.tasks.flash = null; $$('.row.flash').forEach((r) => r.classList.remove('flash')); }, 2400);
  }
}

function dayName(k) {
  const diff = C.dayDiff(k, S.today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return C.parseYmd(k).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}

function emptyState(title, text, btn, act) {
  return `<div class="empty-state"><h3>${esc(title)}</h3><p>${esc(text)}</p>${btn ? `<button class="btn primary" data-fkey="es" data-act="${act}">${esc(btn)}</button>` : ''}</div>`;
}

async function onTaskAdd(e) {
  e.preventDefault();
  const inp = $('#task-input');
  const text = inp.value.trim();
  if (!text || inp.dataset.busy) return;
  inp.dataset.busy = '1';
  const reqId = inp.dataset.req || (inp.dataset.req = uid());
  const today = $('#task-today').checked;
  try {
    const n = await api('/api/notes', { method: 'POST', body: { text, kind: 'task', plannedFor: today ? S.today : null, reqId } });
    inp.value = '';
    delete inp.dataset.req;
    await loadNotes();
    renderAfterNotes();
    toast(today ? 'Task added to My day' : 'Task added', [{ label: 'Undo', fn: () => undoCreate(n.id) }]);
  } catch (err) { toast(`Not saved: ${err.message}. Press Enter to retry.`); }
  delete inp.dataset.busy;
  inp.focus();
}

async function onTasksClick(e) {
  const t = e.target;
  const tv = t.closest('[data-tview]');
  if (tv) { S.tasks.view = tv.dataset.tview; return renderTaskList(); }
  const done = t.closest('[data-done]');
  if (done) { const n = S.notes.find((x) => x.id === done.dataset.done); return completeTask(done.dataset.done, !(n && n.done)); }
  const pl = t.closest('[data-plan]');
  if (pl) { const id = pl.dataset.plan; const prev = (S.notes.find((x) => x.id === id) || {}).plannedFor || null; await patchNote(id, { plannedFor: S.today }); return toast('Planned for today', [{ label: 'Undo', fn: () => patchNote(id, { plannedFor: prev }) }]); }
  const up = t.closest('[data-unplan]');
  if (up) { const id = up.dataset.unplan; await patchNote(id, { plannedFor: null }); return toast('Removed from My day', [{ label: 'Undo', fn: () => patchNote(id, { plannedFor: S.today }) }]); }
  if (t.closest('[data-planall]')) {
    const list = C.carriedOver(S.notes, S.today).map((n) => [n.id, n.plannedFor]);
    for (const [id] of list) await api('/api/notes/' + id, { method: 'PATCH', body: { plannedFor: S.today } });
    await loadNotes();
    renderAfterNotes();
    return toast(`${plural(list.length, 'task')} moved to today`, [{ label: 'Undo', fn: async () => { for (const [id, d] of list) await api('/api/notes/' + id, { method: 'PATCH', body: { plannedFor: d } }); await loadNotes(); renderAfterNotes(); } }]);
  }
  const os = t.closest('[data-opensrc]');
  if (os) { const n = S.notes.find((x) => x.id === os.dataset.opensrc); if (n) openSource(n); return; }
  const ed = t.closest('[data-edit]');
  if (ed) { const n = S.notes.find((x) => x.id === ed.dataset.edit); if (n) openCapture({ note: n }); return; }
  const a = t.closest('[data-act]');
  if (!a) return;
  if (a.dataset.act === 'clear-q') { S.tasks.q = ''; $('#task-q').value = ''; renderTaskList(); $('#task-q').focus(); }
  if (a.dataset.act === 'focus-add') $('#task-input').focus();
}

/* ---------------------------------------------------------------- Notes */
const NOTE_FILTERS = [['notes', 'All notes'], ['pinned', 'Pinned'], ['all', 'Notes & tasks'], ['trash', 'Trash']];

function openNote(id) {
  const u = S.notesUi;
  if (S.view === 'notes' && u.dirty && u.sel !== id && !confirm('Discard unsaved changes to this note?')) return;
  u.dirty = false;
  u.sel = id;
  u.q = '';
  u.tags = [];
  const n = S.notes.find((x) => x.id === id);
  if (n && (u.filter === 'trash' || (n.kind === 'task' && u.filter === 'notes') || (u.filter === 'pinned' && !n.pinned))) u.filter = n.kind === 'task' ? 'all' : 'notes';
  show('notes');
  setTimeout(() => { const ta = $('#ned-text'); if (ta) ta.focus(); }, 40);
}

async function renderNotesView() {
  const v = $('#view-notes');
  if (!$('.notes-page', v)) {
    v.innerHTML = `<div class="page notes-page">
      <div class="page-h"><h1>Notes</h1><span class="sp"></span>
        <button class="btn ghost sm" data-ngo="data">${I.dl}<span>Export &amp; backup</span></button>
        <button class="btn primary sm" data-nact="new">${I.plus}<span>New note</span></button></div>
      <div class="notes-grid">
        <div class="nlist-col">
          <div class="field-search">${I.search}<input type="search" id="note-q" placeholder="Search notes and tags" aria-label="Search notes"></div>
          <div class="seg wide" role="tablist" aria-label="Note filters" id="note-filters"></div>
          <div class="tagline" id="note-tags"></div>
          <div class="nlist" id="note-list" role="listbox" aria-label="Notes"></div>
        </div>
        <div class="ned-col" id="note-editor"></div>
      </div></div>`;
    const q = $('#note-q', v);
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.notesUi.q = q.value; drawNotesList(); }, 120); });
    v.addEventListener('click', onNotesClick);
    v.addEventListener('keydown', (e) => {
      const it = e.target.closest('.nitem');
      if (!it) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); it.click(); return; }
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const all = $$('.nitem', v);
      const i = all.indexOf(it) + (e.key === 'ArrowDown' ? 1 : -1);
      if (all[i]) all[i].focus();
    });
  }
  $('#note-q', v).value = S.notesUi.q;
  if (S.notesUi.filter === 'trash') S.notesUi.trash = await api('/api/notes?status=trash').catch(() => []);
  drawNotesList();
}

function noteMatches(n) {
  const u = S.notesUi;
  const q = u.q.trim().toLowerCase();
  if (u.filter === 'notes' && n.kind !== 'note') return false;
  if (u.filter === 'pinned' && !n.pinned) return false;
  const lower = n.tags.map((t) => t.toLowerCase());
  if (u.tags.some((t) => !lower.includes(t.toLowerCase()))) return false;
  if (q && !`${n.text}\n${n.tags.join(' ')}\n${n.source && !S.privacy ? n.source.title : ''}`.toLowerCase().includes(q)) return false;
  return true;
}

function drawNotesList() {
  const list = $('#note-list');
  if (!list) return;
  const u = S.notesUi;
  patch($('#note-filters'), NOTE_FILTERS.map(([k, l]) => `<button role="tab" data-fkey="nf:${k}" aria-selected="${u.filter === k}" class="${u.filter === k ? 'on' : ''}" data-nf="${k}">${l}</button>`).join(''));
  patch($('#note-tags'), S.tags.slice(0, 30).map((t) => { const on = u.tags.some((x) => x.toLowerCase() === t.tag.toLowerCase()); return `<button class="chip${on ? ' on' : ''}" data-fkey="nt:${esc(t.tag)}" data-ntag="${esc(t.tag)}" aria-pressed="${on}">#${esc(t.tag)} <span class="faint">${t.count}</span></button>`; }).join('')
    + (u.tags.length ? '<button class="link-btn" data-fkey="nt-clear" data-nact="clear-tags">Clear tags</button>' : ''));
  const src = u.filter === 'trash' ? u.trash : S.notes;
  const items = src.filter(noteMatches).sort((a, b) => (a.pinned !== b.pinned && u.filter !== 'trash' ? (a.pinned ? -1 : 1) : a.updatedAt < b.updatedAt ? 1 : -1));
  if (!items.length) {
    patch(list, u.q || u.tags.length ? emptyState('No matches', 'Nothing matches this search or these tags.', 'Clear search', 'clear-note-q')
      : u.filter === 'trash' ? emptyState('Trash is empty', 'Deleted notes wait here until you remove them for good.', null, null)
        : u.filter === 'pinned' ? emptyState('No pinned notes', 'Pin a note to keep it at the top and on Today.', null, null)
          : emptyState('Capture your first note', 'Meeting points, ideas, things to remember. Every edit keeps its history.', 'New note', 'new-note'));
  } else {
    patch(list, items.map((n) => {
      const t = C.firstLine(n.text) || '(empty)';
      const nl = n.text.indexOf('\n');
      const rest = nl >= 0 ? n.text.slice(nl + 1).trim() : '';
      return `<div class="nitem${u.sel === n.id ? ' sel' : ''}${n.done ? ' done' : ''}" role="option" tabindex="0" aria-selected="${u.sel === n.id}" data-fkey="ni:${n.id}" data-nsel="${n.id}">
        <div class="ni-t">${n.pinned ? `<span class="pinned" aria-label="Pinned">${I.pin}</span>` : ''}${n.kind === 'task' ? `<span class="ni-k">${n.done ? 'Done' : 'Task'}</span>` : ''}<span>${esc(t)}</span></div>
        ${rest ? `<div class="ni-s">${esc(rest.slice(0, 140))}</div>` : ''}
        <div class="ni-m">${esc(rel(Date.parse(n.updatedAt)))}${n.tags.slice(0, 3).map((x) => ` <span class="hash">#${esc(x)}</span>`).join('')}</div></div>`;
    }).join(''));
  }
  if (u.sel && !src.some((n) => n.id === u.sel)) u.sel = null;
  if (!u.sel && items.length && window.innerWidth > 900) u.sel = items[0].id;
  $('.notes-grid').classList.toggle('has-sel', !!u.sel);
  if (!u.dirty) drawNoteEditor();
}

function drawNoteEditor() {
  const box = $('#note-editor');
  const u = S.notesUi;
  const n = (u.filter === 'trash' ? u.trash : S.notes).find((x) => x.id === u.sel);
  box._get = null;
  if (!n) { box.innerHTML = `<div class="ned-empty">${I.notes}<p>Select a note to read or edit it.</p></div>`; return; }
  if (box.dataset.shown === n.id + n.updatedAt && $('#ned-text', box)) return;    // unchanged: keep cursor
  box.dataset.shown = n.id + n.updatedAt;
  const trash = n.archived;
  const edits = n.history.length - 1;
  const src = n.source && sourceInfo(n.source);
  box.innerHTML = `<div class="ned" data-id="${n.id}">
    <div class="ned-h">
      <button class="icon-btn back-btn" data-nact="back" aria-label="Back to the list">${I.back}</button>
      <span class="faint small">${n.kind === 'task' ? (n.done ? 'Completed task' : 'Task') : 'Note'} · created ${esc(new Date(n.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>
      <span class="sp"></span>
      ${trash ? `<button class="btn sm" data-nact="restore">${I.hist}<span>Restore</span></button><button class="btn sm danger" data-nact="purge">${I.x}<span>Delete forever</span></button>` : `
      <button class="icon-btn sm${n.pinned ? ' on' : ''}" data-nact="pin" aria-pressed="${n.pinned}" aria-label="${n.pinned ? 'Unpin' : 'Pin'}" title="${n.pinned ? 'Unpin' : 'Pin'}">${I.pin}</button>
      <button class="icon-btn sm" data-nact="history" aria-label="History${edits > 0 ? `, ${edits} earlier versions` : ''}" title="History">${I.hist}</button>
      <button class="icon-btn sm" data-nact="trash" aria-label="Move to trash" title="Move to trash">${I.trash}</button>`}
    </div>
    <textarea id="ned-text" aria-label="Note text" ${trash ? 'readonly' : ''}></textarea>
    <div class="tagbox" id="ned-tags"></div>
    ${src ? `<div class="ned-src"><button class="btn sm ghost" data-nact="opensrc">${src.icon}<span>${esc(src.label)}</span></button><span class="faint small">${esc(src.title)}</span></div>` : ''}
    <div class="ned-f">
      ${trash ? '' : n.kind === 'note' ? `<button class="btn sm ghost" data-nact="to-task">${I.tasks}<span>Create task from note</span></button>` : `<button class="btn sm ghost" data-nact="edit-task">${I.pen}<span>Task details</span></button>`}
      ${edits > 0 ? `<button class="link-btn" data-nact="history">${edits} earlier version${edits > 1 ? 's' : ''}</button>` : ''}
      <span class="sp"></span>
      <span class="ned-state" id="ned-state" aria-live="polite"></span>
      ${trash ? '' : '<button class="btn primary sm" data-nact="save" id="ned-save" disabled>Save</button>'}
    </div></div>`;
  const ta = $('#ned-text', box);
  ta.value = n.text;
  const tb = trash ? null : tagBox($('#ned-tags', box), n.tags);
  if (trash) $('#ned-tags', box).innerHTML = n.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join('');
  const dirty = () => {
    const d = ta.value !== n.text || (tb && tb.peek().join('\u0000') !== n.tags.join('\u0000'));
    u.dirty = d;
    const s = $('#ned-save', box);
    if (s) s.disabled = !d;
    $('#ned-state', box).textContent = d ? 'Unsaved changes' : '';
  };
  ta.addEventListener('input', dirty);
  if (tb) $('#ned-tags', box).addEventListener('change', dirty);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); saveNoteEditor(); } });
  box._get = () => ({ text: ta.value, tags: tb ? tb.get() : n.tags, n });
}

async function saveNoteEditor() {
  const box = $('#note-editor');
  if (!box._get || saveNoteEditor.busy) return;
  const { text, tags, n } = box._get();
  if (!text.trim()) return toast('A note needs some text. To remove it, move it to trash.');
  saveNoteEditor.busy = true;
  try {
    await api('/api/notes/' + n.id, { method: 'PATCH', body: { text, tags } });
    S.notesUi.dirty = false;
    await loadNotes();
    drawNotesList();
    renderSide();
    toast('Saved. The previous version is in its history.');
  } catch (e) { toast(`Not saved: ${e.message}. Your text is still in the editor.`); }
  saveNoteEditor.busy = false;
}

async function onNotesClick(e) {
  const t = e.target;
  const u = S.notesUi;
  const ng = t.closest('[data-ngo]');
  if (ng) { S.settings.tab = ng.dataset.ngo; return show('settings'); }
  const nf = t.closest('[data-nf]');
  if (nf) {
    if (u.dirty && !confirm('Discard unsaved changes to this note?')) return;
    u.dirty = false; u.filter = nf.dataset.nf; LS.set('notesFilter', u.filter); u.sel = null;
    if (u.filter === 'trash') u.trash = await api('/api/notes?status=trash').catch(() => []);
    return drawNotesList();
  }
  const tg = t.closest('[data-ntag]');
  if (tg) {
    const x = tg.dataset.ntag;
    const i = u.tags.findIndex((y) => y.toLowerCase() === x.toLowerCase());
    if (i >= 0) u.tags.splice(i, 1); else u.tags.push(x);
    return drawNotesList();
  }
  const sel = t.closest('[data-nsel]');
  if (sel) {
    if (sel.dataset.nsel === u.sel) { if (window.innerWidth <= 900) $('.notes-grid').classList.add('has-sel'); return; }
    if (u.dirty && !confirm('Discard unsaved changes to this note?')) return;
    u.dirty = false; u.sel = sel.dataset.nsel;
    drawNotesList();
    return;
  }
  const a = t.closest('[data-nact], [data-act]');
  if (!a) return;
  const act = a.dataset.nact || a.dataset.act;
  if (act === 'new' || act === 'new-note') return openCapture({ kind: 'note', origin: 'note' });
  if (act === 'clear-tags') { u.tags = []; return drawNotesList(); }
  if (act === 'clear-note-q') { u.q = ''; u.tags = []; $('#note-q').value = ''; drawNotesList(); return $('#note-q').focus(); }
  if (act === 'back') {
    if (u.dirty && !confirm('Discard unsaved changes?')) return;
    u.dirty = false; u.sel = null; $('#note-editor').dataset.shown = '';
    drawNotesList();
    const first = $('.nitem');
    if (first) first.focus();
    return;
  }
  if (act === 'save') return saveNoteEditor();
  const id = u.sel;
  const n = (u.filter === 'trash' ? u.trash : S.notes).find((x) => x.id === id);
  if (!n) return;
  if (act === 'pin') return patchNote(id, { pinned: !n.pinned });
  if (act === 'history') return openHistory(n);
  if (act === 'opensrc') return openSource(n);
  if (act === 'edit-task') return openCapture({ note: n });
  if (act === 'trash') {
    u.dirty = false;
    await patchNote(id, { archived: true });
    u.sel = null;
    drawNotesList();
    return toast('Moved to trash', [{ label: 'Undo', fn: async () => { await patchNote(id, { archived: false }); u.sel = id; drawNotesList(); } }]);
  }
  if (act === 'restore') { await patchNote(id, { archived: false }, 'Restored'); u.trash = await api('/api/notes?status=trash'); u.sel = null; return drawNotesList(); }
  if (act === 'purge') {
    if (!confirm('Delete this note forever, including its history? This cannot be undone.')) return;
    await api('/api/notes/' + id, { method: 'DELETE' });
    u.trash = await api('/api/notes?status=trash');
    u.sel = null;
    toast('Deleted forever');
    return drawNotesList();
  }
  if (act === 'to-task') {
    // The note stays as it is; the new task links back to it.
    try {
      const t2 = await api('/api/notes', { method: 'POST', body: { text: C.firstLine(n.text).slice(0, 300), kind: 'task', tags: n.tags, source: { portal: 'onetask', itemId: 'note:' + n.id, title: C.firstLine(n.text).slice(0, 120), label: 'Note' }, dedupe: true, reqId: uid() } });
      await loadNotes();
      renderAfterNotes();
      if (t2.existing) return toast('This note already has an open task', [{ label: 'View task', fn: () => viewTask(t2.id) }]);
      toast('Task created. The note is unchanged.', [{ label: 'Undo', fn: () => undoCreate(t2.id) }, { label: 'View task', fn: () => viewTask(t2.id) }]);
    } catch (err) { toast(err.message); }
  }
}

function openHistory(n) {
  const items = [...n.history].reverse();
  const m = modal(`<div class="modal-h"><h2>History</h2><span class="sp"></span><button class="icon-btn" data-close aria-label="Close">${I.x}</button></div>
    <div class="modal-b"><div class="hist">${items.map((h) => `<div class="h">
      <div><span class="what">${esc(h.action)}</span> <span class="faint">· ${esc(new Date(h.at).toLocaleString())}</span></div>
      <div class="snap">${esc(h.snapshot.text)}</div>
      <div class="faint small">${h.snapshot.kind === 'task' ? (h.snapshot.done ? 'Task · done' : 'Task · open') : 'Note'}${h.snapshot.tags.length ? ' · ' + h.snapshot.tags.map((t) => '#' + esc(t)).join(' ') : ''}${h.snapshot.due ? ' · due ' + esc(h.snapshot.due) : ''}${h.snapshot.plannedFor ? ' · planned ' + esc(h.snapshot.plannedFor) : ''}${h.snapshot.archived ? ' · in trash' : ''}</div>
    </div>`).join('')}</div></div>`, { label: 'History' });
  const btn = $('[data-close]', m.el);
  btn.addEventListener('click', m.close);
  btn.focus();
}

/* ------------------------------------------------------------- Settings */
const SETTINGS_TABS = [['general', 'General'], ['apps', 'Apps'], ['accounts', 'Accounts'], ['shortcuts', 'Shortcuts'], ['data', 'Data & backup'], ['about', 'About & updates']];
const PROBE_INFO = {
  teams: ['Teams chats', 'Unread and recent chat names, plus the unread count from the Teams tab title. Never message text.'],
  outlook: ['Outlook unread mail', 'Sender and subject of unread mail in the open Outlook list, and the Inbox unread count. Never message bodies; codes in subjects are hidden.'],
  jira: ['Jira issues', 'Issues from your two Jira queries (Assigned, Updated recently), read with your Jira login.'],
  serviceops: ['ServiceOps tickets', 'Tickets in your "assigned to me" request list.'],
  generic: ['Unread count only', 'Only the number in the tab title, e.g. "(3) Keka". The app still opens from the sidebar.'],
};

function renderSettings() {
  const v = $('#view-settings');
  const tab = S.settings.tab;
  v.innerHTML = `<div class="page settings-page">
    <div class="page-h"><h1>Settings</h1></div>
    <div class="set-grid">
      <nav class="set-nav" aria-label="Settings sections">${SETTINGS_TABS.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''} data-stab="${k}">${esc(l)}</button>`).join('')}</nav>
      <div class="set-body" id="set-body"></div>
    </div></div>`;
  v.onclick = onSettingsClick;
  v.oninput = (e) => { if (e.target.closest('.app-editor') || e.target.id === 's-refresh') { S.settings.dirty = true; const n = $('#unsaved'); if (n) n.hidden = false; } };
  v.onchange = (e) => {
    if (e.target.name === 'probe') { const h = $('#probe-help'); if (h) h.textContent = (PROBE_INFO[e.target.value] || PROBE_INFO.generic)[1]; }
  };
  drawSettingsTab();
}

function drawSettingsTab() {
  const b = $('#set-body');
  const tab = S.settings.tab;
  const c = S.cfg;
  if (tab === 'general') {
    const light = document.documentElement.classList.contains('light');
    b.innerHTML = `<section id="set-general">
      <h2>General</h2>
      <div class="set-row"><div><b>Theme</b><p>Applies immediately.</p></div>
        <div class="seg" role="radiogroup" aria-label="Theme"><button role="radio" aria-checked="${!light}" class="${!light ? 'on' : ''}" data-theme="dark">Dark</button><button role="radio" aria-checked="${light}" class="${light ? 'on' : ''}" data-theme="light">Light</button></div></div>
      <div class="set-row"><div><b>Hide private details</b><p>Shows "Unread email" and "Teams chat" instead of subjects, senders and chat names on Today and in search. Useful when sharing your screen. Applies immediately.</p></div>
        <label class="switch"><input type="checkbox" id="s-privacy" ${S.privacy ? 'checked' : ''}><span aria-hidden="true"></span><span class="sr">Hide private details</span></label></div>
      ${D ? `<div class="set-row"><div><b>Keep the screen on</b><p>Stops the display from sleeping while OneTask is open.</p></div>
        <label class="switch"><input type="checkbox" id="s-awake" ${S.awake ? 'checked' : ''}><span aria-hidden="true"></span><span class="sr">Keep the screen on</span></label></div>` : ''}
      ${D ? `<div id="win-startup"></div>` : ''}
      ${D ? `<div id="dl-settings"><div class="faint">Loading download settings…</div></div>` : ''}
      <div class="set-row"><div><b>Dashboard refresh</b><p>How often Today reads new data from apps that are already open, in seconds (15 to 3600). It never reloads the apps; each app's own background reload is under Apps.</p></div>
        <div class="inline"><input type="number" min="15" max="3600" id="s-refresh" value="${esc(c.refreshSeconds)}" aria-label="Dashboard refresh in seconds"> <span class="faint">seconds</span></div></div>
      <div class="set-actions"><span class="unsaved" id="unsaved" hidden>Unsaved change</span><span class="sp"></span><button class="btn primary" data-sact="save-general">Save refresh interval</button></div>
    </section>`;
    if (D) { renderDlSettings(); renderWinStartup(); }
  } else if (tab === 'apps') {
    b.innerHTML = `<section><h2>Apps</h2>
      <p class="lead">Apps open from the sidebar, in this order. Turn one off to hide it.</p>
      <div class="app-list" role="list">${c.portals.map(appRow).join('')}</div>
      <div class="set-actions"><button class="btn sm" data-sact="add-app">${I.plus}<span>Add app</span></button><button class="btn sm ghost" data-sact="setup-guide">${I.lock}<span>Add apps with logins (setup guide)</span></button></div>
      <p class="hint">Changing an app reloads the OneTask window, so open apps reload too. Send or save anything you're writing in them first.</p></section>`;
  } else if (tab === 'accounts') {
    b.innerHTML = `<section><h2>Accounts</h2>
      <p class="lead">When an app signs you out, OneTask can sign you back in with a saved login, but only when the site is reachable (office network or VPN), and only on that site's own login page. Logins are encrypted with your system keyring, and a saved password is never shown again. A rejected login, a captcha or a phone approval pauses auto sign-in for that app until you sign in yourself, so a wrong password can't lock your account.</p>
      <div id="logins">${D ? '<div class="faint">Loading…</div>' : `<div class="notice">${I.lock}<div>Saved logins are kept by the OneTask desktop app. Open OneTask from its app icon to manage them.</div></div>`}</div></section>`;
    if (D) renderLogins();
  } else if (tab === 'shortcuts') {
    b.innerHTML = `<section><h2>Shortcuts</h2>
      <p class="lead">Single keys work only when OneTask itself has the keyboard. They never fire while you type, or while an app has the keyboard.</p>
      <table class="kbd-table"><tbody>
        <tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd></td><td>Capture a note${D ? ' <span class="faint" id="hk-note"></span>' : ' (while this tab is focused)'}</td></tr>
        <tr><td><kbd>N</kbd></td><td>Capture a note</td></tr>
        <tr><td><kbd>T</kbd></td><td>Capture a task</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd></td><td>Next / previous tab: Today, Tasks, Notes, then each app${D ? ', also from inside an app' : ''}</td></tr>
        <tr><td><kbd>Alt</kbd>+<kbd>/</kbd></td><td>Search or jump to a view or app${D ? ', also from inside an app' : ''}</td></tr>
        <tr><td><kbd>/</kbd></td><td>Search</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>1</kbd> · <kbd>Ctrl</kbd>+<kbd>2</kbd></td><td>Today · Notes</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>3</kbd> … <kbd>9</kbd></td><td>Apps, in sidebar order</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>Save in Capture and in the note editor</td></tr>
        <tr><td><kbd>Esc</kbd></td><td>Close Capture; an unfinished draft is kept</td></tr>
        <tr><td><kbd>F5</kbd></td><td>Reload the app you're in</td></tr>
        <tr><td>Right-click selected text</td><td>Save selection as note, or as task${D ? '' : ' (desktop app)'}</td></tr>
      </tbody></table>
      ${D ? `<p class="hint" id="cap-hint" hidden><b>From anywhere on your desktop:</b> in Ubuntu Settings → Keyboard → Keyboard Shortcuts → Custom Shortcuts, add one with the command <code class="cap-cmd">capture.sh</code> (add <code>--task</code> at the end to open it as a task) and the keys you want.</p>` : ''}
      <p class="hint">Can't use a shortcut? Every action has a button: <b>+ Capture</b> in the header, the search box, and the sidebar.</p></section>`;
    if (D) window.onetask.info().then((i) => { const x = $('#hk-note'); if (x) x.textContent = i.registered ? '(from anywhere on your desktop)' : '(anywhere in OneTask, including inside an app)'; document.querySelectorAll('.cap-cmd').forEach((c) => { c.textContent = i.captureCmd; }); const h = $('#cap-hint'); if (h) h.hidden = i.platform !== 'linux'; });
  } else if (tab === 'data') {
    b.innerHTML = `<section><h2>Data &amp; backup</h2>
      <p class="lead">Everything stays on this computer.</p>
      <div class="set-row"><div><b>Export notes and tasks</b><p>Markdown for reading, JSON for a full copy including history.</p></div>
        <div class="inline"><a class="btn sm" href="/api/export?format=md">${I.dl}<span>Markdown</span></a><a class="btn sm" href="/api/export?format=json">${I.dl}<span>JSON</span></a></div></div>
      <div class="set-row"><div><b>Automatic backups</b><p>A copy of your notes is made each day you change something, and kept for 90 days. Every edit is also kept in the note's own history, and deleted notes wait in Trash until you remove them.</p></div></div>
      <details class="tech"><summary>Technical details</summary>
        <dl><dt>Notes</dt><dd><code data-path="data" data-file="notes.json">onetask/data/notes.json</code></dd><dt>Backups</dt><dd><code data-path="data" data-file="backups/notes-YYYY-MM-DD.json">onetask/data/backups/notes-YYYY-MM-DD.json</code></dd>
        <dt>Weekly backups</dt><dd><code data-path="backups">~/onetask-backups</code></dd>
        <dt>Settings</dt><dd><code data-path="settings">onetask/config/settings.json</code></dd>
        <dt>Saved logins</dt><dd><code data-path="data" data-file="credentials.json">onetask/data/credentials.json</code>, encrypted with the system keyring</dd>
        <dt>App sign-ins</dt><dd>Electron profile in <code data-path="profile">~/.config/OneTask</code></dd>
        <dt>Address</dt><dd><code>${esc(location.origin)}</code>, reachable from this computer only</dd></dl></details></section>
      ${D ? `<section id="diag-settings"><h2>Diagnostics</h2><div class="faint">Loading…</div></section>` : ''}`;
    if (D) { renderDiagSettings(); fillPaths(); }
  } else if (tab === 'about') {
    b.innerHTML = `<section id="upd"><h2>About &amp; updates</h2><div class="faint">Loading…</div></section>`;
    renderUpdates();
  }
}

/* ------------------------------------------------------- about & updates */
// Release notes are short Markdown from the release pipeline: headings, bullets, plain text.
function notesHtml(md) {
  const out = [];
  let list = false;
  for (const raw of String(md || '').split('\n')) {
    const line = raw.trim();
    const item = /^[-*] (.*)$/.exec(line);
    if (item) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${esc(item[1])}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    const h = /^#{1,4} (.*)$/.exec(line);
    if (h) out.push(`<h4>${esc(h[1])}</h4>`);
    else if (line) out.push(`<p>${esc(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

// a newer than b? (x.y.z, pre-releases older than the release)
function verNewer(a, b) {
  const p = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v || ''); return m ? [+m[1], +m[2], +m[3], m[4] || '~'] : [0, 0, 0, '']; };
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return x[3] > y[3];
}

async function renderUpdates(msg) {
  const box = $('#upd');
  if (!box) return;
  if (!D) { box.innerHTML = `<h2>About &amp; updates</h2><p class="lead">OneTask ${esc(S.cfg.version || '')}. Updates are installed by the OneTask desktop app.</p>`; return; }
  const r = await window.onetask.update.status();
  if (!$('#upd')) return;
  const u = (r && r.ok) ? r : { version: '?', managed: false };
  S.upd = u;
  const tok = await window.onetask.update.token();
  const hasToken = !!(tok && tok.hasToken);
  const L = u.latest;
  const phaseText = {
    checking: 'Checking for updates…', current: `You have the latest version${u.lastCheck ? ` (checked ${rel(u.lastCheck)})` : ''}.`,
    downloading: `Downloading OneTask ${L ? esc(L.version) : ''}… ${u.progress || 0}%`, installing: 'Installing…', restarting: 'Restarting into the new version…',
    error: `Couldn't check or install: ${esc(u.error || '')}`, idle: u.feed ? 'Not checked yet.' : 'No release feed is set for this copy of OneTask.',
  }[u.phase] || '';
  let main = '';
  if (L && ['available', 'error', 'downloading', 'installing'].includes(u.phase)) {
    main = `<div class="upd-card">
      <div class="upd-head"><div><b>OneTask ${esc(L.version)} is available</b><div class="small faint">${esc(L.date || '')}${L.size ? ` · ${Math.max(1, Math.round(L.size / 1024))} KB download` : ''}</div></div>
        ${L.runtimeOk === false ? `<a class="btn sm" href="${esc(L.page || '#')}" data-ext-link>Download full package</a>` : `<button class="btn primary sm" data-upd="install" ${['downloading', 'installing'].includes(u.phase) ? 'disabled' : ''}>Install and restart</button>`}</div>
      ${u.phase === 'downloading' ? `<div class="upd-bar"><i style="width:${Number(u.progress) || 0}%"></i></div>` : ''}
      ${L.runtimeOk === false ? `<p class="small warn-text">This version needs a new Electron (${esc(L.runtime)}), so it comes as a full package instead of a quick update.</p>` : '<p class="small faint">Installs next to this version, backs up your data first, then restarts OneTask (open apps reload). Not during a call. You can roll back afterwards.</p>'}
      <div class="upd-notes">${notesHtml(L.notes) || '<p class="faint">No release notes.</p>'}</div></div>`;
  }
  box.innerHTML = `<h2>About &amp; updates</h2>
    ${u.rolledBack ? `<div class="notice warn">${I.alert}<div>OneTask ${esc(u.rolledBack.from)} didn't start properly, so OneTask went back to ${esc(u.rolledBack.to)}${u.rolledBack.at ? ` (${esc(new Date(u.rolledBack.at).toLocaleString())})` : ''}. It won't install ${esc(u.rolledBack.from)} again by itself.</div></div>` : ''}
    <div class="set-row"><div><b>OneTask ${esc(u.version)}</b><p>${u.managed ? `Installed in <code>${esc(u.install || '')}</code>` : 'Running from a source folder (development copy): updates install only into an installed OneTask.'} · Electron ${esc(u.runtime || '')}</p></div></div>
    <div class="set-row"><div><b>Updates</b><p class="${u.phase === 'error' ? 'warn-text' : ''}">${phaseText}${msg ? ` ${esc(msg)}` : ''}</p>${u.feed ? `<p class="faint small">From ${esc(u.feed)}. Checked twice a day; only packages signed by the OneTask release key install.</p>` : ''}</div>
      <div class="inline"><button class="btn sm" data-upd="check" ${['checking', 'downloading', 'installing'].includes(u.phase) ? 'disabled' : ''}>Check for updates</button></div></div>
    ${main}
    ${u.previous ? (() => { const newer = verNewer(u.previous, u.version); return `<div class="set-row"><div><b>${newer ? 'Newer version' : 'Previous version'}</b><p>OneTask ${esc(u.previous)} is still installed.${newer ? ' You went back from it; you can switch to it again.' : ' Go back to it if this version gives you trouble.'}</p></div><div class="inline"><button class="btn sm ghost" data-upd="rollback">${newer ? 'Switch' : 'Roll back'} to ${esc(u.previous)}</button></div></div>`; })() : ''}
    <details class="tech"${u.tokenNeeded || hasToken ? ' open' : ''}><summary>More</summary>
      <div class="set-row"><div><b>Install from a file</b><p>An update package (<code>onetask-app-x.y.z.zip</code> with its <code>.sig</code> file next to it), e.g. copied from another computer.</p></div><div class="inline"><button class="btn sm ghost" data-upd="file">Choose file…</button></div></div>
      <div class="set-row"><div><b>GitHub access token</b><p>Only needed while the OneTask repository is private: a read-only token that can read its releases. Kept encrypted with your saved logins.${hasToken ? ' <b>A token is saved.</b>' : ''}</p>
        <div class="inline"><input type="password" id="upd-token" placeholder="${hasToken ? 'Saved. Type to replace it' : 'github_pat_…'}" autocomplete="off" spellcheck="false"><button class="btn sm" data-upd="token">Save</button>${hasToken ? '<button class="btn sm ghost" data-upd="token-clear">Remove</button>' : ''}</div></div></div>
    </details>`;
  box.onclick = onUpdClick;
  renderUpdPill();
}

async function onUpdClick(e) {
  const b = e.target.closest('[data-upd]');
  const link = e.target.closest('[data-ext-link]');
  if (link) { e.preventDefault(); openExternal(link.getAttribute('href')); return; }
  if (!b) return;
  const act = b.dataset.upd;
  const show = (r, ok) => { if (r && r.error) { toast(r.error); renderUpdates(); } else if (ok) toast(ok); };
  if (act === 'check') { b.disabled = true; const r = await window.onetask.update.check(); show(r); return renderUpdates(); }
  if (act === 'install') {
    if (!confirm('Install the update now? OneTask restarts, so every open app reloads. Anything unsent in them may be lost.')) return;
    b.disabled = true;
    return show(await window.onetask.update.install(), 'Restarting into the new version…');
  }
  if (act === 'file') return show(await window.onetask.update.installFile());
  if (act === 'rollback') {
    if (!confirm(`Switch to OneTask ${S.upd.previous}? OneTask restarts, so every open app reloads.`)) return;
    return show(await window.onetask.update.rollback(), 'Restarting into the previous version…');
  }
  if (act === 'token') { const v = $('#upd-token').value; if (!v.trim()) return toast('Paste the token first'); show(await window.onetask.update.token(v), 'Token saved (encrypted)'); return renderUpdates(); }
  if (act === 'token-clear') { show(await window.onetask.update.token(null), 'Token removed'); return renderUpdates(); }
}

// Top bar: a small "Update" button while a new version waits.
function renderUpdPill() {
  const p = $('#upd-pill');
  if (!p) return;
  const L = S.upd && S.upd.latest;
  const on = !!(L && S.upd.phase === 'available');
  p.hidden = !on;
  if (on) { p.textContent = `Update ${L.version}`; p.title = `OneTask ${L.version} is available. Open About & updates`; }
}

function openUpdates() { show('settings'); S.settings.tab = 'about'; renderSettings(); }

function appStatus(p) {
  const st = S.P[p.id];
  if (p.enabled === false) return { code: 'off', text: 'Hidden' };
  if (!st) return { code: 'never', text: 'Not loaded' };
  const ss = sourceState(st);
  const txt = { ok: 'Connected', stale: 'Connected · data stale', never: 'Not synced yet', offline: 'Not reachable', signin: 'Sign-in required', error: 'Read failed', browser: 'Opens in browser' }[ss.code] || ss.short;
  return { code: ss.code, text: txt, at: st.dataAt || (st.p.probe === 'generic' ? st.loadedAt : 0) };
}

function appRow(p, i) {
  const s = appStatus(p);
  const editing = S.settings.edit === p.id;
  return `<div class="app-row${editing ? ' editing' : ''}" role="listitem" data-pid="${esc(p.id)}">
    <div class="ar-main">${appIcon(p, 'md')}<div class="grow"><b>${esc(p.name || 'New app')}</b><div class="faint small">${esc(p._new ? 'Not saved yet' : host(p.url))} · ${esc((PROBE_INFO[p.probe] || PROBE_INFO.generic)[0])}</div></div>
      <span class="ar-status ${s.code}"><i aria-hidden="true"></i>${esc(s.text)}</span>
      <span class="ar-at faint small">${s.at && LIVE ? 'Read ' + esc(rel(s.at)) : ''}</span>
      ${p._new ? '' : `<label class="switch" title="${p.enabled !== false ? 'Shown in the sidebar' : 'Hidden'}"><input type="checkbox" data-sact="toggle-app" data-i="${i}" ${p.enabled !== false ? 'checked' : ''}><span aria-hidden="true"></span><span class="sr">Show ${esc(p.name)} in the sidebar</span></label>`}
      <button class="btn sm ghost" data-sact="edit-app" data-i="${i}" aria-expanded="${editing}">${editing ? 'Close' : 'Edit'}</button></div>
    ${editing ? appEditor(p, i) : ''}</div>`;
}

function appEditor(p, i) {
  const c = S.cfg;
  const probes = ['generic', 'teams', 'outlook', 'jira', 'serviceops'];
  return `<form class="app-editor" data-i="${i}" novalidate onsubmit="return false">
    <div class="fgrid">
      <label class="f">Name<input type="text" name="name" value="${esc(p.name)}" required maxlength="60"></label>
      <label class="f wide">Address<input type="url" name="url" value="${esc(p.url)}" required></label>
      <label class="f wide">Dashboard data<select name="probe">${probes.map((x) => `<option value="${x}" ${p.probe === x ? 'selected' : ''}>${esc(PROBE_INFO[x][0])}</option>`).join('')}</select>
        <span class="help" id="probe-help">${esc((PROBE_INFO[p.probe] || PROBE_INFO.generic)[1])}</span></label>
      <label class="f wide">Reload in the background, in minutes<input type="number" min="0" max="1440" name="autoReloadMinutes" value="${esc(p.autoReloadMinutes || 0)}" style="max-width:120px">
        <span class="help">Every N minutes the app goes back to its home page so new data shows up, but never while you're using it or on a sign-in page. 0 means never: it reloads only when you press Reload.</span></label>
    </div>
    <details class="adv"><summary>Advanced</summary>
      <div class="fgrid">
        <label class="f">Letter (shown without an icon)<input type="text" name="short" value="${esc(p.short || '')}" maxlength="3"></label>
        <label class="f">Colour<input type="color" name="color" value="${esc(p.color || '#64748b')}"></label>
        <label class="f">Icon file<input type="text" name="icon" value="${esc(p.icon || '')}" placeholder="icons/name.png"></label>
        ${p._new ? '' : `<label class="f">Internal id<input type="text" value="${esc(p.id)}" readonly></label>`}
      </div>
      ${p.probe === 'jira' ? `<div class="fgrid one">
        <label class="f">"Assigned" query (JQL)<input type="text" name="mineJql" value="${esc(c.jira.mineJql)}"></label>
        <label class="f">"Updated recently" query (JQL)<input type="text" name="recentJql" value="${esc(c.jira.recentJql)}"></label>
        <label class="f">Personal Access Token<input type="password" name="pat" autocomplete="off" placeholder="${c.jira.hasPat ? 'A token is saved. Type to replace it' : c.jira.patMoved ? 'Jira address changed: type the token again' : 'Not set'}">
          <span class="help">Only needed when OneTask is open in a normal browser tab; the desktop app uses your Jira login. Kept in a private file, sent only to the Jira address it was saved for.</span></label>
        ${c.jira.hasPat ? '<label class="tgl"><input type="checkbox" name="clearPat"> <span>Remove the saved token</span></label>' : ''}</div>` : ''}
    </details>
    <div class="err-line" role="alert" hidden></div>
    <div class="set-actions">${p._new ? '' : `<button type="button" class="btn danger ghost sm" data-sact="remove-app" data-i="${i}">${I.trash}<span>Remove app</span></button>`}<span class="sp"></span>
      <span class="unsaved" id="unsaved" ${S.settings.dirty ? '' : 'hidden'}>Unsaved changes</span>
      <button type="button" class="btn ghost" data-sact="cancel-app">Cancel</button><button type="button" class="btn primary" data-sact="save-app" data-i="${i}">Save and reload</button></div>
  </form>`;
}

async function saveConfig(body, msg) {
  try {
    await api('/api/config', { method: 'PUT', body });
    S.settings.dirty = false;
    toast(msg || 'Saved');
    setTimeout(() => location.reload(), 500);
  } catch (e) { toast(e.message); }
}

const anyPortalOpen = () => Object.values(S.P).some((st) => st.loadedAt && st.wv);
const reloadOk = () => !anyPortalOpen() || confirm('Saving reloads the OneTask window, so every open app reloads. Anything unsent in them may be lost. Continue?');
const cleanPortals = (list) => list.filter((x) => !x._new).map(({ _new, ...x }) => x);

async function onSettingsClick(e) {
  const t = e.target;
  const tab = t.closest('[data-stab]');
  if (tab) {
    if (S.settings.dirty && !confirm('Discard unsaved changes?')) return;
    S.settings.dirty = false; S.settings.edit = null; S.cfg.portals = S.cfg.portals.filter((p) => !p._new); S.settings.tab = tab.dataset.stab;
    return renderSettings();
  }
  const th = t.closest('[data-theme]');
  if (th) { toggleTheme(th.dataset.theme); renderTop(); return drawSettingsTab(); }
  if (t.id === 's-privacy') { S.privacy = t.checked; LS.set('privacy', S.privacy); toast(S.privacy ? 'Private details hidden' : 'Private details shown'); return; }
  if (t.id === 's-diag') {
    await window.onetask.diag.set(t.checked);
    toast(t.checked ? 'Diagnostics on' : 'Diagnostics off');
    return renderDiagSettings();
  }
  const dg = t.closest('[data-diag]');
  if (dg) {
    if (dg.dataset.diag === 'open') window.onetask.diag.open();
    if (dg.dataset.diag === 'report') { const n = $('#diag-note'); await reportProblem(n ? n.value.trim() : ''); }
    return renderDiagSettings(dg.dataset.diag);
  }
  if (t.id === 's-dlask') {
    await window.onetask.downloads.setPrefs({ ask: t.checked });
    toast(t.checked ? 'OneTask will ask where to save each download' : 'Downloads will go straight to your default folder');
    return renderDlSettings();
  }
  const dla = t.closest('[data-dlset]');
  if (dla) {
    if (dla.dataset.dlset === 'pick') { const f = await window.onetask.downloads.pickFolder(); if (f) toast('Default download folder changed'); }
    if (dla.dataset.dlset === 'reset') { await window.onetask.downloads.setPrefs({ reset: true }); toast('Default download folder reset to Downloads'); }
    if (dla.dataset.dlset === 'open') window.onetask.downloads.act('', 'folder');
    return renderDlSettings(dla.dataset.dlset);
  }
  if (t.id === 's-awake') { S.awake = t.checked; LS.set('awake', S.awake); window.onetask.keepAwake(S.awake); renderTop(); return; }
  const a = t.closest('[data-sact]');
  if (!a) return;
  const act = a.dataset.sact;
  const c = S.cfg;
  const i = Number(a.dataset.i);
  if (act === 'save-general') {
    const v = Number($('#s-refresh').value);
    if (!(v >= 15 && v <= 3600)) { $('#s-refresh').setAttribute('aria-invalid', 'true'); $('#s-refresh').focus(); return toast('Use a value from 15 to 3600 seconds'); }
    try { S.cfg = await api('/api/config', { method: 'PUT', body: { refreshSeconds: v } }); S.settings.dirty = false; toast('Saved. The new interval starts the next time OneTask opens.'); drawSettingsTab(); } catch (err) { toast(err.message); }
    return;
  }
  if (act === 'edit-app') {
    if (S.settings.edit === c.portals[i].id) { if (S.settings.dirty && !confirm('Discard unsaved changes?')) return; S.settings.edit = null; S.settings.dirty = false; c.portals = c.portals.filter((p) => !p._new); return drawSettingsTab(); }
    if (S.settings.dirty && !confirm('Discard unsaved changes to the other app?')) return;
    c.portals = c.portals.filter((p) => !p._new || p.id === c.portals[i].id);
    S.settings.edit = c.portals.find((p) => p === c.portals[i]) ? c.portals[i].id : null;
    S.settings.dirty = false;
    drawSettingsTab();
    const f = $('.app-editor input[name="name"]');
    if (f) f.focus();
    return;
  }
  if (act === 'cancel-app') { if (S.settings.dirty && !confirm('Discard unsaved changes?')) return; S.settings.edit = null; S.settings.dirty = false; c.portals = c.portals.filter((p) => !p._new); return drawSettingsTab(); }
  if (act === 'setup-guide') { if (window.OTSetup) OTSetup.open({ firstRun: false }); return; }
  if (act === 'add-app') {
    if (S.settings.dirty && !confirm('Discard unsaved changes?')) return;
    c.portals = c.portals.filter((p) => !p._new);
    const id = 'app-' + Math.random().toString(36).slice(2, 7);
    c.portals.push({ id, name: '', short: '', url: 'https://', color: '#64748b', probe: 'generic', enabled: true, autoReloadMinutes: 0, _new: true });
    S.settings.edit = id; S.settings.dirty = false;
    drawSettingsTab();
    $('.app-editor input[name="name"]').focus();
    return;
  }
  if (act === 'toggle-app') {
    const p = c.portals[i];
    if (!reloadOk()) { t.checked = !t.checked; return; }
    return saveConfig({ portals: cleanPortals(c.portals.map((x) => (x === p ? { ...x, enabled: t.checked } : x))) }, `${p.name} ${t.checked ? 'shown' : 'hidden'}`);
  }
  if (act === 'remove-app') {
    const p = c.portals[i];
    if (!confirm(`Remove ${p.name} from OneTask? Its sign-in stays in the app profile, so adding it again later is quick.`)) return;
    if (!reloadOk()) return;
    return saveConfig({ portals: cleanPortals(c.portals.filter((x, k) => k !== i)) }, `${p.name} removed`);
  }
  if (act === 'save-app') {
    const f = $('.app-editor');
    const get = (n) => { const x = f.querySelector(`[name="${n}"]`); return x ? (x.type === 'checkbox' ? x.checked : x.value) : undefined; };
    const errLine = $('.err-line', f);
    const name = String(get('name') || '').trim();
    const url = String(get('url') || '').trim();
    $$('[aria-invalid]', f).forEach((x) => x.removeAttribute('aria-invalid'));
    const bad = (n, msg) => { const x = f.querySelector(`[name="${n}"]`); x.setAttribute('aria-invalid', 'true'); x.focus(); errLine.hidden = false; errLine.textContent = msg; };
    if (!name) return bad('name', 'Give the app a name.');
    if (!/^https?:\/\/[^/\s]+\.?[^/\s]*/.test(url) || url === 'https://') return bad('url', 'The address must start with http:// or https://, followed by the site.');
    if (!reloadOk()) return;
    const p = c.portals[i];
    const next = { ...p, name, url, probe: get('probe'), autoReloadMinutes: Number(get('autoReloadMinutes')) || 0, short: get('short') || name[0], color: get('color') };
    if (get('icon')) next.icon = get('icon'); else delete next.icon;
    if (p._new) next.id = name;
    delete next._new;
    const body = { portals: cleanPortals(c.portals.map((x, k) => (k === i ? next : x))) };
    if (p.probe === 'jira') body.jira = { mineJql: get('mineJql'), recentJql: get('recentJql'), pat: get('pat') || '', clearPat: !!get('clearPat') };
    return saveConfig(body, `${name} saved`);
  }
  if (act === 'acct-edit') { S.settings.editAcct = a.dataset.key; return renderLogins(); }
  if (act === 'acct-cancel') { S.settings.editAcct = null; return renderLogins(); }
  if (act === 'login-save') {
    const row = a.closest('[data-key]');
    const val = (f) => $(`[data-l="${f}"]`, row);
    const data = { username: val('username').value, password: val('password').value, enabled: val('enabled').checked, method: val('method') ? val('method').value : 'password' };
    if (val('allowHttp')) data.allowHttp = val('allowHttp').checked;
    if (data.enabled && !data.username.trim()) { val('username').focus(); return toast('Enter the username first'); }
    const r = await window.onetask.logins.save(row.dataset.key, data);
    toast(r && r.ok ? 'Login saved (encrypted)' : (r && r.error) || 'Could not save');
    if (r && r.ok) S.settings.editAcct = null;
    return renderLogins();
  }
  if (act === 'login-clear') {
    if (!confirm('Remove this saved login from OneTask?')) return;
    await window.onetask.logins.clear(a.closest('[data-key]').dataset.key);
    S.settings.editAcct = null;
    toast('Saved login removed');
    return renderLogins();
  }
}

// Settings > Data: where things really are on this computer (Windows keeps them in your profile).
async function fillPaths() {
  const i = await window.onetask.info();
  if (!i || !i.dataDir) return;
  const sep = i.platform === 'win32' ? '\\' : '/';
  document.querySelectorAll('[data-path]').forEach((el) => {
    const k = el.dataset.path;
    const f = el.dataset.file ? sep + el.dataset.file.replace(/\//g, sep) : '';
    el.textContent = k === 'data' ? i.dataDir + f : k === 'settings' ? i.settingsFile : k === 'backups' ? i.backupDir : i.userData;
  });
}

// Settings > General on Windows: start OneTask when you sign in.
async function renderWinStartup() {
  const box = $('#win-startup');
  if (!box || !window.onetask.autostart) return;
  const a = await window.onetask.autostart();
  if (!a || !a.available || !$('#win-startup')) return;
  box.innerHTML = `<div class="set-row"><div><b>Start with Windows</b><p>Opens OneTask when you sign in to Windows, so your apps are signed in and ready.</p></div>
    <label class="switch"><input type="checkbox" id="s-autostart" ${a.on ? 'checked' : ''}><span aria-hidden="true"></span><span class="sr">Start with Windows</span></label></div>`;
  $('#s-autostart').addEventListener('change', async (e) => { const r = await window.onetask.autostart(e.target.checked); toast(r && r.on ? 'OneTask will start when you sign in to Windows' : 'OneTask won\'t start by itself'); });
}

// "Share" in an app (Teams…) on Windows: choose a screen or window, with previews.
function openSharePicker(d) {
  if (!d || !Array.isArray(d.sources)) return;
  let answered = false;
  const answer = (choice) => { if (answered) return; answered = true; window.onetask.sharePicked(d.id, choice); m.close(); const pid = S.view.startsWith('portal:') ? S.view.slice(7) : null; if (pid && S.P[pid] && S.P[pid].wv) setTimeout(() => S.P[pid].wv.focus(), 50); };
  const card = (x) => `<button class="sp-card" data-sid="${esc(x.id)}">${x.thumb ? `<img src="${esc(x.thumb)}" alt="">` : `<span class="sp-noimg">${I.monitor}</span>`}<span>${esc(x.name || (x.screen ? 'Screen' : 'Window'))}</span></button>`;
  const screens = d.sources.filter((x) => x.screen), wins = d.sources.filter((x) => !x.screen);
  const m = modal(`<div class="modal-h"><h2>Share your screen</h2><span class="sp"></span><button class="icon-btn" data-sp-cancel aria-label="Cancel">${I.x}</button></div>
    <div class="modal-b">
      ${screens.length ? `<h3 class="sp-h">Entire screen</h3><div class="sp-grid">${screens.map(card).join('')}</div>` : ''}
      ${wins.length ? `<h3 class="sp-h">A window</h3><div class="sp-grid">${wins.map(card).join('')}</div>` : ''}
      ${d.win32 ? `<label class="tgl sp-audio"><input type="checkbox" id="sp-audio"> <span>Also share my computer's sound</span></label>` : ''}
    </div>
    <div class="su-foot"><span class="faint small">Nothing is shared until you pick.</span><span class="sp"></span><button class="btn ghost" data-sp-cancel>Cancel</button></div>`, { label: 'Share your screen', cls: 'share-pick', onEscape: () => answer(null) });
  m.el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-sid]');
    if (c) return answer({ id: c.dataset.sid, audio: !!($('#sp-audio', m.el) && $('#sp-audio', m.el).checked) });
    if (e.target.closest('[data-sp-cancel]')) answer(null);
  });
  m.el.addEventListener('mousedown', (e) => { if (e.target === m.el) answer(null); });
  const first = $('.sp-card', m.el);
  if (first) first.focus();
}

// For apps on an http:// address: the password would cross the network
// unencrypted, so typing it needs a tick of its own. attr: data-l or data-f.
function httpConsent(attr, on, hidden) {
  return `<div class="http-consent wide"${hidden ? ' hidden' : ''}><label class="tgl"><input type="checkbox" ${attr}="allowHttp" ${on ? 'checked' : ''}> <span>Type the password on this unencrypted (http) address</span></label>
    <p class="hint warn-text">This app's address starts with http://, so the password crosses the network unencrypted and anyone on the same network could read it. Leave this off to sign in yourself, and ask IT to move the app to https.</p></div>`;
}

async function renderLogins() {
  const box = $('#logins');
  if (!box || !D) return;
  const r = await window.onetask.logins.list();
  if (!r) return;
  if (!r.keyring.ok) {
    box.innerHTML = `<div class="notice">${I.alert}<div>No system keyring is available (${esc(r.keyring.backend)}), so OneTask won't store passwords. On Linux, make sure GNOME Keyring is running and unlocked, then restart OneTask.</div></div>`;
    return;
  }
  box.innerHTML = `<div class="acct-list">${r.rows.map((row) => {
    const editing = S.settings.editAcct === row.key;
    const paused = /^Paused/.test(row.status || '');
    const summary = row.username ? `${esc(C.maskUser(row.username))}${row.hasPassword ? ' · password saved' : ' · no password'}${row.keka && row.method === 'microsoft' ? ' · uses Microsoft 365' : ''}${row.http && row.hasPassword ? ' · <span class="warn-text">unencrypted address (http)</span>' : ''}${row.moved ? ' · <span class="warn-text">app address changed: save the login again</span>' : ''}` : '<span class="faint">No saved login</span>';
    return `<div class="acct${editing ? ' editing' : ''}" data-key="${esc(row.key)}">
      <div class="ac-main"><div class="grow"><b>${esc(row.label)}</b><div class="small">${summary}</div>${paused ? `<div class="small warn-text">${esc(row.status.replace(/^Paused: /, 'Why: '))}</div>` : ''}</div>
        <span class="ar-status ${paused ? 'signin' : row.enabled ? 'ok' : 'off'}"><i aria-hidden="true"></i>${esc(paused ? 'Auto sign-in paused' : row.status || (row.enabled ? 'Auto sign-in on' : 'Auto sign-in off'))}</span>
        ${editing ? '' : `<button class="btn sm ghost" data-sact="acct-edit" data-key="${esc(row.key)}">${row.username ? 'Edit' : 'Add login'}</button>`}</div>
      ${editing ? `<div class="ac-edit">
        <label class="tgl"><input type="checkbox" data-l="enabled" ${row.enabled || !row.username ? 'checked' : ''}> <span>Sign in automatically</span></label>
        ${row.keka ? `<label class="f">Sign-in method<select data-l="method"><option value="password" ${row.method !== 'microsoft' ? 'selected' : ''}>Keka password</option><option value="microsoft" ${row.method === 'microsoft' ? 'selected' : ''}>Microsoft 365 account</option></select></label>` : ''}
        <label class="f">Username or email<input type="text" data-l="username" value="${esc(row.username)}" autocomplete="off" spellcheck="false"></label>
        <label class="f">Password<input type="password" data-l="password" autocomplete="new-password" placeholder="${row.hasPassword ? 'Saved. Type to replace it' : 'Password'}"></label>
        ${row.http ? httpConsent('data-l', row.allowHttp) : ''}
        <div class="set-actions">${row.username || row.hasPassword ? `<button class="btn danger ghost sm" data-sact="login-clear">${I.trash}<span>Remove</span></button>` : ''}<span class="sp"></span>
          <button class="btn ghost" data-sact="acct-cancel">Cancel</button><button class="btn primary" data-sact="login-save">Save login</button></div></div>` : ''}
    </div>`;
  }).join('')}</div><p class="hint">Keyring: ${esc(r.keyring.backend)}.</p>`;
  const u = $('.acct.editing [data-l="username"]', box);
  if (u) u.focus();
}

/* ------------------------------------------------------------------ boot */
function onShortcut(k) {
  if (k === 'quick-note') return openCapture({ kind: 'note', origin: 'shortcut' });
  if (k === 'task') return openCapture({ kind: 'task', origin: 'task' });
  if (k === 'search') return focusSearch();
  if (k === 'next' || k === 'prev') return switchView(k === 'next' ? 1 : -1);
  const n = Number(k);
  if (!n) return;
  const views = ['today', 'notes', ...portals().map((p) => 'portal:' + p.id)];
  if (views[n - 1]) show(views[n - 1]);
}

// Ctrl+Tab / Ctrl+Shift+Tab: the next / previous tab in sidebar order (Today, Tasks, Notes,
// then each app), wrapping around, with the tab's name shown briefly in the middle.
function switchView(dir) {
  const views = ['today', 'tasks', 'notes', ...portals().map((p) => 'portal:' + p.id)];
  let i = views.indexOf(S.view);
  if (i < 0) i = dir > 0 ? -1 : 0; // from Settings: forward starts at Today, back at the last app
  const next = views[(i + dir + views.length) % views.length];
  show(next);
  if (S.view !== next) return; // e.g. kept on a page with unsaved changes
  const p = next.startsWith('portal:') ? S.P[next.slice(7)] && S.P[next.slice(7)].p : null;
  hud(p ? p.name : { today: 'Today', tasks: 'Tasks', notes: 'Notes' }[next], p ? appIcon(p, 'sm') : I[next]);
}
function hud(text, iconHtml) {
  let h = $('#hud');
  if (!h) { h = document.createElement('div'); h.id = 'hud'; h.setAttribute('role', 'status'); document.body.appendChild(h); }
  h.innerHTML = `${iconHtml || ''}<span>${esc(text)}</span>`;
  h.classList.add('show');
  clearTimeout(hud.t);
  hud.t = setTimeout(() => h.classList.remove('show'), 700);
}

// True when a key press belongs to something else: a text field, or an app.
function notForShell(e) {
  const t = e.target;
  if (!t || !t.closest) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable || !!t.closest('.portal');
}

// Midnight: move Today to the new date without a reload.
function checkDay() {
  const d = C.ymd();
  if (d === S.today) return;
  const wasToday = S.cal.sel === S.today;
  S.today = d;
  if (wasToday) { S.cal.sel = d; S.cal.month = d.slice(0, 7); }
  if (S.view === 'today') renderToday();
  renderAfterNotes();
}

async function init() {
  if (LS.get('theme', 'dark') === 'light') document.documentElement.classList.add('light');
  try { S.cfg = await api('/api/config'); } catch (e) { document.body.innerHTML = `<p style="padding:40px">OneTask server is not reachable: ${esc(e.message)}</p>`; return; }
  // A first-time user starts with the setup guide and no apps open behind it.
  const firstRun = !!S.cfg.firstRun && !!window.OTSetup;
  if (firstRun) S.cfg.portals = [];
  applySide();
  buildPortals();
  renderSide();
  wireTips();
  $('#side').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) return show(b.dataset.view);
    const a = e.target.closest('[data-act]');
    if (a) shellAct(a.dataset.act);
  });
  $('#top').addEventListener('click', onTopClick);
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if ($('#modal-root .backdrop')) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'Slash') { e.preventDefault(); return focusSearch(); }
    if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === 'Space') { e.preventDefault(); return onShortcut('quick-note'); }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && /^Digit[1-9]$/.test(e.code)) { e.preventDefault(); return onShortcut(e.code.slice(5)); }
    if (notForShell(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openCapture({ kind: 'note', origin: 'shortcut' }); }
    else if (e.key === 't' || e.key === 'T') { e.preventDefault(); openCapture({ kind: 'task', origin: 'task' }); }
    else if (e.key === '/') { e.preventDefault(); focusSearch(); }
  });
  if (D) {
    window.onetask.on('quick-note', () => onShortcut('quick-note'));
    window.onetask.on('shortcut', (k) => onShortcut(String(k)));
    window.onetask.on('open-url', (u) => openUrl(u));
    window.onetask.on('download', (d) => onDownload(d));
    window.onetask.on('share-pick', (d) => openSharePicker(d));
    window.onetask.on('update-status', (u) => { S.upd = u; renderUpdPill(); if ($('#upd') && !$('#upd').contains(document.activeElement)) renderUpdates(); });
    window.onetask.update.status().then((r) => { if (r && r.ok) { S.upd = r; renderUpdPill(); } });
    window.onetask.on('diag-issue', () => { if ($('#diag-settings') && !$('#diag-settings').contains(document.activeElement)) renderDiagSettings(); });
    window.addEventListener('error', (e) => window.onetask.diag.pageError(`${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
    window.addEventListener('unhandledrejection', (e) => window.onetask.diag.pageError(`unhandled: ${e.reason && (e.reason.message || e.reason)}`));
    window.onetask.downloads.list().then((l) => { S.downloads = Array.isArray(l) ? l : []; renderDlBtn(); });
    const fromSel = (d, kind) => {
      const pid = portalForUrl(d.url);
      const p = pid && S.P[pid] ? S.P[pid].p : null;
      const safe = C.safeUrl(d.url, p ? p.url : '');
      openCapture({ kind, origin: kind === 'task' ? 'task' : 'selection', text: d.text, source: safe.url ? { title: safe.exact ? d.title : `${p ? p.name : 'Page'} home`, url: safe.url, portal: pid, label: p ? p.name : 'Page' } : null });
    };
    window.onetask.on('save-selection', (d) => fromSel(d, 'note'));
    window.onetask.on('save-selection-task', (d) => fromSel(d, 'task'));
    if (S.awake) window.onetask.keepAwake(true);
  }
  if (SIM) SIM.attach({ capture: (o) => openCapture(o), shortcut: onShortcut, refresh: refreshAll, state: S });
  window.addEventListener('beforeunload', (e) => { if (S.settings.dirty || S.notesUi.dirty) { e.preventDefault(); e.returnValue = ''; } });
  setInterval(() => { checkDay(); reportAppStates(); renderStatus(); if (S.view === 'today') renderAgenda(); }, 30000);
  show('today');
  if (window.OTSetup) { if (firstRun) OTSetup.open({ firstRun: true }); else OTSetup.afterReload(); }
  await loadNotes();
  renderAfterNotes();
  refreshAll();
  setInterval(refreshAll, Math.max(15, Number(S.cfg.refreshSeconds) || 60) * 1000);
}

init();
