#!/bin/bash
# Read-only inventory: does not load modules, configure radio, or start an AP.
set +e
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
printf 'UTC '; date -u +%FT%TZ
uname -r
printf '\nPACKAGES\n'
dpkg-query -W -f='${binary:Package} ${Version} ${db:Status-Abbrev}\n' iw rfkill hostapd dnsmasq-base iptables iproute2 util-linux procps bash coreutils wireless-regdb 2>/dev/null
printf '\nKERNEL_WIFI_CONFIG\n'
grep -E '(^CONFIG_(CFG80211|MAC80211|WLAN|WLAN_VENDOR_INTEL|IWLWIFI|IWLMVM|RFKILL|PCI|PCIEPORTBUS|CFG80211_REQUIRE_SIGNED_REGDB|CFG80211_USE_KERNEL_REGDB_KEYS)=)' "/boot/config-$(uname -r)"
printf '\nDRIVER\n'
modinfo -F filename iwlwifi
modinfo -F vermagic iwlwifi
modinfo -F depends iwlmvm
modinfo -F alias iwlwifi | grep 'd00002725'
modinfo -F firmware iwlwifi | grep 'ty-a0-gf-a0'
printf '\nEXISTING_AX210_FIRMWARE\n'
for f in /lib/firmware/iwlwifi-ty-a0-gf-a0*; do test -f "$f" && sha256sum "$f"; done
printf '\nREGULATORY_FILES\n'
ls -l /lib/firmware/regulatory* 2>/dev/null
printf '\nWIRELESS_PHY\n'
iw phy
printf '\nWIRELESS_INTERFACES\n'
iw dev
printf '\nRFKILL\n'
rfkill list
printf '\nCURRENT_REGULATORY\n'
iw reg get
printf '\nREGDB_PACKAGE_METADATA\n'
apt-cache show wireless-regdb | grep -E '^(Package|Version|Architecture|Installed-Size|Depends|Filename|Size|SHA256):'
printf '\nMANAGEMENT_DEFAULT_ROUTE\n'
ip -j route show default
