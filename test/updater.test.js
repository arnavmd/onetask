'use strict';
// electron/updater.js against a fake release feed: check, signature and checksum
// refusals, install side by side, rollback, trial period, tidying old versions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Updater } = require('../electron/updater');
const { newKeyPair, sign, sha256File } = require('../electron/signing');
const { writeZip, listFiles } = require('../electron/zipwriter');
const S = require('../launcher/state');

const KEY = newKeyPair();
const OTHER = newKeyPair();
const quiet = { info() {}, warn() {}, error() {} };

// An install folder with version `cur` running, and a feed offering `next`.
function setup({ cur = '1.0.0', next = '1.1.0', key = KEY.privateKey, tamper = false, runtime } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-upd-'));
  const install = path.join(dir, 'install');
  const mkVersion = (root, v) => {
    fs.mkdirSync(path.join(root, 'electron'), { recursive: true });
    fs.writeFileSync(path.join(root, 'electron', 'main.js'), `// ${v}`);
    fs.writeFileSync(path.join(root, S.MARK), v);
  };
  mkVersion(path.join(install, 'versions', cur), cur);
  S.writeState(install, { current: cur, skip: [] });
  const src = path.join(dir, 'src');
  mkVersion(src, next);
  const zip = path.join(dir, `onetask-app-${next}.zip`);
  writeZip(zip, listFiles(src, '').map((e) => ({ ...e, name: e.name.replace(/^\//, '') })));
  const sha = sha256File(zip);
  if (tamper) fs.appendFileSync(zip, 'x');
  const manifest = { version: next, runtime: runtime || process.versions.electron || '', notes: '### New\n- Something', package: { file: path.basename(zip), sha256: sha, size: fs.statSync(zip).size, signature: sign(next, sha, key) } };
  const fetchImpl = async (url) => {
    if (url.endsWith('latest.json')) return { ok: true, status: 200, json: async () => manifest };
    const body = fs.readFileSync(zip);
    return { ok: true, status: 200, headers: { get: () => String(body.length) }, body: { getReader: () => { let done = false; return { read: async () => (done ? { done: true } : ((done = true), { done: false, value: body })) }; } } };
  };
  const u = new Updater({
    app: {}, diag: quiet, version: cur, install, config: { feed: 'https://feed.test/latest.json' }, publicKey: KEY.publicKey,
    fetchImpl, dataDir: path.join(dir, 'data'), backupDir: path.join(dir, 'backups'),
  });
  u.restarts = 0;
  u.restart = () => { u.restarts++; };
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'notes.json'), '[]');
  return { u, install, dir, zip };
}

test('Finds a newer signed release and installs it next to the running one', async () => {
  const { u, install, dir } = setup();
  const st = await u.check({ manual: true });
  assert.equal(st.phase, 'available');
  assert.equal(st.latest.version, '1.1.0');
  await u.installLatest();
  assert.equal(S.versionIn(path.join(install, 'versions', '1.1.0')), '1.1.0');
  assert.equal(S.versionIn(path.join(install, 'versions', '1.0.0')), '1.0.0', 'the old version stays');
  const state = S.readState(install);
  assert.equal(state.current, '1.1.0');
  assert.equal(state.previous, '1.0.0');
  assert.equal(state.pending, true, 'on trial until it starts properly');
  assert.equal(u.restarts, 1);
  if (process.platform !== 'win32') assert.equal(fs.readlinkSync(path.join(install, 'current')), path.join(install, 'versions', '1.1.0'));
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1, 'data backed up before switching');
});

test('Refuses a release signed with another key, or a changed package', async () => {
  let { u } = setup({ key: OTHER.privateKey });
  let st = await u.check({ manual: true });
  assert.equal(st.phase, 'error');
  assert.match(st.error, /not signed with the OneTask release key/);
  ({ u } = setup({ tamper: true }));
  await u.check({ manual: true });
  await assert.rejects(u.installLatest(), /does not match/);
  assert.equal(S.readState(u.install).current, '1.0.0', 'still on the old version');
});

test('Says "latest" when nothing is newer, and never installs during a call', async () => {
  let { u } = setup({ cur: '1.1.0', next: '1.1.0' });
  assert.equal((await u.check({ manual: true })).phase, 'current');
  ({ u } = setup());
  await u.check({ manual: true });
  u.inCall = () => true;
  await assert.rejects(u.installLatest(), /in a call/);
});

test('A release that needs a new Electron is offered as a full download, not installed', async () => {
  const { u } = setup({ runtime: '99.0.0' });
  const st = await u.check({ manual: true });
  assert.equal(st.latest.runtimeOk, false);
  await assert.rejects(u.installLatest(), /needs a new Electron/);
});

test('Installing a package file checks its .sig file the same way', async () => {
  const { u, install, zip } = setup();
  await assert.rejects(u.installFile(zip), /No signature file/);
  const sha = sha256File(zip);
  fs.writeFileSync(`${zip}.sig`, JSON.stringify({ version: '1.1.0', sha256: sha, signature: sign('1.1.0', sha, OTHER.privateKey) }));
  await assert.rejects(u.installFile(zip), /not signed/);
  fs.writeFileSync(`${zip}.sig`, JSON.stringify({ version: '1.1.0', sha256: sha, signature: sign('1.1.0', sha, KEY.privateKey) }));
  await u.installFile(zip);
  assert.equal(S.readState(install).current, '1.1.0');
});

test('Roll back, a good start ends the trial, and only two versions are kept', async () => {
  const { u, install } = setup();
  await u.check({ manual: true });
  await u.installLatest();
  // now "running" 1.1.0
  const u2 = new Updater({ app: {}, diag: quiet, version: '1.1.0', install, config: {}, publicKey: KEY.publicKey });
  u2.restart = () => {};
  fs.mkdirSync(path.join(install, 'versions', '0.9.0', 'electron'), { recursive: true });
  fs.writeFileSync(path.join(install, 'versions', '0.9.0', S.MARK), '0.9.0');
  fs.writeFileSync(path.join(install, 'versions', '0.9.0', 'electron', 'main.js'), '');
  u2.markHealthy();
  assert.equal(S.readState(install).pending, false);
  assert.deepEqual(fs.readdirSync(path.join(install, 'versions')).sort(), ['1.0.0', '1.1.0'], 'older versions tidied');
  assert.equal(u2.status().previous, '1.0.0');
  u2.rollback();
  const st = S.readState(install);
  assert.equal(st.current, '1.0.0');
  assert.equal(st.pending, false);
  assert.ok(st.skip.includes('1.1.0'), 'not offered again by itself');
});
