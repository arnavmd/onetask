'use strict';
// OneTask desktop app: one window with the dashboard, notes and every portal.
// Portals run in <webview>s, each with its own saved login ("persist:" partition),
// so sites that refuse to be embedded in a web page still work here.
const { app, BrowserWindow, ipcMain, globalShortcut, shell, Menu, powerSaveBlocker, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
// A debugging port gives whoever connects full control of every signed-in app
// (and of what you type into them): refuse to start with one, unless you are
// developing OneTask (ONETASK_DEV=1).
if (process.env.ONETASK_DEV !== '1' && ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk'].some((s) => app.commandLine.hasSwitch(s))) {
  console.error('OneTask: refusing to start with a debugging port open (set ONETASK_DEV=1 when developing).');
  process.exit(1);
}
app.setName('OneTask');
// Windows: data and settings in %APPDATA%\OneTask (set before the server below loads them).
const platform = require('./platform');
platform.setupPaths(app);
const server = require('../server/server');
const { AutoLogin, reachable, keepSessionCookies } = require('./autologin');
const { Updater } = require('./updater');
// Version and install folder come from the loader (launcher/loader.js); a source checkout has neither.
const VERSION = process.env.ONETASK_VERSION || require('../package.json').version;
const INSTALL = process.env.ONETASK_INSTALL || null;
const SETTINGS_FILE = process.env.ONETASK_SETTINGS || path.join(__dirname, '..', 'config', 'settings.json');
let updater = null;

// Wayland: lets the quick-note hotkey work system-wide where the desktop supports it.
app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
// Electron advertises "document picture-in-picture" but can't open its window, so Teams'
// minimized-call window silently never appears. Hiding the feature makes Teams use its
// in-page mini call view instead (as in browsers without it).
app.commandLine.appendSwitch('disable-blink-features', 'DocumentPictureInPictureAPI');
// Calls: Chromium's automatic gain control turns your system microphone volume down
// over a call ("can't hear you"); Teams does its own level handling, so stop that.
app.commandLine.appendSwitch('disable-features', 'WebRtcAllowInputVolumeAdjustment');
// Calls: keep Teams running at full speed when OneTask isn't the front window, e.g.
// while you share your screen and present another app.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.setName('OneTask');

const DATA_DIR = process.env.ONETASK_DATA || path.join(__dirname, '..', 'data');
const BOUNDS_FILE = path.join(DATA_DIR, 'window.json');
// Diagnostics: structured logs in data/logs/ (see diag.js) and the call watcher.
const { Diag, redact } = require('./diag');
const { CallWatch } = require('./callwatch');
const RTC_HOOK = require('./rtc-hook');
const diag = new Diag(DATA_DIR);
const calls = new CallWatch(diag, () => app);
const { AppWatch } = require('./appwatch');
let quitting = false; // set on before-quit, so shutdown isn't logged as crashes
// Every app (built in or added in Settings): status, its own failing requests, downloads, loads, memory.
const apps = new AppWatch(diag, { portals: () => portalList(), appRef: () => app, webContents: require('electron').webContents, portalOf });
diag.describe = (portal) => apps.kind(portal);
calls.nameOf = (p) => apps.name(p);
// Microsoft Teams refuses browsers it doesn't recognise: present a plain Chrome user agent.
const cleanUA = (ua) => ua.replace(/\s?(Electron|onetask|OneTask)\/\S+/g, '');
// Permissions portals may use. Notifications are deliberately refused: the dashboard replaces them.
// 'speaker-selection' lets Teams send sound to the speaker or headset you pick.
const ALLOWED = new Set(['media', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write', 'display-capture', 'pointerLock', 'speaker-selection']);
// Blocked requests are logged once each (permission and site only), so a missing one
// that breaks something in an app can be found in the journal.
const deniedSeen = new Set();
function permitted(wc, perm, origin) {
  if (ALLOWED.has(perm)) return true;
  let host = '';
  try { host = new URL(origin || (wc && wc.getURL()) || '').host; } catch { /* ignore */ }
  const key = `${perm} ${host}`;
  if (!deniedSeen.has(key)) {
    deniedSeen.add(key);
    console.log(`permission blocked: ${key}`);
    diag.info('perm', 'blocked', `Blocked the "${perm}" permission for ${host || 'a page'}`, { perm, host });
  }
  return false;
}
// Pop-ups to these hosts are sign-in windows and must stay attached to the portal's session.
const AUTH_HOSTS = /(^|\.)(microsoftonline\.com|microsoft\.com|live\.com|office\.com|cloud\.microsoft|msauth\.net|msftauth\.net|keka\.com|google\.com|okta\.com)$/i;

let win = null;
let base = '';
let awakeId = null;
let hotkey = '';
let hotkeyRegistered = false;
let autoLogin = null;
const portalSessions = new Set();

/* ---------------------------------------------------------------- downloads
   Files from any app (or OneTask's own exports) are saved where you choose in a Save
   dialog (default), or straight to your default folder if you turn asking off in
   Settings, and are listed in the header's Downloads menu. The list keeps only the
   file name, its folder path, the site's host and which app it came from: never the
   full download address, which can carry sign-in tokens. */
const DL_FILE = path.join(DATA_DIR, 'downloads.json');
const DL_KEEP = 200;
const DLP_FILE = path.join(DATA_DIR, 'download-settings.json');
const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
function systemDownloads() {
  try { return app.getPath('downloads'); } catch { return path.join(require('os').homedir(), 'Downloads'); }
}
// { ask: true|false, dir: '' (= system Downloads folder) or an absolute folder path }
function dlPrefs() {
  let p = {};
  try { p = JSON.parse(fs.readFileSync(DLP_FILE, 'utf8')) || {}; } catch { /* defaults */ }
  return { ask: p.ask !== false, dir: typeof p.dir === 'string' && path.isAbsolute(p.dir) ? p.dir : '' };
}
function saveDlPrefs(p) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DLP_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ ask: !!p.ask, dir: p.dir || '' }), { mode: 0o600 });
  fs.renameSync(tmp, DLP_FILE);
}
// The folder new downloads start in. A custom folder that has gone missing falls back
// to the system Downloads folder rather than failing the download.
function dlFolder() {
  const p = dlPrefs();
  return p.dir && isDir(p.dir) ? p.dir : systemDownloads();
}
const dlActive = new Map();      // id -> DownloadItem
const dlReserved = new Set();    // paths chosen for downloads still in progress
const dlSessions = new WeakSet();
let downloads = [];
try { downloads = JSON.parse(fs.readFileSync(DL_FILE, 'utf8')).filter((d) => d && d.id && d.path); } catch { downloads = []; }
// Anything still "in progress" from a previous run was cut off when OneTask closed.
downloads.forEach((d) => { if (d.state === 'progressing' || d.state === 'paused') d.state = 'interrupted'; });

