#!/bin/bash
source "$(dirname "$0")/common.sh"
exec 9>"$D/logs/compile.lock"
flock -n 9 || { echo 'A compile operation is active'; exit 74; }
bash "$D/scripts/preflight.sh" compile
systemctl --user is-active --quiet "$U-monitor.service" || { echo 'Monitor must be active'; exit 75; }
if ! docker inspect "$C" >/dev/null 2>&1; then
 docker create --name "$C" --label astra.task="$U" --network none --memory=896m --memory-swap=896m --cpus=2 --cpuset-cpus=0,1 --pids-limit=128 --cap-drop ALL --security-opt no-new-privileges --mount "type=bind,src=$D,dst=/task" --mount "type=bind,src=$TC,dst=/opt/toolchain,readonly" -w /task -e HOME=/task -e MAKEFLAGS=-j1 "$IMAGE" sleep infinity
fi
docker start "$C" >/dev/null
trap 'docker stop -t 3 "$C" >/dev/null 2>&1 || true' EXIT
user=1000:1000
if [[ ${1:-} == --root ]]; then user=0:0; shift; fi
(($#)) || { echo 'Usage: compile.sh [--root for offline deps] command args'; exit 2; }
# Caller uses /opt/toolchain/bin/aarch64-none-linux-gnu- prefix; no global PATH edits.
printf '%s ' "$(date -Is)" >> "$D/logs/build-commands.log"; printf '%q ' "$@" >> "$D/logs/build-commands.log"; printf '
' >> "$D/logs/build-commands.log"
bash "$D/scripts/status.sh" >> "$D/logs/resource-limits.log"
set +e
docker exec -u "$user" "$C" "$@" 2>&1 | tee -a "$D/logs/build.log"
rc=${PIPESTATUS[0]}
printf '%s rc=%s
' "$(date -Is)" "$rc" >> "$D/logs/build-exit.log"
exit "$rc"
