#!/usr/bin/env python3
"""Verify pinned WireGuard source material; --fetch restores missing archives only."""
from pathlib import Path
import argparse, hashlib, json, os, urllib.request
root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--fetch', action='store_true', help='download missing archives on Mac with one 30-second attempt each')
args = parser.parse_args()
manifest = json.loads((root / 'SOURCES.json').read_text())
for entry in manifest['sourceArchives']:
    path = root / 'archives' / entry['file']
    if not path.exists() and args.fetch:
        with urllib.request.urlopen(entry['url'], timeout=30) as response:
            data = response.read(entry['bytes'] + 1)
        if len(data) != entry['bytes'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
            raise SystemExit('Archive integrity failure: ' + entry['file'])
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(path.name + '.partial')
        temporary.write_bytes(data)
        temporary.replace(path)
    data = path.read_bytes()
    if len(data) != entry['bytes'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
        raise SystemExit('Archive integrity failure: ' + entry['file'])
for entry in manifest['snapshotFiles']:
    path = root / entry['path']
    if entry['type'] == 'symlink':
        if not path.is_symlink() or os.readlink(path) != entry['target']:
            raise SystemExit('Snapshot symlink changed: ' + entry['path'])
    elif path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest() != entry['sha256']:
        raise SystemExit('Snapshot file changed: ' + entry['path'])
for entry in json.loads((root / 'licenses/SOURCES.json').read_text()):
    data = (root / 'licenses' / entry['file']).read_bytes()
    if len(data) != entry['bytes'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
        raise SystemExit('License integrity failure: ' + entry['file'])
binary = json.loads((root / 'artifacts/debian-arm64/PACKAGES.json').read_text())
for entry in binary['packages']:
    data = (root / entry['path']).read_bytes()
    if len(data) != entry['bytes'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
        raise SystemExit('Debian artifact integrity failure: ' + entry['path'])
print('Verified %d source archives and %d pristine source entries. No build or installation performed.' % (len(manifest['sourceArchives']), len(manifest['snapshotFiles'])))
