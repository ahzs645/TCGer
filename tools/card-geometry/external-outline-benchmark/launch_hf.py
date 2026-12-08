#!/usr/bin/env python3
"""Submit this frozen inference benchmark to Hugging Face Jobs.

Only Python's standard library is needed for --dry-run. Actual submission needs
the huggingface_hub version pinned in requirements-cloud.txt and an existing
HF login (or HF_TOKEN); get_token() reads it. Credentials are passed exclusively
through Jobs secrets, never in the command or source bundle.

The launcher selects the immutable PyTorch image and installs the exact cloud
requirements inside that worker. run_benchmark.py is a worker entry point: its
default /work/tcger-external directory and model dependencies belong to that
prepared container. Running this launcher requires no local Docker setup or
local model/data downloads.

Examples:
    python launch_hf.py --dry-run
    python launch_hf.py --smoke
    python launch_hf.py --models cardcorpus doccornernet
    python launch_hf.py --cardstream-real-refinement --dry-run
    python launch_hf.py --cardstream-real-refinement
    python launch_hf.py

All launches use cpu-upgrade; full timeout is 2h and smoke timeout is 30m.
The fixed Cardstream real-refinement follow-up uses its own wrapper and a 45m
timeout; it cannot be combined with --smoke or --models. These are inference-only
entry points; there is no training/command override.
"""
from __future__ import annotations

import argparse
import ast
import base64
import gzip
import hashlib
import importlib.metadata
import json
import logging
from pathlib import Path
import re
import shlex
import sys
from typing import Any


HERE = Path(__file__).resolve().parent
BUNDLE_FILES = ("run_benchmark.py", "adapters_primary.py", "adapters_extra.py", "contract.json")
CARDSTREAM_REAL_ENTRYPOINT = "run_cardstream_real_refinement.py"
FLAVOR = "cpu-upgrade"
WORK_DIRECTORY = "/work/tcger-external"
SOURCE_DIRECTORY = "/work/tcger-external-source"

# This Python snippet is a single shell-quoted argument. It verifies the source
# bundle before writing the profile's allowed filenames and replacing itself
# with its fixed entry point. It reads neither credentials nor model/data files.
WORKER_BOOTSTRAP = '''import base64, gzip, hashlib, json, os, pathlib, sys
raw = gzip.decompress(base64.b64decode(sys.argv[1], validate=True))
if hashlib.sha256(raw).hexdigest() != sys.argv[2]:
    raise RuntimeError("Source bundle SHA-256 mismatch")
bundle = json.loads(raw)
allowed = {"run_benchmark.py", "adapters_primary.py", "adapters_extra.py", "contract.json"}
entrypoint = bundle.get("entrypoint", "run_benchmark.py")
if entrypoint == "run_cardstream_real_refinement.py":
    allowed.add(entrypoint)
    if len(sys.argv) != 3:
        raise RuntimeError("The fixed Cardstream real-refinement profile takes no runner arguments")
elif entrypoint != "run_benchmark.py":
    raise RuntimeError("Unexpected benchmark entry point")
if bundle.get("schema") != "tcger-external-source-bundle-v1" or set(bundle["files"]) != allowed:
    raise RuntimeError("Unexpected source bundle files/schema")
decoded = {}
for name, entry in bundle["files"].items():
    data = base64.b64decode(entry["base64"], validate=True)
    if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
        raise RuntimeError("Bundled source integrity failure: " + name)
    decoded[name] = data
root = pathlib.Path("/work/tcger-external-source")
root.mkdir(parents=True, exist_ok=False)
for name, data in decoded.items():
    (root / name).write_bytes(data)
arguments = [sys.executable, "-u", str(root / entrypoint)]
if entrypoint == "run_benchmark.py":
    arguments += ["--work", "/work/tcger-external", *sys.argv[3:]]
os.execv(sys.executable, arguments)
'''


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_requirements(root: Path = HERE) -> tuple[str, list[str], bytes]:
    data = (root / "requirements-cloud.txt").read_bytes()
    text = data.decode("utf-8")
    image_match = re.search(r"^# Base image:\s*(\S+)\s*$", text, re.MULTILINE)
    if not image_match or not re.fullmatch(r"[A-Za-z0-9_./:-]+@sha256:[0-9a-f]{64}", image_match[1]):
        raise ValueError("requirements-cloud.txt must specify one immutable Base image digest")
    pins = [line.strip() for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]
    if not pins or any(not re.fullmatch(r"[A-Za-z0-9_.-]+==[A-Za-z0-9_.+!-]+", pin) for pin in pins):
        raise ValueError("Cloud requirements must contain only exact package==version pins")
    if len({pin.split("==", 1)[0].lower().replace("_", "-") for pin in pins}) != len(pins):
        raise ValueError("Cloud requirements contain duplicate package pins")
    return image_match[1], pins, data


