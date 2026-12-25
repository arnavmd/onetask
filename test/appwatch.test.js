'use strict';
// Per-app diagnostics (electron/appwatch.js), with a fake log and fake apps.
const test = require('node:test');
const assert = require('node:assert');
const { AppWatch, kindOf, baseDomain } = require('../electron/appwatch');

const PORTALS = [
  { id: 'teams', name: 'Teams', url: 'https://teams.microsoft.com/v2/', probe: 'teams' },
  { id: 'outlook', name: 'Outlook', url: 'https://outlook.cloud.microsoft/mail/', probe: 'outlook' },
  { id: 'jira', name: 'Jira', url: 'https://acme.atlassian.net/', probe: 'jira' },
  { id: 'keka', name: 'Keka', url: 'https://acme.keka.com/', probe: 'generic' },
  { id: 'wiki', name: 'Wiki', url: 'http://10.0.0.5:8090/', probe: 'generic' },
];
function make(metrics = [], wcs = []) {
  const lines = [];
  const diag = { log: (level, cat, event, msg, data, opt = {}) => lines.push({ level, cat, event, msg, data, portal: opt.portal }) };
  ['trace', 'debug', 'info', 'warn', 'error'].forEach((l) => { diag[l] = (cat, event, msg, data, opt) => diag.log(l, cat, event, l === 'trace' ? '' : msg, l === 'trace' ? msg : data, l === 'trace' ? data : opt); });
  const w = new AppWatch(diag, { portals: () => PORTALS, appRef: () => ({ getAppMetrics: () => metrics }), webContents: { getAllWebContents: () => wcs }, portalOf: (s) => s.pid });
  return { w, lines };
}

test('Each app gets a kind from its dashboard data, or from its address and name', () => {
  assert.deepStrictEqual(PORTALS.map(kindOf), ['chat', 'mail', 'ticketing', 'hr', 'web']);
  assert.strictEqual(kindOf({ name: 'Helpdesk', url: 'http://x/' }), 'ticketing');
  assert.strictEqual(kindOf({ name: 'Zoho Mail', url: 'https://mail.zoho.in/' }), 'mail');
  assert.strictEqual(baseDomain('acme.keka.com'), 'keka.com');
  assert.strictEqual(baseDomain('portal.acme.co.in'), 'acme.co.in');
});

test('Only the app\'s own sites count, including the suite it belongs to', () => {
  const { w } = make();
  assert.ok(w.firstParty('teams', 'teams.cdn.office.net'));
  assert.ok(w.firstParty('outlook', 'outlook.office.com'));
  assert.ok(w.firstParty('jira', 'api.atlassian.com'));
  assert.ok(!w.firstParty('jira', 'browser-intake-datadoghq.com'));
  assert.ok(w.firstParty('wiki', '10.0.0.5:8090'));
  assert.ok(!w.firstParty('keka', 'www.google-analytics.com'));
});

test('A failed save or upload is logged at once, worded for the kind of app', () => {
  const { w, lines } = make();
  w.onDone('jira', { url: 'https://acme.atlassian.net/rest/api/3/issue/X-1/attachments', method: 'POST', statusCode: 413, resourceType: 'xhr' });
  w.onDone('outlook', { url: 'https://outlook.office.com/owa/service.svc?action=SendItem', method: 'POST', statusCode: 503, resourceType: 'xhr' });
  w.onFail('keka', { url: 'https://acme.keka.com/api/leave', method: 'POST', error: 'net::ERR_CONNECTION_RESET', resourceType: 'xhr' });
  assert.deepStrictEqual(lines.map((l) => [l.event, l.portal]), [['request.write.failed', 'jira'], ['request.write.failed', 'outlook'], ['request.write.failed', 'keka']]);
  assert.match(lines[0].msg, /attachment.*413: too large/);
  assert.match(lines[1].msg, /could not send/);
  assert.match(lines[2].msg, /ERR_CONNECTION_RESET/);
  assert.ok(!JSON.stringify(lines).includes('/rest/'), 'no paths in the log');
});

test('Bursts of sign-in, server and network errors are summarised each minute; strangers are ignored', () => {
  const { w, lines } = make();
  for (let i = 0; i < 3; i++) {
    w.onDone('outlook', { url: 'https://outlook.office.com/a', method: 'GET', statusCode: 401, resourceType: 'xhr' });
    w.onDone('jira', { url: 'https://acme.atlassian.net/b', method: 'GET', statusCode: 502, resourceType: 'xhr' });
    w.onFail('teams', { url: 'https://teams.microsoft.com/c', method: 'GET', error: 'net::ERR_NETWORK_CHANGED', resourceType: 'xhr' });
    w.onDone('keka', { url: 'https://tracker.example.net/p', method: 'GET', statusCode: 500, resourceType: 'image' });
    w.onFail('keka', { url: 'https://acme.keka.com/x', method: 'GET', error: 'net::ERR_ABORTED', resourceType: 'xhr' });
  }
  w.flush();
  assert.deepStrictEqual(lines.map((l) => `${l.portal}:${l.event}`).sort(), ['jira:http.server', 'outlook:http.auth', 'teams:request.failed']);
  assert.match(lines.find((l) => l.portal === 'jira').msg, /queries and saves may fail/);
  w.flush();
  assert.strictEqual(lines.length, 3, 'counters reset after each minute');
});

test('Status changes: not reachable, sign-in, read failed and working again', () => {
  const { w, lines } = make();
  w.state('jira', 'ok');
  w.state('jira', 'offline');
  w.state('jira', 'offline');
  w.state('jira', 'ok');
  w.state('outlook', 'error', 'HTTP 400');
  w.state('keka', 'signin', 'password rejected');
  w.state('nope', 'offline');
  assert.deepStrictEqual(lines.map((l) => `${l.portal}:${l.event}`), ['jira:app.offline', 'jira:app.restored', 'outlook:app.read.failed', 'keka:app.signin']);
  assert.match(lines[2].msg, /Outlook's unread mail.*HTTP 400/);
});

test('Downloads, script errors and memory are logged per app', () => {
  const big = { pid: 11, memory: { workingSetSize: 1700 * 1024 }, cpu: { percentCPUUsage: 3 } };
  const wcs = [{ isDestroyed: () => false, getType: () => 'webview', session: { pid: 'teams' }, getOSProcessId: () => 11 }];
  const { w, lines } = make([big], wcs);
  w.download({ portal: 'jira', host: 'acme.atlassian.net', state: 'interrupted', received: 2048, total: 9999 });
  w.download({ portal: 'jira', state: 'completed', received: 4096 });
  w.scriptError('keka pop-up', 'TypeError: x is undefined');
  w.scriptError('keka', 'TypeError: x is undefined');
  w.flushScripts();
  w.resources();
  assert.deepStrictEqual(lines.map((l) => `${l.portal}:${l.event}:${l.level}`), ['jira:download.failed:warn', 'jira:download.done:info', 'keka:script.errors:debug', 'teams:app.memory.high:warn']);
  assert.strictEqual(lines[2].data.count, 2);
  assert.strictEqual(w.kind('teams pop-up'), 'chat');
  assert.strictEqual(w.kind('OneTask'), null);
});
