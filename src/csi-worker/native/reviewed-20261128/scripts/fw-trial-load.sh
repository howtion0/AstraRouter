#!/bin/bash
set -euo pipefail
[[ $EUID == 0 && ${ASTRA_CSI_TRIAL:-} == yes ]] || exit 2
[[ $(uname -r) == 6.1.99-rk3576 ]] || exit 2
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
state=${ASTRA_CSI_STATE:?precreated-state-required}
[[ $state =~ ^/var/lib/astra-csi-trial\.[[:alnum:]-]+$ && -d $state && ! -e $state/unit && $(stat -c %u "$state") == 0 ]] || exit 2
ip -4 -o addr show dev eth0 | grep -q 'inet ' || exit 3
[[ -z $(cat /sys/module/iwlmvm/taint) ]] || { echo "Current MVM is not stock"; exit 3; }
compgen -G '/sys/class/ieee80211/phy*' >/dev/null || exit 3
[[ -w /sys/module/firmware_class/parameters/path ]] || exit 3
(cd "$root/artifacts" && sha256sum -c SHA256SUMS)
[[ $(sha256sum "$root/firmware/iwlwifi-ty-a0-gf-a0-72.ucode" | cut -d' ' -f1) == 0e6b9e42a20348fd3cf191ff26a59c3521f0e5b388044720e1b5c5a2a9784583 ]] || exit 3
chmod 700 "$state"
systemctl is-active --quiet astra-runtime.service && touch "$state/runtime-was-active"
cp "$root/scripts/fw-trial-rollback.sh" "$state/rollback.sh"
cp "$root/scripts/fwpath-set.py" "$state/fwpath-set.py"
cp "$root/artifacts/iwlmvm.ko" "$state/iwlmvm.ko"
install -d -m 700 "$state/firmware"
install -m 600 "$root/firmware/iwlwifi-ty-a0-gf-a0-72.ucode" "$state/firmware/iwlwifi-ty-a0-gf-a0-72.ucode"
cat /sys/module/firmware_class/parameters/path > "$state/fwpath.original.raw"
sha256sum "$(modinfo -n iwlwifi)" "$(modinfo -n iwlmvm)" > "$state/stock-sha256.txt"
sha256sum /lib/firmware/iwlwifi-ty-a0-gf-a0-72.ucode > "$state/stock-firmware-sha256.txt"
/usr/sbin/ethtool -i wlan0 > "$state/firmware-before.txt"
grep -q 'firmware-version: 72.a764baac.0' "$state/firmware-before.txt" || exit 3
unit=astra-csi-rollback-${state##*.}
printf '%s\n' "$unit" > "$state/unit"
systemd-run --unit="$unit" --on-active=180s --timer-property=AccuracySec=1s /bin/bash "$state/rollback.sh" "$state"
printf 'trial_state=%s\nrollback_unit=%s.timer\n' "$state" "$unit"
[[ ${ASTRA_CSI_PREPARE_ONLY:-} != yes ]] || exit 0
exec /bin/bash "$root/scripts/fw-trial-activate.sh" "$state"
