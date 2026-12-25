#!/usr/bin/env bash
# Downloads the official Electron Windows zip for the version in package.json and checks it
# against tools/electron-checksums.json (pinned here, not taken from the download site).
#   bash tools/get-windows-electron.sh OUT.zip
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:?usage: get-windows-electron.sh OUT.zip}"
ev="$(node -p "require('$root/package.json').devDependencies.electron")"
want="$(node -p "(require('$root/tools/electron-checksums.json')['$ev'] || {})['win32-x64'] || ''")"
[ -n "$want" ] || { echo "No pinned checksum for Electron $ev: add it to tools/electron-checksums.json from Electron's SHASUMS256.txt"; exit 1; }
curl -fsSL --retry 3 -o "$out" "https://github.com/electron/electron/releases/download/v$ev/electron-v$ev-win32-x64.zip"
echo "$want  $out" | sha256sum -c --quiet - || { echo "Checksum mismatch for $out"; rm -f "$out"; exit 1; }
echo "Electron $ev for Windows: checksum OK"
