'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-srv-'));
process.env.ONETASK_DATA = dir;
process.env.ONETASK_SETTINGS = path.join(dir, 'settings.json');
const { createApp } = require('../server/server');

function serve() {
  return new Promise((res) => { const s = http.createServer(createApp()).listen(0, '127.0.0.1', () => res(s)); });
}

test('POST /api/notes: 201 new, 200 + existing for a retry; host and origin checks stay', async () => {
  const s = await serve();
  const base = `http://127.0.0.1:${s.address().port}`;
  const post = (body, headers = {}) => fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const body = { text: 'Confirm window', kind: 'task', plannedFor: '2026-12-21', reqId: 'abcdefgh-1234' };
  const a = await post(body);
  assert.equal(a.status, 201);
  const b = await post(body);
  assert.equal(b.status, 200);
  assert.equal((await b.json()).existing, true);
  assert.equal((await (await fetch(base + '/api/notes')).json()).length, 1);
  assert.equal((await post(body, { Origin: 'https://evil.example' })).status, 403);
  const r = await new Promise((res) => http.get({ host: '127.0.0.1', port: s.address().port, path: '/api/notes', headers: { Host: 'evil.example' } }, res));
  assert.equal(r.statusCode, 403);
  s.close();
});

test('Setup guide: firstRun until settings are saved; suggested apps offered; setupDone kept', async () => {
  fs.rmSync(process.env.ONETASK_SETTINGS, { force: true });
  const s = await serve();
  const base = `http://127.0.0.1:${s.address().port}`;
  const get = async () => (await fetch(base + '/api/config')).json();
  const a = await get();
  assert.equal(a.firstRun, true);
  assert.deepEqual(a.suggested.map((p) => p.id), ['teams', 'outlook']);
  const put = await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setupDone: true, portals: [{ name: 'Help Desk', url: 'http://127.0.0.1:9/' }] }) });
  assert.equal(put.status, 200);
  const b = await get();
  assert.equal(b.firstRun, false);
  assert.equal(b.setupDone, true);
  assert.deepEqual(b.portals.map((p) => [p.id, p.probe]), [['help-desk', 'generic']]);
  s.close();
});

test('Jira token: moved out of settings.json into a private file, tied to the Jira address', async () => {
  const S = process.env.ONETASK_SETTINGS;
  const SEC = path.join(dir, 'secrets.json');
  fs.rmSync(SEC, { force: true });
  const jira = (url) => ({ id: 'jira', name: 'Jira', url, probe: 'jira' });
  // An older version's settings file, with the token inside it.
  fs.writeFileSync(S, JSON.stringify({ portals: [jira('https://jira.example.test/')], jira: { pat: 'tok-1' } }), { mode: 0o644 });
  const s = await serve();
  const base = `http://127.0.0.1:${s.address().port}`;
  const cfg = async () => (await fetch(base + '/api/config')).json();
  const put = (body) => fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(JSON.parse(fs.readFileSync(S, 'utf8')).jira.pat, undefined, 'token no longer in settings.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(SEC, 'utf8')), { jiraPat: 'tok-1', jiraOrigin: 'https://jira.example.test' });
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(SEC).mode & 0o777, 0o600);
    assert.equal(fs.statSync(S).mode & 0o777, 0o600);
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  }
  let c = await cfg();
  assert.equal(c.jira.hasPat, true);
  assert.equal(c.jira.pat, '', 'never sent to the page');
  // Jira's address changes: the token is not used there.
  assert.equal((await put({ portals: [jira('https://other.example.test/')] })).status, 200);
  c = await cfg();
  assert.equal(c.jira.hasPat, false);
  assert.equal(c.jira.patMoved, true);
  // Saved again: tied to the new address; never written to settings.json.
  await put({ jira: { pat: 'tok-2' } });
  assert.equal(JSON.parse(fs.readFileSync(SEC, 'utf8')).jiraOrigin, 'https://other.example.test');
  assert.doesNotMatch(fs.readFileSync(S, 'utf8'), /tok-/);
  assert.equal((await cfg()).jira.hasPat, true);
  await put({ jira: { clearPat: true } });
  assert.equal((await cfg()).jira.hasPat, false);
  s.close();
});
