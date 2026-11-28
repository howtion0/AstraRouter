#!/bin/bash
# Scoped lab forwarding for board traffic routed into the existing Mihomo TUN.
# No proxy credentials, default-policy changes, DNS changes or boot persistence.
set -euo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo'; exit 1; }
tag=astrarouter-board-tun-20261128
out=(-i eth0 -o Mihomo -s 10.42.76.124/32 -m comment --comment "$tag" -j ACCEPT)
in=(-i Mihomo -o eth0 -d 10.42.76.124/32 -m conntrack --ctstate RELATED,ESTABLISHED -m comment --comment "$tag" -j ACCEPT)
case "${1:-status}" in
 start)
  ip link show eth0 >/dev/null; ip link show Mihomo >/dev/null
  ip route get 1.1.1.1 from 10.42.76.124 iif eth0 | grep -q 'dev Mihomo'
  iptables -C DOCKER-USER "${out[@]}" 2>/dev/null || iptables -I DOCKER-USER 1 "${out[@]}"
  iptables -C DOCKER-USER "${in[@]}" 2>/dev/null || iptables -I DOCKER-USER 1 "${in[@]}"
  ;;
 stop)
  for direction in in out; do
   declare -n rule="$direction"
   while iptables -C DOCKER-USER "${rule[@]}" 2>/dev/null; do iptables -D DOCKER-USER "${rule[@]}"; done
   unset -n rule
  done
  ;;
 status) ;;
 *) echo 'Usage: start|stop|status'; exit 2;;
esac
iptables -vnL DOCKER-USER
