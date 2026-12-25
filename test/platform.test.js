'use strict';
// Windows-only parts of electron/platform.js that can be checked on Linux: weekly backups.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { extractZip } = require('../electron/zipwriter');
const { weeklyBackup, pruneWeekly } = require('../electron/platform');

const DAY = 86400000;
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-plat-'));
  const data = path.join(dir, 'data');
  fs.mkdirSync(path.join(data, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(data, 'notes.json'), '[]');
  fs.writeFileSync(path.join(data, 'credentials.json'), '{}');
  fs.writeFileSync(path.join(data, 'logs', 'onetask-2026-12-23.jsonl'), 'x');
  fs.writeFileSync(path.join(data, 'backups', 'notes-2026-12-23.json'), '[]');
  fs.writeFileSync(path.join(dir, 'settings.json'), '{}');
  return { dir, data, settings: path.join(dir, 'settings.json'), dest: path.join(dir, 'OneTask-backups') };
}
// Unpacks with OneTask's own reader (checks every checksum), so this runs on Windows too.
const unpack = (file) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-unz-')); return { d, names: extractZip(file, d).sort() }; };

test('Weekly backup zips data (not logs or the token file) and settings without PowerShell, then skips until 7 days pass', async () => {
  const s = sandbox();
  fs.writeFileSync(path.join(s.data, 'secrets.json'), '{"jiraPat":"x"}');
  const file = await new Promise((res, rej) => weeklyBackup({ dataDir: s.data, settingsFile: s.settings, dest: s.dest, done: (e, f) => (e ? rej(e) : res(f)) }));
  assert.match(path.basename(file), /^weekly-\d{8}\.zip$/);
  const { d, names } = unpack(file);
  assert.deepEqual(names, ['OneTask/data/backups/notes-2026-12-23.json', 'OneTask/data/credentials.json', 'OneTask/data/notes.json', 'OneTask/settings.json']);
  assert.equal(fs.readFileSync(path.join(d, 'OneTask', 'data', 'notes.json'), 'utf8'), '[]');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'only you can read it');
  assert.deepEqual(fs.readdirSync(s.dest), [path.basename(file)], 'no partial file left');
  const again = await new Promise((res) => weeklyBackup({ dataDir: s.data, settingsFile: s.settings, dest: s.dest, done: (_e, f) => res(f) }));
  assert.equal(again, null);
});

test('A failed zip leaves nothing behind', async () => {
  const s = sandbox();
  fs.mkdirSync(s.dest);
  // can't write there: a folder named like the zip already sits in the way of the rename
  const d = new Date();
  fs.mkdirSync(path.join(s.dest, `weekly-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.zip`, 'x'), { recursive: true });
  const before = fs.readdirSync(s.dest).sort();
  const err = await new Promise((res) => weeklyBackup({ dataDir: s.data, settingsFile: s.settings, dest: s.dest, force: true, done: (e) => res(e) }));
  assert.ok(err);
  assert.deepEqual(fs.readdirSync(s.dest).sort(), before, 'no partial zip left');
});

test('Old weekly zips go after 7 days, but never the newest', () => {
  const s = sandbox();
  fs.mkdirSync(s.dest);
  const now = Date.now();
  const mk = (name, ageDays) => { const p = path.join(s.dest, name); fs.writeFileSync(p, 'z'); const t = (now - ageDays * DAY) / 1000; fs.utimesSync(p, t, t); };
  mk('weekly-20261201.zip', 22); mk('weekly-20261208.zip', 15); mk('weekly-20261216.zip', 8);
  assert.deepEqual(pruneWeekly(s.dest, now).sort(), ['weekly-20261201.zip', 'weekly-20261208.zip']);
  assert.deepEqual(fs.readdirSync(s.dest), ['weekly-20261216.zip']);
});
