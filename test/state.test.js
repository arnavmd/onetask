'use strict';
// launcher/state.js: which installed version the loader runs, and when it rolls back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../launcher/state');

test('Versions compare like releases (pre-releases come before the release)', () => {
  assert.ok(S.compare('1.10.0', '1.9.3') > 0);
  assert.ok(S.compare('1.2.0-beta.1', '1.2.0') < 0);
  assert.equal(S.compare('2.0.0', '2.0.0'), 0);
  assert.throws(() => S.compare('1.2', '1.2.0'));
});

const avail = (...vs) => Object.fromEntries(vs.map((v) => [v, `/x/${v}`]));

test('Runs the current version; a new one is on trial and counts its tries', () => {
  assert.equal(S.choose({ current: '1.1.0' }, avail('1.0.0', '1.1.0')).version, '1.1.0');
  const r = S.choose({ current: '1.2.0', previous: '1.1.0', pending: true, tries: 0 }, avail('1.1.0', '1.2.0'));
  assert.equal(r.version, '1.2.0');
  assert.equal(r.state.tries, 1);
});

test('A version that fails to start twice is rolled back and never picked again by itself', () => {
  const r = S.choose({ current: '1.2.0', previous: '1.1.0', pending: true, tries: 2 }, avail('1.1.0', '1.2.0'), 'T');
  assert.equal(r.version, '1.1.0');
  assert.deepEqual(r.state.skip, ['1.2.0']);
  assert.deepEqual(r.state.rolledBack, { from: '1.2.0', to: '1.1.0', at: 'T' });
  assert.equal(r.state.pending, false);
  // next start: stays on 1.1.0 although 1.2.0 is newer and still there
  assert.equal(S.choose(r.state, avail('1.1.0', '1.2.0')).version, '1.1.0');
});

test('No state, a missing version, or a newer full package installed on top', () => {
  assert.equal(S.choose({}, avail('1.0.0', '1.3.0')).version, '1.3.0');
  assert.equal(S.choose({ current: '9.9.9' }, avail('1.0.0')).version, '1.0.0');
  const r = S.choose({ current: '1.1.0' }, avail('1.1.0', '1.4.0'));
  assert.equal(r.version, '1.4.0');
  assert.equal(r.state.previous, '1.1.0');
  assert.equal(r.state.pending, true, 'the newer one is on trial too');
  assert.equal(S.choose({}, {}).version, null);
});

test('Only complete version folders count', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-st-'));
  const mk = (v, mark = v) => { fs.mkdirSync(path.join(root, v, 'electron'), { recursive: true }); fs.writeFileSync(path.join(root, v, 'electron', 'main.js'), ''); if (mark) fs.writeFileSync(path.join(root, v, S.MARK), mark); };
  mk('1.0.0'); mk('1.1.0', null); mk('1.2.0', '1.3.0'); fs.mkdirSync(path.join(root, '1.4.0.partial'));
  assert.deepEqual(Object.keys(S.available([root])), ['1.0.0']);
  S.writeState(root, { current: '1.0.0' });
  assert.equal(S.readState(root).current, '1.0.0');
});
