'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { NotesStore } = require('../server/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'onetask-test-'));

test('A retried save with the same request id creates one note', () => {
  const s = new NotesStore(tmp());
  const a = s.create({ text: 'Confirm window', kind: 'task', reqId: 'req-12345678' });
  const b = s.create({ text: 'Confirm window', kind: 'task', reqId: 'req-12345678' });
  assert.equal(a.existing, false);
  assert.equal(b.existing, true);
  assert.equal(b.note.id, a.note.id);
  assert.equal(s.notes.length, 1);
});

test('Adding the same app item twice reuses the open task; after completion a new one may be made', () => {
  const s = new NotesStore(tmp());
  const src = { portal: 'jira', itemId: 'OPS-1', url: 'http://jira.example.test/browse/OPS-1', title: 'A' };
  const a = s.create({ text: 'A', kind: 'task', source: src, dedupe: true });
  s.update(a.note.id, { text: 'My own wording', due: '2026-12-30' });
  const b = s.create({ text: 'A', kind: 'task', source: src, dedupe: true });
  assert.equal(b.existing, true);
  assert.equal(b.note.text, 'My own wording');
  assert.equal(b.note.due, '2026-12-30');
  s.update(a.note.id, { done: true });
  const c = s.create({ text: 'A', kind: 'task', source: src, dedupe: true });
  assert.equal(c.existing, false);
  // survives a restart
  const s2 = new NotesStore(s.dir);
  assert.equal(s2.notes.filter((n) => n.source && n.source.itemId === 'OPS-1').length, 2);
  assert.equal(s2.findLinked(src).id, c.note.id);
});

test('New optional fields are validated and only written when set', () => {
  const s = new NotesStore(tmp());
  const { note } = s.create({ text: 'x', kind: 'task', plannedFor: '2026-12-21', due: '2026-12-22', dueTime: '15:00', remindAt: '2026-12-21T09:30', source: { portal: 'p', url: 'javascript:alert(1)' } });
  assert.equal(note.plannedFor, '2026-12-21');
  assert.equal(note.dueTime, '15:00');
  assert.equal(note.remindAt, '2026-12-21T09:30');
  assert.equal(note.source, null, 'non-http links are dropped');
  const bad = s.create({ text: 'y', kind: 'task', plannedFor: 'tomorrow', due: '22/12/2026', dueTime: '25:00', remindAt: '2026-12-21 9am' }).note;
  assert.ok(!('plannedFor' in bad) && !('dueTime' in bad) && !('remindAt' in bad));
  assert.equal(bad.due, null);
  s.update(note.id, { plannedFor: null, due: null });
  assert.ok(!('plannedFor' in note) && !('dueTime' in note), 'clearing removes the fields');
  assert.match(note.history.at(-1).action, /removed from My day/);
});

test('Older notes files (before this redesign) load, edit and export unchanged', () => {
  const dir = tmp();
  const old = { version: 1, savedAt: '2026-12-20T10:00:00.000Z', notes: [
    { id: '11111111-1111-4111-8111-111111111111', createdAt: '2026-12-20T09:00:00.000Z', updatedAt: '2026-12-20T09:00:00.000Z', text: 'Old task #ops', tags: ['ops'], kind: 'task', done: false, doneAt: null, due: '2026-12-24', pinned: true, archived: false, source: { title: 'Page', url: 'https://x.example.test/', portal: 'x' }, history: [{ at: '2026-12-20T09:00:00.000Z', action: 'created', snapshot: { text: 'Old task #ops', tags: ['ops'], kind: 'task', done: false, due: '2026-12-24', pinned: true, archived: false } }] },
    { id: '22222222-2222-4222-8222-222222222222', createdAt: '2026-12-19T09:00:00.000Z', updatedAt: '2026-12-19T09:00:00.000Z', text: 'Old note', tags: [], kind: 'note', done: false, doneAt: null, due: null, pinned: false, archived: true, source: null, history: [] },
  ] };
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify(old));
  const s = new NotesStore(dir);
  assert.equal(s.list({ status: 'all' }).length, 1);
  assert.equal(s.list({ status: 'trash' }).length, 1);
  assert.equal(s.list({ status: 'pinned' }).length, 1);
  assert.equal(s.list({ tags: ['ops'] }).length, 1);
  s.update('11111111-1111-4111-8111-111111111111', { plannedFor: '2026-12-21' });
  const re = JSON.parse(fs.readFileSync(path.join(dir, 'notes.json'), 'utf8'));
  assert.equal(re.notes[0].plannedFor, '2026-12-21');
  assert.equal(re.notes[0].source.url, 'https://x.example.test/');
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).some((f) => f.startsWith('notes-')), 'a daily backup of the old file is made first');
  const md = s.exportMarkdown();
  assert.match(md, /Old task #ops/);
  assert.match(md, /Planned for: 2026-12-21/);
  s.remove('22222222-2222-4222-8222-222222222222');
  assert.throws(() => s.remove('11111111-1111-4111-8111-111111111111'), /trash first/);
});
