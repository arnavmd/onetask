#!/usr/bin/env node
'use strict';
// Starts a release:  npm run release -- patch|minor|major|<x.y.z> [--dry-run]
//
//   1. needs a clean working tree on the main branch
//   2. runs the tests
//   3. sets the version in package.json (and package-lock.json)
//   4. writes the CHANGELOG.md section: fixes and features from docs/fixes.json whose
//      commits are new since the last release, then the other commit titles
//   5. commits "Release vX.Y.Z" and tags vX.Y.Z
//
// Then `git push --follow-tags`: the tag starts the release workflow on GitHub, which tests on
// Linux and Windows, builds (tools/package.js), signs and publishes the release. Every
// installed OneTask offers it within 12 hours.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const S = require('../launcher/state');

const ROOT = path.resolve(__dirname, '..');
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).trim();
const dry = process.argv.includes('--dry-run');
const want = process.argv.slice(2).find((a) => !a.startsWith('--'));

function bump(v, how) {
  if (S.parse(how)) return how;
  const [a, b, c] = S.parse(v).n;
  if (how === 'major') return `${a + 1}.0.0`;
  if (how === 'minor') return `${a}.${b + 1}.0`;
  if (how === 'patch') return `${a}.${b}.${c + 1}`;
  throw new Error('say patch, minor, major or a version like 1.4.0');
}

function lastTag() {
  try { return git('describe', '--tags', '--abbrev=0', '--match', 'v*'); } catch { return ''; }
}

// The CHANGELOG section for this release, from what changed since the last tag.
function section(version, since) {
  const range = since ? `${since}..HEAD` : 'HEAD';
  const commits = git('log', '--format=%h%x09%s', range).split('\n').filter(Boolean).map((l) => { const [h, ...s] = l.split('\t'); return { h, s: s.join('\t') }; });
  const hashes = new Set(commits.map((c) => c.h));
  let fixes = [];
  try { fixes = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'fixes.json'), 'utf8')).entries || []; } catch { /* none */ }
  const inRange = fixes.filter((f) => (f.commits || []).some((c) => [...hashes].some((h) => c.startsWith(h) || h.startsWith(c))));
  const covered = new Set(inRange.flatMap((f) => f.commits || []));
  const line = (f) => `- ${f.title}`;
  const out = [`## ${version} (${new Date().toISOString().slice(0, 10)})`, ''];
  const added = inRange.filter((f) => f.kind !== 'fix');
  const fixed = inRange.filter((f) => f.kind === 'fix');
  if (added.length) out.push('### New', ...added.map(line), '');
  if (fixed.length) out.push('### Fixed', ...fixed.map(line), '');
  const other = commits.filter((c) => ![...covered].some((x) => x.startsWith(c.h) || c.h.startsWith(x)) && !/^(Release v|Fixes record)/.test(c.s));
  if (other.length) out.push('### Other changes', ...other.map((c) => `- ${c.s}`), '');
  if (out.length === 2) out.push('- Maintenance release', '');
  return out.join('\n');
}

function main() {
  if (!want) throw new Error('usage: npm run release -- patch|minor|major|<x.y.z> [--dry-run]');
  if (git('status', '--porcelain')) throw new Error('commit or stash your changes first (the working tree is not clean)');
  const pkgFile = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  const next = bump(pkg.version, want);
  if (S.compare(next, pkg.version) <= 0) throw new Error(`${next} is not newer than ${pkg.version}`);
  if (git('tag', '--list', `v${next}`)) throw new Error(`tag v${next} already exists`);
  const since = lastTag();
  const sec = section(next, since);
  console.log(`OneTask ${pkg.version} -> ${next}${since ? ` (changes since ${since})` : ''}\n\n${sec}`);
  if (dry) { console.log('(dry run: nothing changed)'); return; }
  console.log('Running the tests…');
  execFileSync('npm', ['test', '--silent'], { cwd: ROOT, stdio: 'inherit' });
  pkg.version = next;
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  const lockFile = path.join(ROOT, 'package-lock.json');
  if (fs.existsSync(lockFile)) {
    const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    lock.version = next;
    if (lock.packages && lock.packages['']) lock.packages[''].version = next;
    fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
  }
  const clFile = path.join(ROOT, 'CHANGELOG.md');
  const head = '# Changelog\n\nWhat changed in each OneTask release. Written by `npm run release`.\n\n';
  const old = fs.existsSync(clFile) ? fs.readFileSync(clFile, 'utf8').replace(/^# Changelog[\s\S]*?(?=^## )/m, '') : '';
  fs.writeFileSync(clFile, head + sec + '\n' + old.trimStart());
  git('add', 'package.json', 'CHANGELOG.md', ...(fs.existsSync(lockFile) ? ['package-lock.json'] : []));
  git('commit', '-q', '-m', `Release v${next}`);
  git('tag', '-a', `v${next}`, '-m', `OneTask ${next}`);
  console.log(`\nCommitted and tagged v${next}. Publish it with:\n  git push --follow-tags`);
}

try { main(); } catch (e) { console.error(`release: ${e.message}`); process.exit(1); }
