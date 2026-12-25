#!/usr/bin/env node
'use strict';
// Builds a OneTask release into dist/ (run by the release workflow; works locally too):
//
//   onetask-app-<v>.zip (+ .sig)        the update package: OneTask itself, no Electron
//   latest.json                         what the in-app updater reads (version, notes, SHA-256, signature)
//   onetask-<v>-linux-x64.tar.gz        first install on Linux: ./install.sh
//   onetask-<v>-windows-x64.zip         first install on Windows: unzip, run OneTask.exe
//   SHA256SUMS.txt
//
//   node tools/package.js [--linux-electron DIR] [--windows-electron ZIP] [--only app,linux,windows]
//                         [--key FILE] [--unsigned] [--out DIR]
//
// Signing key: $ONETASK_SIGNING_KEY (the PEM text; a GitHub secret in CI) or --key FILE
// (default ~/.config/onetask-release/signing-key.pem). It must match config/update-key.pem,
// the public key every OneTask carries. --unsigned builds test packages that no OneTask installs.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { writeZip, listFiles, extractZip } = require('../electron/zipwriter');
const { sign, sha256File } = require('../electron/signing');

const ROOT = path.resolve(__dirname, '..');
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const has = (name) => process.argv.includes(`--${name}`);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const V = pkg.version;
const EV = pkg.devDependencies.electron;
const OUT = path.resolve(arg('out', path.join(ROOT, 'dist')));
const ONLY = new Set((arg('only', 'app,linux,windows')).split(','));
const say = (s) => console.log(s);

// What goes into versions/<v>/: the program, never settings, data, tests or the build tools.
const SHIP = [
  'electron', 'web', 'server', 'launcher', 'linux',
  'config/defaults.json', 'config/update-key.pem',
  'tools/diag-report.js', 'tools/knowledge-graph.js', 'tools/knowledge-graph.html', 'tools/electron-fuses.py',
  'docs/fixes.json', 'docs/windows-testing.md', 'CHANGELOG.md', 'README.md', 'LICENSE',
];

function signingKey() {
  if (has('unsigned')) return null;
  const pem = process.env.ONETASK_SIGNING_KEY || (() => {
    const f = arg('key', path.join(os.homedir(), '.config', 'onetask-release', 'signing-key.pem'));
    try { return fs.readFileSync(f, 'utf8'); } catch { return ''; }
  })();
  if (!pem.trim()) throw new Error('No signing key: set ONETASK_SIGNING_KEY or --key FILE (or --unsigned for a test build)');
  const pub = crypto.createPublicKey(crypto.createPrivateKey(pem)).export({ type: 'spki', format: 'pem' });
  if (pub.trim() !== fs.readFileSync(path.join(ROOT, 'config', 'update-key.pem'), 'utf8').trim()) {
    throw new Error('The signing key does not match config/update-key.pem: OneTask would refuse these packages');
  }
  return pem;
}

