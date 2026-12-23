#!/bin/bash
set -euo pipefail
test "$(id -u)" = 0
cd "$(dirname "$0")/.."
[[ -f dist/server.js ]] || { echo "Build cloud/tsconfig.json on Mac first" >&2; exit 1; }
if ! getent passwd astracloud >/dev/null; then
    useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin astracloud
fi
install -d -m 0755 /opt/astrarouter-cloud
install -d -o root -g astracloud -m 0750 /var/lib/astrarouter-cloud /var/lib/astrarouter-cloud/devices
install -d -o astracloud -g astracloud -m 0700 /var/lib/astrarouter-cloud/state
install -m 0644 dist/server.js dist/deepseek-relay.js /opt/astrarouter-cloud/
printf '{"type":"module"}\n' > /opt/astrarouter-cloud/package.json
install -m 0755 deploy/enroll-board.py /opt/astrarouter-cloud/enroll-board.py
install -m 0644 deploy/astrarouter-cloud.service /etc/systemd/system/astrarouter-cloud.service
bash deploy/prepare-hub.sh
systemctl daemon-reload
systemctl enable astrarouter-cloud.service
systemctl restart astrarouter-cloud.service
