#!/usr/bin/env python3
"""Check readable Pi source snapshots against lockfile-verified npm tarballs."""
import base64, hashlib, io, json, pathlib, tarfile, urllib.request
root = pathlib.Path(__file__).resolve().parents[1]
base = root / 'src/agent-worker/upstream/pi-sdk'
manifest = json.loads((base / 'SOURCES.json').read_text())
lock = json.loads((root / 'package-lock.json').read_text())
cache = root / 'vendor/pi-source'
cache.mkdir(parents=True, exist_ok=True)
for package in manifest['packages']:
    name = package['name'].rsplit('/', 1)[1]
    expected = lock['packages']['node_modules/' + package['name']]
    assert all(package[k] == expected[k] for k in ('version', 'resolved', 'integrity'))
    url = package['resolved']
    assert url.startswith('https://registry.npmjs.org/')
    target = cache / (name + '-' + package['version'] + '.tgz')
    if not target.exists():
        with urllib.request.urlopen(url, timeout=30) as response:
            data = response.read(32 * 1024 * 1024 + 1)
        assert len(data) <= 32 * 1024 * 1024
    else:
        data = target.read_bytes()
    algorithm, digest = package['integrity'].split('-', 1)
    assert algorithm == 'sha512'
    assert base64.b64encode(hashlib.sha512(data).digest()).decode() == digest
    target.write_bytes(data)
    published = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        for member in archive.getmembers():
            if not member.isfile() or not member.name.endswith('.js.map'):
                continue
            item = json.load(archive.extractfile(member))
            for source, content in zip(item.get('sources', []), item.get('sourcesContent', [])):
                if content is None:
                    continue
                parts = list(pathlib.PurePosixPath(member.name).parent.parts)
                for segment in pathlib.PurePosixPath(source).parts:
                    if segment == '..': parts.pop()
                    elif segment != '.': parts.append(segment)
                assert parts[:2] == ['package', 'src']
                published[name + '/' + '/'.join(parts[1:])] = content.encode()
    assert set(published) == {entry['path'] for entry in package['files']}
    for entry in package['files']:
        content = (base / entry['path']).read_bytes()
        assert content == published[entry['path']]
        assert hashlib.sha256(content).hexdigest() == entry['sha256']
    print(package['name'], package['version'], len(published), 'sources verified against npm SHA512')
