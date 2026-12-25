'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../web/core.js');

const T = '2026-12-21';
let seq = 0;
const task = (o) => ({ id: 'id' + (++seq), kind: 'task', done: false, archived: false, tags: [], text: o.text || 'task ' + seq, createdAt: `2026-12-${String(10 + (seq % 9)).padStart(2, '0')}T08:00:00.000Z`, due: null, ...o });

test('My day: overdue, timed, due today, then planned; each task once', () => {
  const notes = [
    task({ text: 'planned', plannedFor: T }),
    task({ text: 'due today untimed', due: T }),
    task({ text: 'timed 15:00', due: T, dueTime: '15:00', plannedFor: T }),
    task({ text: 'timed 09:30', due: T, dueTime: '09:30' }),
    task({ text: 'overdue 2', due: '2026-12-19' }),
    task({ text: 'overdue 1', due: '2026-12-20', plannedFor: T }),
    task({ text: 'tomorrow', due: '2026-12-22' }),
    task({ text: 'done overdue', due: '2026-12-01', done: true }),
    task({ text: 'trashed', plannedFor: T, archived: true }),
    { id: 'n1', kind: 'note', text: 'a note', plannedFor: T, tags: [], createdAt: 'x' },
    task({ text: 'planned yesterday', plannedFor: '2026-12-20' }),
  ];
  const day = C.myDay(notes, T).map((x) => x.n.text);
  assert.deepEqual(day, ['overdue 2', 'overdue 1', 'timed 09:30', 'timed 15:00', 'due today untimed', 'planned']);
  assert.equal(new Set(day).size, day.length);
});

test('Midnight: the same data moves to the next day by local date', () => {
  const notes = [task({ text: 'planned 21', plannedFor: T }), task({ text: 'due 22', due: '2026-12-22' })];
  assert.deepEqual(C.myDay(notes, '2026-12-22').map((x) => x.n.text), ['due 22']);
  assert.deepEqual(C.carriedOver(notes, '2026-12-22').map((n) => n.text), ['planned 21']);
  assert.equal(C.dueLabel(notes[1], '2026-12-23').text, 'Overdue · due yesterday');
  assert.equal(C.dueLabel(notes[1], '2026-12-25').text, 'Overdue · due 3 days ago');
  assert.equal(C.dueLabel({ due: T, dueTime: '15:00' }, T).text, 'Due today at 15:00');
  assert.equal(C.dueLabel({ due: '2026-12-22' }, T).text, 'Due tomorrow');
  // DST-safe day difference
  assert.equal(C.dayDiff('2026-03-28', '2026-03-30'), 2);
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
});

test('Tasks view puts every open task in exactly one group', () => {
  const notes = [
    task({ text: 'carried', plannedFor: '2026-12-19' }),
    task({ text: 'carried + due later', plannedFor: '2026-12-19', due: '2026-12-30' }),
    task({ text: 'overdue', due: '2026-12-20' }),
    task({ text: 'today', plannedFor: T }),
    task({ text: 'tomorrow', due: '2026-12-22' }),
    task({ text: 'week', due: '2026-12-25' }),
    task({ text: 'later', due: '2027-01-30' }),
    task({ text: 'none' }),
    task({ text: 'done', done: true }),
  ];
  const g = C.groupOpenTasks(notes, T);
  const all = Object.values(g).flat().map((n) => n.text);
  assert.equal(all.length, 8);
  assert.equal(new Set(all).size, 8);
  assert.deepEqual(g.earlier.map((n) => n.text).sort(), ['carried', 'carried + due later']);
  assert.deepEqual(g.overdue.map((n) => n.text), ['overdue']);
  assert.deepEqual(g.today.map((n) => n.text), ['today']);
});

test('Agenda: timed reminders first in time order, then untimed; next one', () => {
  const notes = [
    task({ text: 'untimed reminder', remindAt: T }),
    task({ text: 'deadline 15:00', due: T, dueTime: '15:00' }),
    { id: 'n', kind: 'note', text: 'lunch', remindAt: `${T}T13:00`, tags: [], createdAt: 'a' },
    task({ text: 'other day', remindAt: '2026-12-22T09:00' }),
    task({ text: 'trashed', remindAt: `${T}T08:00`, archived: true }),
  ];
  const a = C.agendaFor(notes, T);
  assert.deepEqual(a.map((e) => e.n.text), ['lunch', 'deadline 15:00', 'untimed reminder']);
  assert.equal(C.nextEntry(a, '14:00').n.text, 'deadline 15:00');
  assert.equal(C.nextEntry(a, '16:00'), null);
});

