'use strict';
// OneTask loader: picks the installed version to run (launcher/state.js), then runs it.
// It lives in Electron's own app slot, outside the versions:
//   Linux    ~/onetask/runtime/electron-<v>/resources/app/   (start.sh runs runtime/current/electron)
//   Windows  <OneTask folder>\resources\app\                (OneTask.exe runs it by itself)
// so an update never replaces the code that decides what to run, and a broken
// version is rolled back by code that isn't part of it.
const { app, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const S = require('./state');

const WIN = process.platform === 'win32';
// Install folder: Windows keeps updates in %LOCALAPPDATA%\OneTask; on Linux it's the folder
// holding runtime/ (runtime/electron-<v>/electron -> two levels up).
const home = process.env.ONETASK_INSTALL
  || (WIN ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'OneTask') : path.resolve(path.dirname(process.execPath), '..', '..'));
const roots = [path.join(home, 'versions')];
if (WIN) roots.push(path.join(path.dirname(process.execPath), 'versions'));   // the version shipped in the zip

function log(msg) {
  try { fs.mkdirSync(home, { recursive: true }); fs.appendFileSync(path.join(home, 'loader.log'), `${new Date().toISOString()} ${msg}\n`); } catch { /* ignore */ }
}

// Linux: "current" points at the running version, for the server service (systemd runs
// current/server/server.js). Swapped in one step, like everything else here.
function pointCurrent(dir) {
  if (WIN) return;
  const link = path.join(home, 'current');
  try { if (fs.readlinkSync(link) === dir) return; } catch { /* missing or not a link */ }
  const tmp = `${link}.tmp`;
  try { fs.rmSync(tmp, { force: true }); fs.symlinkSync(dir, tmp); fs.renameSync(tmp, link); } catch (e) { log(`could not point current at ${dir}: ${e.message}`); }
}

// A version on trial that can't even load: give up on it now and start the previous one,
// instead of waiting for you to start OneTask twice.
function failedOnTrial() {
  try {
    const st = S.readState(home);
    if (!st.pending || !st.previous) return false;
    S.writeState(home, { ...st, tries: S.MAX_TRIES });
    log(`${st.current} failed while loading; restarting to go back to ${st.previous}`);
    app.relaunch();
    app.exit(1);
    return true;
  } catch { return false; }
}

function fail(e) {
  log(`failed: ${e && e.stack ? e.stack : e}`);
  if (failedOnTrial()) return;
  app.whenReady().then(() => {
    dialog.showErrorBox('OneTask could not start', `${e && e.message ? e.message : e}\n\nDetails: ${path.join(home, 'loader.log')}`);
    app.exit(1);
  });
}

module.exports = { failedOnTrial };   // main.js calls it when a version on trial fails to boot

// Only the first OneTask decides: a second start (the Capture key, a second click)
// just hands its request to the running one, so it must not count as a start attempt.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  try {
    const avail = S.available(roots);
    const before = S.readState(home);
    const pick = S.choose(before, avail);
    if (!pick.version) throw new Error(`No installed OneTask version found in ${roots.join(' or ')}.`);
    S.writeState(home, pick.state);
    if (pick.note) log(pick.note);
    const dir = avail[pick.version];
    pointCurrent(dir);
    // The server service runs the old version's server until it restarts.
    if (!WIN && before.current && before.current !== pick.version) execFile('systemctl', ['--user', 'try-restart', 'onetask.service'], () => {});
    process.env.ONETASK_INSTALL = home;
    process.env.ONETASK_VERSION = pick.version;
    process.env.ONETASK_VERSION_DIR = dir;
    if (pick.state.rolledBack && pick.note.startsWith('rolled back')) process.env.ONETASK_ROLLED_BACK = JSON.stringify(pick.state.rolledBack);
    if (!WIN) {
      // Data and settings stay in the install folder, outside every version.
      process.env.ONETASK_DATA = process.env.ONETASK_DATA || path.join(home, 'data');
      process.env.ONETASK_SETTINGS = process.env.ONETASK_SETTINGS || path.join(home, 'config', 'settings.json');
    }
    require(path.join(dir, 'electron', 'main.js'));
  } catch (e) {
    fail(e);
  }
}
