#!/bin/bash
source "$(dirname "$0")/common.sh"
date -Is
for u in "$U" "$U-monitor"; do
 systemctl --user show "$u.service" -p Id -p ActiveState -p MainPID -p MemoryMax -p MemorySwapMax -p CPUQuotaPerSecUSec -p CPUAffinity -p ControlGroup
 g=$(systemctl --user show "$u.service" -p ControlGroup --value)
 if [[ -n $g ]]; then for n in memory.current memory.max memory.swap.max cpu.max cpuset.cpus.effective; do [[ -f /sys/fs/cgroup$g/$n ]] && printf '%s %s
' "$u $n" "$(cat /sys/fs/cgroup$g/$n)"; done; fi
 done
docker inspect "$C" --format 'State={{.State.Status}} PID={{.State.Pid}} Memory={{.HostConfig.Memory}} MemorySwapTotal={{.HostConfig.MemorySwap}} CPUs={{.HostConfig.NanoCpus}} Cpuset={{.HostConfig.CpusetCpus}}' 2>/dev/null || true
pid=$(docker inspect "$C" --format '{{.State.Pid}}' 2>/dev/null || true)
if [[ ${pid:-0} != 0 && -r /proc/$pid/cgroup ]]; then g=$(awk -F: '$1==0{print $3}' /proc/$pid/cgroup); for n in memory.max memory.swap.max cpu.max cpuset.cpus.effective; do [[ -r /sys/fs/cgroup$g/$n ]] && printf '%s %s
' "compile $n" "$(cat /sys/fs/cgroup$g/$n)"; done; fi
exit 0
