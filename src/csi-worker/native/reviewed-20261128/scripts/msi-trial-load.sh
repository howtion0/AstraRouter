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
(cd "$root/artifacts" && sha256sum -c SHA256SUMS)
chmod 700 "$state"
systemctl is-active --quiet astra-runtime.service && touch "$state/runtime-was-active"
cp "$root/scripts/msi-trial-rollback.sh" "$state/rollback.sh"
cp "$root/artifacts/iwlmvm.ko" "$root/artifacts/iwlwifi.ko" "$state/"
sha256sum "$(modinfo -n iwlwifi)" "$(modinfo -n iwlmvm)" > "$state/stock-sha256.txt"
/usr/sbin/ethtool -i wlan0 > "$state/firmware-before.txt"
grep -q 'firmware-version: 72.a764baac.0' "$state/firmware-before.txt" || exit 3
wrapper=/opt/astra-router/deploy/run-router.sh
cp -p "$wrapper" "$state/router-wrapper.original"
sha256sum "$wrapper" > "$state/wrapper-sha256.txt"
stat -c '%a %u %g' "$wrapper" > "$state/wrapper-mode.txt"
python3 - "$state" <<'PYINNER'
import os,sys,pathlib
state=pathlib.Path(sys.argv[1])
pids=[p for p in pathlib.Path('/proc').iterdir() if p.name.isdigit() and (p/'comm').is_file() and (p/'comm').read_text().strip()=='hostapd']
assert len(pids)==1
args=(pids[0]/'cmdline').read_bytes().split(b'\0')
conf=pathlib.Path(os.fsdecode(args[-2]))
assert str(conf).startswith('/dev/shm/lnxrouter_tmp/') and conf.name=='hostapd.conf'
conf=pids[0]/'root'/str(conf).lstrip('/')
if conf.exists():
 (state/'hostapd.original.private').write_bytes(conf.read_bytes())
 os.chmod(state/'hostapd.original.private',0o600)
 (state/'hostapd-backup-status.txt').write_text('live hostapd config backed up\n')
else:
 (state/'hostapd-backup-status.txt').write_text('live generated config unavailable in process namespace; persistent private inputs backed up instead\n')
for name in ['config.json','hotspot.secret']:
 (state/('router-'+name+'.private')).write_bytes((pathlib.Path('/var/lib/astra-router')/name).read_bytes())
 os.chmod(state/('router-'+name+'.private'),0o600)
old=(state/'router-wrapper.original').read_text()
needle='source "$ROUTER_ROOT/vendor/lnxrouter" "$@"'
assert old.count(needle)==1
(state/'router-wrapper.ht20').write_text(old.replace(needle,needle+' --wifi4 --ht-capab ""'))
PYINNER
cat /sys/module/iwlwifi/parameters/amsdu_size > "$state/amsdu.original"
[[ $(cat "$state/amsdu.original") == 0 ]] || { echo 'Expected controlled baseline amsdu0'; exit 3; }
grep -E '^(MemAvailable|Slab|SUnreclaim|Percpu):' /proc/meminfo > "$state/memory-before.txt"
awk '/^MemAvailable:/ {found=1; available=$2} END {exit !(found && available >= 1572864)}' /proc/meminfo || { echo 'Less than1.5GiB available; do not enlargeRX'; exit 3; }
/usr/bin/lspci -s 01:00.0 -vv | grep -E 'MSI:|MSI-X:' > "$state/pci-before.txt"
[[ ! -e /sys/module/iwlwifi/parameters/disable_msix ]] || exit 3
unit=astra-csi-rollback-${state##*.}
printf '%s\n' "$unit" > "$state/unit"
systemd-run --unit="$unit" --on-active=180s --timer-property=AccuracySec=1s /bin/bash "$state/rollback.sh" "$state"
printf 'trial_state=%s\nrollback_unit=%s.timer\n' "$state" "$unit"
[[ ${ASTRA_CSI_PREPARE_ONLY:-} != yes ]] || exit 0
exec /bin/bash "$root/scripts/msi-trial-activate.sh" "$state"