function saveDownloads() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DL_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(downloads.slice(0, DL_KEEP)), { mode: 0o600 });
    fs.renameSync(tmp, DL_FILE);
  } catch { /* the list is a convenience; the files themselves are already saved */ }
}
const dlView = (d) => ({ ...d, exists: d.state === 'completed' ? fs.existsSync(d.path) : undefined });
function pushDownload(d) { send('download', dlView(d)); }

function uniquePath(dir, name) {
  const clean = String(name || 'download').replace(/[\/\0]/g, '_').replace(/^\.+/, '').slice(0, 200) || 'download';
  const m = clean.match(/^(.*?)((?:\.tar)?\.[^.\s]{1,8})?$/);
  const stem = m[1] || 'download';
  const ext = m[2] || '';
  for (let i = 0; i < 1000; i++) {
    const f = path.join(dir, i ? `${stem} (${i})${ext}` : `${stem}${ext}`);
    if (!dlReserved.has(f) && !fs.existsSync(f)) return f;
  }
  return path.join(dir, `${stem} ${Date.now()}${ext}`);
}
function hostOf(url) {
  try { const u = new URL(url); if (u.protocol === 'blob:') return new URL(u.pathname).host; return u.host; } catch { return ''; }
}
// "persist:jira" is stored under …/Partitions/jira.
function portalOf(ses) {
  const sp = ses.storagePath || '';
  return path.basename(path.dirname(sp)) === 'Partitions' ? path.basename(sp) : '';
}

/* --------------------------------------------------------- screen sharing
   Electron refuses getDisplayMedia() ("Share" in Teams) unless the app says what to
   share. On Wayland, desktopCapturer opens the desktop's own "Share screen" picker and
   returns only what you pick there. On Windows (and X11) it returns every screen and
   window, so OneTask shows its own picker with previews first. Nothing is ever shared
   without that choice. */
