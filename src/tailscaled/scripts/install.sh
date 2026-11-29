#!/bin/sh
# Folder-local entry point; installation policy stays in one shared script.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
exec bash "$root/scripts/wireguard-offline-install.sh" "$@"
