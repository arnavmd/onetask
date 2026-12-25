'use strict';
// Notes / tasks store: one JSON file, written atomically, with a full
// per-note history and a daily backup copy. Nothing is ever lost on edit:
// every change appends a snapshot to note.history.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP_BACKUPS = 90;
const HASHTAG = /(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_\-/.]*)/gu;

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeTags(list, text) {
  const out = [];
  const seen = new Set();
  const add = (t) => {
    t = String(t || '').replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!t) return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  (Array.isArray(list) ? list : []).forEach(add);
  if (text) for (const m of String(text).matchAll(HASHTAG)) add(m[2].replace(/[.\-/]+$/, ''));
  return out;
}

const DATE = /^\d{4}-\d\d-\d\d$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const REMIND = /^\d{4}-\d\d-\d\d(T([01]\d|2[0-3]):[0-5]\d)?$/;
const cleanDate = (v) => (typeof v === 'string' && DATE.test(v) ? v : null);
const cleanTime = (v) => (typeof v === 'string' && TIME.test(v) ? v : null);
const cleanRemind = (v) => (typeof v === 'string' && REMIND.test(v) ? v : null);

// A link back to where a note came from. itemId + portal (+ account when known)
// identify a dashboard item, so adding the same item twice reuses one task.
function cleanSource(s) {
  if (!s || typeof s !== 'object') return null;
  const url = /^https?:\/\//i.test(String(s.url || '')) ? String(s.url).slice(0, 2000) : '';
  const itemId = String(s.itemId || '').slice(0, 200);
  if (!url && !itemId) return null;
  const out = { title: String(s.title || '').slice(0, 300), url, portal: String(s.portal || '').slice(0, 40) };
  if (itemId) out.itemId = itemId;
  if (s.account) out.account = String(s.account).slice(0, 120);
  if (s.label) out.label = String(s.label).slice(0, 120);
  return out;
}

function sameItem(a, b) {
  return !!(a && b && a.itemId && a.itemId === b.itemId && a.portal === b.portal && (!a.account || !b.account || a.account === b.account));
}

function snapshot(n) {
  return { text: n.text, tags: [...n.tags], kind: n.kind, done: n.done, due: n.due, dueTime: n.dueTime || null, plannedFor: n.plannedFor || null, remindAt: n.remindAt || null, pinned: n.pinned, archived: n.archived };
}

class NotesStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'notes.json');
    this.backupDir = path.join(dir, 'backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
    this.notes = this._load();
  }

  _load() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(d.notes) ? d.notes : [];
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      // Corrupt file: keep it aside and fall back to the newest backup.
      const bad = `${this.file}.corrupt-${Date.now()}`;
      fs.copyFileSync(this.file, bad);
      console.error(`[onetask] notes.json unreadable (${e.message}); kept as ${bad}, restoring newest backup`);
      const backups = fs.readdirSync(this.backupDir).filter((f) => f.endsWith('.json')).sort();
      for (const f of backups.reverse()) {
        try {
          const d = JSON.parse(fs.readFileSync(path.join(this.backupDir, f), 'utf8'));
          if (Array.isArray(d.notes)) return d.notes;
        } catch { /* try older */ }
      }
      return [];
    }
  }

  _save() {
    const day = path.join(this.backupDir, `notes-${today()}.json`);
    if (fs.existsSync(this.file) && !fs.existsSync(day)) {
      fs.copyFileSync(this.file, day);
      const all = fs.readdirSync(this.backupDir).filter((f) => /^notes-\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
      all.slice(0, Math.max(0, all.length - KEEP_BACKUPS)).forEach((f) => fs.unlinkSync(path.join(this.backupDir, f)));
    }
    const tmp = `${this.file}.tmp`;
    const fd = fs.openSync(tmp, 'w');
    fs.writeSync(fd, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), notes: this.notes }, null, 1));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fs.renameSync(tmp, this.file);
  }

  get(id) {
    return this.notes.find((n) => n.id === id) || null;
  }

  // Finds an open (not done, not trashed) task linked to the same app item.
  findLinked(source) {
    const s = cleanSource(source);
    if (!s || !s.itemId) return null;
    return this.notes.find((n) => !n.archived && n.kind === 'task' && !n.done && sameItem(n.source, s)) || null;
  }

  // Returns { note, existing }. A repeated request id (a retried save) or, with
  // input.dedupe, an open task for the same app item returns that note instead
  // of creating a second one.
  create(input) {
    const text = String(input.text || '').trim();
    if (!text) throw Object.assign(new Error('Note text is empty'), { status: 400 });
    const reqId = typeof input.reqId === 'string' && /^[\w-]{8,64}$/.test(input.reqId) ? input.reqId : null;
    if (reqId) {
      const prev = this.notes.find((n) => n.reqId === reqId);
      if (prev) return { note: prev, existing: true, retry: true };
    }
    if (input.dedupe && input.kind === 'task') {
      const prev = this.findLinked(input.source);
      if (prev) return { note: prev, existing: true };
    }
    const now = new Date().toISOString();
    const n = {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      text,
      tags: normalizeTags(input.tags, text),
      kind: input.kind === 'task' ? 'task' : 'note',
      done: false,
      doneAt: null,
      due: cleanDate(input.due),
      pinned: !!input.pinned,
      archived: false,
      source: cleanSource(input.source),
      history: [],
    };
    // Optional fields (added in the Today redesign): written only when set, so
    // older notes and older versions of OneTask keep reading the file as before.
    const dueTime = n.due ? cleanTime(input.dueTime) : null;
    if (dueTime) n.dueTime = dueTime;
    const planned = cleanDate(input.plannedFor);
    if (planned) n.plannedFor = planned;
    const remindAt = cleanRemind(input.remindAt);
    if (remindAt) n.remindAt = remindAt;
    if (reqId) n.reqId = reqId;
    n.history.push({ at: now, action: 'created', snapshot: snapshot(n) });
    this.notes.push(n);
    this._save();
    return { note: n, existing: false };
  }

  update(id, patch) {
    const n = this.get(id);
    if (!n) throw Object.assign(new Error('Note not found'), { status: 404 });
    const actions = [];
    if (patch.text !== undefined) {
      const text = String(patch.text).trim();
      if (!text) throw Object.assign(new Error('Note text is empty'), { status: 400 });
      if (text !== n.text) { n.text = text; actions.push('edited'); }
    }
    if (patch.tags !== undefined || patch.text !== undefined) {
      const tags = normalizeTags(patch.tags !== undefined ? patch.tags : n.tags, n.text);
      if (tags.join('\u0000') !== n.tags.join('\u0000')) { n.tags = tags; if (!actions.includes('edited')) actions.push('retagged'); }
    }
    if (patch.kind !== undefined) {
      const kind = patch.kind === 'task' ? 'task' : 'note';
      if (kind !== n.kind) { n.kind = kind; actions.push(kind === 'task' ? 'made task' : 'made note'); }
    }
    if (patch.due !== undefined && cleanDate(patch.due) !== n.due) { n.due = cleanDate(patch.due); actions.push('due changed'); }
    if (patch.dueTime !== undefined || (patch.due !== undefined && !n.due)) {
      const t = n.due ? cleanTime(patch.dueTime !== undefined ? patch.dueTime : n.dueTime) : null;
      if (t !== (n.dueTime || null)) { if (t) n.dueTime = t; else delete n.dueTime; if (!actions.includes('due changed')) actions.push('due changed'); }
    }
    if (patch.plannedFor !== undefined) {
      const d = cleanDate(patch.plannedFor);
      if (d !== (n.plannedFor || null)) { if (d) n.plannedFor = d; else delete n.plannedFor; actions.push(d ? 'planned for ' + d : 'removed from My day'); }
    }
    if (patch.remindAt !== undefined) {
      const r = cleanRemind(patch.remindAt);
      if (r !== (n.remindAt || null)) { if (r) n.remindAt = r; else delete n.remindAt; actions.push(r ? 'reminder set' : 'reminder removed'); }
    }
    if (patch.source !== undefined) {
      const src = cleanSource(patch.source);
      if (JSON.stringify(src) !== JSON.stringify(n.source || null)) { n.source = src; actions.push(src ? 'linked' : 'unlinked'); }
    }
    if (patch.done !== undefined && !!patch.done !== n.done) {
      n.done = !!patch.done;
      n.doneAt = n.done ? new Date().toISOString() : null;
      actions.push(n.done ? 'completed' : 'reopened');
    }
    if (patch.pinned !== undefined && !!patch.pinned !== n.pinned) { n.pinned = !!patch.pinned; actions.push(n.pinned ? 'pinned' : 'unpinned'); }
    if (patch.archived !== undefined && !!patch.archived !== n.archived) { n.archived = !!patch.archived; actions.push(n.archived ? 'moved to trash' : 'restored'); }
    if (!actions.length) return n;
    n.updatedAt = new Date().toISOString();
    n.history.push({ at: n.updatedAt, action: actions.join(', '), snapshot: snapshot(n) });
    this._save();
    return n;
  }

  // Permanent delete is only allowed from the trash.
  remove(id) {
    const n = this.get(id);
    if (!n) throw Object.assign(new Error('Note not found'), { status: 404 });
    if (!n.archived) throw Object.assign(new Error('Move the note to trash first'), { status: 400 });
    this.notes = this.notes.filter((x) => x.id !== id);
    this._save();
  }

  list({ q = '', tags = [], status = 'all' } = {}) {
    const needle = q.trim().toLowerCase();
    const want = tags.map((t) => t.toLowerCase());
    return this.notes
      .filter((n) => {
        if (status === 'trash') { if (!n.archived) return false; } else if (n.archived) return false;
        if (status === 'open' && !(n.kind === 'task' && !n.done)) return false;
        if (status === 'tasks' && n.kind !== 'task') return false;
        if (status === 'done' && !(n.kind === 'task' && n.done)) return false;
        if (status === 'notes' && n.kind !== 'note') return false;
        if (status === 'pinned' && !n.pinned) return false;
        const lower = n.tags.map((t) => t.toLowerCase());
        if (want.some((t) => !lower.includes(t))) return false;
        if (needle) {
          const hay = `${n.text}\n${n.tags.join(' ')}\n${n.source ? n.source.title : ''}`.toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  tags() {
    const counts = new Map();
    for (const n of this.notes) {
      if (n.archived) continue;
      for (const t of n.tags) {
        const k = t.toLowerCase();
        const e = counts.get(k) || { tag: t, count: 0 };
        e.count++;
        counts.set(k, e);
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  exportMarkdown() {
    const lines = ['# OneTask notes', '', `Exported ${new Date().toLocaleString()}`, ''];
    for (const n of [...this.notes].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))) {
      const box = n.kind === 'task' ? (n.done ? '[x] ' : '[ ] ') : '';
      lines.push(`## ${box}${new Date(n.createdAt).toLocaleString()}${n.archived ? ' (trash)' : ''}`);
      if (n.tags.length) lines.push(`Tags: ${n.tags.map((t) => '#' + t).join(' ')}`);
      if (n.due) lines.push(`Due: ${n.due}${n.dueTime ? ' ' + n.dueTime : ''}`);
      if (n.plannedFor) lines.push(`Planned for: ${n.plannedFor}`);
      if (n.remindAt) lines.push(`Reminder: ${n.remindAt.replace('T', ' ')}`);
      if (n.source) lines.push(`Source: [${n.source.title || n.source.url}](${n.source.url})`);
      lines.push('', n.text, '');
      if (n.history.length > 1) {
        lines.push('<details><summary>History</summary>', '');
        for (const h of n.history) lines.push(`- ${new Date(h.at).toLocaleString()}: ${h.action}`);
        lines.push('', '</details>', '');
      }
    }
    return lines.join('\n');
  }
}

module.exports = { NotesStore, normalizeTags, cleanSource, sameItem };
