#!/bin/bash
# Run as root on the existing Kali gateway. Scoped to this board's IPv4 source.
set -euo pipefail
RULE_PRIORITY=8999
BOARD=10.42.76.124
STATE=/var/lib/astra-router-board-egress
existing() { ip -4 rule show priority "$RULE_PRIORITY"; }
owned_rule() { existing | grep -Eq '^8999:[[:space:]]+from 10\.42\.76\.124(\/32)? lookup main[[:space:]]*$'; }
status() {
  existing
  ip -4 route get 8.8.8.8 from "$BOARD" iif eth0
  nft list table ip nm-shared-eth0
  iptables -S DOCKER-USER
}
case ${1:-status} in
 start)
  if [[ -n $(existing) ]]; then
    owned_rule && [[ -f "$STATE/owns-rule-8999" ]] || { echo 'Priority 8999 already occupied; refusing to replace or adopt it' >&2; exit 1; }
  else
    install -d -m 700 "$STATE"
    ip -4 rule add priority "$RULE_PRIORITY" from "$BOARD/32" lookup main
    printf '%s\n' 'AstraRouter board-only main-table lookup; does not change default route or global DNS.' > "$STATE/owns-rule-8999"
    chmod 600 "$STATE/owns-rule-8999"
  fi
  status;;
 status) status;;
 rollback)
  [[ -f "$STATE/owns-rule-8999" ]] || { echo 'No ownership marker; refusing to remove a rule' >&2; exit 1; }
  if [[ -n $(existing) ]]; then
    owned_rule || { echo 'Rule changed; refusing to remove it' >&2; exit 1; }
    ip -4 rule del priority "$RULE_PRIORITY" from "$BOARD/32" lookup main
  fi
  rm -f "$STATE/owns-rule-8999"
  echo 'Removed only the task-owned policy rule. Existing NAT and firewall rules unchanged.';;
 *) echo 'Usage: router-kali-direct-egress.sh start|status|rollback' >&2; exit 2;;
esac
