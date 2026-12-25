'use strict';
// Mock harness: the real OneTask server and page, plus simulated portals and
// sample data. Nothing here ships with OneTask; it only exists for previews
// and tests. Usage: node test/mock-server.js [port]  (default 4800)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(__dirname, '.sandbox', 'data');
process.env.ONETASK_DATA = DATA;
process.env.ONETASK_SETTINGS = path.join(__dirname, '.sandbox', 'settings.json');
if (!fs.existsSync(path.join(DATA, 'notes.json')) || process.argv.includes('--seed')) {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'seed.js'), DATA], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
}
const { createApp } = require('../server/server');
const app = createApp();
const port = Number(process.argv.find((a) => /^\d+$/.test(a))) || 4800;

http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/' || p === '/index.html') {
    const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8')
      .replace('<script src="core.js"></script>', '<script src="/__mock/sim.js"></script>\n<script src="core.js"></script>');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(html);
  }
  if (p.startsWith('/__mock/')) {
    const f = path.join(__dirname, 'mock', path.basename(p));
    return fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : 'text/javascript', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  }
  return app(req, res);
}).listen(port, '127.0.0.1', () => console.log(`OneTask mock on http://127.0.0.1:${port}/  (sample data in ${DATA})`));
