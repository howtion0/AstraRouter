#!/bin/bash
set -euo pipefail
state=${1:?}
bundle=/home/cat/csi-reviewed-trial
[[ $EUID == 0 && $state =~ ^/var/lib/astra-csi-trial\.motion-[0-9]+$ && $(stat -c %u "$state") == 0 ]]
[[ $(uname -r) == 6.1.99-rk3576 ]]
exec 9>/run/lock/astra-csi-radio.lock
flock -n 9
systemctl is-active --quiet astra-runtime.service
[[ -z $(cat /sys/module/iwlmvm/taint) && $(cat /sys/module/iwlwifi/parameters/amsdu_size) == 0 ]]
firmware=$(/usr/sbin/ethtool -i wlan0 | sed -n 's/^firmware-version: //p')
case "$firmware" in
  71.058653f6.0*) baseline=71 ;;
  72.a764baac.0*) baseline=72 ;;
  *) echo 'Unsupported stock firmware' >&2; exit 1 ;;
esac
printf '%s\n' "$baseline" > "$state/baseline.txt"
cat /sys/module/iwlmvm/parameters/power_scheme > "$state/stock-power-scheme.txt"
[[ $(sha256sum "$bundle/artifacts/iwlmvm.ko" | cut -d' ' -f1) == 68d0a530d50d8cc371a0c77e764ad28b25add2488dbcb2d0ade695248a22b4bb ]]
[[ $(sha256sum "$bundle/firmware/iwlwifi-ty-a0-gf-a0-71.ucode" | cut -d' ' -f1) == a4a0c77a84f9bb279c5b4e83a8949073f4a93f248fcfff90ff2147ac658eba95 ]]
[[ $(sha256sum "$bundle/collector/csi-collect.aarch64" | cut -d' ' -f1) == 5076f1527b80ca7a2b5db05024d73c9d68111e3ff2d81d370d17c92a32038a03 ]]
install -d -m 700 "$state/firmware"
install -m 600 "$bundle/firmware/iwlwifi-ty-a0-gf-a0-71.ucode" "$state/firmware/iwlwifi-ty-a0-gf-a0-72.ucode"
cat /sys/module/firmware_class/parameters/path > "$state/fwpath.original.raw"
sha256sum "$(modinfo -n iwlwifi)" "$(modinfo -n iwlmvm)" > "$state/stock-sha256.txt"
sha256sum "/lib/firmware/iwlwifi-ty-a0-gf-a0-$baseline.ucode" > "$state/stock-firmware-sha256.txt"
systemctl is-active --quiet astra-runtime.service && touch "$state/runtime-was-active"
touch "$state/activation-started"
echo 'Switching to the verified candidate firmware and MVM' >&2
systemctl stop astra-runtime.service
! pgrep -x hostapd >/dev/null
touch "$state/candidate-change-started"
rmmod iwlmvm
if [[ $baseline == 72 ]]; then
  rmmod iwlwifi
  python3 "$state/fwpath-set.py" "$state" apply
  modprobe iwlwifi
  for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
  /usr/sbin/ethtool -i wlan0 | grep -q 'firmware-version: 71.058653f6.0'
  python3 "$state/fwpath-set.py" "$state" restore
  if grep -q '^iwlmvm ' /proc/modules; then rmmod iwlmvm; fi
fi
insmod "$bundle/artifacts/iwlmvm.ko" power_scheme=1
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 | grep -q 'firmware-version: 71.058653f6.0'
[[ $(cat /sys/module/iwlmvm/parameters/power_scheme) == 1 ]]
systemctl start astra-runtime.service
for ((i=0;i<30;i++)); do /usr/sbin/iw dev wlan0 info 2>/dev/null | grep -q 'type AP' && break; sleep 1; done
/usr/sbin/iw dev wlan0 info | grep -q 'type AP'
exec python3 -u "$state/board-capture.py" "$state" "$bundle" "$state/decode-csiraw.py" >> "$state/live.jsonl"
