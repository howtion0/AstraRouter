#!/usr/bin/env bash
# Run on the Debian 12 ARM64 board after installing PostgreSQL 15 and Redis 7.
set -euo pipefail
cd "$(dirname "$0")"
archive="${1:?Pass the verified official sub2api_0.2.32_linux_arm64.tar.gz}"
[[ $(id -u) = 0 && $(uname -m) = aarch64 ]] || { echo 'Use root on ARM64 Debian' >&2; exit 1; }
[[ $(sha256sum "$archive" | cut -d' ' -f1) = 34ba642c7490214ad1af63e429ce73c814f1a5db7a6b99e7680487fd2b5af381 ]] || { echo 'Sub2API archive hash mismatch' >&2; exit 1; }
id astra-tokenhub >/dev/null 2>&1 || useradd --system --home-dir /var/lib/astrarouter-tokenhub/sub2api --shell /usr/sbin/nologin astra-tokenhub
install -d -m700 /etc/astrarouter-tokenhub
install -d -m755 /opt/astrarouter-tokenhub
install -d -m700 -o astra-tokenhub -g astra-tokenhub /var/lib/astrarouter-tokenhub/sub2api
# The release is verified before extracting the single executable.
tar -xOf "$archive" sub2api > /opt/astrarouter-tokenhub/sub2api.tmp
chmod 755 /opt/astrarouter-tokenhub/sub2api.tmp
mv /opt/astrarouter-tokenhub/sub2api.tmp /opt/astrarouter-tokenhub/sub2api
install -m644 astra-tokenhub.slice /etc/systemd/system/astra-tokenhub.slice
install -m644 astra-sub2api.service /etc/systemd/system/astra-sub2api.service
# Dedicated PostgreSQL/Redis services created for this board deployment.
install -d /etc/systemd/system/postgresql@15-main.service.d /etc/systemd/system/redis-server.service.d
printf '[Service]\nSlice=astra-tokenhub.slice\nMemoryMax=320M\nMemorySwapMax=0\n' > /etc/systemd/system/postgresql@15-main.service.d/90-astra-tokenhub.conf
printf '[Service]\nSlice=astra-tokenhub.slice\nMemoryMax=128M\nMemorySwapMax=0\n' > /etc/systemd/system/redis-server.service.d/90-astra-tokenhub.conf
systemctl daemon-reload
systemctl enable --now postgresql@15-main redis-server
# Generate durable credentials without printing them to a terminal or process arguments.
python3 - <<'PY'
import os,json,secrets,pathlib,subprocess
root=pathlib.Path('/etc/astrarouter-tokenhub'); env=root/'sub2api.env'; cfg=root/'worker.json'
if not env.exists():
 password=secrets.token_hex(24); admin=secrets.token_hex(24); relay=secrets.token_hex(32)
 # The database role and database are dedicated, and setup is idempotent on later service restarts.
 sql=f"CREATE ROLE astra_tokenhub LOGIN PASSWORD '{password}';\nCREATE DATABASE astra_tokenhub OWNER astra_tokenhub;\n"
 subprocess.run(['runuser','-u','postgres','--','psql','-v','ON_ERROR_STOP=1','-q'],input=sql,text=True,check=True,cwd='/tmp')
 settings={'AUTO_SETUP':'true','DATA_DIR':'/var/lib/astrarouter-tokenhub/sub2api','SERVER_HOST':'127.0.0.1','SERVER_PORT':'18085','SERVER_MODE':'release','DATABASE_HOST':'127.0.0.1','DATABASE_PORT':'5432','DATABASE_USER':'astra_tokenhub','DATABASE_PASSWORD':password,'DATABASE_DBNAME':'astra_tokenhub','DATABASE_SSLMODE':'disable','REDIS_HOST':'127.0.0.1','REDIS_PORT':'6379','ADMIN_EMAIL':'hub@astra.home','ADMIN_PASSWORD':admin,'JWT_SECRET':secrets.token_hex(32),'TOTP_ENCRYPTION_KEY':secrets.token_hex(32),'GOMEMLIMIT':'220MiB','GOMAXPROCS':'2','SECURITY_URL_ALLOWLIST_ENABLED':'true','SECURITY_URL_ALLOWLIST_ALLOW_INSECURE_HTTP':'false','SECURITY_URL_ALLOWLIST_ALLOW_PRIVATE_HOSTS':'false','SECURITY_URL_ALLOWLIST_UPSTREAM_HOSTS':'api.deepseek.com'}
 for path,content in [(env,'\n'.join(f'{k}={v}' for k,v in settings.items())+'\n'),(cfg,json.dumps({'email':settings['ADMIN_EMAIL'],'password':admin,'relaySecret':relay})+'\n')]:
  fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
  with os.fdopen(fd,'w') as f:f.write(content)
PY
# Keep the newly provisioned databases local and resource bounded.
runuser -u postgres -- psql -q -v ON_ERROR_STOP=1 <<'SQL'
ALTER SYSTEM SET shared_buffers = '32MB';
ALTER SYSTEM SET work_mem = '2MB';
ALTER SYSTEM SET max_connections = '30';
ALTER SYSTEM SET maintenance_work_mem = '32MB';
SQL
systemctl restart postgresql@15-main redis-server
if ! grep -q "^# AstraRouter TokenHub resource settings" /etc/redis/redis.conf; then
  printf "\n# AstraRouter TokenHub resource settings\nmaxmemory 64mb\nmaxmemory-policy noeviction\n" >> /etc/redis/redis.conf
fi
systemctl restart redis-server
redis-cli ping | grep -q PONG
systemctl enable --now astra-sub2api.service
for i in $(seq 1 45); do if curl -fsS --max-time 2 http://127.0.0.1:18085/health >/dev/null; then echo 'Sub2API health ready'; exit 0; fi; sleep 2; done
systemctl is-active astra-sub2api.service
exit 1
