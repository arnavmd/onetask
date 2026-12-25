'use strict';
// OneTask local server: serves the UI and the notes API on 127.0.0.1 only.
// Run standalone with `npm run server`, or it is started by the desktop app.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { NotesStore } = require('./store');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const CONFIG_DIR = path.join(ROOT, 'config');
// ONETASK_SETTINGS lets tests use their own settings file.
const SETTINGS_FILE = process.env.ONETASK_SETTINGS || path.join(CONFIG_DIR, 'settings.json');
const DATA_DIR = process.env.ONETASK_DATA || path.join(ROOT, 'data');
const VERSION = (() => { try { return require('../package.json').version; } catch { return ''; } })();

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
};

// The app kinds OneTask reads for Today; anything else is a plain web app ("generic").
const PROBES = ['teams', 'outlook', 'jira', 'serviceops', 'generic'];

// Settings from older versions: a reader that no longer exists becomes a plain web app, and a
// bundled icon that's no longer shipped falls back to the site's own icon.
function tidyPortal(p) {
  const out = { ...p };
  if (!PROBES.includes(out.probe)) out.probe = 'generic';
  if (typeof out.icon === 'string' && out.icon.startsWith('icons/') && !fs.existsSync(path.join(WEB, out.icon))) delete out.icon;
  return out;
}

function loadSettings() {
  const defaults = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'defaults.json'), 'utf8'));
  let user = {};
  try { user = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') console.error('[onetask] config/settings.json unreadable, using defaults:', e.message);
  }
  return { ...defaults, ...user, jira: { ...defaults.jira, ...(user.jira || {}) }, portals: (user.portals || defaults.portals).map(tidyPortal) };
}

// Private files: only you can read them (mode 600; Windows keeps %APPDATA% per user anyway).
function writePrivate(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch { /* not on every file system */ }
  fs.renameSync(tmp, file);
}

function saveSettings(s) {
  const { pat, ...jira } = s.jira || {};   // the token never goes in settings.json
  writePrivate(SETTINGS_FILE, JSON.stringify({ ...s, jira }, null, 2));
}

