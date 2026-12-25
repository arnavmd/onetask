'use strict';
// End-to-end check of auto sign-in through a Microsoft-style flow, against
// test/fake-ms-login.py (start it first). Runs in Electron:
//
//   python3 test/fake-ms-login.py 4831 4832 &
//   ./node_modules/.bin/electron test/autologin-ms.e2e.js [path/to/autologin.js] [--rules-only]
//
// Treats 127.0.0.1:4832 as Microsoft's sign-in site in this process only.
const { app, BrowserWindow } = require('electron');
const path = require('path');

const APP = 4831, MS = 4832;
const mod = require(path.resolve(process.argv.find((a) => a.endsWith('autologin.js')) || path.join(__dirname, '../electron/autologin.js')));
mod.MS_HOSTS.push(`127.0.0.1:${MS}`);
if (mod.MS_HTTP_TEST) mod.MS_HTTP_TEST.add(`127.0.0.1:${MS}`);
const CREDS = { username: 'tester@example.test', password: 'fake-ms-pass-42', enabled: true };

const CASES = [
  { v: 'classic', expect: 'ok' },
  { v: 'new', expect: 'ok' },
  { v: 'proofup', expect: /more security details/ },
  { v: 'wrong', expect: /rejected the saved login\. It said: "Your account or password is incorrect\."/ },
];

async function one(c) {
  const win = new BrowserWindow({ show: false, webPreferences: { partition: 'e2e-' + c.v + Date.now() } });
  const wc = win.webContents;
  await wc.loadURL(`http://127.0.0.1:${APP}/?v=${c.v}`).catch(() => {});
  await new Promise((r) => setTimeout(r, 800));
  const al = new mod.AutoLogin(app.getPath('temp'));
  al.store = { read: () => ({ microsoft: CREDS }), available: () => ({ ok: true }) };
  const t0 = Date.now();
  const r = await al.run({ id: 'outlook', probe: 'outlook', url: `http://127.0.0.1:${APP}/` }, wc);
  const title = wc.getTitle();
  const state = await fetch(`http://127.0.0.1:${APP}/state`).then((x) => x.text());
  win.destroy();
  const pass = c.expect === 'ok' ? r.ok && title === 'Inbox' : !!(r.paused && c.expect.test(r.message));
  console.log(`${pass ? 'PASS' : 'FAIL'} ${c.v.padEnd(8)} ${((Date.now() - t0) / 1000).toFixed(1)}s  title=${title}  ${JSON.stringify(r)}  ${c.v === 'classic' || c.v === 'new' ? state : ''}`);
  return pass;
}

// Saved logins tied to their address, and http only when allowed.
async function rules() {
  const res = [];
  const mk = (rec) => {
    const al = new mod.AutoLogin(app.getPath('temp'));
    const box = { desk: rec };
    al.store = { read: () => JSON.parse(JSON.stringify(box)), write: (m) => Object.assign(box, m), available: () => ({ ok: true }) };
    return { al, box };
  };
  const wc = { isDestroyed: () => false, getURL: () => 'about:blank' };
  const desk = (url) => ({ id: 'desk', name: 'Helpdesk', probe: 'generic', url });
  const base = { username: 'demo', password: 'x', enabled: true };
  // 1. address changed since the login was saved
  let { al } = mk({ ...base, origin: 'https://desk.example.test' });
  let r = await al.run(desk('https://evil.example.test/'), wc);
  res.push(['moved address is refused', !!(r.paused && /address of Helpdesk changed/.test(r.message))]);
  // 2. http without consent
  ({ al } = mk({ ...base, origin: 'http://127.0.0.1:9', allowHttp: false }));
  r = await al.run(desk('http://127.0.0.1:9/'), wc);
  res.push(['http without consent is refused', !!(r.paused && /unencrypted \(http\)/.test(r.message))]);
  // 3. a login saved before this version: tied to today's address, http kept on
  let box;
  ({ al, box } = mk({ ...base }));
  r = await al.run(desk('http://127.0.0.1:9/'), wc);   // port 9: nothing listens, stops at "unreachable"
  res.push(['old login adopted', r.skipped === 'unreachable' && box.desk.origin === 'http://127.0.0.1:9' && box.desk.allowHttp === true]);
  // 4. save() ties to the given address and keeps consent unless changed
  ({ al, box } = mk({ ...base, origin: 'http://a.test', allowHttp: true }));
  al.save('desk', { username: 'demo', password: '', enabled: true }, 'http://a.test');
  res.push(['save keeps consent', box.desk.allowHttp === true && box.desk.origin === 'http://a.test' && box.desk.password === 'x']);
  al.save('desk', { username: 'demo', enabled: true, allowHttp: false }, 'http://a.test');
  res.push(['save can turn consent off', box.desk.allowHttp === false]);
  let ok = true;
  for (const [name, pass] of res) { console.log(`${pass ? 'PASS' : 'FAIL'} rule: ${name}`); ok = ok && pass; }
  return ok;
}

app.on('window-all-closed', () => {});   // keep running between cases
app.whenReady().then(async () => {
  let ok = await rules();
  if (!process.argv.includes('--rules-only')) for (const c of CASES) ok = (await one(c)) && ok;
  app.exit(ok ? 0 : 1);
});
