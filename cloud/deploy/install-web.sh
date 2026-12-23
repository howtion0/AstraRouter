#!/bin/bash
set -euo pipefail
test "$(id -u)" = 0
cd "$(dirname "$0")/.."
getent passwd astracloud >/dev/null
install -d -m 0755 /opt/astrarouter-web
install -d -o astracloud -g astracloud -m 0700 /var/lib/astrarouter-web /var/lib/astrarouter-cloud/state/commands
install -m 0644 dist/web/server.js web/index.html web/style.css web/app.js /opt/astrarouter-web/
printf '{"type":"module"}\n' > /opt/astrarouter-web/package.json
install -m 0755 deploy/create-claim.py /opt/astrarouter-web/create-claim.py
install -m 0644 deploy/astrarouter-web.service /etc/systemd/system/astrarouter-web.service
systemctl daemon-reload
systemctl enable astrarouter-web.service
systemctl restart astrarouter-web.service
