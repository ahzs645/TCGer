"""Offline launch-contract checks; these tests cannot submit an HF job."""
import base64
import builtins
import contextlib
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import socket
import unittest
from unittest import mock

import launch_hf


class LauncherTests(unittest.TestCase):
    def test_dry_run_needs_no_auth_sdk_or_network_and_reports_exact_sources(self):
        original_import = builtins.__import__

        def offline_import(name, *args, **kwargs):
            if name == "huggingface_hub" or name.startswith("huggingface_hub."):
                raise AssertionError("Dry run imported the authentication/network SDK")
            return original_import(name, *args, **kwargs)

        output = io.StringIO()
        sentinel = "DO_NOT_PRINT_FAKE_HF_TOKEN"
        with mock.patch("builtins.__import__", side_effect=offline_import), \
             mock.patch.object(socket, "socket", side_effect=AssertionError("Dry run attempted network")), \
             mock.patch.dict(os.environ, {"HF_TOKEN": sentinel}), \
             contextlib.redirect_stdout(output):
            status = launch_hf.main(["--dry-run", "--smoke", "--models", "doccornernet"])
        self.assertEqual(status, 0)
        report = json.loads(output.getvalue())
        self.assertEqual(report["status"], "dry-run")
        self.assertEqual(report["flavor"], "cpu-upgrade")
        self.assertEqual(report["timeout"], "30m")
        self.assertEqual(report["models"], ["doccornernet"])
        self.assertEqual(set(report["sourceFiles"]), set(launch_hf.BUNDLE_FILES))
        for name, description in report["sourceFiles"].items():
            source = (launch_hf.HERE / name).read_bytes()
            self.assertEqual(description, {"bytes": len(source), "sha256": hashlib.sha256(source).hexdigest()})
        self.assertNotIn(sentinel, output.getvalue())
        self.assertNotIn("command", report)
        self.assertNotIn("secrets", report)
        self.assertNotIn("base64", output.getvalue())

    def test_inline_bundle_is_lossless_deterministic_and_full_plan_has_two_hour_limit(self):
        encoded, report = launch_hf.build_source_bundle()
        encoded_again, report_again = launch_hf.build_source_bundle()
        self.assertEqual((encoded, report), (encoded_again, report_again))
        raw = gzip.decompress(base64.b64decode(encoded, validate=True))
        self.assertEqual(hashlib.sha256(raw).hexdigest(), report["sourceBundleSha256"])
        bundle = json.loads(raw)
        for name, entry in bundle["files"].items():
            source = base64.b64decode(entry["base64"], validate=True)
            self.assertEqual(source, (launch_hf.HERE / name).read_bytes())
        plan, command = launch_hf.build_plan(False, ["cardcorpus", "doccornernet"])
        self.assertEqual(plan["timeout"], "2h")
        self.assertEqual(command[:2], ["bash", "-lc"])
        self.assertIn("@sha256:", plan["image"])
        self.assertIn("huggingface_hub==1.28.0", plan["requirements"])

    def test_submission_failure_does_not_echo_request_or_token(self):
        output, errors = io.StringIO(), io.StringIO()
        sensitive = "FAKE_TOKEN_AND_COMMAND_SHOULD_NOT_LEAK"
        with mock.patch.object(launch_hf, "submit", side_effect=RuntimeError(sensitive)), \
             contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            status = launch_hf.main(["--models", "doccornernet"])
        self.assertEqual(status, 1)
        self.assertEqual(output.getvalue(), "")
        self.assertNotIn(sensitive, errors.getvalue())
        self.assertIn("RuntimeError", errors.getvalue())


if __name__ == "__main__":
    unittest.main()
