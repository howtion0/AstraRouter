#!/usr/bin/env python3
"""Mac-only, bounded download of pinned Debian ARM64 packages; no installation."""
import hashlib, json, pathlib, subprocess, sys
if sys.platform != 'darwin':
    raise SystemExit('Download on Mac, then transfer the verified bundle to the board.')
root = pathlib.Path(__file__).resolve().parents[1]
bundle = root / 'vendor/wireguard'
bundle.mkdir(parents=True, exist_ok=True)
packages = json.loads((root/'src/tailscaled/PACKAGES.json').read_text())['packages']
lines = []
for package in packages:
    name = package['url'].rsplit('/', 1)[-1]
    target = bundle/name
    if not target.exists():
        part = target.with_suffix('.deb.part')
        subprocess.run(['curl', '--fail', '--location', '--proto', '=https', '--connect-timeout', '10', '--max-time', '90', '--retry', '1', '--continue-at', '-', '--output', str(part), package['url']], check=True)
        if part.stat().st_size != package['bytes'] or hashlib.sha256(part.read_bytes()).hexdigest() != package['sha256']:
            raise SystemExit('Package verification failed; retained .part for inspection')
        part.rename(target)
    if target.stat().st_size != package['bytes'] or hashlib.sha256(target.read_bytes()).hexdigest() != package['sha256']:
        raise SystemExit('Existing file does not match the pinned Debian package')
    lines.append(package['sha256']+'  '+name)
(bundle/'SHA256SUMS').write_text('\n'.join(lines)+'\n')
print('Verified ARM64 bundle:', bundle)
