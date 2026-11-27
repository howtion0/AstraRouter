#!/usr/bin/env bash
# Only verified local Debian packages. No repository fetch, DKMS or kernel changes.
set -euo pipefail
umask 077
if [[ $# != 2 || ! "$1" =~ ^(--check|--apply)$ ]]; then
  echo 'Usage: wireguard-offline-install.sh --check|--apply /absolute/bundle-directory'
  exit 2
fi
mode=$1
bundle=$2
[[ "$bundle" = /* && -d "$bundle" && ! -L "$bundle" ]] || exit 2
cd "$bundle"
python3 - <<'PY'
import hashlib,pathlib,re
root=pathlib.Path.cwd()
manifest=(root/'SHA256SUMS').read_text().splitlines()
assert len(manifest)==2,'Expected exactly two package hashes'
seen=set()
for row in manifest:
 m=re.fullmatch(r'([0-9a-f]{64})  (wireguard-(?:go|tools)_[A-Za-z0-9.+~:-]+_arm64\.deb)',row)
 assert m,'Invalid manifest entry'
 file=root/m[2]
 assert not file.is_symlink() and file.is_file() and file.stat().st_size<20*1024*1024,'Invalid package file'
 assert file.name not in seen,'Duplicate file'
 seen.add(file.name)
 assert hashlib.sha256(file.read_bytes()).hexdigest()==m[1],'SHA256 mismatch'
print('Local transfer hashes match. Publisher authenticity must be verified separately against signed Debian metadata.')
PY
mapfile -t files < <(sed -E 's/^[0-9a-f]{64}  //' SHA256SUMS)
packages=()
for file in "${files[@]}"; do
  [[ "$(dpkg-deb -f "$file" Architecture)" = arm64 ]] || exit 1
  packages+=("$(dpkg-deb -f "$file" Package)")
done
[[ "$(printf '%s\n' "${packages[@]}" | sort | tr '\n' ' ')" = 'wireguard-go wireguard-tools ' ]] || exit 1
args=("$PWD/${files[0]}" "$PWD/${files[1]}")
simulation=$(LC_ALL=C apt-get -s --no-install-recommends install "${args[@]}")
printf '%s\n' "$simulation"
printf '%s\n' "$simulation" | python3 -c '
import re,sys
for line in sys.stdin:
 if line.startswith("Remv "): raise SystemExit("Refusing package removal")
 if line.startswith("Inst ") and line.split()[1].split(":")[0] not in ("wireguard-go","wireguard-tools"): raise SystemExit("Refusing unexpected dependency or kernel package")
'
if [[ "$mode" = --apply ]]; then
  [[ $(id -u) = 0 ]] || { echo 'root required for installation'; exit 1; }
  LC_ALL=C dpkg --install "${args[@]}"
fi
