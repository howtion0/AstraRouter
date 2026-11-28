#!/bin/sh
# RK3576 lab recovery: retry only the unused, enabled, unbound PCIe controller.
# Does not change DT/boot files, remove devices, or reboot the board.
set -eu
[ "$(id -u)" = 0 ] || { echo 'root required' >&2; exit 1; }
[ "${1:-}" = --run ] || { echo 'Explicit --run required' >&2; exit 1; }
device=/sys/bus/platform/devices/2a200000.pcie
driver=/sys/bus/platform/drivers/rk-pcie
[ -d "$device" ] && [ -w "$driver/bind" ]
[ ! -e "$device/driver" ] || { echo 'Controller already bound; refusing to detach it' >&2; exit 1; }
[ "$(tr -d '\000' < /sys/firmware/devicetree/base/pcie@2a200000/status)" = okay ]
for existing in /sys/bus/pci/devices/*; do
    [ ! -e "$existing" ] || { echo 'PCI devices already exist; refusing reprobe' >&2; exit 1; }
done
date -Is
timeout 20 sh -c 'printf "2a200000.pcie" > /sys/bus/platform/drivers/rk-pcie/bind'
readlink "$device/driver"
lspci -nnk
/usr/sbin/iw dev
