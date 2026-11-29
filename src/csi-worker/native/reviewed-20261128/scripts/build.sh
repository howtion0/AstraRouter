#!/bin/bash
# Run inside the existing constrained Kali container, not an unlimited host build.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
: "${KERNEL_HEADERS:?absolute matching 6.1.99-rk3576 prepared headers directory}"
: "${CROSS_COMPILE:?absolute aarch64-none-linux-gnu- toolchain prefix}"
export MAKEFLAGS=-j1
make -C "$KERNEL_HEADERS" M="$root/source/drivers/net/wireless/intel/iwlwifi" ARCH=arm64 CROSS_COMPILE="$CROSS_COMPILE" -j1 modules
cp "$root/source/drivers/net/wireless/intel/iwlwifi/iwlwifi.ko" "$root/artifacts/"
cp "$root/source/drivers/net/wireless/intel/iwlwifi/mvm/iwlmvm.ko" "$root/artifacts/"
(cd "$root/artifacts" && sha256sum iwlwifi.ko iwlmvm.ko > SHA256SUMS)
