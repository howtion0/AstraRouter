#!/bin/bash
# Explicit maintenance action only. Does not stop AP, alter routes, or install modules.
set -euo pipefail
[[ $EUID == 0 ]] || { echo 'Run as root'; exit 2; }
[[ ${ASTRA_CSI_TRIAL:-} == yes ]] || { echo 'Set ASTRA_CSI_TRIAL=yes only after AP is stopped and a maintenance window is established'; exit 2; }
[[ $(uname -r) == 6.1.99-rk3576 ]] || exit 2
ip -4 -o addr show dev eth0 | grep -q 'inet ' || { echo 'No independent wired management address'; exit 3; }
compgen -G "/sys/class/ieee80211/phy*" >/dev/null || { echo 'No PHY: repair PCIe before trial'; exit 3; }
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
(cd "$root/artifacts" && sha256sum -c SHA256SUMS)
if [[ -n ${ASTRA_CSI_STATE:-} ]]; then
 state=$ASTRA_CSI_STATE
 [[ $state =~ ^/var/lib/astra-csi-trial\.[[:alnum:]-]+$ ]] || exit 2
 [[ -d $state && $(stat -c %u "$state") == 0 && ! -e $state/unit ]] || exit 2
else
 state=$(mktemp -d /var/lib/astra-csi-trial.XXXXXX)
fi
chmod 700 "$state"
systemctl is-active --quiet astra-runtime.service && touch "$state/runtime-was-active"
cp "$root/scripts/trial-rollback.sh" "$state/rollback.sh"
cp "$root/artifacts/iwlwifi.ko" "$root/artifacts/iwlmvm.ko" "$state/"
printf '%s\n' "$(modinfo -n iwlwifi)" "$(modinfo -n iwlmvm)" > "$state/stock-paths.txt"
sha256sum "$(modinfo -n iwlwifi)" "$(modinfo -n iwlmvm)" > "$state/stock-sha256.txt"
unit=astra-csi-rollback-${state##*.}
printf '%s\n' "$unit" > "$state/unit"
# Timer belongs to systemd and survives this SSH session. Always restore stock.
seconds=${ASTRA_CSI_ROLLBACK_SECONDS:-120}
[[ $seconds == 120 || $seconds == 180 ]] || exit 2
systemd-run --unit="$unit" --on-active="${seconds}s" --timer-property=AccuracySec=1s /bin/bash "$state/rollback.sh" "$state"
printf 'trial_state=%s\nrollback_unit=%s.timer\n' "$state" "$unit"
[[ ${ASTRA_CSI_PREPARE_ONLY:-} != yes ]] || exit 0
exec /bin/bash "$root/scripts/trial-activate.sh" "$state"
