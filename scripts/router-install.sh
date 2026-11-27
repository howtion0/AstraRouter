#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
NODE=/home/cat/.local/opt/node-v24.22.3-linux-arm64/bin/node
"$NODE" "$ROOT/node_modules/typescript/bin/tsc" -p "$ROOT/src/router/tsconfig.json"
"$NODE" --test "$ROOT"/src/router/dist/tests/*.test.js
# Standalone diagnostic installer. The integrated controller normally owns runtime.
UPSTREAM=${ASTRA_LNXROUTER_SOURCE:-$HOME/.cache/astra-router/lnxrouter-70c73efda0270ee76fa2ea9fb6ed12c255d01678}
EXPECTED=f3c3c30cbfaf411cafa72094c0bb9bfa4b9e1979b0b0581914c7a98edfbb7480
printf '%s  %s\n' "$EXPECTED" "$UPSTREAM" | sha256sum -c -
sudo install -d -m 700 /var/lib/astra-router /var/lib/astra-router/shm
sudo install -d -m 755 /opt/astra-router
sudo cp -a "$ROOT/src/router/." /opt/astra-router/
sudo install -d -m 755 /opt/astra-router/vendor
sudo install -m 644 "$UPSTREAM" /opt/astra-router/vendor/lnxrouter
sudo chown -R root:root /opt/astra-router
sudo install -d -m 755 /opt/astra-router/runtime
sudo install -m 755 "$NODE" /opt/astra-router/runtime/node
sudo install -m 644 "$ROOT/src/router/deploy/astra-router.service" /etc/systemd/system/astra-router.service
sudo systemctl daemon-reload
sudo systemctl enable astra-router.service
sudo systemctl restart astra-router.service
for attempt in 1 2 3 4 5; do
  if curl -fsS http://127.0.0.1:18001/health >/dev/null; then exit 0; fi
  sleep 1
done
echo 'Router process started but HTTP readiness did not complete in five seconds' >&2
exit 1