let shareReq = 0;
function pickSource(list) {
  // The OneTask window shows the picker; the answer comes back on "share-picked".
  if (!win || win.isDestroyed()) return Promise.resolve(null);
  const id = String(++shareReq);
  focusWindow();
  win.webContents.focus();
  send('share-pick', { id, win32: platform.WIN, sources: list.map((x) => ({ id: x.id, name: String(x.name || '').slice(0, 80), screen: x.id.startsWith('screen:'), thumb: x.thumbnail && !x.thumbnail.isEmpty() ? x.thumbnail.toDataURL() : '' })) });
  return new Promise((resolve) => {
    const done = (choice) => { ipcMain.removeListener('share-picked', on); clearTimeout(t); resolve(choice); };
    const on = (e, rid, choice) => { if (e.sender === win.webContents && rid === id) done(choice); };
    const t = setTimeout(() => done(null), 120000);
    ipcMain.on('share-picked', on);
  });
}
const shareSessions = new WeakSet();
function allowScreenShare(ses) {
  if (shareSessions.has(ses)) return;
  shareSessions.add(ses);
  ses.setDisplayMediaRequestHandler(async (_request, callback0) => {
    // Answer once. Declining (callback with no video) throws in Electron 45 but still refuses.
    let replied = false;
    const callback = (x) => { if (replied) return; replied = true; try { callback0(x); } catch { /* refused */ } };
    diag.debug('share', 'share.asked', 'An app asked to share the screen', {}, { portal: portalOf(ses) });
    try {
      const { desktopCapturer, dialog } = require('electron');
      const linux = process.platform === 'linux';
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: linux ? { width: 0, height: 0 } : { width: 320, height: 180 } });
      diag.info('share', 'share.request', `Screen share requested: ${sources.length} screen(s)/window(s) offered`, { sources: sources.length, platform: process.platform }, { portal: portalOf(ses) });
      if (!sources.length) return callback({}); // picker cancelled
      let pick = sources[0];
      let audio = false;
      if (sources.length > 1) {
        const list = sources.slice(0, 30);
        const choice = await pickSource(list);
        if (!choice && !win) {
          const r = await dialog.showMessageBox({ type: 'question', title: 'Share your screen', message: 'What do you want to share?', buttons: [...list.slice(0, 12).map((x) => (x.name || 'Screen').slice(0, 60)), 'Cancel'], cancelId: Math.min(12, list.length), noLink: true });
          pick = list[r.response];
        } else {
          pick = choice && list.find((x) => x.id === choice.id);
          audio = !!(choice && choice.audio);
        }
        if (!pick) { diag.info('share', 'share.cancelled', 'Screen share cancelled in the picker', {}, { portal: portalOf(ses) }); return callback({}); }
      }
      diag.info('share', 'share.chosen', `Sharing ${pick.id.startsWith('screen:') ? 'a screen' : 'a window'}${audio ? ' with sound' : ''}`, { kind: pick.id.startsWith('screen:') ? 'screen' : 'window', audio }, { portal: portalOf(ses) });
      // Windows can also share the computer's sound ("loopback"), when you ticked it.
      callback(audio && platform.WIN ? { video: pick, audio: 'loopback' } : { video: pick });
    } catch (e) {
      console.error('screen share failed:', e && e.message);
      diag.warn('share', 'share.failed', `Screen share failed: ${String((e && e.message) || e).slice(0, 160)}`, {}, { portal: portalOf(ses) });
      callback({});
    }
  });
}

/* ------------------------------------------------------------ diagnostics */
// The call-statistics hook goes into app pages only, before their own scripts run.
function addRtcPreload(ses) {
  const filePath = path.join(__dirname, 'rtc-preload.js');
  try {
    if (typeof ses.registerPreloadScript === 'function') ses.registerPreloadScript({ type: 'frame', id: 'onetask-rtc', filePath });
    else ses.setPreloads([...ses.getPreloads(), filePath]);
  } catch (e) { diag.warn('app', 'rtc.preload.failed', `Call statistics unavailable for ${portalOf(ses)}: ${e.message}`); }
}
ipcMain.on('ot-rtc-hook', (e) => { e.returnValue = diag.enabled ? RTC_HOOK : ''; });

// Crashes, hangs and failed loads of any page (an app, a pop-up, or OneTask itself).
function watchPage(contents, name) {
  // the app's name from Settings in messages ("Helpdesk failed to load"), its id in "portal"
  const label = () => (name === 'OneTask' ? 'OneTask' : `${apps.name(name)}${/ pop-up$/.test(name) ? ' pop-up' : ''}`);
  // A page closing normally, or anything ending while OneTask itself shuts down, is not a crash.
  contents.on('render-process-gone', (_e, d) => { if (!quitting && d.reason !== 'clean-exit') diag.error('renderer', 'crashed', `The ${label()} page crashed (${d.reason})`, { reason: d.reason, exitCode: d.exitCode }, { portal: name }); });
  contents.on('unresponsive', () => { contents.otHang = Date.now(); diag.warn('renderer', 'unresponsive', `The ${label()} page stopped responding (frozen)`, { inCall: calls.inCall() }, { portal: name }); });
  contents.on('responsive', () => {
    if (!contents.otHang) return;
    const sec = Math.round((Date.now() - contents.otHang) / 1000);
    contents.otHang = 0;
    diag.info('renderer', 'responsive', `The ${label()} page responded again after ${sec} s`, { seconds: sec }, { portal: name });
  });
  contents.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (isMain && code !== -3) diag.warn('app', 'load.failed', `${label()} failed to load: ${desc}`, { code, host: hostOf(url) }, { portal: name, every: 60000 });
  });
  // Page errors are kept only during calls (short, with addresses and tokens removed).
  contents.on('console-message', (e, lvl, msg, line, source) => {
    const level = typeof lvl === 'number' ? lvl : e.level;
    if (!(level === 3 || level === 'error')) return;
    const text = typeof msg === 'string' ? msg : e.message;
    // Outside calls: counted per app and summarised every 10 minutes.
    if (!calls.inCall()) { if (name !== 'OneTask') apps.scriptError(name, redact(text, 160)); return; }
    diag.debug('renderer', 'console.error', redact(text, 200), { src: hostOf(typeof source === 'string' ? source : e.sourceId || '') }, { portal: name, every: 10000 });
  });
}

