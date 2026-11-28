#!/bin/bash
source "$(dirname "$0")/common.sh"
pressure=0; healthy=0; oldswap=0
while true; do
 avail=$(awk '/MemAvailable:/{print $2}' /proc/meminfo)
 full=$(awk '/full/{for(i=1;i<=NF;i++)if($i~/^avg10=/){split($i,a,"=");print a[2]}}' /proc/pressure/memory)
 sw=$(awk '/^pswpin |^pswpout /{s+=$2}END{print s}' /proc/vmstat)
 delta=$((sw-oldswap)); ((oldswap==0)) && delta=0; oldswap=$sw
 bad=$(awk -v f="$full" -v s="$delta" 'BEGIN{print(f>=10||s>=8192)?1:0}')
 printf '%s available_kib=%s psi_full10=%s swap_pages_2s=%s
' "$(date -Is)" "$avail" "$full" "$delta"
 if ((avail<1572864 || bad)); then
  touch "$D/logs/pressure.block"; healthy=0
  if [[ $(docker inspect -f '{{.State.Running}}' "$C" 2>/dev/null || true) == true ]]; then docker kill "$C" >/dev/null 2>&1 || true; fi
 else
  healthy=$((healthy+1)); if ((healthy>=15)); then rm -f "$D/logs/pressure.block"; fi
 fi
 if ((bad)); then pressure=$((pressure+1)); else pressure=0; fi
 if ((avail<1048576 || pressure>=3)); then
  echo 'STOP own Pi: critical available memory or sustained PSI/swap'
  systemctl --user stop --no-block "$U.service" || true
  exit 75
 fi
 sleep 2
done
