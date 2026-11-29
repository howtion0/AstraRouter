#!/bin/bash
# One bounded board-side trial. Coordinator starts phone traffic once phase=associated.
set -euo pipefail
[[ $EUID == 0 ]] || exit 2
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
load_script="$root/scripts/trial-load.sh"
activate_script="$root/scripts/trial-activate.sh"
if [[ ${ASTRA_CSI_FIRMWARE_TRIAL:-} == yes ]]; then load_script="$root/scripts/fw-trial-load.sh"; activate_script="$root/scripts/fw-trial-activate.sh"; fi
if [[ ${ASTRA_CSI_HT20_TRIAL:-} == yes ]]; then load_script="$root/scripts/ht20-trial-load.sh"; activate_script="$root/scripts/ht20-trial-activate.sh"; fi
if [[ ${ASTRA_CSI_AMSDU_TRIAL:-} == yes ]]; then load_script="$root/scripts/amsdu-trial-load.sh"; activate_script="$root/scripts/amsdu-trial-activate.sh"; fi
if [[ ${ASTRA_CSI_COMBO_TRIAL:-} == yes ]]; then load_script="$root/scripts/combo-trial-load.sh"; activate_script="$root/scripts/combo-trial-activate.sh"; fi
if [[ ${ASTRA_CSI_MSI_TRIAL:-} == yes ]]; then load_script="$root/scripts/msi-trial-load.sh"; activate_script="$root/scripts/msi-trial-activate.sh"; fi
output=$(ASTRA_CSI_TRIAL=yes ASTRA_CSI_PREPARE_ONLY=yes ASTRA_CSI_ROLLBACK_SECONDS=180 bash "$load_script")
printf '%s\n' "$output"
state=$(printf '%s\n' "$output" | sed -n 's/^trial_state=//p')
[[ $state == /var/lib/astra-csi-trial.* && -d $state ]] || exit 2
cleanup_trial() {
 local rc=$?
 trap - EXIT INT TERM
 exec 7>&-
 exec 8>&-
 /bin/bash "$state/rollback.sh" "$state" || rc=1
 exit "$rc"
}
trap cleanup_trial EXIT
trap 'exit 143' INT TERM
exec > >(tee -a "$state/trial.log") 2>&1
printf 'phase=loading date=%s\n' "$(date -Is)"
bash "$activate_script" "$state"
[[ ! -e $state/rollback-requested && ! -e $state/restored ]] || exit 1
phy=''
for ((i=0;i<30;i++)); do
 phy=$(find /sys/kernel/debug/iwl-csi -mindepth 1 -maxdepth 1 -type d | head -n 1)
 if [[ -n $phy ]] && /usr/sbin/iw dev wlan0 info | grep -q 'type AP'; then break; fi
 sleep 1
done
[[ -n $phy ]] || { echo 'No CSI control after candidate load'; exit 1; }
/usr/sbin/iw dev wlan0 info | grep -q 'type AP' || exit 1
if [[ ${ASTRA_CSI_HT20_TRIAL:-} == yes ]]; then
 /usr/sbin/iw dev wlan0 info > "$state/ht20-radio.txt"
 grep -q 'channel 6 (2437 MHz), width: 20 MHz,' "$state/ht20-radio.txt" || exit 1
 ! grep -q 'no HT' "$state/ht20-radio.txt" || exit 1
fi
echo "phase=ap_ready date=$(date -Is)"
associated=false
for ((i=0;i<30;i++)); do
 if /usr/sbin/iw dev wlan0 station dump | grep -Eq 'authorized:[[:space:]]+yes'; then associated=true; break; fi
 sleep 1
done
[[ $associated == true ]] || { echo 'No authorized station within30s'; exit 3; }
touch "$state/ready-for-traffic"
echo "phase=associated state=$state date=$(date -Is)"
for ((i=0;i<60;i++)); do [[ -f $state/traffic-ready ]] && break; sleep 1; done
[[ -f $state/traffic-ready ]] || { echo "Coordinator traffic readiness not received within60s"; exit 3; }
mkdir -m 700 "$state/samples"
if [[ ${ASTRA_CSI_PHONE_FILTER:-} == yes ]]; then
 python3 - "$state" "$phy" <<'PYFILTER'
import pathlib,re,subprocess,sys
state,phy=map(pathlib.Path,sys.argv[1:])
mac=(state/'phone-mac.private').read_text().strip()
assert re.fullmatch('[0-9a-f]{2}(:[0-9a-f]{2}){5}',mac)
stations=subprocess.check_output(['/usr/sbin/iw','dev','wlan0','station','dump'],text=True)
assert mac in re.findall(r'^Station ([0-9a-f:]{17}) ',stations,re.M)
(phy/'enabled').write_text('0\n')
(phy/'addresses').write_text(mac+'\n')
assert (phy/'addresses').read_text().strip()==mac
(state/'phone-filter-status.txt').write_text('user-authorized phone MAC matched current station membership; filter readback matched\n')
PYFILTER
fi
printf '0\n' > "$phy/enabled"
printf '64\n' > "$phy/count"
printf '10000000\n' > "$phy/timeout"
printf '100000\n' > "$phy/interval"
if [[ ${ASTRA_CSI_COMBO_TRIAL:-} == yes ]]; then printf '10000\n' > "$phy/interval"; fi
if [[ ${ASTRA_CSI_REARM_TRIAL:-} == yes ]]; then
 printf '16\n' > "$phy/count"
 printf '2000000\n' > "$phy/timeout"
