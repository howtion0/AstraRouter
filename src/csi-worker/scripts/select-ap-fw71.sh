#!/usr/bin/env bash
# Select a verified firmware for the RK3576 AX210 AP on its next cold boot.
# Does not unload an active driver or reboot. The original firmware is retained.
set -euo pipefail
[[ $(id -u) = 0 ]] || { echo 'root required' >&2; exit 1; }
state=/var/lib/astra-ap-repair
fwdir=/lib/firmware
name=iwlwifi-ty-a0-gf-a0
install -d -m700 "$state"
case "${1:-}" in
 --select)
   source=${2:?Pass the official API 71 firmware file}
   [[ $(sha256sum "$source" | cut -d' ' -f1) = a4a0c77a84f9bb279c5b4e83a8949073f4a93f248fcfff90ff2147ac658eba95 ]] || { echo 'FW71 checksum mismatch' >&2; exit 1; }
   install -m644 "$source" "$fwdir/$name-71.ucode"
   if [[ -f "$fwdir/$name-72.ucode" ]]; then
     if [[ -f "$state/$name-72.active-backup" ]]; then
       cmp -s "$fwdir/$name-72.ucode" "$state/$name-72.active-backup" || { echo 'Existing FW72 backup differs; review before replacing' >&2; exit 1; }
       rm -- "$fwdir/$name-72.ucode"
     else
       mv "$fwdir/$name-72.ucode" "$state/$name-72.active-backup"
     fi
   fi
   echo 'API 71 selected for next driver initialization; API 72 retained.'
   ;;
 --restore)
   test -f "$state/$name-72.active-backup"
   test ! -e "$fwdir/$name-72.ucode" || { echo 'FW72 already present' >&2; exit 1; }
   cp -p "$state/$name-72.active-backup" "$fwdir/$name-72.ucode"
   echo 'API 72 restored for next driver initialization.'
   ;;
 *) echo 'Usage: select-ap-fw71.sh --select /path/to/verified/71.ucode | --restore' >&2; exit 2;;
esac
