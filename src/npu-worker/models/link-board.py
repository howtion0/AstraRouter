#!/usr/bin/env python3
"""Validate known local files, then link them here without duplication or downloading."""
import hashlib,json,pathlib
base=pathlib.Path(__file__).resolve().parent
for model in json.loads((base/'manifest.json').read_text())['models']:
    source=pathlib.Path(model['boardSource']); target=base/model['file']
    if source.stat().st_size != model['bytes']: raise RuntimeError('size mismatch: '+source.name)
    digest=hashlib.sha256()
    with source.open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):digest.update(block)
    if digest.hexdigest()!=model['sha256']:raise RuntimeError('hash mismatch: '+source.name)
    if target.is_symlink() and target.resolve()==source.resolve(): continue
    if target.exists() or target.is_symlink():raise RuntimeError('refusing overwrite: '+str(target))
    target.symlink_to(source)
    print('linked',model['file'])
