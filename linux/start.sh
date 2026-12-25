#!/usr/bin/env bash
# Starts OneTask from its install folder (default ~/onetask):
#   runtime/current/   the Electron it runs on (runtime/electron-<version>/); its resources/app
#                      is the loader that picks the version to run (launcher/loader.js)
#   versions/<x.y.z>/  OneTask itself, one folder per version
#   data/, config/     your notes, settings and logs, never touched by updates
home="$(dirname "$(readlink -f "$0")")"
export ONETASK_INSTALL="$home"
exec "$home/runtime/current/electron" --ozone-platform-hint=auto "$@"
