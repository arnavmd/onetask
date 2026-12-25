'use strict';
// Updates: check the release feed, download, verify, install side by side, restart.
//
// - The feed is the latest GitHub release of the OneTask repository (config/defaults.json
//   "update.github"), or any URL to a latest.json (tests, a company mirror).
// - A package installs only if its Ed25519 signature checks out against the public key
//   OneTask carries (signing.js) and its SHA-256 matches. Nothing unsigned ever runs.
// - Installing unpacks the new version next to the running one (versions/<x.y.z>), makes a
//   backup of your data, points state.json at it and restarts. Nothing is deleted first:
//   the previous version stays for "Roll back", and if the new one doesn't start properly
//   twice, the loader goes back by itself (launcher/state.js).
// - Never during a call.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const S = require('../launcher/state');
const { verify, sha256File } = require('./signing');
const { extractZip, writeZip, listFiles } = require('./zipwriter');

const WIN = process.platform === 'win32';
const HOUR = 3600000;

class Updater {
  constructor({ app, diag, version, versionDir, install, config = {}, publicKey, getToken = () => '', inCall = () => false, fetchImpl, dataDir, settingsFile, backupDir }) {
    this.app = app;
    this.diag = diag;
    this.version = version;
    this.versionDir = versionDir;
    this.install = install;               // install folder, or null when running from a source checkout
    this.config = config;                 // { github: "owner/repo", feed: "https://.../latest.json", channel }
    this.publicKey = publicKey;
    this.getToken = getToken;
    this.inCall = inCall;
    this.fetch = fetchImpl || ((url, opt) => require('electron').net.fetch(url, opt));
    this.dataDir = dataDir;
    this.settingsFile = settingsFile;
    this.backupDir = backupDir || path.join(os.homedir(), WIN ? 'OneTask-backups' : 'onetask-backups');
    this.st = { phase: 'idle', latest: null, error: '', progress: 0, lastCheck: 0 };
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  set(patch) { Object.assign(this.st, patch); for (const fn of this.listeners) { try { fn(this.status()); } catch { /* ignore */ } } }

  managed() { return !!this.install; }
  feedConfigured() { return !!(this.config.feed || this.config.github); }

  status() {
    const state = this.install ? S.readState(this.install) : {};
    return {
      version: this.version, managed: this.managed(), feed: this.config.feed || (this.config.github ? `github.com/${this.config.github}` : ''),
      phase: this.st.phase, latest: this.st.latest, error: this.st.error, progress: this.st.progress, lastCheck: this.st.lastCheck,
      previous: state.previous && state.previous !== this.version && this.hasVersion(state.previous) ? state.previous : null,
      rolledBack: state.rolledBack || null, install: this.install, runtime: process.versions.electron,
      tokenNeeded: !!this.st.tokenNeeded,
    };
  }

  hasVersion(v) { return !!this.install && !!S.versionIn(path.join(this.install, 'versions', v)); }

  /* ------------------------------------------------------------ feed */
  async getJson(url, headers = {}) {
    const r = await this.fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'OneTask-updater', ...headers }, cache: 'no-store' });
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
    return r.json();
  }

  // The latest release's manifest plus where to fetch its package from.
  async manifest() {
    const token = this.getToken();
    if (this.config.feed) {
      const m = await this.getJson(this.config.feed);
      return { m, pkgUrl: new URL(m.package.file, this.config.feed).href, headers: {} };
    }
    const auth = token ? { Authorization: `Bearer ${token}` } : {};
    let rel;
    try {
      rel = await this.getJson(`https://api.github.com/repos/${this.config.github}/releases/latest`, { Accept: 'application/vnd.github+json', ...auth });
    } catch (e) {
      // A private repository answers 404 to anyone not signed in.
      if (e.status === 404) { this.set({ tokenNeeded: !token }); throw new Error(token ? 'No release found, or the access token cannot read this repository' : 'No release found. If the repository is private, add a GitHub access token'); }
      if (e.status === 401 || e.status === 403) throw new Error('GitHub refused the access token (expired, or no access to this repository)');
      throw e;
    }
    this.set({ tokenNeeded: false });
    const asset = (name) => (rel.assets || []).find((a) => a.name === name);
    const mf = asset('latest.json');
    if (!mf) throw new Error(`Release ${rel.tag_name} has no latest.json`);
    const dl = { Accept: 'application/octet-stream', ...auth };
    const r = await this.fetch(mf.url, { headers: { 'User-Agent': 'OneTask-updater', ...dl } });
    if (!r.ok) throw new Error(`HTTP ${r.status} fetching latest.json`);
    const m = await r.json();
    const pkg = asset(m.package && m.package.file);
    if (!pkg) throw new Error(`Release ${rel.tag_name} has no ${m.package && m.package.file}`);
    return { m, pkgUrl: pkg.url, headers: dl, page: rel.html_url };
  }

  // Checks a manifest: well formed, signed by OneTask's release key.
  validManifest(m) {
    if (!m || !S.parse(m.version) || !m.package || !/^[a-f0-9]{64}$/i.test(m.package.sha256 || '') || !m.package.file) return 'the release information is incomplete';
    if (!/^onetask-app-[\w.-]+\.zip$/.test(m.package.file)) return 'the release names an unexpected file';
    if (!verify(m.version, m.package.sha256, m.package.signature, this.publicKey)) return 'the release is not signed with the OneTask release key';
    return '';
  }

  async check({ manual = false } = {}) {
    if (!this.feedConfigured()) { this.set({ phase: 'idle', error: manual ? 'No release feed is set for this copy of OneTask' : '' }); return this.status(); }
    if (['downloading', 'installing'].includes(this.st.phase)) return this.status();
    this.set({ phase: 'checking', error: '' });
    try {
      const { m, pkgUrl, headers, page } = await this.manifest();
      const bad = this.validManifest(m);
      if (bad) throw new Error(`Update refused: ${bad}`);
      const state = this.install ? S.readState(this.install) : {};
      const newer = S.compare(m.version, this.version) > 0 && !(state.skip || []).includes(m.version);
      const runtimeOk = !m.runtime || m.runtime === process.versions.electron;
      this.latest = newer ? { m, pkgUrl, headers } : null;
      this.set({
        phase: newer ? 'available' : 'current', lastCheck: Date.now(),
        latest: newer ? { version: m.version, date: m.date || '', notes: String(m.notes || '').slice(0, 20000), size: m.package.size || 0, page: page || m.page || '', runtimeOk, runtime: m.runtime || '' } : null,
      });
      if (newer && manual === false) this.diag.info('app', 'update.available', `OneTask ${m.version} is available (running ${this.version})`, { version: m.version });
    } catch (e) {
      this.set({ phase: 'error', error: String(e.message || e).slice(0, 300), lastCheck: Date.now() });
      if (manual) this.diag.warn('app', 'update.check.failed', `Update check failed: ${String(e.message || e).slice(0, 200)}`, {});
    }
    return this.status();
  }

  // Twice a day, plus 2 minutes after start.
  schedule() {
    if (!this.feedConfigured()) return;
    const t1 = setTimeout(() => this.check(), 2 * 60000);
    const t2 = setInterval(() => this.check(), 12 * HOUR);
    [t1, t2].forEach((t) => t.unref && t.unref());
  }

  /* --------------------------------------------------------- install */
  // From the feed (after check()) or from a package file you picked (file = the .zip; its
  // .sig file must sit next to it).
  async installLatest() {
    if (!this.latest) throw new Error('Check for updates first');
    const { m, pkgUrl, headers } = this.latest;
    if (m.runtime && m.runtime !== process.versions.electron) throw new Error(`OneTask ${m.version} needs a new Electron (${m.runtime}); download the full package from the release page`);
    this.guard();
    this.set({ phase: 'downloading', progress: 0, error: '' });
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-update-'));
    const file = path.join(tmpDir, m.package.file);
    try {
      const r = await this.fetch(pkgUrl, { headers: { 'User-Agent': 'OneTask-updater', ...headers } });
      if (!r.ok) throw new Error(`download failed (HTTP ${r.status})`);
      const total = Number(r.headers.get('content-length')) || m.package.size || 0;
      const chunks = [];
      let got = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
        got += value.length;
        if (total) this.set({ progress: Math.min(99, Math.round((got / total) * 100)) });
        if (got > 200 * 1024 * 1024) throw new Error('download is far larger than an update can be');
      }
      fs.writeFileSync(file, Buffer.concat(chunks));
      return await this.installFile(file, { version: m.version, sha256: m.package.sha256, signature: m.package.signature });
    } catch (e) {
      this.set({ phase: 'error', error: String(e.message || e).slice(0, 300) });
      this.diag.warn('app', 'update.failed', `Update to ${m.version} failed: ${String(e.message || e).slice(0, 200)}`, {});
      throw e;
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }

  guard() {
    if (!this.managed()) throw new Error('This copy runs from a source folder, not an installed OneTask; updates install only into an installed copy');
    if (this.inCall()) throw new Error('You are in a call. Install the update after it');
  }

  async installFile(file, sig) {
    this.guard();
    if (!sig) {
      try { sig = JSON.parse(fs.readFileSync(`${file}.sig`, 'utf8')); } catch { throw new Error(`No signature file next to it (${path.basename(file)}.sig)`); }
    }
    const v = sig.version;
    if (!S.parse(v)) throw new Error('The signature file names no valid version');
    const sha = sha256File(file);
    if (sha !== String(sig.sha256).toLowerCase()) throw new Error('The package does not match its signature file (damaged or changed)');
    if (!verify(v, sha, sig.signature, this.publicKey)) throw new Error('The package is not signed with the OneTask release key');
    if (S.compare(v, this.version) === 0) throw new Error(`OneTask ${v} is already running`);
    this.set({ phase: 'installing', progress: 100, error: '' });
    const versions = path.join(this.install, 'versions');
    const partial = path.join(versions, `${v}.partial`);
    const dest = path.join(versions, v);
    fs.rmSync(partial, { recursive: true, force: true });
    fs.mkdirSync(partial, { recursive: true });
    extractZip(file, partial);
    if (fs.readFileSync(path.join(partial, S.MARK), 'utf8').trim() !== v) throw new Error('The package contents name a different version');
    if (!fs.existsSync(path.join(partial, 'electron', 'main.js'))) throw new Error('The package is incomplete');
    fs.rmSync(dest, { recursive: true, force: true });   // an earlier, unfinished copy of the same version
    fs.renameSync(partial, dest);
    this.backupData(v);
    this.switchTo(v, { pending: true });
    this.diag.info('app', 'update.installed', `OneTask ${v} installed; restarting into it (from ${this.version})`, { from: this.version, to: v });
    this.set({ phase: 'restarting' });
    this.restart();
    return { ok: true, version: v };
  }

  // Back to the version that ran before this one. It ran fine then, so no trial period.
  rollback() {
    this.guard();
    const st = S.readState(this.install);
    const to = st.previous;
    if (!to || !this.hasVersion(to)) throw new Error('No previous version to go back to');
    this.switchTo(to, { pending: false, skip: this.version });
    this.diag.info('app', 'update.rollback', `Rolled back from ${this.version} to ${to}`, { from: this.version, to });
    this.set({ phase: 'restarting' });
    this.restart();
    return { ok: true, version: to };
  }

  switchTo(v, { pending, skip }) {
    const st = S.readState(this.install);
    const next = { ...st, previous: this.version, current: v, pending, tries: 0, skip: (st.skip || []).filter((x) => x !== v) };
    if (skip) next.skip = [...new Set([...next.skip, skip])];
    delete next.rolledBack;
    S.writeState(this.install, next);
    if (!WIN) {
      const link = path.join(this.install, 'current');
      const tmp = `${link}.tmp`;
      fs.rmSync(tmp, { force: true });
      fs.symlinkSync(path.join(this.install, 'versions', v), tmp);
      fs.renameSync(tmp, link);
    }
  }

  // Started fine and stayed up: no more trial period, and tidy old versions (keep this one
  // and the previous one).
  markHealthy() {
    if (!this.install) return;
    const st = S.readState(this.install);
    if (st.current === this.version && st.pending) {
      S.writeState(this.install, { ...st, pending: false, tries: 0 });
      this.diag.info('app', 'update.healthy', `OneTask ${this.version} started properly`, {});
    }
    this.prune();
    this.syncLoader();
  }

  // The loader in Electron's app slot (resources/app) comes with the first install. A version
  // that started properly brings its own copy up to date, one file at a time.
  syncLoader(slot = path.join(path.dirname(process.execPath), 'resources', 'app')) {
    const src = path.join(this.versionDir || '', 'launcher');
    if (!this.install || !fs.existsSync(path.join(slot, 'loader.js')) || !fs.existsSync(src)) return;
    for (const f of ['state.js', 'loader.js', 'package.json']) {
      try {
        const want = fs.readFileSync(path.join(src, f));
        let have = null;
        try { have = fs.readFileSync(path.join(slot, f)); } catch { /* new file */ }
        if (have && have.equals(want)) continue;
        fs.writeFileSync(path.join(slot, `${f}.tmp`), want);
        fs.renameSync(path.join(slot, `${f}.tmp`), path.join(slot, f));
        this.diag.info('app', 'update.loader', `Updated the OneTask loader (${f})`, {});
      } catch { /* read-only install folder: keep the one that's there */ }
    }
  }

  prune() {
    const st = S.readState(this.install);
    const keep = new Set([this.version, st.current, st.previous].filter(Boolean));
    const dir = path.join(this.install, 'versions');
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      if (keep.has(n)) continue;
      if (S.parse(n) || n.endsWith('.partial')) { try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch { /* in use: next time */ } }
    }
  }

  // Your data before the switch: Linux uses backup.sh (change backups expire after 4 days);
  // Windows keeps the 3 newest pre-update zips in %USERPROFILE%\OneTask-backups.
  backupData(v) {
    try {
      const sh = path.join(this.install, 'backup.sh');
      if (!WIN && fs.existsSync(sh)) {
        require('child_process').execFileSync(sh, ['change', `before-${v}`], { timeout: 60000, stdio: 'ignore', env: { ...process.env, ONETASK_DIR: this.install } });
        return;
      }
      const dest = this.backupDir;
      fs.mkdirSync(dest, { recursive: true });
      const skip = (p) => /[\\/](logs|reports)([\\/]|$)/.test(p.slice(this.dataDir.length)) || p.endsWith('secrets.json') || p.endsWith('.tmp');
      const entries = listFiles(this.dataDir, 'OneTask/data', skip);
      if (this.settingsFile && fs.existsSync(this.settingsFile)) entries.push({ name: 'OneTask/settings.json', file: this.settingsFile });
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      writeZip(path.join(dest, `pre-update-${v}-${stamp}.zip`), entries);
      const old = fs.readdirSync(dest).filter((f) => /^pre-update-.*\.zip$/.test(f)).map((f) => ({ f, t: fs.statSync(path.join(dest, f)).mtimeMs })).sort((a, b) => b.t - a.t).slice(3);
      old.forEach(({ f }) => { try { fs.unlinkSync(path.join(dest, f)); } catch { /* ignore */ } });
    } catch (e) {
      this.diag.warn('app', 'update.backup.failed', `Backup before the update failed: ${String(e.message).slice(0, 160)} (installing anyway; your data is not touched by updates)`, {});
    }
  }

  // Start the new version once this one has quit. Linux under systemd: a new unit (the
  // old unit's processes all stop with it), which waits for this process to be gone.
  restart() {
    const app = this.app;
    if (!WIN) execFile('systemctl', ['--user', 'try-restart', 'onetask.service'], () => {});
    setTimeout(() => {
      if (!WIN && process.env.INVOCATION_ID && fs.existsSync(path.join(this.install, 'start.sh'))) {
        const wait = `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done; exec "${path.join(this.install, 'start.sh')}"`;
        const p = spawn('systemd-run', ['--user', '--collect', '--quiet', `--unit=onetask-app-${Date.now()}`, '/bin/bash', '-c', wait], { detached: true, stdio: 'ignore' });
        p.unref();
      } else {
        app.relaunch();
      }
      app.quit();
    }, 800);
  }
}

module.exports = { Updater };
