#!/bin/sh
# Offline preparation only; never starts a VPN or changes routes.
set -eu
umask 077
usage() { echo 'Usage: prepare-config.sh generate-key /etc/wireguard/NAME.key | render TEMPLATE /etc/wireguard/NAME.key /etc/wireguard/NAME.conf'; exit 2; }
[ "$#" -ge 1 ] || usage
command -v wg >/dev/null
case "$1" in
  generate-key)
    [ "$#" = 2 ] || usage
    case "$2" in /etc/wireguard/*.key) ;; *) usage;; esac
    case "$2" in */../*|*/./*) usage;; esac
    mkdir -p /etc/wireguard
    (set -C; wg genkey > "$2")
    (set -C; wg pubkey < "$2" > "$2.pub")
    chmod 600 "$2" "$2.pub"
    echo 'Key prepared. Share only the .pub file; keep the .key on this device.'
    ;;
  render)
    [ "$#" = 4 ] || usage
    case "$3" in /etc/wireguard/*.key) ;; *) usage;; esac
    case "$4" in /etc/wireguard/*.conf) ;; *) usage;; esac
    case "$3:$4" in */../*|*/./*) usage;; esac
    grep -q '^PrivateKey = __LOCAL_PRIVATE_KEY__$' "$2" || { echo 'Not an Astra template'; exit 1; }
    wg pubkey < "$3" >/dev/null
    (set -C; awk 'NR==FNR { key=$0; next } /^PrivateKey = __LOCAL_PRIVATE_KEY__$/ { print "PrivateKey = " key; next } { print }' "$3" "$2" > "$4")
    chmod 600 "$4"
    echo 'Prepared only. Verify matching public keys before manual activation.'
    ;;
  *) usage;;
esac
