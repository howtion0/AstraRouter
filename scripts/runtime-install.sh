#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${ASTRA_NODE:-$HOME/.local/opt/node-v24.22.3-linux-arm64/bin/node}"
for module in router agent-worker npu-worker controller tailscaled; do
  "$NODE" node_modules/typescript/bin/tsc -p "src/$module/tsconfig.json"
done
"$NODE" --test src/router/dist/tests/*.test.js src/agent-worker/dist/tests/*.test.js src/npu-worker/dist/tests/*.test.js src/controller/dist/tests/*.test.js src/tailscaled/dist/tests/*.test.js
test -r /opt/astra-router/vendor/lnxrouter || { echo 'Prepare pinned upstream with scripts/router-install.sh first'; exit 1; }
sudo cp -a src/router/. /opt/astra-router/
sudo chown -R root:root /opt/astra-router
sudo install -d -m700 /var/lib/astra-router/shm /var/lib/astra-router/runtime
sudo install -m644 src/controller/deploy/astra-runtime.service /etc/systemd/system/astra-runtime.service
sudo systemctl daemon-reload
sudo systemctl disable --now astra-router.service
sudo systemctl enable astra-runtime.service
sudo systemctl restart astra-runtime.service
sudo systemctl is-active astra-runtime.service