function watchDownloads(ses) {
  if (dlSessions.has(ses)) return;
  dlSessions.add(ses);
  ses.on('will-download', (_e, item) => {
    const prefs = dlPrefs();
    const dir = dlFolder();
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
    let file = '';
    if (prefs.ask) {
      // Electron shows the Save dialog itself once this handler returns. Cancelling it
      // cancels the download, which then leaves no trace in the list.
      item.setSaveDialogOptions({ title: 'Save file', defaultPath: uniquePath(dir, item.getFilename()) });
    } else {
      file = uniquePath(dir, item.getFilename());
      item.setSavePath(file);
      dlReserved.add(file);
    }
    const d = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: file ? path.basename(file) : String(item.getFilename() || 'download'), path: file,
      host: hostOf(item.getURL()), portal: portalOf(ses),
      state: 'progressing', received: 0, total: item.getTotalBytes() || 0, at: Date.now(),
    };
    dlActive.set(d.id, item);
    let listed = false;
    // A download joins the list once it has a place on disk (straight away, or after
    // the Save dialog).
    const list = () => {
      if (listed) return true;
      const sp = item.getSavePath();
      if (!sp) return false;
      d.path = sp;
      d.name = path.basename(sp);
      listed = true;
      downloads.unshift(d);
      if (downloads.length > DL_KEEP) downloads.length = DL_KEEP;
      return true;
    };
    if (list()) pushDownload(d);
    let last = 0;
    item.on('updated', (_ev, state) => {
      d.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      d.received = item.getReceivedBytes();
      d.total = item.getTotalBytes() || d.total;
      const fresh = !listed;
      if (!list()) return;
      // Chromium can stop a broken download as "interrupted" without ever finishing it.
      if (d.state === 'interrupted' && !d.failLogged) { d.failLogged = true; d.done = Date.now(); saveDownloads(); apps.download(d); }
      if (fresh || Date.now() - last > 400) { last = Date.now(); pushDownload(d); }
    });
    item.once('done', (_ev, state) => {
      dlActive.delete(d.id);
      if (file) dlReserved.delete(file);
      if (!list()) return; // Save dialog cancelled: nothing was downloaded
      d.state = state; // completed | cancelled | interrupted
      d.received = item.getReceivedBytes();
      d.total = item.getTotalBytes() || d.received;
      d.done = Date.now();
      saveDownloads();
      pushDownload(d);
      if (!(state === 'interrupted' && d.failLogged)) apps.download(d);
    });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // "start.sh --capture" (or --task) from a desktop keyboard shortcut opens Capture in
  // the running window. Ubuntu's Wayland desktop does not let apps grab keys system-wide.
  app.on('second-instance', (_e, argv) => { focusWindow(); launchAction(argv); });
  app.whenReady().then(boot).catch((e) => {
    console.error(e);
    // A freshly installed version that fails to start: the loader goes back to the previous one.
    if (process.env.ONETASK_INSTALL) {
      // require.main is the loader (launcher/loader.js) on Linux and Windows alike.
      try { if (require.main && typeof require.main.exports.failedOnTrial === 'function' && require.main.exports.failedOnTrial()) return; } catch { /* ignore */ }
    }
    require('electron').dialog.showErrorBox('OneTask could not start', String(e.message || e));
    app.quit();
  });
}

function launchAction(argv) {
  if (argv.includes('--capture')) send('quick-note');
  else if (argv.includes('--task')) send('shortcut', 'task');
}

function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function startDiagnostics() {
  const { powerMonitor } = require('electron');
  diag.info('app', 'start', `OneTask ${VERSION} started`, {
    version: VERSION, install: INSTALL ? 'installed' : 'source',
    electron: process.versions.electron, chrome: process.versions.chrome, os: `${require('os').release()}`,
    session: process.env.XDG_SESSION_TYPE || '', memTotalMB: Math.round(require('os').totalmem() / 1048576), cpus: require('os').cpus().length,
  });
  ['suspend', 'resume', 'lock-screen', 'unlock-screen', 'on-ac', 'on-battery'].forEach((ev) => powerMonitor.on(ev, () => diag.info('system', `power.${ev}`, { suspend: 'Laptop went to sleep', resume: 'Laptop woke up', 'lock-screen': 'Screen locked', 'unlock-screen': 'Screen unlocked', 'on-ac': 'Charger connected', 'on-battery': 'Running on battery' }[ev], { inCall: calls.inCall() })));
  setTimeout(() => { try { diag.info('gpu', 'gpu.status', 'Graphics acceleration status', app.getGPUFeatureStatus()); } catch { /* ignore */ } }, 20000);
  if (process.env.ONETASK_ROLLED_BACK) {
    try { const rb = JSON.parse(process.env.ONETASK_ROLLED_BACK); diag.error('app', 'update.rolledback', `OneTask ${rb.from} did not start properly, so OneTask went back to ${rb.to}`, rb); } catch { /* ignore */ }
  }
  diag.onIssue((e) => send('diag-issue', e));
  calls.start();
  apps.start();
  app.on('before-quit', () => { quitting = true; diag.info('app', 'quit', 'OneTask closed'); });
}

async function boot() {
  startDiagnostics();
  app.userAgentFallback = cleanUA(app.userAgentFallback);
  autoLogin = new AutoLogin(DATA_DIR);
  let srv = await server.start();
  // Linux: the server service may still run another version (just updated or rolled back).
  if (srv.reused && srv.version !== VERSION && INSTALL && !platform.WIN) srv = await restartServer(srv.port);
  const { port } = srv;
  base = `http://127.0.0.1:${port}`;
  startUpdater();
  watchDownloads(require('electron').session.defaultSession);
  createWindow();
  watchHealth();
  if (platform.WIN) { platform.startMenuShortcut(app, shell, diag); platform.autostart(app); platform.scheduleBackups(diag); }
  hotkey = server.loadSettings().quickNoteHotkey || 'CommandOrControl+Shift+Space';
  try {
    hotkeyRegistered = globalShortcut.register(hotkey, () => { focusWindow(); send('quick-note'); });
  } catch { hotkeyRegistered = false; }
  // On Wayland, register() reports success even where the desktop never delivers the key
  // (GNOME before 48 has no global-shortcuts portal), so don't claim it works there.
  if (process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland') hotkeyRegistered = false;
  if (process.argv.includes('--capture') || process.argv.includes('--task')) {
    win.webContents.once('did-finish-load', () => setTimeout(() => launchAction(process.argv), 1500));
  }
}

async function restartServer(port) {
  diag.info('app', 'server.restart', `Restarting the OneTask server to run ${VERSION}`, {});
  await new Promise((r) => require('child_process').execFile('systemctl', ['--user', 'restart', 'onetask.service'], () => r()));
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { const j = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json(); if (j.version === VERSION) return { port, reused: true, version: j.version }; } catch { /* starting */ }
  }
  diag.warn('app', 'server.version', `The OneTask server is not running ${VERSION}; some data may look old until it restarts`, {});
  return { port, reused: true };
}

function startUpdater() {
  let pub = '';
  try { pub = fs.readFileSync(path.join(__dirname, '..', 'config', 'update-key.pem'), 'utf8'); } catch { /* no key: updates refused */ }
  const cfg = { ...(server.loadSettings().update || {}) };
  if (process.env.ONETASK_UPDATE_FEED) cfg.feed = process.env.ONETASK_UPDATE_FEED;   // tests, or a company mirror
  updater = new Updater({
    app, diag, version: VERSION, versionDir: path.join(__dirname, '..'), install: INSTALL, config: cfg, publicKey: pub,
    getToken: () => ((autoLogin.store.read()['github-token'] || {}).token || ''), inCall: () => calls.inCall(),
    dataDir: DATA_DIR, settingsFile: SETTINGS_FILE,
  });
  updater.onChange((st) => send('update-status', st));
  updater.schedule();
}

// Up and drawing for 20 s: this version works, so it's no longer on trial (see launcher/state.js).
function watchHealth() {
  win.webContents.once('did-finish-load', () => setTimeout(() => {
    try { if (updater) updater.markHealthy(); } catch (e) { diag.warn('app', 'update.health', `Could not record a good start: ${e.message}`, {}); }
  }, 20000));
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function loadBounds() {
  try { return JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8')); } catch { return { width: 1500, height: 940, maximized: true }; }
}

function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width || 1500, height: b.height || 940, minWidth: 900, minHeight: 600,
    title: 'OneTask', backgroundColor: '#0b0f17', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, platform.WIN && fs.existsSync(path.join(__dirname, 'icon.ico')) ? 'icon.ico' : 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), webviewTag: true, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadURL(base + '/');

  const saveBounds = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(BOUNDS_FILE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
    } catch { /* not important */ }
  };
  win.on('close', saveBounds);
  win.on('closed', () => { win = null; });

  // The OneTask page itself never navigates away; links open in the browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(base)) { e.preventDefault(); openExternal(url); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(base + '/api/export')) return { action: 'allow' };
    openExternal(url);
    return { action: 'deny' };
  });
  // Portal tabs get no Node access and no preload, whatever the page asks for.
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    prefs.backgroundThrottling = false;
    if (!/^https?:\/\//i.test(params.src || '')) e.preventDefault();
  });
  win.webContents.on('before-input-event', (e, input) => handleKeys(e, input, false));
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

