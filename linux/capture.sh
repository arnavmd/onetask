#!/usr/bin/env bash
# Opens OneTask's Capture from anywhere on the desktop. Bind it to a key in
# Settings > Keyboard > Custom Shortcuts. "capture.sh --task" opens it as a task.
# If OneTask is running, this only signals the open window and exits; if not, it
# starts OneTask the same way the app icon does, then opens Capture.
dir="$(dirname "$(readlink -f "$0")")"
exec systemd-run --user --collect --quiet --unit="onetask-app-$(date +%s%N)" "$dir/start.sh" "${1:---capture}"