// The Jira token lives in data/secrets.json (private, left out of backups),
// tied to the Jira address it was saved for: if that address changes, the token
// is not sent there until you save it again.
const SECRETS_FILE = path.join(DATA_DIR, 'secrets.json');
function readSecrets() { try { return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8')); } catch { return {}; } }
function writeSecrets(x) { writePrivate(SECRETS_FILE, JSON.stringify(x, null, 2)); }
function jiraToken(settings) {
  const s = readSecrets();
  if (!s.jiraPat) return { pat: '' };
  if (s.jiraOrigin !== jiraBase(settings)) return { pat: '', moved: true };
  return { pat: s.jiraPat };
}

// Older versions kept the token in settings.json: move it to secrets.json once.
function moveOldToken() {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return; }
  if (!raw.jira || !raw.jira.pat) return;
  const s = loadSettings();
  writeSecrets({ ...readSecrets(), jiraPat: raw.jira.pat, jiraOrigin: jiraBase(s) });
  delete raw.jira.pat;
  writePrivate(SETTINGS_FILE, JSON.stringify(raw, null, 2));
}

function publicSettings(s) {
  const t = jiraToken(s);
  const { pat, ...jira } = s.jira || {};
  return { ...s, jira: { ...jira, pat: '', hasPat: !!t.pat, patMoved: !!t.moved } };
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function jiraBase(settings) {
  const p = settings.portals.find((x) => x.probe === 'jira');
  return p ? new URL(p.url).origin : null;
}

// Jira through a Personal Access Token: used when OneTask is opened in a
// normal browser tab (the desktop app reads Jira through your Jira login instead).
async function jiraSearch(settings, jql) {
  const base = jiraBase(settings);
  if (!base) return { error: 'No Jira portal configured' };
  const tok = jiraToken(settings);
  if (tok.moved) return { auth: false, error: "Jira's address changed since the token was saved. Save the token again in Settings" };
  if (!tok.pat) return { auth: false, error: 'Add a Jira Personal Access Token in Settings to see Jira here' };
  const url = `${base}/rest/api/2/search?maxResults=20&fields=summary,status,priority,updated,issuetype&jql=${encodeURIComponent(jql)}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${tok.pat}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 401 || r.status === 403) return { auth: false, error: 'Jira rejected the token' };
  if (!r.ok) return { error: `Jira HTTP ${r.status}` };
  const d = await r.json();
  return {
    total: d.total,
    issues: d.issues.map((i) => ({
      key: i.key, summary: i.fields.summary, status: i.fields.status && i.fields.status.name,
      cat: i.fields.status && i.fields.status.statusCategory && i.fields.status.statusCategory.key,
      priority: i.fields.priority && i.fields.priority.name, updated: i.fields.updated, type: i.fields.issuetype && i.fields.issuetype.name,
    })),
  };
}

function createApp() {
  const store = new NotesStore(DATA_DIR);
  // Notes, history and logs: only you can open the data folder.
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); if (process.platform !== 'win32') fs.chmodSync(DATA_DIR, 0o700); } catch { /* ignore */ }
  moveOldToken();
  try { fs.chmodSync(SETTINGS_FILE, 0o600); } catch { /* no settings file yet */ }
  let settings = loadSettings();

  return async function handler(req, res) {
    const port = req.socket.localPort;
    // Only answer requests addressed to this machine (blocks DNS-rebinding),
    // and only accept writes from OneTask's own pages.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) return send(res, 403, { error: 'Forbidden host' });
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    const p = u.pathname;
    const write = req.method !== 'GET' && req.method !== 'HEAD';
    if (write) {
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return send(res, 403, { error: 'Forbidden origin' });
      if (req.method !== 'DELETE' && !/^application\/json/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'JSON only' });
    }

    try {
      if (p === '/api/health') return send(res, 200, { app: 'onetask', ok: true, version: VERSION });

      if (p === '/api/config' && req.method === 'GET') {
        // firstRun: no settings file yet, so the page shows the setup guide. suggested: the
        // apps offered as one-click picks in the guide (defaults.json suggestedApps).
        let suggested = [];
        try {
          const d = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'defaults.json'), 'utf8'));
          // only the apps listed in suggestedApps (Teams and Outlook); any other app is added by address
          const ids = Array.isArray(d.suggestedApps) ? d.suggestedApps : null;
          suggested = (d.portals || []).filter((x) => !ids || ids.includes(x.id));
        } catch { /* none */ }
        return send(res, 200, { ...publicSettings(settings), firstRun: !fs.existsSync(SETTINGS_FILE), suggested });
      }
      if (p === '/api/config' && req.method === 'PUT') {
        const body = await readJson(req);
        const next = loadSettings();
        let newPat = null;
        if (Array.isArray(body.portals)) {
          next.portals = body.portals
            .filter((x) => x && x.name && /^https?:\/\//i.test(x.url || ''))
            .map((x) => ({
              id: String(x.id || x.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'portal',
              name: String(x.name).slice(0, 60), short: String(x.short || x.name[0]).slice(0, 3),
              color: /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : '#64748b', url: String(x.url),
              probe: PROBES.includes(x.probe) ? x.probe : 'generic',
              ...(typeof x.icon === 'string' && /^(icons\/[\w.-]+|https?:\/\/\S+)$/.test(x.icon) ? { icon: x.icon } : {}),
              enabled: x.enabled !== false, autoReloadMinutes: Math.max(0, Math.min(1440, Number(x.autoReloadMinutes) || 0)),
            }));
        }
        if (body.jira) {
          if (typeof body.jira.mineJql === 'string') next.jira.mineJql = body.jira.mineJql;
          if (typeof body.jira.recentJql === 'string') next.jira.recentJql = body.jira.recentJql;
          if (typeof body.jira.pat === 'string' && body.jira.pat.trim()) newPat = body.jira.pat.trim();
          if (body.jira.clearPat) newPat = '';
        }
        if (body.setupDone === true) next.setupDone = true;
        if (Number(body.refreshSeconds) >= 15) next.refreshSeconds = Math.min(3600, Number(body.refreshSeconds));
        saveSettings(next);
        settings = next;
        // Tie a newly saved token to Jira's address as it is after this save.
        if (newPat !== null) {
          const sec = readSecrets();
          if (newPat) writeSecrets({ ...sec, jiraPat: newPat, jiraOrigin: jiraBase(next) });
          else { delete sec.jiraPat; delete sec.jiraOrigin; writeSecrets(sec); }
        }
        return send(res, 200, publicSettings(settings));
      }

      if (p === '/api/notes' && req.method === 'GET') {
        const tags = (u.searchParams.get('tags') || '').split(',').map((t) => t.trim()).filter(Boolean);
        return send(res, 200, store.list({ q: u.searchParams.get('q') || '', tags, status: u.searchParams.get('status') || 'all' }));
      }
      if (p === '/api/notes' && req.method === 'POST') {
        const r = store.create(await readJson(req));
        // 201 for a new note; 200 with existing: true when a retry or a repeated
        // "Add to My day" found the note that already exists.
        return send(res, r.existing ? 200 : 201, { ...r.note, existing: r.existing || undefined });
      }
      const m = p.match(/^\/api\/notes\/([0-9a-f-]{36})$/);
      if (m && req.method === 'GET') { const n = store.get(m[1]); return n ? send(res, 200, n) : send(res, 404, { error: 'Not found' }); }
      if (m && req.method === 'PATCH') return send(res, 200, store.update(m[1], await readJson(req)));
      if (m && req.method === 'DELETE') { store.remove(m[1]); return send(res, 204, ''); }
      if (p === '/api/tags') return send(res, 200, store.tags());
      if (p === '/api/export') {
        const md = u.searchParams.get('format') === 'md';
        const name = `onetask-notes-${new Date().toISOString().slice(0, 10)}.${md ? 'md' : 'json'}`;
        res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
        return md ? send(res, 200, store.exportMarkdown(), 'text/markdown; charset=utf-8') : send(res, 200, { exportedAt: new Date().toISOString(), notes: store.notes });
      }
      if (p === '/api/jira') {
        const [mine, recent] = await Promise.all([jiraSearch(settings, settings.jira.mineJql), jiraSearch(settings, settings.jira.recentJql)]);
        return send(res, 200, { mine, recent });
      }
      if (p.startsWith('/api/')) return send(res, 404, { error: 'Unknown endpoint' });

      // Static UI files.
      const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
      const file = path.resolve(WEB, rel);
      if (!file.startsWith(WEB + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
      fs.readFile(file, (err, buf) => {
        if (err) return send(res, 404, 'Not found', 'text/plain');
        send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream');
      });
    } catch (e) {
      send(res, e.status || 500, { error: e.message });
    }
  };
}

// Starts the server. If OneTask is already running on the port, reuses it.
function start({ port } = {}) {
  port = port || Number(process.env.ONETASK_PORT) || loadSettings().port || 4799;
  return new Promise((resolve, reject) => {
    const server = http.createServer(createApp());
    server.once('error', async (e) => {
      if (e.code !== 'EADDRINUSE') return reject(e);
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/health`);
        const j = await r.json();
        if (j.app === 'onetask') return resolve({ port, server: null, reused: true, version: j.version || '' });
      } catch { /* fall through */ }
      reject(new Error(`Port ${port} is used by another program. Set "port" in config/settings.json.`));
    });
    server.listen(port, '127.0.0.1', () => resolve({ port, server, reused: false }));
  });
}

module.exports = { start, loadSettings, createApp };

if (require.main === module) {
  start().then(({ port, reused }) => {
    console.log(reused ? `OneTask is already running at http://127.0.0.1:${port}/` : `OneTask running at http://127.0.0.1:${port}/  (Ctrl+C to stop)`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
