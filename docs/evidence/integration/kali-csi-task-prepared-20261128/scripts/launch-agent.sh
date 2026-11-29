#!/bin/bash
source "$(dirname "$0")/common.sh"
cd "$D"
trap 'bash "$D/scripts/cleanup.sh"' EXIT
printf '%s START mode=%s
' "$(date -Is)" "${1:-new}" >> logs/launcher.log
args=(--provider deepseek --model deepseek-v4-pro --offline --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --mode json --session-dir "$D/sessions" --name astrarouter-csi-20261128 --print)
[[ ${1:-new} == resume ]] && args+=(--continue)
set +e
/home/howtion/.local/bin/pi "${args[@]}" @TASK.md @reference/PORTING.md @reference/SOURCE-MATCH.md @reference/INPUTS-READY.md '自主执行第一阶段研究。本轮以INPUTS-READY.md最新范围为准：仅做不加CSI的厂商iwlwifi基线；先核查本地输入、状态和资源，缺确切构建依赖写REQUESTS与HANDOFF后退出。禁止安装驱动、改变AP、直接下载大文件，编译只经scripts/compile.sh。诚实记录真实结果。'
rc=$?
printf '%s EXIT=%s
' "$(date -Is)" "$rc" >> logs/launcher.log
printf '%s
' "$rc" > logs/agent.exit
exit "$rc"
