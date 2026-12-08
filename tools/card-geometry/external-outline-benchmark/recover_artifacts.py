#!/usr/bin/env python3
"""Recover hash-checked benchmark artifacts from saved Hugging Face job logs.

Usage:
    hf jobs logs JOB_ID > job.log
    python recover_artifacts.py job.log --output-dir recovered

Input may also be connector JSON with structuredContent.outcome.lines, or '-'
for standard input. Timestamp prefixes and ANSI console formatting are ignored.
Repeated identical events/chunks (for overlapping log pages) are accepted;
conflicting duplicates and incomplete artifacts are rejected. Every artifact is
validated before any file is written. Existing identical files are reused, while
different files and symlinks are never overwritten. No network or credentials.
"""

from __future__ import annotations

import argparse
import base64
import binascii
from dataclasses import dataclass, field
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import sys
from typing import Any
import zlib


MAX_ARTIFACT_BYTES = 128 * 1024 * 1024
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
EVENT = re.compile(r"(?:^|\s)(ARTIFACT_BEGIN|ARTIFACT_CHUNK|ARTIFACT_END)\s+(.*)$")
SAFE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,199}\Z")
SHA256 = re.compile(r"[a-f0-9]{64}\Z")


class RecoveryError(ValueError):
    """Invalid, incomplete or ambiguous artifact transport."""


@dataclass
class Artifact:
    header: dict[str, Any]
    chunks: dict[int, str] = field(default_factory=dict)
    ended: bool = False


def _name(value: Any) -> str:
    if not isinstance(value, str) or not SAFE_NAME.fullmatch(value):
        raise RecoveryError(f"Unsafe artifact name {value!r}; expected an ASCII basename")
    return value


def _integer(value: Any, label: str, minimum: int = 0) -> int:
    if type(value) is not int or value < minimum:
        raise RecoveryError(f"{label} must be an integer >= {minimum}")
    return value


def _json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise RecoveryError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def _lines(text: str) -> list[str]:
    """Unwrap the connector's saved JSON without interpreting arbitrary fields."""
    stripped = text.lstrip("\ufeff \t\r\n")
    if not stripped.startswith("{"):
        return text.splitlines()
    try:
        wrapper = json.loads(stripped, object_pairs_hook=_json_object)
    except json.JSONDecodeError:
        # Ordinary log lines may begin with a JSON-formatted timestamp/banner.
        return text.splitlines()
    try:
        lines = wrapper["structuredContent"]["outcome"]["lines"]
    except (KeyError, TypeError) as exc:
        raise RecoveryError("JSON input must contain structuredContent.outcome.lines") from exc
    if isinstance(lines, str):
        return lines.splitlines()
    if not isinstance(lines, list):
        raise RecoveryError("structuredContent.outcome.lines must be a string or list")
    result = []
    for index, item in enumerate(lines):
        if isinstance(item, str):
            result.extend(item.splitlines())
            continue
        if isinstance(item, dict):
            # Some log exporters retain per-line timestamps as separate fields.
            message = next((item[key] for key in ("line", "message", "text", "log", "content")
                            if isinstance(item.get(key), str)), None)
            if message is not None:
                result.extend(message.splitlines())
                continue
        raise RecoveryError(f"Unsupported connector log entry at index {index}")
    return result


def _header(payload: dict[str, Any], max_artifact_bytes: int) -> dict[str, Any]:
    name = _name(payload.get("name"))
    size = _integer(payload.get("bytes"), f"{name}: bytes")
    if size > max_artifact_bytes:
        raise RecoveryError(f"{name}: announced bytes exceed limit {max_artifact_bytes}")
    chunks = _integer(payload.get("chunks"), f"{name}: chunks", 1)
    digest = payload.get("sha256")
    if not isinstance(digest, str) or not SHA256.fullmatch(digest):
        raise RecoveryError(f"{name}: expected a lowercase SHA-256 digest")
    header = {"name": name, "bytes": size, "chunks": chunks, "sha256": digest}
    if "gzipBytes" in payload:
        header["gzipBytes"] = _integer(payload["gzipBytes"], f"{name}: gzipBytes", 1)
    return header


def _decode(artifact: Artifact) -> bytes:
    header = artifact.header
    name = header["name"]
    if not artifact.ended:
        raise RecoveryError(f"{name}: incomplete artifact (missing ARTIFACT_END)")
    if len(artifact.chunks) != header["chunks"]:
        raise RecoveryError(f"{name}: incomplete artifact (missing chunks)")
    encoded = "".join(artifact.chunks[i] for i in range(header["chunks"]))
    try:
        compressed = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise RecoveryError(f"{name}: invalid base64 payload") from exc
    if "gzipBytes" in header and len(compressed) != header["gzipBytes"]:
        raise RecoveryError(f"{name}: compressed-byte count mismatch")
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(compressed), mode="rb") as stream:
            # Bound decompression even if a corrupted header accompanies a bomb.
            content = stream.read(header["bytes"] + 1)
    except (OSError, EOFError, ValueError, zlib.error) as exc:
        raise RecoveryError(f"{name}: invalid or truncated gzip payload") from exc
    if len(content) != header["bytes"]:
        raise RecoveryError(f"{name}: uncompressed-byte count mismatch")
    if hashlib.sha256(content).hexdigest() != header["sha256"]:
        raise RecoveryError(f"{name}: SHA-256 mismatch")
    return content


