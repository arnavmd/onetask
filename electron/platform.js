'use strict';
// What differs between Linux and Windows. Linux behaviour is unchanged: OneTask runs from its
// folder (~/onetask) with data/ and config/settings.json beside the code, started by start.sh and
// systemd, backed up by backup.sh.
//
// Windows (and any packaged build):
//   - data and settings live in the user's profile, %APPDATA%\OneTask\data and ...\settings.json,
//     because the program folder can be read-only and is replaced by a new version
//   - a Start menu shortcut is made on first start, and OneTask starts when you sign in to
//     Windows (a switch in Settings > General)
//   - Ctrl+Shift+Space works from anywhere: Windows lets apps register system-wide keys
//   - weekly zip backups like backup.sh: %USERPROFILE%\OneTask-backups\weekly-YYYYMMDD.zip,
//     a new one every 7 days, each kept 7 days, never deleting the newest (made by
//     zipwriter.js, not PowerShell)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeZip, listFiles } = require('./zipwriter');

const WIN = process.platform === 'win32';
const APP_ID = 'com.onetask.desktop';
const DAY = 86400000;

// Must run before ../server/server is required: the server reads these when it loads.
function setupPaths(app) {
  if (WIN) app.setAppUserModelId(APP_ID); // taskbar grouping and the Start menu shortcut
  if (!(WIN || app.isPackaged)) return;
  const ud = app.getPath('userData');
  if (!process.env.ONETASK_DATA) process.env.ONETASK_DATA = path.join(ud, 'data');
  if (!process.env.ONETASK_SETTINGS) process.env.ONETASK_SETTINGS = path.join(ud, 'settings.json');
  fs.mkdirSync(process.env.ONETASK_DATA, { recursive: true });
}

/* ------------------------------------------------------- start-up on Windows */
const prefsFile = () => path.join(process.env.ONETASK_DATA || '.', 'windows.json');
function readPrefs() { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } }
function writePrefs(p) { try { fs.writeFileSync(prefsFile(), JSON.stringify(p, null, 2)); } catch { /* ignore */ } }

// "Start OneTask when I sign in to Windows": on unless you turned it off.
function autostart(app, on) {
  if (!WIN || !app.isPackaged) return { available: false, on: false };
  const p = readPrefs();
  if (typeof on === 'boolean') { p.autostart = on; writePrefs(p); }
  const want = p.autostart !== false;
  try { app.setLoginItemSettings({ openAtLogin: want, path: process.execPath }); } catch { /* ignore */ }
  return { available: true, on: want };
}

// A Start menu entry (search "OneTask" or pin it to the taskbar from there). Made again if the
// OneTask folder was moved.
function startMenuShortcut(app, shell, diag) {
  if (!WIN || !app.isPackaged) return;
  const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'OneTask.lnk');
  const icon = path.join(__dirname, 'icon.ico');
  let op = 'create';
  if (fs.existsSync(lnk)) {
    try { if (shell.readShortcutLink(lnk).target === process.execPath) return; } catch { /* unreadable: replace */ }
    op = 'replace';
  }
  const ok = shell.writeShortcutLink(lnk, op, { target: process.execPath, description: 'OneTask', icon: fs.existsSync(icon) ? icon : process.execPath, iconIndex: 0, appUserModelId: APP_ID });
  if (diag) diag.info('app', 'windows.shortcut', ok ? 'Added OneTask to the Start menu' : 'Could not add OneTask to the Start menu', { op, ok });
}

/* ---------------------------------------------------- weekly backups (Windows) */
function backupDir() { return path.join(os.homedir(), 'OneTask-backups'); }
function weeklyZips(dest) {
  try {
    return fs.readdirSync(dest).filter((f) => /^weekly-\d{8}\.zip$/.test(f))
      .map((f) => ({ f, t: fs.statSync(path.join(dest, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  } catch { return []; }
}
function pruneWeekly(dest, now = Date.now()) {
  const removed = [];
  weeklyZips(dest).slice(1).forEach((z) => { if (now - z.t > 7 * DAY) { try { fs.unlinkSync(path.join(dest, z.f)); removed.push(z.f); } catch { /* ignore */ } } });
  return removed;
}
const ymd = (d = new Date()) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

// Zips data\ (without logs, reports and the Jira token file) and settings.json
// with OneTask's own zip writer: no PowerShell, which antivirus tools flag when
// an unsigned app starts it. Calls done(err, file).
function weeklyBackup({ dataDir, settingsFile, dest = backupDir(), force = false, diag, done = () => {} }) {
  const part = path.join(dest, `partial-${ymd()}.zip`);
  try {
    fs.mkdirSync(dest, { recursive: true });
    const newest = weeklyZips(dest)[0];
    if (!force && newest && Date.now() - newest.t < 7 * DAY - 3600000) { pruneWeekly(dest); return done(null, null); }
    const skip = [path.join(dataDir, 'logs'), path.join(dataDir, 'reports'), path.join(dataDir, 'secrets.json')];
    const entries = listFiles(dataDir, 'OneTask/data', (p) => skip.some((s) => p === s || p.startsWith(s + path.sep)) || p.endsWith('.tmp'));
    if (settingsFile && fs.existsSync(settingsFile)) entries.push({ name: 'OneTask/settings.json', file: settingsFile });
    const out = path.join(dest, `weekly-${ymd()}.zip`);
    try { fs.rmSync(part, { force: true }); } catch { /* ignore */ }
    writeZip(part, entries);
    fs.rmSync(out, { force: true });
    fs.renameSync(part, out);
    const removed = pruneWeekly(dest);
    if (diag) diag.info('app', 'backup.done', `Weekly backup saved (${Math.round(fs.statSync(out).size / 1024)} KB)`, { file: path.basename(out), files: entries.length, removed });
    return done(null, out);
  } catch (e) {
    try { fs.rmSync(part, { force: true }); } catch { /* ignore */ }
    if (diag) diag.warn('app', 'backup.failed', `Weekly backup failed: ${String(e.message).slice(0, 160)}`, {});
    return done(e);
  }
}

// 10 minutes after start, then twice a day: makes the weekly zip when the last is 7 days old.
function scheduleBackups(diag) {
  if (!WIN) return;
  const go = () => weeklyBackup({ dataDir: process.env.ONETASK_DATA, settingsFile: process.env.ONETASK_SETTINGS, diag });
  const t1 = setTimeout(go, 10 * 60000);
  const t2 = setInterval(go, 12 * 3600000);
  [t1, t2].forEach((t) => t.unref && t.unref());
}

module.exports = { WIN, APP_ID, setupPaths, autostart, startMenuShortcut, scheduleBackups, weeklyBackup, pruneWeekly, backupDir };
