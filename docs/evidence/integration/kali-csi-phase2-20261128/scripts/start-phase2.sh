#!/bin/bash
source "$(dirname "$0")/common.sh"
mode=${1:-new}; [[ $mode == new || $mode == resume ]] || exit 2
systemctl --user is-active --quiet "$U.service" && { echo 'Already active'; exit 3; }
bash "$D/scripts/preflight.sh" start
pi_auth=$(/home/howtion/.local/bin/pi auth check --provider deepseek --model deepseek-v4-pro --json --no-refresh)
printf '%s
' "$pi_auth" > "$D/logs/auth-readiness.json"
# No credentials flag; this check does not make a paid model call.
systemd-run --user --unit="$U-monitor" --collect -p WorkingDirectory="$D" -p MemoryMax=32M -p MemoryHigh=24M -p MemorySwapMax=0 -p CPUQuota=10% -p 'CPUAffinity=0 1' -p TasksMax=32 -p OOMPolicy=stop -p KillMode=control-group -p "StandardOutput=append:$D/logs/phase2-monitor.log" -p "StandardError=append:$D/logs/phase2-monitor.stderr.log" /bin/bash "$D/scripts/monitor.sh"
if ! systemd-run --user --unit="$U" --collect --setenv=HTTP_PROXY=http://127.0.0.1:17898 --setenv=HTTPS_PROXY=http://127.0.0.1:17898 --setenv=NO_PROXY=localhost,127.0.0.1 -p "BindsTo=$U-monitor.service" -p "After=$U-monitor.service" -p WorkingDirectory="$D" -p MemoryMax=384M -p MemoryHigh=320M -p MemorySwapMax=0 -p CPUQuota=200% -p 'CPUAffinity=0 1' -p TasksMax=128 -p OOMPolicy=stop -p KillMode=control-group -p TimeoutStopSec=20 -p "ExecStopPost=/bin/bash $D/scripts/cleanup.sh" -p "StandardOutput=append:$D/logs/phase2-agent.jsonl" -p "StandardError=append:$D/logs/phase2-agent.stderr.log" /bin/bash "$D/scripts/launch-phase2.sh" "$mode"; then bash "$D/scripts/cleanup.sh"; exit 1; fi
bash "$D/scripts/status.sh"
