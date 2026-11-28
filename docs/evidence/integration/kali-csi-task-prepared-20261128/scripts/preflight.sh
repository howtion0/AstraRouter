#!/bin/bash
source "$(dirname "$0")/common.sh"
mode=${1:-start}
avail=$(awk '/MemAvailable:/{print $2}' /proc/meminfo)
need=2916352 # 1536+1312 MiB, full task budget
[[ $mode == compile ]] && need=2490368 # 1536+896 MiB
if (( avail < need )); then echo "BLOCKED memory available_kib=$avail required_kib=$need"; exit 70; fi
if [[ $mode == compile && -e $D/logs/pressure.block ]]; then echo 'BLOCKED pressure marker'; exit 71; fi
free=$(df -Pk "$D" | awk 'NR==2{print $4}')
(( free >= 5242880 )) || { echo 'BLOCKED less than 5GiB disk free'; exit 72; }
awk '/full/{for(i=1;i<=NF;i++)if($i~/^avg10=/){split($i,a,"=");if(a[2]>=1)exit 1}}' /proc/pressure/memory || { echo 'BLOCKED current memory PSI'; exit 73; }
echo "preflight ok mode=$mode available_kib=$avail free_disk_kib=$free"
