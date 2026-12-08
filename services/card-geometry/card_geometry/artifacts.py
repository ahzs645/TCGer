"""Pinned, verified artifact loading. Only service initialization calls this."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import tarfile
import tempfile
import urllib.request


MANIFEST = json.loads((Path(__file__).resolve().parent.parent / "models.json").read_text())
PIPELINE = MANIFEST["pipeline"]


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def verified(path: Path, digest: str, size: int | None = None) -> bool:
    return (
        path.is_file()
        and (size is None or path.stat().st_size == size)
        and sha256_file(path) == digest
    )


def _copy_verified(source, target: Path, digest: str, size: int) -> Path:
    """Bound bytes and atomically replace only after the expected hash matches."""
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".partial", delete=False) as out:
            temporary = Path(out.name)
            count = 0
            while block := source.read(1024 * 1024):
                count += len(block)
                if count > size:
                    raise ValueError("Artifact exceeds its pinned size")
                out.write(block)
        if not verified(temporary, digest, size):
            raise ValueError("Artifact size or SHA256 mismatch")
        temporary.replace(target)
        return target
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def download_verified(url: str, target: Path, digest: str, size: int) -> Path:
    if verified(target, digest, size):
        return target
    request = urllib.request.Request(url, headers={"User-Agent": "TCGer-card-geometry/1"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return _copy_verified(response, target, digest, size)


def load_cardstream_path(cache_dir: Path) -> Path:
    pin = MANIFEST["refiner"]
    cache = cache_dir / "cardstream-v2"
    model = cache / "model.onnx"
    if verified(model, pin["sha256"], pin["bytes"]):
        return model
    archive = download_verified(
        pin["url"], cache / "release.tar.gz", pin["archiveSha256"], pin["archiveBytes"]
    )
    # Read just the named regular file; no extractall, paths, symlinks, training
    # checkpoints, or executable source from the release are unpacked.
    with tarfile.open(archive, "r:gz") as bundle:
        member = bundle.getmember(pin["member"])
        if not member.isfile() or member.size != pin["bytes"]:
            raise ValueError("Unexpected Cardstream artifact member")
        source = bundle.extractfile(member)
        if source is None:
            raise ValueError("Missing Cardstream ONNX bytes")
        with source:
            return _copy_verified(source, model, pin["sha256"], pin["bytes"])


def load_proposal_path(cache_dir: Path) -> Path:
    from huggingface_hub import hf_hub_download

    pin = MANIFEST["proposal"]
    # The only pickle-based checkpoint loaded by this service is this exact
    # private, trusted artifact, after SHA256 verification. Never accept a
    # model path or repository from an HTTP request.
    path = Path(hf_hub_download(
        repo_id=pin["repository"], filename=pin["filename"], revision=pin["revision"],
        cache_dir=str(cache_dir / "huggingface"), token=os.environ.get("HF_TOKEN") or None,
    ))
    if not verified(path, pin["sha256"]):
        raise ValueError("Proposal checkpoint SHA256 mismatch")
    return path
