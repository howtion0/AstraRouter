#!/bin/bash
set -euo pipefail
state=${1:?}
[[ $EUID == 0 && $state =~ ^/var/lib/astra-csi-trial\.motion-[0-9]+$ ]]
[[ -e $state/activation-started && ! -e $state/restored ]] || exit 0
exec >> "$state/rollback.log" 2>&1
python3 "$state/fwpath-set.py" "$state" restore
systemctl stop astra-runtime.service
for control in /sys/kernel/debug/iwl-csi/phy*/enabled; do [[ ! -f $control ]] || printf '0\n' > "$control" || true; done
if grep -q '^iwlmvm ' /proc/modules; then rmmod iwlmvm; fi
if grep -q '^iwlwifi ' /proc/modules; then rmmod iwlwifi; fi
sha256sum -c "$state/stock-sha256.txt"
sha256sum -c "$state/stock-firmware-sha256.txt"
modprobe iwlmvm
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 | grep -q 'firmware-version: 72.a764baac.0'
if [[ -e $state/runtime-was-active ]]; then
 systemctl start astra-runtime.service
 for ((i=0;i<30;i++)); do /usr/sbin/iw dev wlan0 info 2>/dev/null | grep -q 'type AP' && break; sleep 1; done
 /usr/sbin/iw dev wlan0 info | grep -q 'type AP'
fi
touch "$state/restored"
echo 'Stock firmware and AP restored'
