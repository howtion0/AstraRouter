#!/bin/bash
set -euo pipefail
[[ $EUID == 0 && $(uname -r) == 6.1.99-rk3576 ]] || exit 2
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
state=${ASTRA_CSI_STATE:?}
[[ $state == /var/lib/astra-csi-trial.puremonitorb-20261129 && -d $state && ! -e $state/unit ]] || exit 2
[[ -z $(cat /sys/module/iwlmvm/taint) && ! -e /sys/module/iwlwifi/parameters/disable_msix && $(cat /sys/module/iwlwifi/parameters/amsdu_size) == 0 ]] || exit 2
nmcli -g GENERAL.NM-MANAGED device show wlan0 > "$state/nm-managed-original.txt"
ip -4 -o addr show eth0 | grep -q 'inet '
awk '/^MemAvailable:/ {f=1;a=$2} END{exit !(f&&a>=1572864)}' /proc/meminfo
(cd "$root/artifacts" && sha256sum -c SHA256SUMS)
cp "$root/scripts/puremonitor-rollback.sh" "$state/rollback.sh"
cp "$root/artifacts/iwlmvm.ko" "$state/iwlmvm.ko"
cp -p /opt/astra-router/deploy/run-router.sh "$state/router-wrapper.original"
sha256sum /opt/astra-router/deploy/run-router.sh > "$state/wrapper-sha256.txt"
sha256sum "$(modinfo -n iwlwifi)" "$(modinfo -n iwlmvm)" > "$state/stock-sha256.txt"
systemctl is-active --quiet astra-runtime.service && touch "$state/runtime-was-active"
unit=astra-csi-rollback-puremonitorb-20261129
printf '%s\n' "$unit" > "$state/unit"
systemd-run --unit="$unit" --on-active=180s --timer-property=AccuracySec=1s /bin/bash "$state/rollback.sh" "$state"
cleanup() { local rc=$?; trap - EXIT INT TERM; exec 7>&-; exec 8>&-; bash "$state/rollback.sh" "$state" || rc=1; exit "$rc"; }
trap cleanup EXIT
trap 'exit 143' INT TERM
exec > >(tee -a "$state/trial.log") 2>&1
exec 8>"$state/transition.lock"; flock -x 8
[[ ! -e $state/rollback-requested ]]
systemctl stop astra-runtime.service
! pgrep -x hostapd
rmmod iwlmvm
insmod "$state/iwlmvm.ko"
for ((i=0;i<15;i++)); do [[ -e /sys/class/net/wlan0 ]] && break; sleep 1; done
/usr/sbin/ethtool -i wlan0 > "$state/firmware-active.txt"
grep -q 'firmware-version: 72.a764baac.0' "$state/firmware-active.txt"
echo phase=release_radio_owner
nmcli device set wlan0 managed no
[[ $(nmcli -g GENERAL.NM-MANAGED device show wlan0) == no ]]
for ((i=0;i<20;i++)); do
 if ! /usr/sbin/iw dev | grep -q 'type P2P-device'; then break; fi
 sleep .1
done
! /usr/sbin/iw dev | grep -q 'type P2P-device'
echo phase=radio_down
ip link set wlan0 down
echo phase=monitor_type
/usr/sbin/iw dev wlan0 set type monitor
echo phase=monitor_flags
/usr/sbin/iw dev wlan0 set monitor none
echo phase=monitor_up
ip link set wlan0 up
echo phase=monitor_channel
/usr/sbin/iw dev wlan0 set channel 11 HT20
/usr/sbin/iw dev wlan0 info | grep -E 'type |channel ' > "$state/radio-active.txt"
grep -q 'type monitor' "$state/radio-active.txt"
grep -q 'channel 11 (2462 MHz), width: 20 MHz,' "$state/radio-active.txt"
phy=$(find /sys/kernel/debug/iwl-csi -mindepth 1 -maxdepth 1 -type d | head -n1)
[[ -n $phy && ! -e $state/rollback-requested ]]
python3 - "$state" "$phy" <<'PYC'
import pathlib,re,sys,json
s,p=map(pathlib.Path,sys.argv[1:]); c=json.loads((s/'peer.private.json').read_text())
assert c['frequency']==2462 and re.fullmatch('[0-9a-f]{2}(:[0-9a-f]{2}){5}',c['mac'])
(p/'enabled').write_text('0\n');(p/'addresses').write_text(c['mac']+'\n')
assert (p/'addresses').read_text().strip()==c['mac']
(s/'peer-filter-status.txt').write_text('User-controlled Kali wlan0 source MAC filter readback matched; no payload capture\n')
PYC
printf '0\n' > "$phy/count"; printf '0\n' > "$phy/timeout"; printf '10000\n' > "$phy/interval"
printf '0\n' > "$phy/rate_n_flags_mask"; printf '0\n' > "$phy/rate_n_flags_val"
mkdir -m700 "$state/samples"
"$root/collector/csi-collect.aarch64" wlan0 "$state/samples" 30 64 > "$state/capture.log" 2> "$state/capture.stderr" 8>&- 7>&- &
collector=$!; printf '%s\n' "$collector" > "$state/collector.pid"
exec 8>&-
subscribed=false
for ((i=0;i<30;i++)); do kill -0 "$collector" 2>/dev/null || break; if grep -Fxq '{"subscribed":true}' "$state/capture.log"; then subscribed=true; break; fi; sleep .1; done
[[ $subscribed == true ]]
touch "$state/ready-for-traffic"
for ((i=0;i<15;i++)); do [[ -e $state/traffic-ready ]] && break; [[ ! -e $state/rollback-requested ]]; sleep 1; done
[[ -e $state/traffic-ready ]]
exec 7>"$state/transition.lock"; flock -x 7
[[ ! -e $state/rollback-requested && ! -e $state/restored ]]
kill -0 "$collector"
cat "$phy/stats" > "$state/stats-before.txt"
printf '1\n' > "$phy/enabled"
cat "$phy/stats" > "$state/stats-enabled.txt"
exec 7>&-
set +e
wait "$collector"; rc=$?
set -e
printf '0\n' > "$phy/enabled"
cat "$phy/stats" > "$state/stats-after.txt"
cat "$state/capture.log" "$state/capture.stderr" "$state/stats-after.txt"
printf 'capture_rc=%s\n' "$rc"
find "$state/samples" -name '*.csiraw' -exec sha256sum {} + > "$state/samples.sha256"
bash "$state/rollback.sh" "$state"
exit "$rc"
