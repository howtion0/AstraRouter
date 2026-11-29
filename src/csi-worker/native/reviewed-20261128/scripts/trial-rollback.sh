#!/bin/bash
set -u
state=${1:?state-directory-required}
[[ $EUID == 0 && $state == /var/lib/astra-csi-trial.* && -d $state ]] || exit 2
exec >> "$state/rollback.log" 2>&1
exec 9>"$state/rollback.lock"
flock -n 9 || exit 0
[[ -e $state/restored ]] && exit 0
date -Is
systemctl stop astra-runtime.service || exit 1
# Never force unload; a busy module is a visible rollback failure.
for control in /sys/kernel/debug/iwl-csi/phy*/enabled; do
 [[ -f $control ]] && printf '0\n' > "$control" || true
done
if grep -q "^iwlmvm " /proc/modules && ! rmmod iwlmvm; then echo 'FAILED: iwlmvm busy; AP/collector must stop first'; exit 1; fi
sha256sum -c "$state/stock-sha256.txt" || exit 1
modprobe iwlmvm || exit 1
[[ ! -e $state/runtime-was-active ]] || systemctl start astra-runtime.service || exit 1
touch "$state/restored"
echo 'Stock modules restored; original runtime restored; coordinator must verify PHY/AP.'
