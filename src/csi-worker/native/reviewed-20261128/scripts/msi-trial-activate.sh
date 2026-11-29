#!/bin/bash
set -euo pipefail
state=${1:?state-directory-required}
[[ $EUID == 0 && $state =~ ^/var/lib/astra-csi-trial\.[[:alnum:]-]+$ && -d $state ]] || exit 2
exec 8>"$state/transition.lock"
flock -x 8
[[ ! -e $state/restored && ! -e $state/rollback-requested ]] || exit 2
abort_trial() {
 trap - ERR INT TERM
 exec 8>&-
 /bin/bash "$state/rollback.sh" "$state" || true
 exit 1
}
check_rollback() { [[ ! -e $state/rollback-requested && ! -e $state/restored ]] || abort_trial; }
unit=$(cat "$state/unit")
systemctl is-active --quiet "$unit.timer" || exit 2
trap abort_trial ERR INT TERM
check_rollback
systemctl stop astra-runtime.service
if pgrep -x hostapd >/dev/null; then echo 'AP still active'; abort_trial; fi
rmmod iwlmvm
rmmod iwlwifi
check_rollback
insmod "$state/iwlwifi.ko" disable_msix=1 amsdu_size=0
[[ $(cat /sys/module/iwlwifi/parameters/amsdu_size) == 0 ]]
modprobe iwlmvm
# Firmware loading is asynchronous: wait for actual stock opmode/PHY before removal.
stock_ready=false
for ((i=0;i<15;i++)); do
 if [[ -e /sys/class/net/wlan0 && $(cat /sys/module/iwlmvm/initstate 2>/dev/null) == live ]] && /usr/sbin/ethtool -i wlan0 > "$state/firmware-core-preload.txt" 2>/dev/null && grep -q 'firmware-version: 72.a764baac.0' "$state/firmware-core-preload.txt"; then stock_ready=true; break; fi
 sleep 1
 check_rollback
done
[[ $stock_ready == true ]] || abort_trial
awk '/^MemAvailable:/ {found=1; available=$2} END {exit !(found && available >= 1572864)}' /proc/meminfo || abort_trial
if grep -q '^iwlmvm ' /proc/modules; then rmmod iwlmvm; fi
# Only our wrapper changes; SSID/credential/channel remain unchanged.
cp -p "$state/router-wrapper.ht20" /opt/astra-router/deploy/run-router.sh
read mode uid gid < "$state/wrapper-mode.txt"
chmod "$mode" /opt/astra-router/deploy/run-router.sh
chown "$uid:$gid" /opt/astra-router/deploy/run-router.sh
check_rollback
insmod "$state/iwlmvm.ko"
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 > "$state/firmware-candidate-active.txt"
grep -q 'firmware-version: 72.a764baac.0' "$state/firmware-candidate-active.txt"
check_rollback
[[ $(cat /sys/module/iwlwifi/parameters/disable_msix) == Y ]]
[[ $(cat /sys/module/iwlwifi/srcversion) == $(modinfo -F srcversion "$state/iwlwifi.ko") ]]
[[ $(cat /sys/module/iwlmvm/srcversion) == $(modinfo -F srcversion "$state/iwlmvm.ko") ]]
/usr/bin/lspci -s 01:00.0 -vv | grep -E 'MSI:|MSI-X:' > "$state/pci-active.txt"
grep -q 'MSI: Enable+' "$state/pci-active.txt"
grep -q 'MSI-X: Enable-' "$state/pci-active.txt"
control=$(find /sys/kernel/debug/iwl-csi -name stats -type f | head -n1)
[[ -n $control ]]
cat "$control" > "$state/interrupt-mode-stats.txt"
grep -Eq 'rx_queues=1($| )' "$state/interrupt-mode-stats.txt"
awk '/iwlwifi/{print}' /proc/interrupts > "$state/interrupts-active.txt"
[[ ! -e $state/runtime-was-active ]] || systemctl start astra-runtime.service
trap - ERR INT TERM
cat /sys/module/iwlwifi/parameters/amsdu_size > "$state/amsdu-active.txt"
grep -E '^(MemAvailable|Slab|SUnreclaim|Percpu):' /proc/meminfo > "$state/memory-active.txt"
echo 'Paired candidate core/MVM, MSI enabled and MSI-X disabled, oneRX queue verified; stock72/amsdu0; rollback armed.' 