def read_model_names(root: Path = HERE) -> tuple[str, ...]:
    """Read the runner's static model list without importing its dependencies."""
    tree = ast.parse((root / "run_benchmark.py").read_text(encoding="utf-8"))
    for statement in tree.body:
        if isinstance(statement, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "MODELS"
                                                   for target in statement.targets):
            names = ast.literal_eval(statement.value)
            if isinstance(names, (tuple, list)) and names and all(isinstance(name, str) and re.fullmatch(r"[a-z][a-z0-9_]*", name) for name in names):
                return tuple(names)
    raise ValueError("Cannot read a static MODELS list from the benchmark runner")


def build_source_bundle(root: Path = HERE, *, cardstream_real_refinement: bool = False) -> tuple[str, dict[str, Any]]:
    files = {}
    filenames = BUNDLE_FILES + ((CARDSTREAM_REAL_ENTRYPOINT,) if cardstream_real_refinement else ())
    for name in filenames:
        data = (root / name).read_bytes()
        files[name] = {"bytes": len(data), "sha256": _sha256(data), "base64": base64.b64encode(data).decode("ascii")}
    payload = {"schema": "tcger-external-source-bundle-v1", "files": files}
    if cardstream_real_refinement:
        payload["entrypoint"] = CARDSTREAM_REAL_ENTRYPOINT
    raw = json.dumps(payload,
                     separators=(",", ":"), sort_keys=True).encode("utf-8")
    packed = gzip.compress(raw, compresslevel=9, mtime=0)
    encoded = base64.b64encode(packed).decode("ascii")
    report = {"sourceBundleSha256": _sha256(raw), "sourceBundleBytes": len(raw),
              "sourceBundleGzipBytes": len(packed),
              "sourceFiles": {name: {"bytes": entry["bytes"], "sha256": entry["sha256"]}
                              for name, entry in files.items()}}
    return encoded, report


def build_plan(smoke: bool, models: list[str], root: Path = HERE, *,
               cardstream_real_refinement: bool = False) -> tuple[dict[str, Any], list[str]]:
    if cardstream_real_refinement and (smoke or models != ["cardstream"]):
        raise ValueError("The Cardstream real-refinement profile fixes models to cardstream and cannot use smoke")
    image, pins, requirements = read_requirements(root)
    encoded, bundle_report = build_source_bundle(root, cardstream_real_refinement=cardstream_real_refinement)
    available = read_model_names(root)
    if not models or len(set(models)) != len(models) or any(name not in available for name in models):
        raise ValueError("Select distinct model names from the runner's MODELS list")
    contract = json.loads((root / "contract.json").read_text(encoding="utf-8"))
    runner_args = [] if cardstream_real_refinement else (["--smoke"] if smoke else []) + ["--models", *models]
    install = ["python", "-m", "pip", "install", "--disable-pip-version-check", "--no-cache-dir", "--progress-bar", "off", *pins]
    run = ["python", "-u", "-c", WORKER_BOOTSTRAP, encoded, bundle_report["sourceBundleSha256"], *runner_args]
    # shlex.join handles each argument as shell text; JSON encoding is never
    # used as shell quoting. No token or environment expansion occurs here.
    shell = "set -eu\n" + shlex.join(install) + "\nexec " + shlex.join(run)
    plan = {
        "schema": "tcger-external-launch-plan-v1",
        "kind": "cardstream-real-refinement" if cardstream_real_refinement else ("smoke" if smoke else "full-inference"),
        "entrypoint": CARDSTREAM_REAL_ENTRYPOINT if cardstream_real_refinement else "run_benchmark.py",
        "image": image, "flavor": FLAVOR, "timeout": "45m" if cardstream_real_refinement else ("30m" if smoke else "2h"),
        "models": list(models), "requirements": pins, "requirementsSha256": _sha256(requirements),
        "repository": contract["repository"], "repositoryRevision": contract["repositoryRevision"],
        "corpusHashes": {name: release["corpusHash"] for name, release in contract["releases"].items()
                         if not cardstream_real_refinement or name == "real"},
        "workDirectory": WORK_DIRECTORY, "sourceDirectory": SOURCE_DIRECTORY,
        "results": "Private HF job logs: hash-checked compressed artifacts",
        **bundle_report,
    }
    return plan, ["bash", "-lc", shell]