fi
if [[ ${ASTRA_CSI_INTERVAL_OFF:-} == yes ]]; then printf '0\n' > "$phy/interval"; fi
if [[ ${ASTRA_CSI_COUNTER_OFF:-} == yes ]]; then printf '0\n' > "$phy/count"; fi
if [[ ${ASTRA_CSI_TIMER_OFF:-} == yes ]]; then printf '0\n' > "$phy/timeout"; fi
if [[ ${ASTRA_CSI_HT_FILTER:-} == yes ]]; then
 printf '0x700\n' > "$phy/rate_n_flags_mask"
 printf '0x200\n' > "$phy/rate_n_flags_val"
 printf 'mask=' > "$state/rate-filter.txt"; cat "$phy/rate_n_flags_mask" >> "$state/rate-filter.txt"
 printf 'value=' >> "$state/rate-filter.txt"; cat "$phy/rate_n_flags_val" >> "$state/rate-filter.txt"
fi
if [[ ${ASTRA_CSI_MONITOR_TRIAL:-} == yes ]]; then
 [[ ${ASTRA_CSI_PHONE_FILTER:-} == yes ]] || { echo "Monitor requires user-authorized phone filter"; exit 1; }
 exec 7>"$state/transition.lock"
 flock -x 7
 [[ ! -e $state/rollback-requested && ! -e $state/restored ]] || exit 1
 python3 "$state/monitor-control.py" "$state" start
 exec 7>&-
fi
cat "$phy/stats" > "$state/stats-before.txt"
"$root/collector/csi-collect.aarch64" wlan0 "$state/samples" 30 64 > "$state/capture.log" 2> "$state/capture.stderr" &
collector=$!
printf '%s\n' "$collector" > "$state/collector.pid"
subscribed=false
for ((i=0;i<30;i++)); do
 kill -0 "$collector" 2>/dev/null || break
 if grep -Fxq '{"subscribed":true}' "$state/capture.log"; then subscribed=true; break; fi
 sleep 0.1
done
[[ $subscribed == true ]] || { echo 'Collector subscription ACK not confirmed'; kill "$collector" 2>/dev/null || true; wait "$collector" || true; exit 1; }
enable_csi() {
 local rc=0
 exec 7>"$state/transition.lock"
 flock -x 7
 if [[ -e $state/rollback-requested || -e $state/restored ]]; then exec 7>&-; return 1; fi
 printf '1\n' > "$phy/enabled" || rc=$?
 exec 7>&-
 return "$rc"
}
echo "phase=capturing date=$(date -Is)"
if [[ ${ASTRA_CSI_REARM_TRIAL:-} == yes ]]; then
 for arm in 1 2 3; do
  printf '0\n' > "$phy/enabled"
  enable_csi
  printf 'rearm=%s date=%s\n' "$arm" "$(date -Is)"
  sleep 5
  echo "phase=before_disable rearm=$arm"
  cat "$phy/stats"
  printf '0\n' > "$phy/enabled"
  cat "$phy/stats"
 done
else
 enable_csi
fi
cat "$phy/stats" > "$state/stats-enabled.txt"
cat "$phy/interval" > "$state/interval-active.txt"
if [[ ${ASTRA_CSI_HT20_TRIAL:-} == yes ]]; then
 for ((rate_sample=0;rate_sample<10;rate_sample++)); do
  printf 'rate_snapshot=%s date=%s\n' "$rate_sample" "$(date -Is)" >> "$state/ht20-rates-during.txt"
  /usr/sbin/iw dev wlan0 station dump | grep -E 'rx bitrate:|tx bitrate:|authorized:' >> "$state/ht20-rates-during.txt"
  sleep 1
 done
fi
set +e
wait "$collector"; capture_rc=$?
set -e
printf '0\n' > "$phy/enabled"
cat "$phy/stats" > "$state/stats-after.txt"
if [[ ${ASTRA_CSI_HT20_TRIAL:-} == yes ]]; then
 /usr/sbin/iw dev wlan0 station dump | grep -E 'rx bitrate:|tx bitrate:|authorized:' > "$state/ht20-station-rates.txt"
fi
printf 'capture_rc=%s\n' "$capture_rc"
cat "$state/stats-before.txt" "$state/stats-after.txt" "$state/capture.log" "$state/capture.stderr"
find "$state/samples" -type f -name '*.csiraw' -exec sha256sum {} + > "$state/samples.sha256"
echo "phase=capture_done date=$(date -Is)"
# Allow bounded overlap for coordinator's phone HTTPS check; board probe is separate evidence.
set +e
curl -4 -I --connect-timeout 4 --max-time 8 https://example.com > "$state/board-https.log" 2>&1
printf 'board_https_rc=%s\n' "$?"
set -e
sleep 5
echo "phase=rollback date=$(date -Is)"
bash "$state/rollback.sh" "$state"
trap - EXIT INT TERM
cat "$state/rollback.log"
exit "$capture_rc"
