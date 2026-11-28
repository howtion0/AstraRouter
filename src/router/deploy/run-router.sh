#!/bin/bash
# Adapter owned by AstraRouter. The pinned upstream source remains byte-identical.
ROUTER_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
ROUTER_STATE=${ASTRA_ROUTER_STATE:-/var/lib/astra-router}
[[ -r "$ROUTER_STATE/hotspot.secret" ]] || { echo 'Hotspot credential file unavailable' >&2; exit 1; }
PASSPHRASE=$(cat -- "$ROUTER_STATE/hotspot.secret") || exit 1
export -n PASSPHRASE
# Native upstream option avoids unavailable xt_comment; deny rules use our PATH adapter.
export NETFILTER_XT_MATCH_COMMENT=0
# Extract only the validated --ap interface for narrowly scoped firewall adaptation.
args=("$@")
for ((i=0; i<${#args[@]}-1; i++)); do
  if [[ ${args[i]} == --ap ]]; then export ASTRA_ROUTER_LAN=${args[i+1]}; break; fi
done
# Source shares the non-exported shell variable; password never enters exec argv.
# This depends on the pinned revision preserving PASSPHRASE during initialization.
source "$ROUTER_ROOT/vendor/lnxrouter" "$@"
