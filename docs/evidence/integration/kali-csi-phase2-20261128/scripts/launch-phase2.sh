#!/bin/bash
source "$(dirname "$0")/common.sh"
cd "$D"
trap 'bash "$D/scripts/cleanup.sh"' EXIT
printf '%s START mode=%s
' "$(date -Is)" "${1:-new}" >> logs/phase2-launcher.log
args=(--provider deepseek --model deepseek-v4-pro --offline --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --mode json --session-dir "$D/sessions" --name astrarouter-csi-20261128 --print)
[[ ${1:-new} == resume ]] && args+=(--continue)
set +e
export ASTRA_PHASE=phase2
/home/howtion/.local/bin/pi "${args[@]}" @TASK.md @PHASE2.md @reference/PORTING.md @reference/SOURCE-MATCH.md '执行PHASE2最小CSI移植研究及真实编译，保留原始基线。先做差异计划；缺必要固定文件写精确REQUESTS保存进度退出。仅受限容器构建，不安装驱动、不改变AP，不伪造固件能力。'
rc=$?
printf '%s EXIT=%s
' "$(date -Is)" "$rc" >> logs/phase2-launcher.log
printf '%s
' "$rc" > logs/phase2-agent.exit
exit "$rc"
