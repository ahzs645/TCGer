from __future__ import annotations

import hashlib
from io import BytesIO
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from card_geometry.artifacts import _copy_verified, verified


class ArtifactTests(unittest.TestCase):
    def test_only_exact_bytes_are_published_atomically(self):
        contents = b"small non-model fixture"
        digest = hashlib.sha256(contents).hexdigest()
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "fixture.bin"
            _copy_verified(BytesIO(contents), target, digest, len(contents))
            self.assertTrue(verified(target, digest, len(contents)))
            for bad in (b"wrong", contents+b"extra"):
                with self.assertRaises(ValueError):
                    _copy_verified(BytesIO(bad), target, digest, len(contents))
                self.assertEqual(target.read_bytes(), contents)
                self.assertEqual(list(Path(directory).glob("*.partial")), [])


if __name__ == "__main__":
    unittest.main()
