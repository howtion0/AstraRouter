#!/usr/bin/env python3
"""Offline integrity checks. No downloads, builds, extraction, or manifest edits."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys


def safe_path(base, value):
    if not isinstance(value, str) or not value or '\\' in value:
        raise ValueError('invalid relative path')
    rel = PurePosixPath(value)
    if rel.is_absolute() or '..' in rel.parts:
        raise ValueError('path escapes manifest directory')
    path = base.joinpath(*rel.parts)
    # Do not traverse a directory symlink outside the manifest's scope.
    if not path.parent.resolve().is_relative_to(base.resolve()):
        raise ValueError('parent symlink escapes manifest directory')
    return path


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def check_entry(base, entry):
    path = safe_path(base, entry.get('path', entry.get('file')))
    if entry.get('type') == 'symlink':
        if not path.is_symlink() or os.readlink(path) != entry.get('target'):
            raise ValueError('symlink target mismatch: ' + str(path))
        return
    if entry.get('type', 'file') != 'file':
        raise ValueError('unsupported entry type')
    if path.is_symlink() or not path.is_file():
        raise ValueError('missing regular file: ' + str(path))
    expected = entry.get('sha256', '')
    if not isinstance(expected, str) or not re.fullmatch(r'[a-fA-F0-9]{64}', expected):
        raise ValueError('invalid SHA256: ' + str(path))
    if 'bytes' in entry and (type(entry['bytes']) is not int or path.stat().st_size != entry['bytes']):
        raise ValueError('size mismatch: ' + str(path))
    if digest(path) != expected.lower():
        raise ValueError('SHA256 mismatch: ' + str(path))


def json_entries(data):
    # Explicit supported schemas; unknown provenance text is never called verified.
    if isinstance(data, list) and all(isinstance(e, dict) and 'file' in e and 'sha256' in e for e in data):
        return data
    if not isinstance(data, dict):
        return None
    result = []
    supported = False
    if 'snapshotFiles' in data:
        if not isinstance(data['snapshotFiles'], list):
            raise ValueError('snapshotFiles must be a list')
        result.extend(data['snapshotFiles']); supported = True
    if 'packages' in data and isinstance(data['packages'], list):
        for package in data['packages']:
            if not isinstance(package, dict) or not isinstance(package.get('files'), list):
                raise ValueError('package requires a files list')
            result.extend(package['files']); supported = True
    # Native source archives are stored under archives/, separate from extracted snapshots.
    if 'sourceArchives' in data:
        for archive in data['sourceArchives']:
            result.append({**archive, 'path': 'archives/' + archive['file']})
        supported = True
    return result if supported else None


def verify_manifest(path):
    if path.name == 'SOURCES.json':
        entries = json_entries(json.loads(path.read_text()))
        if entries is None:
            return None
    else:
        entries = []
        for line in path.read_text().splitlines():
            if not line.strip() or line.startswith('#'):
                continue
            match = re.fullmatch(r'([a-fA-F0-9]{64}) [ *](.+)', line)
            if not match:
                raise ValueError('invalid checksum line in ' + str(path))
            entries.append({'sha256': match[1], 'path': match[2]})
    if not entries:
        raise ValueError('empty integrity manifest: ' + str(path))
    errors = []
    for entry in entries:
        try:
            if not isinstance(entry, dict):
                raise ValueError('entry must be an object')
            check_entry(path.parent, entry)
        except (OSError, ValueError, TypeError) as error:
            errors.append(str(error))
    if errors:
        raise ValueError('\n'.join(errors))
    return len(entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    args = parser.parse_args()
    root = args.root.resolve()
    manifests = sorted(p for p in (root / 'src').rglob('*')
                       if p.is_file() and p.name in {'SOURCES.json', 'SHA256SUMS', 'SHA256SUMS.txt'}
                       and not any(part in {'node_modules', 'dist', '.git'} for part in p.relative_to(root).parts))
    failures = 0; files = 0; verified = 0
    if not manifests:
        print('FAIL no source/checksum manifests found', file=sys.stderr); return 1
    for path in manifests:
        try:
            count = verify_manifest(path)
            if count is None:
                print('UNVERIFIED unsupported metadata schema:', path.relative_to(root))
                failures += 1
            else:
                files += count; verified += 1
                print('PASS', path.relative_to(root), 'entries=' + str(count))
        except (OSError, ValueError, TypeError, KeyError) as error:
            print('FAIL', path.relative_to(root), str(error), file=sys.stderr); failures += 1
    print(f'Verified {files} entries across {verified} manifests; failed/unverified={failures}.')
    print('Hashes verify local consistency only, not publisher signatures, licences, ABI, or runtime correctness.')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
