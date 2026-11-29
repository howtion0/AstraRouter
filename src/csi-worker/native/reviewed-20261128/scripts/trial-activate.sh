#!/bin/bash
set -euo pipefail
state=${1:?state-directory-required}
[[ $EUID == 0 && $state == /var/lib/astra-csi-trial.* && -d $state ]] || exit 2
unit=$(cat "$state/unit")
systemctl is-active --quiet "$unit.timer" || { echo 'Rollback timer is not armed'; exit 2; }
[[ ! -e $state/restored ]] || exit 2
trap '/bin/bash "$state/rollback.sh" "$state"' ERR INT TERM
systemctl stop astra-runtime.service
if pgrep -x hostapd >/dev/null; then echo 'AP still active'; /bin/bash "$state/rollback.sh" "$state"; exit 3; fi
rmmod iwlmvm
insmod "$state/iwlmvm.ko"
[[ ! -e $state/runtime-was-active ]] || systemctl start astra-runtime.service
trap - ERR INT TERM
echo 'Candidate MVM loaded; original runtime restarted. Automatic stock rollback remains armed.'