def submit(plan: dict[str, Any], command: list[str]) -> dict[str, str]:
    """Only this function imports the Hub client, reads auth or accesses network."""
    from huggingface_hub import HfApi, get_token

    required = next(pin.split("==", 1)[1] for pin in plan["requirements"] if pin.split("==", 1)[0] == "huggingface_hub")
    if importlib.metadata.version("huggingface_hub") != required:
        raise RuntimeError("Install the exact huggingface_hub client version listed in requirements-cloud.txt")
    token = get_token()
    if not token:
        raise RuntimeError("Log in with hf auth login or supply HF_TOKEN before submitting")
    # Debug SDK request logging is unnecessary for this launcher; errors below
    # are summarized without echoing request payloads, commands or credentials.
    logging.getLogger("huggingface_hub").setLevel(logging.ERROR)
    api = HfApi(token=token)
    job = api.run_job(
        image=plan["image"], command=command, flavor=plan["flavor"], timeout=plan["timeout"],
        name="tcger-external-outline-" + {"smoke": "smoke", "full-inference": "full",
                                         "cardstream-real-refinement": "cardstream-real-refinement"}[plan["kind"]],
        env={"OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2", "PYTHONUNBUFFERED": "1"},
        secrets={"HF_TOKEN": token},
        labels={"experiment": "tcger-external-outline", "kind": plan["kind"],
                "source_bundle_sha256": plan["sourceBundleSha256"],
                "contract_sha256": plan["sourceFiles"]["contract.json"]["sha256"]},
    )
    # Printing JobInfo itself would expose its entire command. Select only IDs.
    return {"jobId": str(job.id), "jobUrl": str(job.url)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    profile = parser.add_mutually_exclusive_group()
    profile.add_argument("--smoke", action="store_true", help="Load/infer a scene-slice sample; 30-minute job timeout")
    profile.add_argument("--cardstream-real-refinement", action="store_true",
                         help="Fixed Cardstream full-photo + baseline-ROI follow-up on 600 real photos; 45-minute timeout; no --models")
    parser.add_argument("--dry-run", action="store_true", help="Print hashes/config only; no auth, SDK import, network or job")
    parser.add_argument("--models", nargs="+", choices=read_model_names(), help="Subset of the five released models; defaults to all")
    args = parser.parse_args(argv)
    if args.cardstream_real_refinement and args.models is not None:
        parser.error("--cardstream-real-refinement cannot be combined with --models")
    models = ["cardstream"] if args.cardstream_real_refinement else (args.models if args.models is not None else list(read_model_names()))
    try:
        plan, command = build_plan(args.smoke, models, cardstream_real_refinement=args.cardstream_real_refinement)
    except (ValueError, OSError) as error:
        print(f"Cannot prepare launch: {error}", file=sys.stderr)
        return 2
    if args.dry_run:
        print(json.dumps({"status": "dry-run", **plan}, indent=2, sort_keys=True))
        return 0
    try:
        identity = submit(plan, command)
    except ModuleNotFoundError:
        print("Install the pinned huggingface_hub client from requirements-cloud.txt before submission. "
              "The dry run needs only Python's standard library.", file=sys.stderr)
        return 2
    except Exception as error:
        # Exception strings can contain HTTP request details; never echo them.
        status = getattr(getattr(error, "response", None), "status_code", None)
        suffix = f" (HTTP {status})" if isinstance(status, int) else ""
        print(f"HF submission failed: {type(error).__name__}{suffix}. Check the pinned client version, "
              "HF login and permission to run Jobs/read the private benchmark repositories.", file=sys.stderr)
        return 1
    print(json.dumps({"status": "submitted", **identity, **plan}, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
