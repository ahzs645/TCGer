"""No-network integrity tests for the benchmark's saved-log transport."""
import base64
import gzip
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from recover_artifacts import RecoveryError, parse_artifacts, recover


def events(name="summary.json", content=b'{"ok":true}\n', chunk_size=12):
    compressed = gzip.compress(content, mtime=0)
    encoded = base64.b64encode(compressed).decode("ascii")
    chunks = [encoded[i:i+chunk_size] for i in range(0, len(encoded), chunk_size)]
    return [
        ("ARTIFACT_BEGIN", {"name": name, "bytes": len(content), "gzipBytes": len(compressed),
                            "sha256": hashlib.sha256(content).hexdigest(), "chunks": len(chunks)}),
        *[("ARTIFACT_CHUNK", {"name": name, "index": i, "data": chunk}) for i, chunk in enumerate(chunks)],
        ("ARTIFACT_END", {"name": name}),
    ]


def render(rows, prefix=""):
    return "\n".join(prefix + event + " " + json.dumps(payload) for event, payload in rows)


class RecoveryTests(unittest.TestCase):
    def test_valid_plain_log_and_idempotent_output(self):
        content = '{"message":"cards ✓"}\n'.encode()
        text = "INFO downloading weights\n" + render(events(content=content), "2026-12-08T00:00:00Z ")
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "recovered"
            first = recover(text, output)
            second = recover(text, output)
            self.assertEqual((output / "summary.json").read_bytes(), content)
            self.assertFalse(first[0]["reused"])
            self.assertTrue(second[0]["reused"])

    def test_connector_json_with_string_and_object_lines(self):
        lines = render(events()).splitlines()
        wrapped = {"structuredContent": {"outcome": {"lines": [
            line if i % 2 else {"message": line, "timestamp": "irrelevant"}
            for i, line in enumerate(lines)
        ]}}}
        self.assertEqual(parse_artifacts(json.dumps(wrapped))["summary.json"], b'{"ok":true}\n')

    def test_connector_multiline_string_and_ansi(self):
        text = render(events(), "\x1b[32m[timestamp]\x1b[0m ")
        wrapped = {"structuredContent": {"outcome": {"lines": text}}}
        self.assertIn("summary.json", parse_artifacts(json.dumps(wrapped)))

    def test_identical_repeated_chunks_and_complete_events(self):
        rows = events()
        rows.insert(2, rows[1])
        self.assertEqual(parse_artifacts(render(rows + rows))["summary.json"], b'{"ok":true}\n')

    def test_empty_artifact_is_valid(self):
        self.assertEqual(parse_artifacts(render(events(content=b"")))["summary.json"], b"")

    def test_corrupt_sha_rejected_before_any_output(self):
        rows = events()
        rows[0][1]["sha256"] = "0" * 64
        combined = render(events("valid.json") + rows)
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "recovered"
            with self.assertRaisesRegex(RecoveryError, "SHA-256 mismatch"):
                recover(combined, output)
            self.assertFalse(output.exists())

    def test_partial_missing_end(self):
        with self.assertRaisesRegex(RecoveryError, "missing ARTIFACT_END"):
            parse_artifacts(render(events()[:-1]))

    def test_partial_missing_chunk(self):
        rows = events()
        del rows[1]
        with self.assertRaisesRegex(RecoveryError, "before all chunks"):
            parse_artifacts(render(rows))

    def test_conflicting_duplicate_chunk(self):
        rows = events()
        payload = dict(rows[1][1], data="AAAA")
        rows.insert(2, ("ARTIFACT_CHUNK", payload))
        with self.assertRaisesRegex(RecoveryError, "conflicting duplicate chunk"):
            parse_artifacts(render(rows))

    def test_conflicting_duplicate_header(self):
        rows = events()
        payload = dict(rows[0][1], bytes=999)
        rows.append(("ARTIFACT_BEGIN", payload))
        with self.assertRaisesRegex(RecoveryError, "conflicting duplicate ARTIFACT_BEGIN"):
            parse_artifacts(render(rows))

    def test_unsafe_names(self):
        for name in ("../escape.json", "/tmp/escape", "sub/file", "sub\\file", "..", "C:\\escape", "x\x00y"):
            with self.subTest(name=name), self.assertRaisesRegex(RecoveryError, "Unsafe artifact name"):
                parse_artifacts(render(events(name=name)))

    def test_corrupt_base64(self):
        rows = events()
        rows[1][1]["data"] = "!!!!"
        with self.assertRaisesRegex(RecoveryError, "invalid base64"):
            parse_artifacts(render(rows))

    def test_compressed_size(self):
        rows = events()
        rows[0][1]["gzipBytes"] += 1
        with self.assertRaisesRegex(RecoveryError, "compressed-byte count"):
            parse_artifacts(render(rows))

    def test_truncated_gzip(self):
        rows = events(chunk_size=10000)
        compressed = base64.b64decode(rows[1][1]["data"])[:-5]
        rows[1][1]["data"] = base64.b64encode(compressed).decode("ascii")
        rows[0][1]["gzipBytes"] = len(compressed)
        with self.assertRaisesRegex(RecoveryError, "invalid or truncated gzip"):
            parse_artifacts(render(rows))

    def test_invalid_deflate_stream(self):
        rows = events(chunk_size=10000)
        compressed = bytearray(base64.b64decode(rows[1][1]["data"]))
        compressed[10] = 7  # Reserved DEFLATE block type after the gzip header.
        rows[1][1]["data"] = base64.b64encode(compressed).decode("ascii")
        with self.assertRaisesRegex(RecoveryError, "invalid or truncated gzip"):
            parse_artifacts(render(rows))

    def test_optional_compressed_size(self):
        rows = events()
        del rows[0][1]["gzipBytes"]
        self.assertIn("summary.json", parse_artifacts(render(rows)))

    def test_uncompressed_size(self):
        rows = events()
        rows[0][1]["bytes"] -= 1
        with self.assertRaisesRegex(RecoveryError, "uncompressed-byte count"):
            parse_artifacts(render(rows))

    def test_existing_different_file_is_preserved(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp)
            target = output / "summary.json"
            target.write_bytes(b"keep this")
            with self.assertRaisesRegex(RecoveryError, "overwrite differing output"):
                recover(render(events()), output)
            self.assertEqual(target.read_bytes(), b"keep this")

    def test_output_symlink_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "out"
            output.mkdir()
            target = Path(temp) / "outside"
            target.write_bytes(b'{"ok":true}\n')
            (output / "summary.json").symlink_to(target)
            with self.assertRaisesRegex(RecoveryError, "output symlink"):
                recover(render(events()), output)

    def test_no_events_and_orphan_chunk(self):
        with self.assertRaisesRegex(RecoveryError, "No ARTIFACT_BEGIN"):
            parse_artifacts("INFO only\n")
        with self.assertRaisesRegex(RecoveryError, "without ARTIFACT_BEGIN"):
            parse_artifacts(render(events()[1:]))

    def test_announced_size_limit(self):
        with self.assertRaisesRegex(RecoveryError, "exceed limit"):
            parse_artifacts(render(events()), max_artifact_bytes=1)


if __name__ == "__main__":
    unittest.main()