// The release notes for V: its section of CHANGELOG.md.
function notes() {
  let md = '';
  try { md = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'); } catch { return ''; }
  const m = new RegExp(`^## \\[?${V.replace(/\./g, '\\.')}\\]?[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(md);
  return m ? m[1].trim() : '';
}

function stageVersion(dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const rel of SHIP) {
    const from = path.join(ROOT, rel);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(dest, rel), { recursive: true });
  }
  const slim = { name: pkg.name, productName: 'OneTask', version: V, description: pkg.description, main: 'electron/main.js', private: true, electron: EV };
  fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify(slim, null, 2) + '\n');
  fs.writeFileSync(path.join(dest, '.onetask-version'), V + '\n');
}

function appPackage(stage, key) {
  const file = path.join(OUT, `onetask-app-${V}.zip`);
  writeZip(file, listFiles(stage, '').map((e) => ({ ...e, name: e.name.replace(/^\//, '') })));
  const sha = sha256File(file);
  const size = fs.statSync(file).size;
  const signature = key ? sign(V, sha, key) : '';
  fs.writeFileSync(`${file}.sig`, JSON.stringify({ version: V, sha256: sha, signature }, null, 2) + '\n');
  const manifest = {
    version: V, date: new Date().toISOString().slice(0, 10), runtime: EV, notes: notes(),
    package: { file: path.basename(file), sha256: sha, size, signature },
  };
  fs.writeFileSync(path.join(OUT, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
  say(`  ${path.basename(file)} (${Math.round(size / 1024)} KB)${key ? ', signed' : ', UNSIGNED'}`);
}

function linuxPackage(stage) {
  const ed = path.resolve(arg('linux-electron', path.join(ROOT, 'node_modules', 'electron', 'dist')));
  // Newer Electron packages fetch their program on first use, not at npm install: fetch it now
  // (Electron's own installer, which checks it against the checksums shipped in the package).
  if (!arg('linux-electron') && !fs.existsSync(path.join(ed, 'version'))) {
    say('  fetching Linux Electron (node_modules/electron/install.js)…');
    execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'electron', 'install.js')], { stdio: 'inherit', env: { ...process.env, npm_config_platform: 'linux', npm_config_arch: 'x64' } });
  }
  const have = fs.readFileSync(path.join(ed, 'version'), 'utf8').trim().replace(/^v/, '');
  if (have !== EV) throw new Error(`Linux Electron in ${ed} is ${have}, package.json wants ${EV}`);
  const name = `onetask-${V}-linux-x64`;
  const top = path.join(OUT, 'stage-linux', name);
  fs.rmSync(path.dirname(top), { recursive: true, force: true });
  fs.mkdirSync(path.join(top, 'versions'), { recursive: true });
  fs.mkdirSync(path.join(top, 'runtime'), { recursive: true });
  execFileSync('cp', ['-a', ed, path.join(top, 'runtime', `electron-${EV}`)]);
  fs.rmSync(path.join(top, 'runtime', `electron-${EV}`, 'resources', 'default_app.asar'), { force: true });
  execFileSync('python3', [path.join(ROOT, 'tools', 'electron-fuses.py'), path.join(top, 'runtime', `electron-${EV}`, 'electron'), '--keep-run-as-node'], { stdio: 'inherit' });
  execFileSync('cp', ['-a', path.join(ROOT, 'launcher'), path.join(top, 'runtime', `electron-${EV}`, 'resources', 'app')]);
  execFileSync('cp', ['-a', stage, path.join(top, 'versions', V)]);
  fs.copyFileSync(path.join(ROOT, 'linux', 'install.sh'), path.join(top, 'install.sh'));
  fs.chmodSync(path.join(top, 'install.sh'), 0o755);
  const file = path.join(OUT, `${name}.tar.gz`);
  execFileSync('tar', ['-czf', file, '-C', path.dirname(top), name]);
  fs.rmSync(path.dirname(top), { recursive: true, force: true });
  say(`  ${path.basename(file)} (${Math.round(fs.statSync(file).size / 1048576)} MB)`);
}

const START_HERE = `OneTask for Windows

1. Keep this whole "OneTask" folder somewhere permanent, for example
   C:\\Users\\<you>\\OneTask  (your user folder is fine; no admin rights needed).
2. Double-click OneTask.exe.
   If Windows says "Windows protected your PC": click "More info", then "Run anyway".
   (This build isn't signed with a company certificate yet.)
3. The setup guide opens: choose your apps and, if you like, save their logins.

Updates: OneTask checks for new versions itself (Settings > About & updates) and installs
them with one click, next to the running version, so you never replace or delete this folder.
A newer full zip can also be unzipped over this folder.

After the first start OneTask is in the Start menu and starts when you sign in to Windows
(Settings > General to turn that off). Your data lives in %APPDATA%\\OneTask, updates in
%LOCALAPPDATA%\\OneTask, weekly backups in %USERPROFILE%\\OneTask-backups.
`;

function windowsPackage(stage) {
  const zip = arg('windows-electron');
  if (!zip) throw new Error('--windows-electron electron-v<version>-win32-x64.zip is needed for the Windows package');
  const top = path.join(OUT, 'stage-windows', 'OneTask');
  fs.rmSync(path.dirname(top), { recursive: true, force: true });
  fs.mkdirSync(top, { recursive: true });
  extractZip(zip, top);
  const ver = fs.readFileSync(path.join(top, 'version'), 'utf8').trim().replace(/^v/, '');
  if (ver !== EV) throw new Error(`Windows Electron zip is ${ver}, package.json wants ${EV}`);
  fs.renameSync(path.join(top, 'electron.exe'), path.join(top, 'OneTask.exe'));
  fs.rmSync(path.join(top, 'resources', 'default_app.asar'), { force: true });
  execFileSync('python3', [path.join(ROOT, 'tools', 'electron-fuses.py'), path.join(top, 'OneTask.exe')], { stdio: 'inherit' });
  fs.cpSync(path.join(ROOT, 'launcher'), path.join(top, 'resources', 'app'), { recursive: true });
  fs.cpSync(stage, path.join(top, 'versions', V), { recursive: true });
  fs.writeFileSync(path.join(top, 'Start here.txt'), START_HERE.replace(/\n/g, '\r\n'));
  const file = path.join(OUT, `onetask-${V}-windows-x64.zip`);
  writeZip(file, listFiles(top, 'OneTask'));
  fs.rmSync(path.dirname(top), { recursive: true, force: true });
  say(`  ${path.basename(file)} (${Math.round(fs.statSync(file).size / 1048576)} MB)`);
}

function main() {
  const key = signingKey();
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (/^(onetask-|latest\.json|SHA256SUMS)/.test(f)) fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
  say(`OneTask ${V} (Electron ${EV}) -> ${OUT}`);
  const stage = path.join(OUT, 'stage-version', V);
  stageVersion(stage);
  if (ONLY.has('app')) appPackage(stage, key);
  if (ONLY.has('linux')) linuxPackage(stage);
  if (ONLY.has('windows')) windowsPackage(stage);
  fs.rmSync(path.join(OUT, 'stage-version'), { recursive: true, force: true });
  const sums = fs.readdirSync(OUT).filter((f) => /^(onetask-|latest\.json)/.test(f)).sort().map((f) => `${sha256File(path.join(OUT, f))}  ${f}`);
  fs.writeFileSync(path.join(OUT, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
  say('  SHA256SUMS.txt');
}

try { main(); } catch (e) { console.error(`package: ${e.message}`); process.exit(1); }
