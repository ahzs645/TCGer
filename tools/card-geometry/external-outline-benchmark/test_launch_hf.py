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

    def test_cardstream_real_refinement_has_fixed_scope_entrypoint_and_bundle(self):
        output = io.StringIO()
        with mock.patch.object(launch_hf, "submit", side_effect=AssertionError("Dry run submitted a job")), \
             contextlib.redirect_stdout(output):
            status = launch_hf.main(["--dry-run", "--cardstream-real-refinement"])
        self.assertEqual(status, 0)
        plan = json.loads(output.getvalue())
        self.assertEqual(plan["kind"], "cardstream-real-refinement")
        self.assertEqual(plan["entrypoint"], "run_cardstream_real_refinement.py")
        self.assertEqual(plan["timeout"], "45m")
        self.assertEqual(plan["models"], ["cardstream"])
        self.assertEqual(set(plan["corpusHashes"]), {"real"})
        self.assertEqual(set(plan["sourceFiles"]), set(launch_hf.BUNDLE_FILES) | {launch_hf.CARDSTREAM_REAL_ENTRYPOINT})
        encoded, _ = launch_hf.build_source_bundle(cardstream_real_refinement=True)
        bundle = json.loads(gzip.decompress(base64.b64decode(encoded)))
        self.assertEqual(bundle["entrypoint"], plan["entrypoint"])
        wrapper = base64.b64decode(bundle["files"][plan["entrypoint"]]["base64"])
        self.assertEqual(wrapper, (launch_hf.HERE / plan["entrypoint"]).read_bytes())
        _, original = launch_hf.build_source_bundle()
        self.assertNotIn(launch_hf.CARDSTREAM_REAL_ENTRYPOINT, original["sourceFiles"])

    def test_fixed_cardstream_profile_rejects_smoke_or_model_overrides(self):
        for conflicting in (["--smoke"], ["--models", "cardstream"], ["--models", "doccornernet"]):
            with self.subTest(conflicting=conflicting), \
                 mock.patch.object(launch_hf, "submit") as submit, \
                 contextlib.redirect_stderr(io.StringIO()), \
                 self.assertRaises(SystemExit) as error:
                launch_hf.main(["--dry-run", "--cardstream-real-refinement", *conflicting])
            self.assertEqual(error.exception.code, 2)
            submit.assert_not_called()


if __name__ == "__main__":
    unittest.main()