test('Same Jira issue in two lists collapses to one row with both reasons', () => {
  const data = { auth: true,
    mine: { total: 2, issues: [{ key: 'OPS-1', summary: 'A', status: 'To Do', updated: '2026-12-21T09:00:00.000+0000' }, { key: 'OPS-2', summary: 'B', updated: '2026-12-20T09:00:00.000+0000' }] },
    recent: { total: 1, issues: [{ key: 'OPS-1', summary: 'A', status: 'To Do', updated: '2026-12-21T10:00:00.000+0000' }] } };
  const lists = C.normalize('jira', data, { source: 'jira', portalUrl: 'http://jira.example.test/' });
  const merged = C.mergeLists(lists, ['assigned', 'recent']);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0].reasons, ['Assigned to you', 'Updated in the last 24 h']);
  assert.equal(merged[0].url, 'http://jira.example.test/browse/OPS-1');
  assert.equal(merged[0].time, Date.parse('2026-12-21T10:00:00.000+0000'));
});

test('All feed: one recent item per source first, then by recency; missing times keep source order', () => {
  const mk = (source, id, time, order) => ({ key: `${source}:${id}`, source, id, time, order });
  const by = {
    teams: [mk('teams', 'c1', null, 0), mk('teams', 'c2', null, 1)],
    outlook: [mk('outlook', 'm1', 5000, 0), mk('outlook', 'm2', 9000, 1), mk('outlook', 'm3', 8000, 2)],
    jira: [mk('jira', 'j1', 1000, 0), mk('jira', 'j2', 7000, 1)],
  };
  const all = C.buildAll(by, ['teams', 'outlook', 'jira']).map((x) => x.key);
  assert.deepEqual(all.slice(0, 3), ['outlook:m2', 'jira:j2', 'teams:c1']);
  assert.deepEqual(all.slice(3), ['outlook:m3', 'outlook:m1', 'jira:j1', 'teams:c2']);
  assert.deepEqual(C.buildAll(by, ['teams', 'outlook', 'jira']).map((x) => x.key), all, 'stable');
});

test('Counts: 99+ badge, full number for labels, zero and unknown differ', () => {
  assert.deepEqual(C.fmtCount(3668), { short: '99+', full: '3,668' });
  assert.deepEqual(C.fmtCount(0), { short: '0', full: '0' });
  assert.deepEqual(C.fmtCount(null), { short: '', full: '' });
});

test('Verification codes in mail subjects are hidden; ordinary numbers are not', () => {
  assert.equal(C.maskCodes('Your verification code is 482913'), 'Your verification code is ••••••');
  assert.equal(C.maskCodes('Use 7731-2290 as your one-time passcode'), 'Use •••••• as your one-time passcode');
  assert.equal(C.maskCodes('Nightly build #8812 failed'), 'Nightly build #8812 failed');
  const lists = C.normalize('outlook', { auth: true, inboxUnread: 3668, items: [{ id: 'c1', sender: 'X', subject: 'Your sign-in code 123456', preview: 'BODY TEXT', time: '9:00 AM', when: '' }] }, { source: 'outlook' });
  assert.equal(lists.unread[0].title, 'Your sign-in code ••••••');
  assert.ok(!JSON.stringify(lists).includes('BODY TEXT'), 'message bodies never reach the feed');
});

test('Safe links drop sign-in pages and secrets in the address', () => {
  assert.deepEqual(C.safeUrl('https://login.microsoftonline.com/common/oauth2/authorize?code=abc', 'https://teams.example.test/'), { url: 'https://teams.example.test/', exact: false });
  const s = C.safeUrl('https://app.example.test/item/9?id=5&token=SECRET&session=x#access_token=y', 'https://app.example.test/');
  assert.equal(s.url, 'https://app.example.test/item/9?id=5');
  assert.equal(s.exact, false);
  assert.deepEqual(C.safeUrl('http://jira.example.test/browse/OPS-1'), { url: 'http://jira.example.test/browse/OPS-1', exact: true });
});

test('Linked task identity: same app + item (+ account when both known)', () => {
  const notes = [task({ source: { portal: 'jira', itemId: 'OPS-1', account: 'a' } }), task({ source: { portal: 'jira', itemId: 'OPS-2' }, done: true })];
  assert.ok(C.linkedTask(notes, { portal: 'jira', itemId: 'OPS-1' }));
  assert.ok(C.linkedTask(notes, { portal: 'jira', itemId: 'OPS-1', account: 'a' }));
  assert.equal(C.linkedTask(notes, { portal: 'jira', itemId: 'OPS-1', account: 'b' }), null);
  assert.equal(C.linkedTask(notes, { portal: 'keka', itemId: 'OPS-1' }), null);
  assert.equal(C.linkedTask(notes, { portal: 'jira', itemId: 'OPS-2' }), null, 'completed tasks are not reused');
});

test('Search groups results and ranks word starts', () => {
  const r = C.search([
    { group: 'Tasks', title: 'Confirm deployment window', text: 'Confirm deployment window #release' },
    { group: 'Notes', title: 'Redeploy notes', text: 'Redeploy notes' },
    { group: 'Apps', title: 'Jira', text: 'Jira jira.example.test' },
  ], 'deploy');
  assert.deepEqual(r.map((x) => x.title), ['Confirm deployment window', 'Redeploy notes']);
  assert.equal(C.search([], '').length, 0);
});

test('Masked account summaries', () => {
  assert.equal(C.maskUser('adrian@example.test'), 'a•••n@example.test');
  assert.equal(C.maskUser('jo'), 'j•••');
});
