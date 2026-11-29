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
[[ ! -e $state/runtime-was-active ]] || systemctl start astra-runtime.service
trap - ERR INT TERM
echo 'Candidate MVM with temporary HT20-only wrapper loaded; rollback armed.'
