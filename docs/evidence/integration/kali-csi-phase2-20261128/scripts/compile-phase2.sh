#!/bin/bash
set -euo pipefail
export ASTRA_PHASE=phase2
exec /bin/bash /home/howtion/tasks/astrarouter-csi-20261128/scripts/compile.sh "$@"