def parse_artifacts(text: str, *, max_artifact_bytes: int = MAX_ARTIFACT_BYTES) -> dict[str, bytes]:
    """Validate the entire stream, returning only complete, verified bytes."""
    _integer(max_artifact_bytes, "max_artifact_bytes", 1)
    artifacts: dict[str, Artifact] = {}
    for line_number, line in enumerate(_lines(text), 1):
        match = EVENT.search(ANSI.sub("", line).strip())
        if not match:
            continue
        event, serialized = match.groups()
        try:
            payload = json.loads(serialized, object_pairs_hook=_json_object)
        except (json.JSONDecodeError, RecoveryError) as exc:
            raise RecoveryError(f"Log line {line_number}: invalid artifact JSON: {exc}") from exc
        if not isinstance(payload, dict):
            raise RecoveryError(f"Log line {line_number}: artifact event must be an object")
        name = _name(payload.get("name"))
        if event == "ARTIFACT_BEGIN":
            header = _header(payload, max_artifact_bytes)
            existing = artifacts.get(name)
            if existing is None:
                artifacts[name] = Artifact(header)
            elif existing.header != header:
                raise RecoveryError(f"{name}: conflicting duplicate ARTIFACT_BEGIN")
            continue
        if name not in artifacts:
            raise RecoveryError(f"{name}: {event} without ARTIFACT_BEGIN")
        artifact = artifacts[name]
        if event == "ARTIFACT_CHUNK":
            index = _integer(payload.get("index"), f"{name}: chunk index")
            if index >= artifact.header["chunks"]:
                raise RecoveryError(f"{name}: chunk index {index} outside announced range")
            data = payload.get("data")
            if not isinstance(data, str):
                raise RecoveryError(f"{name}: chunk data must be a string")
            if index in artifact.chunks and artifact.chunks[index] != data:
                raise RecoveryError(f"{name}: conflicting duplicate chunk {index}")
            artifact.chunks[index] = data
        else:
            if len(artifact.chunks) != artifact.header["chunks"]:
                raise RecoveryError(f"{name}: ARTIFACT_END before all chunks arrived")
            artifact.ended = True
    if not artifacts:
        raise RecoveryError("No ARTIFACT_BEGIN events found in input")
    return {name: _decode(artifact) for name, artifact in sorted(artifacts.items())}


def recover(text: str, output_dir: Path, *, max_artifact_bytes: int = MAX_ARTIFACT_BYTES) -> list[dict[str, Any]]:
    """Validate first, then create basename-only files without overwriting data."""
    verified = parse_artifacts(text, max_artifact_bytes=max_artifact_bytes)
    output_dir = Path(output_dir)
    if output_dir.exists() and not output_dir.is_dir():
        raise RecoveryError(f"Output path is not a directory: {output_dir}")
    for name, content in verified.items():
        target = output_dir / name
        if target.is_symlink():
            raise RecoveryError(f"Refusing output symlink: {target}")
        if target.exists() and (not target.is_file() or target.read_bytes() != content):
            raise RecoveryError(f"Refusing to overwrite differing output: {target}")
    output_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for name, content in verified.items():
        target = output_dir / name
        reused = False
        # Exclusive creation also rejects a file/symlink introduced after
        # preflight; never open an existing target with a truncating mode.
        created = False
        try:
            with target.open("xb") as stream:
                created = True
                stream.write(content)
        except FileExistsError:
            if target.is_symlink() or not target.is_file() or target.read_bytes() != content:
                raise RecoveryError(f"Output changed after validation: {target}")
            reused = True
        except OSError:
            if created:
                target.unlink(missing_ok=True)
            raise
        results.append({"name": name, "path": str(target.resolve()), "bytes": len(content),
                        "sha256": hashlib.sha256(content).hexdigest(), "reused": reused})
    return results


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("log_file", help="UTF-8 log or connector JSON; '-' for stdin")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--max-artifact-bytes", type=int, default=MAX_ARTIFACT_BYTES,
                        help="Maximum uncompressed bytes per artifact (default: 128 MiB)")
    args = parser.parse_args(argv)
    try:
        text = sys.stdin.read() if args.log_file == "-" else Path(args.log_file).read_text(encoding="utf-8-sig")
        artifacts = recover(text, args.output_dir, max_artifact_bytes=args.max_artifact_bytes)
    except (RecoveryError, OSError, UnicodeError) as exc:
        print(f"Artifact recovery failed: {exc}", file=sys.stderr)
        return 2
    print(json.dumps({"status": "verified", "artifacts": artifacts}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
