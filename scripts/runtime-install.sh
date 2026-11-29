#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  --check|'') ;;
  --help) echo 'Usage: scripts/runtime-install.sh [--check]'; echo '--check builds/tests all six modules without sudo, installation or service changes.'; exit 0 ;;
  *) echo 'Unknown argument; use --help' >&2; exit 2 ;;
esac
test "$#" -le 1 || { echo 'Too many arguments' >&2; exit 2; }
if [[ -n "${ASTRA_NODE:-}" ]]; then NODE="$ASTRA_NODE"
elif [[ -x "$HOME/.local/opt/node-v24.22.3-linux-arm64/bin/node" ]]; then NODE="$HOME/.local/opt/node-v24.22.3-linux-arm64/bin/node"
else NODE="$(command -v node)"; fi
# Same manifest is used by local verification and the board installer, including CSI.
"$NODE" src/setup/build.mjs test
[[ "${1:-}" != --check ]] || exit 0
# The checked-in unit intentionally describes this existing board deployment.
# Refuse a different checkout/runtime rather than restarting a stale installation.
test "$(uname -s)" = Linux && test "$(uname -m)" = aarch64 || { echo 'Installation requires the target ARM64 Linux board; use --check on Mac.' >&2; exit 1; }
test "$(pwd -P)" = /home/cat/AstraRouter || { echo 'Unit expects /home/cat/AstraRouter; review its paths before installing elsewhere.' >&2; exit 1; }
test "$("$NODE" -p 'require("fs").realpathSync(process.execPath)')" = /home/cat/.local/opt/node-v24.22.3-linux-arm64/bin/node || { echo 'ASTRA_NODE does not match the checked-in systemd ExecStart.' >&2; exit 1; }
test -r /opt/astra-router/vendor/lnxrouter || { echo 'Prepare pinned /opt/astra-router/vendor/lnxrouter before installation; see src/setup/README.md.'; exit 1; }
sudo cp -a src/router/. /opt/astra-router/
sudo chown -R root:root /opt/astra-router
sudo install -d -m700 /var/lib/astra-router/shm /var/lib/astra-router/runtime
sudo install -m644 src/controller/deploy/astra-runtime.service /etc/systemd/system/astra-runtime.service
sudo systemctl daemon-reload
sudo systemctl disable --now astra-router.service
sudo systemctl enable astra-runtime.service
sudo systemctl restart astra-runtime.service
sudo systemctl is-active astra-runtime.service
