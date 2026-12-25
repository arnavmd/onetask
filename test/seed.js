'use strict';
// Writes synthetic sample notes into a data folder (never real user data).
// Usage: node test/seed.js <data-dir>
const fs = require('fs');
const path = require('path');
const { NotesStore } = require('../server/store');

const dir = process.argv[2];
if (!dir) { console.error('usage: node test/seed.js <data-dir>'); process.exit(1); }
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const pad = (n) => String(n).padStart(2, '0');
const day = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const s = new NotesStore(dir);
const add = (o, tweak) => { const { note } = s.create(o); if (tweak) { tweak(note); s._save(); } return note; };
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();

add({ text: 'Confirm deployment window with QA', kind: 'task', plannedFor: day(0), tags: ['release'], source: { portal: 'teams', itemId: '19:qa-team@thread.v2', title: 'QA team', label: 'Teams group chat', url: 'https://teams.example.test/' } }, (n) => { n.createdAt = ago(3); });
add({ text: 'Send weekly status report to the platform leads', kind: 'task', due: day(-1), tags: ['reporting'] }, (n) => { n.createdAt = ago(30); });
add({ text: 'Review the OPS-1423 fix with the backend team', kind: 'task', due: day(0), dueTime: '15:00', source: { portal: 'jira', itemId: 'OPS-1423', title: 'Login page times out behind the corporate proxy', label: 'Jira OPS-1423', url: 'http://jira.example.test/browse/OPS-1423' } }, (n) => { n.createdAt = ago(20); });
add({ text: 'Renew the TLS certificate for the staging gateway before it expires and tell the on-call channel once it is rotated', kind: 'task', due: day(3), tags: ['infra'] }, (n) => { n.createdAt = ago(50); });
add({ text: 'Prepare sprint demo', kind: 'task', plannedFor: day(-1), tags: ['sprint'] }, (n) => { n.createdAt = ago(28); });
add({ text: 'Update runbook for database failover', kind: 'task', tags: ['infra'] }, (n) => { n.createdAt = ago(80); });
add({ text: 'Book meeting room for retro', kind: 'task' }, (n) => { n.done = true; n.doneAt = ago(22); n.createdAt = ago(40); });
add({ text: 'Call vendor about licence renewal', kind: 'task', remindAt: `${day(0)}T16:30` }, (n) => { n.createdAt = ago(5); });
add({ text: 'Team lunch', kind: 'note', remindAt: `${day(0)}T13:00` }, (n) => { n.createdAt = ago(6); n.updatedAt = ago(6); });
add({ text: 'Release checklist\n- Freeze merges at 14:00\n- Tag build\n- Smoke test on staging\n- Announce in #release', kind: 'note', pinned: true, tags: ['release'] }, (n) => { n.createdAt = ago(72); n.updatedAt = ago(2); });
add({ text: 'Ideas for dashboard alerts\nGroup noisy alerts by host; mute during maintenance windows.', kind: 'note', tags: ['ideas'] }, (n) => { n.createdAt = ago(26); n.updatedAt = ago(26); });
add({ text: '1:1 notes: discuss on-call rotation and training budget', kind: 'note', tags: ['people'] }, (n) => { n.createdAt = ago(100); n.updatedAt = ago(100); });
// Synthetic apps: same ids and readers as the real defaults, example.test addresses.
const portals = [
  ['teams', 'Teams', 'T', '#5b5fc7', 'https://teams.example.test/', 'teams', 0],
  ['outlook', 'Outlook', 'O', '#0f6cbd', 'https://outlook.example.test/mail/', 'outlook', 0],
  ['keka', 'Keka', 'K', '#7b4dff', 'https://keka.example.test/', 'generic', 30],
  ['jira', 'Jira', 'J', '#2684ff', 'http://jira.example.test/', 'jira', 15],
  ['serviceops', 'ServiceOps', 'SO', '#f97316', 'https://serviceops.example.test/t/request', 'serviceops', 5],
].map(([id, name, short, color, url, probe, autoReloadMinutes]) => ({ id, name, short, color, url, probe, enabled: true, autoReloadMinutes }));
fs.writeFileSync(path.join(dir, '..', 'settings.json'), JSON.stringify({ port: 4800, portals }, null, 2));
console.log(`seeded ${s.notes.length} sample notes into ${path.resolve(dir)}`);
