#!/usr/bin/env bash
# OneTask backups: small zip files in ~/onetask-backups holding OneTask's settings and
# data (notes, history, saved logins). The program itself isn't in them: every version
# is a download away, and the last two stay installed in versions/.
#
#   change-<date>-<time>[-label].zip
#       Taken just before a change goes live (OneTask's updater takes one before
#       switching versions, labelled before-<version>). Deleted once the change is approved
#       ("backup.sh approve"), and in any case after 4 days.
#   weekly-<date>.zip
#       A new one every 7 days (a daily systemd timer runs "backup.sh weekly"),
#       each kept for 7 days. An old one is removed only after a newer one is saved,
#       so there is always at least one.
#
# Usage:
#   backup.sh change [label]   zip OneTask now, before a change
#   backup.sh approve          the change works: delete the change backups
#   backup.sh weekly           make the weekly zip if the last is 7 days old (timer)
#   backup.sh prune            delete expired backups only
#   backup.sh list             show the backups
#
# Restore: unzip a backup somewhere, stop OneTask, copy back what you need, e.g.
#   unzip -q ~/onetask-backups/weekly-20261223.zip -d /tmp/ot-restore
#   then copy /tmp/ot-restore/onetask/data/notes.json to ~/onetask/data/
set -euo pipefail

SRC="${ONETASK_DIR:-$HOME/onetask}"
DEST="${ONETASK_BACKUPS:-$HOME/onetask-backups}"
CHANGE_DAYS=4
WEEK_DAYS=7

umask 077
mkdir -p "$DEST"
chmod 700 "$DEST"

say() { printf '%s\n' "$*"; }

# Zips $SRC's data/, config/ and state.json (as "onetask/…") into $1, checks the zip,
# and only then keeps it. Logs, reports and the Jira token file stay out.
make_zip() {
  local out="$1" tmp="$1.part" parent name item
  local -a what=()
  parent="$(dirname "$SRC")"
  name="$(basename "$SRC")"
  for item in data config state.json; do [ -e "$SRC/$item" ] && what+=("$name/$item"); done
  [ "${#what[@]}" -gt 0 ] || { say "nothing to back up in $SRC"; return 0; }
  rm -f "$tmp"
  (cd "$parent" && zip -qr -X "$tmp" "${what[@]}" -x "$name/data/logs/*" "$name/data/reports/*" "$name/data/secrets.json" "*.tmp")
  unzip -tq "$tmp" >/dev/null
  mv "$tmp" "$out"
  chmod 600 "$out"
  say "saved $out ($(du -h "$out" | cut -f1))"
}

prune() {
  rm -f "$DEST"/*.part
  # change backups: 4 days at most
  find "$DEST" -maxdepth 1 -type f -name 'change-*.zip' -mmin +$((CHANGE_DAYS * 1440)) -print -delete | sed 's/^/expired /'
  # weekly backups: 7 days, but never the newest one
  local newest
  newest="$(ls -1t "$DEST"/weekly-*.zip 2>/dev/null | head -n 1 || true)"
  if [ -n "$newest" ]; then
    find "$DEST" -maxdepth 1 -type f -name 'weekly-*.zip' -mmin +$((WEEK_DAYS * 1440)) ! -path "$newest" -print -delete | sed 's/^/expired /'
  fi
}

cmd="${1:-list}"
case "$cmd" in
  change)
    label="$(printf '%s' "${2:-}" | tr -c 'A-Za-z0-9_-' '-' | sed 's/-\{2,\}/-/g; s/^-//; s/-$//' | cut -c1-40)"
    make_zip "$DEST/change-$(date +%Y%m%d-%H%M)${label:+-$label}.zip"
    prune
    ;;
  approve)
    found=0
    for f in "$DEST"/change-*.zip; do
      [ -e "$f" ] || continue
      rm -f "$f" && say "deleted $f" && found=1
    done
    [ "$found" = 1 ] || say "no change backups to delete"
    ;;
  weekly)
    newest="$(ls -1t "$DEST"/weekly-*.zip 2>/dev/null | head -n 1 || true)"
    # an hour of slack so a daily timer that fires a little early still makes it on day 7
    if [ -z "$newest" ] || [ -n "$(find "$newest" -mmin +$((WEEK_DAYS * 1440 - 60)))" ]; then
      out="$DEST/weekly-$(date +%Y%m%d).zip"
      [ -e "$out" ] && out="$DEST/weekly-$(date +%Y%m%d-%H%M).zip"
      make_zip "$out"
    else
      say "weekly backup is recent: $newest"
    fi
    prune
    ;;
  prune) prune ;;
  list) ls -lh "$DEST" 2>/dev/null | sed 1d || true ;;
  *) say "usage: backup.sh change [label] | approve | weekly | prune | list" >&2; exit 2 ;;
esac
