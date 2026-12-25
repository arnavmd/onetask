#!/usr/bin/env bash
# Installs or upgrades OneTask from an unpacked release (onetask-<version>-linux-x64.tar.gz).
# Run it from the unpacked folder:   ./install.sh
#
#   --home DIR       install folder (default ~/onetask)
#   --no-systemd     don't install the background server and backup timer (systemd user units)
#   --no-autostart   don't start OneTask when you sign in
#
# Safe to run again over an existing install: it adds this version next to the others,
# switches to it, and never touches data/ or config/settings.json. An older OneTask folder
# with the program files at the top (before versions existed) has those files moved to
# old-layout-<date>/, not deleted. Updates after this come from inside OneTask
# (Settings > About & updates); this script is only needed again for a new Electron.
set -euo pipefail

src="$(dirname "$(readlink -f "$0")")"
home="${ONETASK_HOME:-$HOME/onetask}"
systemd=1
autostart=1
while [ $# -gt 0 ]; do
  case "$1" in
    --home) home="$2"; shift 2 ;;
    --no-systemd) systemd=0; shift ;;
    --no-autostart) autostart=0; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
home="$(readlink -m "$home")"
say() { printf '%s\n' "$*"; }

ver="$(ls "$src/versions" | head -n 1)"
rt="$(ls "$src/runtime" | head -n 1)"
[ -f "$src/versions/$ver/.onetask-version" ] || { say "No OneTask version found in $src/versions"; exit 1; }
[ -x "$src/runtime/$rt/electron" ] || { say "No Electron found in $src/runtime"; exit 1; }

mkdir -p "$home"/{versions,runtime,data,config}
chmod 700 "$home/data"

# An OneTask folder from before versions existed: move its program files aside.
if [ -f "$home/electron/main.js" ] && [ ! -e "$home/state.json" ]; then
  old="$home/old-layout-$(date +%Y%m%d-%H%M)"
  mkdir -p "$old"
  for f in electron web server node_modules tools docs test setup start.sh capture.sh backup.sh package.json package-lock.json \
           README.md OneTask-Claude-Code.md onetask.service onetask.desktop config/defaults.json; do
    if [ -e "$home/$f" ]; then mkdir -p "$old/$(dirname "$f")"; mv "$home/$f" "$old/$f"; fi
  done
  say "Moved the old program files to $old (your data and settings stay where they are)."
fi

# Electron, then this version, side by side with what is already there.
if [ ! -x "$home/runtime/$rt/electron" ]; then
  cp -a "$src/runtime/$rt" "$home/runtime/$rt.partial" && mv "$home/runtime/$rt.partial" "$home/runtime/$rt"
fi
ln -sfn "$rt" "$home/runtime/current.tmp" && mv -T "$home/runtime/current.tmp" "$home/runtime/current"
if [ ! -f "$home/versions/$ver/.onetask-version" ]; then
  rm -rf "$home/versions/$ver.partial"
  cp -a "$src/versions/$ver" "$home/versions/$ver.partial" && mv "$home/versions/$ver.partial" "$home/versions/$ver"
fi

# The loader (in Electron's app slot) and the scripts the desktop, shortcut and timers call.
mkdir -p "$home/runtime/$rt/resources/app"
cp -f "$src/runtime/$rt/resources/app/"* "$home/runtime/$rt/resources/app/"
for f in start.sh capture.sh backup.sh; do install -m 755 "$home/versions/$ver/linux/$f" "$home/$f"; done
install -m 644 "$home/versions/$ver/electron/icon.png" "$home/icon.png"

# Switch to this version (the previous one stays installed for "Roll back").
prev=""
[ -f "$home/state.json" ] && prev="$(sed -n 's/.*"current": *"\([^"]*\)".*/\1/p' "$home/state.json" | head -n 1)"
[ "$prev" = "$ver" ] && prev="$(sed -n 's/.*"previous": *"\([^"]*\)".*/\1/p' "$home/state.json" | head -n 1)"
printf '{\n  "current": "%s",\n  "previous": %s,\n  "pending": false,\n  "tries": 0,\n  "skip": []\n}\n' \
  "$ver" "$([ -n "$prev" ] && printf '"%s"' "$prev" || printf 'null')" > "$home/state.json.tmp"
mv "$home/state.json.tmp" "$home/state.json"
ln -sfn "$home/versions/$ver" "$home/current.tmp" && mv -T "$home/current.tmp" "$home/current"

fill() { sed "s#@HOME@#$home#g" "$1"; }
mkdir -p "$HOME/.local/share/applications"
fill "$home/versions/$ver/linux/onetask.desktop" > "$HOME/.local/share/applications/onetask.desktop"
if [ "$autostart" = 1 ]; then mkdir -p "$HOME/.config/autostart"; fill "$home/versions/$ver/linux/onetask.desktop" > "$HOME/.config/autostart/onetask.desktop"; fi

if [ "$systemd" = 1 ] && command -v systemctl >/dev/null; then
  u="$HOME/.config/systemd/user"
  mkdir -p "$u"
  for f in onetask.service onetask-backup.service onetask-backup.timer; do fill "$home/versions/$ver/linux/$f" > "$u/$f"; done
  systemctl --user daemon-reload
  systemctl --user enable --now onetask.service onetask-backup.timer >/dev/null 2>&1 || true
  systemctl --user restart onetask.service || true
fi

say "Installed OneTask $ver in $home${prev:+ (previous: $prev, kept for Roll back)}."

# Ubuntu 24.04 and later: Electron's sandbox needs an AppArmor profile (once per computer).
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ] \
   && ! cmp -s "$home/versions/$ver/linux/onetask.apparmor" /etc/apparmor.d/onetask; then
  say ""
  say "One more step, once on this computer (needs your password):"
  say "  sudo $home/versions/$ver/linux/install-apparmor.sh"
fi
say "Start OneTask from your app menu, or run $home/start.sh"
