#!/bin/bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
command -v wg >/dev/null
command -v wg-quick >/dev/null
install -d -m 0700 /etc/wireguard
conf=/etc/wireguard/astra-hub.conf
if [[ ! -e "$conf" ]]; then
    if ip link show astra-hub >/dev/null 2>&1; then
        echo "Astra hub interface already exists" >&2
        exit 1
    fi
    if ip -4 route show | grep -q '^10\.88\.0\.'; then
        echo "VPN subnet already routed" >&2
        exit 1
    fi
    if ss -Hlnu 'sport = :51876' | grep -q .; then
        echo "UDP port 51876 already occupied" >&2
        exit 1
    fi
    private=$(wg genkey)
    tmp=$(mktemp /etc/wireguard/.astra-hub.XXXXXX)
    printf '[Interface]\nAddress = 10.88.0.1/24\nListenPort = 51876\nPrivateKey = %s\n' "$private" > "$tmp"
    unset private
    mv "$tmp" "$conf"
fi
chmod 600 "$conf"
systemctl enable --now wg-quick@astra-hub.service
