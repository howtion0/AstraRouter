#!/bin/bash
set -u
state=${1:?state-directory-required}
[[ $EUID == 0 && $state =~ ^/var/lib/astra-csi-trial\.[[:alnum:]-]+$ && -d $state ]] || exit 2
exec >> "$state/rollback.log" 2>&1
touch "$state/rollback-requested"
exec 8>"$state/transition.lock"
flock -x 8
[[ -e $state/restored ]] && exit 0
date -Is
# Restore wrapper exactly before any original runtime restart.
cp -p "$state/router-wrapper.original" /opt/astra-router/deploy/run-router.sh || exit 1
sha256sum -c "$state/wrapper-sha256.txt" || exit 1
systemctl stop astra-runtime.service || exit 1
for control in /sys/kernel/debug/iwl-csi/phy*/enabled; do [[ -f $control ]] && printf '0\n' > "$control" || true; done
if [[ -f $state/collector.pid ]]; then
 pid=$(cat "$state/collector.pid")
 if [[ $pid =~ ^[0-9]+$ && $(readlink "/proc/$pid/exe" 2>/dev/null) == /home/cat/csi-reviewed-trial/collector/csi-collect.aarch64 ]] && grep -q '/astra-csi-capture-20261129-msi.service$' "/proc/$pid/cgroup"; then
  kill "$pid" || true
  for ((i=0;i<20;i++)); do [[ ! -e /proc/$pid/exe ]] && break; sleep 0.1; done
  if [[ $(readlink "/proc/$pid/exe" 2>/dev/null) == /home/cat/csi-reviewed-trial/collector/csi-collect.aarch64 ]] && grep -q '/astra-csi-capture-20261129-msi.service$' "/proc/$pid/cgroup"; then
   kill -KILL "$pid" || true
   for ((i=0;i<20;i++)); do [[ ! -e /proc/$pid/exe ]] && break; sleep 0.1; done
   [[ ! -e /proc/$pid/exe ]] || { echo 'FAILED owned collector did not exit'; exit 1; }
  fi
 fi
fi
if grep -q '^iwlmvm ' /proc/modules && ! rmmod iwlmvm; then echo 'FAILED MVM busy; no force'; exit 1; fi
if grep -q '^iwlwifi ' /proc/modules && ! rmmod iwlwifi; then echo 'FAILED core busy; no force'; exit 1; fi
sha256sum -c "$state/stock-sha256.txt" || exit 1
original=$(cat "$state/amsdu.original")
[[ $original == 0 ]] || exit 1
modprobe iwlwifi amsdu_size="$original" || exit 1
modprobe iwlmvm || exit 1
cat /sys/module/iwlwifi/parameters/amsdu_size > "$state/amsdu-restored.txt"
[[ $(cat "$state/amsdu-restored.txt") == "$original" ]] || exit 1
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 > "$state/firmware-restored.txt" || exit 1
grep -q 'firmware-version: 72.a764baac.0' "$state/firmware-restored.txt" || { echo 'FAILED actual stock firmware revision not restored'; exit 1; }
[[ ! -e /sys/module/iwlwifi/parameters/disable_msix ]] || exit 1
/usr/bin/lspci -s 01:00.0 -vv | grep -E 'MSI:|MSI-X:' > "$state/pci-restored.txt"
cmp -s "$state/pci-before.txt" "$state/pci-restored.txt" || { echo 'FAILED original interrupt mode not restored'; exit 1; }
[[ ! -e $state/runtime-was-active ]] || systemctl start astra-runtime.service || exit 1
touch "$state/restored"
echo 'Verified original wrapper, amsdu0, stock core/MVM and firmware; runtime restarted.'
