#!/bin/bash
# Run from the Mac checkout. Starts a bounded board experiment with automatic rollback.
set -euo pipefail
host=${1:-astra-board}
[[ $host =~ ^[A-Za-z0-9._-]+$ ]] || exit 2
root=$(cd -- "$(dirname -- "$0")" && pwd)
id=$(date +%s)
state=/var/lib/astra-csi-trial.motion-$id
unit=astra-csi-motion-$id
stage=/home/cat/astra-csi-motion-$id
ssh -o BatchMode=yes -o ConnectTimeout=5 "$host" "mkdir -m 700 '$stage'"
COPYFILE_DISABLE=1 tar -cf - -C "$root" board-run.sh board-rollback.sh board-capture.py \
  -C "$root/../native/collector" decode-csiraw.py \
  -C "$root/../native/reviewed-20261128/scripts" fwpath-set.py | \
  ssh -o BatchMode=yes "$host" "tar -xf - -C '$stage'"
ssh -o BatchMode=yes "$host" "sudo -n install -d -m 700 '$state' && sudo -n install -m 600 '$stage'/board-run.sh '$stage'/board-rollback.sh '$stage'/board-capture.py '$stage'/decode-csiraw.py '$stage'/fwpath-set.py '$state'/ && sudo -n systemd-run --unit='$unit' --property=RuntimeMaxSec=1200 --property=TimeoutStopSec=60 --property=MemoryMax=128M --property=MemorySwapMax=0 --property=CPUQuota=50% --property='ExecStopPost=/bin/bash $state/board-rollback.sh $state' /bin/bash '$state/board-run.sh' '$state'"
printf 'board_state=%s\nunit=%s\n' "$state" "$unit"
printf 'Web: python3 %s/server.py %s --host %s\n' "$root" "$state" "$host"
printf 'Stop: ssh %s sudo -n systemctl stop %s\n' "$host" "$unit"
