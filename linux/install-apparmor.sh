#!/usr/bin/env bash
# Run once with sudo (install.sh tells you when):  sudo <folder with this file>/install-apparmor.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo $0"; exit 1; }
install -m 644 "$(dirname "$(readlink -f "$0")")/onetask.apparmor" /etc/apparmor.d/onetask
apparmor_parser -r /etc/apparmor.d/onetask
echo "OneTask AppArmor profile installed. Click the OneTask icon again."
