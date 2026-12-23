#!/bin/bash
set -euo pipefail
state=${1:?}
[[ $EUID == 0 && $state =~ ^/var/lib/astra-csi-trial\.motion-[0-9]+$ ]]
[[ -e $state/activation-started && ! -e $state/restored ]] || exit 0
exec >> "$state/rollback.log" 2>&1
baseline=$(cat "$state/baseline.txt" 2>/dev/null || echo 72)
if [[ ! -e $state/candidate-change-started && -e $state/baseline.txt ]]; then
  if [[ -e $state/runtime-was-active ]]; then systemctl start astra-runtime.service; fi
  touch "$state/restored"
  exit 0
fi
if [[ $baseline == 72 ]]; then python3 "$state/fwpath-set.py" "$state" restore; fi
systemctl stop astra-runtime.service
for control in /sys/kernel/debug/iwl-csi/phy*/enabled; do [[ ! -f $control ]] || printf '0\n' > "$control" || true; done
if grep -q '^iwlmvm ' /proc/modules; then rmmod iwlmvm; fi
if [[ $baseline == 72 ]] && grep -q '^iwlwifi ' /proc/modules; then rmmod iwlwifi; fi
sha256sum -c "$state/stock-sha256.txt"
sha256sum -c "$state/stock-firmware-sha256.txt"
if [[ -f $state/stock-power-scheme.txt ]]; then modprobe iwlmvm power_scheme="$(cat "$state/stock-power-scheme.txt")"; else modprobe iwlmvm; fi
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
case "$baseline" in 71) pattern='firmware-version: 71.058653f6.0' ;; 72) pattern='firmware-version: 72.a764baac.0' ;; *) exit 1 ;; esac
/usr/sbin/ethtool -i wlan0 | grep -q "$pattern"
if [[ -e $state/runtime-was-active ]]; then
 systemctl start astra-runtime.service
 for ((i=0;i<30;i++)); do /usr/sbin/iw dev wlan0 info 2>/dev/null | grep -q 'type AP' && break; sleep 1; done
 /usr/sbin/iw dev wlan0 info | grep -q 'type AP'
fi
touch "$state/restored"
echo 'Stock firmware and AP restored'