// Keys that should work even while a portal tab has the keyboard.
// OneTask's shortcuts reaching the app are logged (debug level, at most every 2 s each), so a
// shortcut that "does nothing" can be told apart from one that never arrived.
const keyLog = (what, inPortal) => diag.debug('app', 'shortcut', `${what} pressed ${inPortal ? 'inside an app' : 'in OneTask'}`, { key: what, inApp: inPortal }, { every: 2000, key: `shortcut.${what}` });

function handleKeys(e, input, inPortal) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  // Ctrl+Tab / Ctrl+Shift+Tab: next / previous tab (Today, Tasks, Notes, then each app), from anywhere.
  if (ctrl && !input.alt && input.code === 'Tab') {
    e.preventDefault();
    if (inPortal) win.webContents.focus();
    send('shortcut', input.shift ? 'prev' : 'next');
    keyLog(input.shift ? 'Ctrl+Shift+Tab' : 'Ctrl+Tab', inPortal);
    return;
  }
  if (input.alt && !ctrl && !input.shift && input.code === 'Slash') keyLog('Alt+/', inPortal);
  // Always handled inside an app too: a global hotkey, where it works, takes the key before this sees it.
  if (ctrl && input.shift && !input.alt && input.code === 'Space') { e.preventDefault(); focusWindow(); win.webContents.focus(); send('quick-note'); return; }
  if (inPortal && ctrl && !input.shift && !input.alt && /^Digit[1-9]$/.test(input.code)) { e.preventDefault(); send('shortcut', input.code.slice(5)); return; }
  // Alt+/ opens OneTask's search from inside an app (no common app or browser uses it).
  if (inPortal && input.alt && !ctrl && !input.shift && input.code === 'Slash') { e.preventDefault(); focusWindow(); win.webContents.focus(); send('shortcut', 'search'); return; }
  if (inPortal && input.key === 'F5') { e.preventDefault(); e.sender.reload(); }
}

