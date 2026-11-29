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
python3 "$state/fwpath-set.py" "$state" apply
check_rollback
modprobe iwlwifi
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 > "$state/firmware-old-loaded.txt"
grep -q 'firmware-version: 72.daa05125.0' "$state/firmware-old-loaded.txt"
# Cached firmware is now proven old72. Restore the system-wide lookup immediately.
python3 "$state/fwpath-set.py" "$state" restore
# Core may have automatically requested stock MVM. Replace only this opmode.
if grep -q '^iwlmvm ' /proc/modules; then rmmod iwlmvm; fi
check_rollback
insmod "$state/iwlmvm.ko"
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 > "$state/firmware-candidate-active.txt"
grep -q 'firmware-version: 72.daa05125.0' "$state/firmware-candidate-active.txt"
check_rollback
[[ ! -e $state/runtime-was-active ]] || systemctl start astra-runtime.service
trap - ERR INT TERM
echo 'Candidate MVM with verified old72 firmware loaded; global lookup restored; rollback armed.'
