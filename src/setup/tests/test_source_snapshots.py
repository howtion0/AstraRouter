import importlib.util
from pathlib import Path
import tempfile
import unittest
import hashlib
import json

module_path = Path(__file__).resolve().parents[3] / 'scripts/verify-source-snapshots.py'
spec = importlib.util.spec_from_file_location('snapshots', module_path)
snapshots = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshots)


class SnapshotTests(unittest.TestCase):
    def test_hash_and_missing_file_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory); (base/'source.c').write_bytes(b'original')
            entry = {'path': 'source.c', 'sha256': hashlib.sha256(b'original').hexdigest(), 'bytes': 8}
            snapshots.check_entry(base, entry)
            (base/'source.c').write_bytes(b'modified')
            with self.assertRaises(ValueError): snapshots.check_entry(base, entry)
            (base/'source.c').unlink()
            with self.assertRaises(ValueError): snapshots.check_entry(base, entry)

    def test_paths_and_symlinks(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            for path in ['../outside', '/absolute', 'foo/../../outside']:
                with self.assertRaises(ValueError): snapshots.safe_path(base, path)
            (base/'link').symlink_to('../target')
            snapshots.check_entry(base, {'path': 'link', 'type': 'symlink', 'target': '../target'})
            with self.assertRaises(ValueError): snapshots.check_entry(base, {'path': 'link', 'type': 'symlink', 'target': 'other'})
            (base/'escape').symlink_to('/')
            with self.assertRaises(ValueError): snapshots.safe_path(base, 'escape/etc/passwd')

    def test_manifest_formats_and_unsupported(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory); (base/'data').write_bytes(b'data')
            sha = hashlib.sha256(b'data').hexdigest()
            checksum = base/'SHA256SUMS'; checksum.write_text(sha+'  data\n')
            self.assertEqual(snapshots.verify_manifest(checksum), 1)
            manifest = base/'SOURCES.json'; manifest.write_text(json.dumps({'packages': [{'files': [{'path': 'data', 'sha256': sha}]}]}))
            self.assertEqual(snapshots.verify_manifest(manifest), 1)
            manifest.write_text('{"provenance":"only"}')
            self.assertIsNone(snapshots.verify_manifest(manifest))


if __name__ == '__main__': unittest.main()