app.on('session-created', (ses) => {
  ses.setUserAgent(cleanUA(ses.getUserAgent()));
  // Portal tabs use their own persistent sessions: keep their logins across restarts.
  if (ses.isPersistent() && ses !== require('electron').session.defaultSession) { keepSessionCookies(ses); portalSessions.add(ses); addRtcPreload(ses); apps.watchSession(ses, portalOf(ses)); }
  watchDownloads(ses);
  allowScreenShare(ses);
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(permitted(wc, perm, details && (details.requestingUrl || details.securityOrigin))));
  ses.setPermissionCheckHandler((wc, perm, origin) => permitted(wc, perm, origin));
});

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview' && contents.getType() !== 'window') return;
  const isPortal = contents.getType() === 'webview';

  contents.setWindowOpenHandler(({ url, disposition }) => {
    let host = '';
    try { host = new URL(url).host; } catch { return { action: 'deny' }; }
    // Real pop-up windows (sign-in, Teams meeting windows) stay in the app with the same login.
    if (disposition === 'new-window' || AUTH_HOSTS.test(host) && disposition !== 'foreground-tab') {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 1000, height: 760, parent: win || undefined } };
    }
    // Ordinary "open in new tab" links: show them in the matching portal tab, or in your browser.
    send('open-url', url);
    return { action: 'deny' };
  });

  {
    const ses = contents.session;
    const pid = ses && ses !== require('electron').session.defaultSession ? portalOf(ses) : '';
    const name = pid ? (isPortal ? pid : `${pid} pop-up`) : 'OneTask';
    watchPage(contents, name);
    if (pid) calls.add(contents, isPortal ? pid : `${pid}-popup`);
    if (pid && isPortal) apps.watchLoads(contents, pid);
  }
  if (!isPortal) return;
  contents.on('before-input-event', (e, input) => handleKeys(e, input, true));
  contents.on('context-menu', (_ev, p) => {
    const items = [];
    if (p.selectionText && p.selectionText.trim()) {
      items.push({ label: 'Save selection as note', click: () => { focusWindow(); send('save-selection', { text: p.selectionText.trim(), url: p.pageURL, title: contents.getTitle() }); } });
      items.push({ label: 'Save selection as task', click: () => { focusWindow(); send('save-selection-task', { text: p.selectionText.trim().slice(0, 300), url: p.pageURL, title: contents.getTitle() }); } });
      items.push({ type: 'separator' });
    }
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' });
    else if (p.selectionText) items.push({ role: 'copy' }, { type: 'separator' });
    if (p.linkURL) {
      items.push({ label: 'Open link in your browser', click: () => openExternal(p.linkURL) });
      items.push({ label: 'Copy link address', click: () => require('electron').clipboard.writeText(p.linkURL) });
      items.push({ type: 'separator' });
    }
    const h = contents.navigationHistory;
    items.push(
      { label: 'Back', enabled: h.canGoBack(), click: () => h.goBack() },
      { label: 'Forward', enabled: h.canGoForward(), click: () => h.goForward() },
      { label: 'Reload', click: () => contents.reload() },
      { type: 'separator' },
      { label: 'Note about this page', click: () => { focusWindow(); send('save-selection', { text: '', url: p.pageURL, title: contents.getTitle() }); } },
      { label: 'Task about this page', click: () => { focusWindow(); send('save-selection-task', { text: '', url: p.pageURL, title: contents.getTitle() }); } },
      { label: 'Open page in your browser', click: () => openExternal(p.pageURL) },
    );
    Menu.buildFromTemplate(items).popup();
  });
});

ipcMain.handle('capture', async (e, id) => {
  if (!win || e.sender !== win.webContents) return null;
  const wc = webContents.fromId(id);
  if (!wc || wc.isDestroyed() || wc.getType() !== 'webview') return null;
  const img = await wc.capturePage();
  if (img.isEmpty()) return null;
  return 'data:image/jpeg;base64,' + img.resize({ width: 520 }).toJPEG(72).toString('base64');
});

ipcMain.handle('keep-awake', (_e, on) => {
  if (on && awakeId === null) awakeId = powerSaveBlocker.start('prevent-display-sleep');
  if (!on && awakeId !== null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
  return awakeId !== null;
});

ipcMain.handle('open-external', (_e, url) => openExternal(url));

// ---- saved logins / auto sign-in (only the OneTask window may ask) ----
const fromHost = (e) => win && e.sender === win.webContents;
const portalList = () => server.loadSettings().portals.filter((p) => p.enabled !== false);
ipcMain.handle('reachable', (e, url) => (fromHost(e) ? reachable(String(url)) : false));
ipcMain.handle('logins-list', (e) => (fromHost(e) ? autoLogin.list(portalList()) : null));
ipcMain.handle('logins-save', (e, key, data) => {
  if (!fromHost(e)) return null;
  // Tie the login to the app's current address (not the Microsoft one: that is only typed on Microsoft's sign-in sites).
  const p = portalList().find((x) => x.id === String(key));
  const origin = String(key) !== 'microsoft' && p ? new URL(p.url).origin : null;
  try { autoLogin.save(String(key), data || {}, origin); return { ok: true }; } catch (err) { return { error: err.message }; }
});
ipcMain.handle('logins-clear', (e, key) => { if (fromHost(e)) autoLogin.clear(String(key)); return { ok: true }; });
ipcMain.handle('login-ok', (e, pid) => { if (fromHost(e)) autoLogin.loginOk(String(pid)); });
ipcMain.handle('auto-login', async (e, pid, wcId, retry) => {
  if (!fromHost(e)) return null;
  const portal = portalList().find((p) => p.id === pid);
  const wc = webContents.fromId(Number(wcId));
  if (!portal || !wc || wc.isDestroyed() || wc.getType() !== 'webview' || wc.hostWebContents !== win.webContents) return { skipped: 'invalid' };
  if (retry === true) autoLogin.retry(pid);
  const r = await autoLogin.run(portal, wc);
  apps.autoLogin(pid, r);
  return r;
});
ipcMain.handle('downloads-list', () => downloads.map(dlView));
// Acts only on entries in the list above: the page never passes a file path.
ipcMain.handle('download-act', async (_e, id, act) => {
  if (act === 'folder') return shell.openPath(dlFolder());
  if (act === 'clear') { downloads = downloads.filter((x) => dlActive.has(x.id)); saveDownloads(); return true; }
  const d = downloads.find((x) => x.id === String(id));
  if (!d) return false;
  if (act === 'open') return d.state === 'completed' && fs.existsSync(d.path) ? (await shell.openPath(d.path)) || true : false;
  if (act === 'show') { if (fs.existsSync(d.path)) shell.showItemInFolder(d.path); else shell.openPath(path.dirname(d.path)); return true; }
  if (act === 'cancel') { const it = dlActive.get(d.id); if (it) it.cancel(); return true; }
  if (act === 'remove') { if (dlActive.has(d.id)) return false; downloads = downloads.filter((x) => x !== d); saveDownloads(); return true; }
  return false;
});
ipcMain.handle('download-prefs', () => {
  const p = dlPrefs();
  return { ask: p.ask, dir: p.dir, folder: dlFolder(), system: systemDownloads(), missing: !!p.dir && !isDir(p.dir) };
});
ipcMain.handle('download-prefs-set', (_e, patch) => {
  const p = dlPrefs();
  if (patch && typeof patch.ask === 'boolean') p.ask = patch.ask;
  if (patch && patch.reset) p.dir = '';
  saveDlPrefs(p);
  return true;
});
// The folder is only ever set from a folder picker shown here, never from a path the page sends.
ipcMain.handle('download-pick-folder', async () => {
  const r = await require('electron').dialog.showOpenDialog(win, { title: 'Default download folder', defaultPath: dlFolder(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
  const p = dlPrefs();
  p.dir = r.filePaths[0] === systemDownloads() ? '' : r.filePaths[0];
  saveDlPrefs(p);
  return r.filePaths[0];
});
ipcMain.handle('diag-state', () => ({ enabled: diag.enabled, dir: diag.dir, recent: diag.recent(40), inCall: calls.inCall() }));
ipcMain.handle('diag-set', (_e, on) => { diag.setEnabled(!!on); return diag.enabled; });
// App status changes seen by the OneTask page: not reachable, sign-in, read failed, stale, working again.
ipcMain.on('diag-app-state', (e, pid, code, detail) => {
  if (!fromHost(e) || !['ok', 'offline', 'signin', 'error', 'stale', 'never', 'browser'].includes(code)) return;
  apps.state(String(pid), code, redact(String(detail || ''), 200));
});
ipcMain.handle('diag-report', (_e, note) => calls.snapshot(redact(String(note || ''), 200)));
ipcMain.handle('diag-open', () => shell.openPath(diag.dir));
ipcMain.on('diag-page-error', (_e, msg) => diag.warn('app', 'page.error', `OneTask page error: ${redact(String(msg || ''), 200)}`, {}, { portal: 'OneTask', every: 30000 }));
app.on('child-process-gone', (_e, d) => {
  if (quitting) return; // helpers ending during shutdown (seen: GPU "launch-failed" after Quit)
  const bad = d.reason !== 'clean-exit';
  diag.log(bad ? 'error' : 'info', d.type === 'GPU' ? 'gpu' : 'app', 'process.gone', `${d.name || d.serviceName || d.type} process ended: ${d.reason}`, { type: d.type, reason: d.reason, exitCode: d.exitCode, service: d.serviceName || '' });
});
ipcMain.handle('info', () => ({
  hotkey: hotkey.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl'), registered: hotkeyRegistered, captureCmd: path.join(INSTALL || path.join(__dirname, '..'), 'capture.sh'),
  platform: process.platform, dataDir: DATA_DIR, settingsFile: SETTINGS_FILE, version: VERSION, install: INSTALL,
  userData: app.getPath('userData'), backupDir: platform.WIN ? platform.backupDir() : path.join(require('os').homedir(), 'onetask-backups'),
}));
// Updates (electron/updater.js). The page only asks; the main process checks signatures and installs.
const upd = (fn) => async (e, ...a) => {
  if (!fromHost(e) || !updater) return null;
  try { return { ok: true, ...(await fn(...a)) }; } catch (err) { return { error: String(err.message || err) }; }
};
ipcMain.handle('update-status', upd(() => updater.status()));
ipcMain.handle('update-check', upd(() => updater.check({ manual: true })));
ipcMain.handle('update-install', upd(() => updater.installLatest()));
ipcMain.handle('update-rollback', upd(() => updater.rollback()));
ipcMain.handle('update-install-file', upd(async () => {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(win, { title: 'Install a OneTask update package', filters: [{ name: 'OneTask update', extensions: ['zip'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  return updater.installFile(r.filePaths[0]);
}));
// A GitHub token, only needed while the release repository is private. Kept with the saved logins (encrypted).
ipcMain.handle('update-token', upd((token) => {
  const creds = autoLogin.store.read();
  if (typeof token === 'string' && token.trim()) creds['github-token'] = { token: token.trim(), savedAt: new Date().toISOString() };
  else if (token === null) delete creds['github-token'];
  if (token !== undefined) autoLogin.store.write(creds);
  return { hasToken: !!creds['github-token'] };
}));
// Windows: "Start OneTask when I sign in to Windows".
ipcMain.handle('autostart', (e, on) => (fromHost(e) ? platform.autostart(app, typeof on === 'boolean' ? on : undefined) : null));

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => { for (const ses of portalSessions) ses.cookies.flushStore().catch(() => {}); });
app.on('window-all-closed', () => app.quit());
