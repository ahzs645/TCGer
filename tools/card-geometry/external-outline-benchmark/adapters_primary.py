"""Cloud-only outline benchmark adapters; importing this file downloads nothing.

Interface::

    adapter = CardCorpusQuadDetAdapter(device="cuda").initialize(cache_dir)
    rows = adapter.predict(rgb_uint8)  # float pixel coordinates, cyclic vertices
    print(adapter.measure_model())

Run initialize() on the cloud worker: it downloads only the selected checkpoint,
small pinned upstream source files, their licences, and configuration. No model
architecture is copied here. Models run in FP32 with their upstream preprocessing.

Dependencies shared by both models: numpy>=1.26, Pillow>=10, torch>=2.6,
torchvision>=0.21. CardCorpus additionally needs timm==1.0.30,
safetensors>=0.4 and huggingface_hub>=0.24. The worker must install a mutually
compatible torch/torchvision pair. No OpenCV, TensorFlow or full card index needed.

Sources inspected 2026-12-08:
  https://github.com/cardcorpus/pokemon-card-scanner (Apache-2.0 source)
  https://huggingface.co/cardcorpus/pokemon-card-scanner (separate weight licences)
  https://github.com/mapo80/DocCornerNet-Regression (MIT)

CardCorpus preserves its centre/shape/corner decoding and containment suppression.
It does not run card identification, orientation, image-match rescue or cut-off
sliver removal. DocCornerNet predicts at most one document; it is not a multi-card
detector. Its released clamp checkpoint cannot extrapolate off-frame vertices.
"""

from __future__ import annotations

import hashlib
import importlib
import importlib.util
import json
import sys
import time
import types
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np


CARDCORPUS_SOURCE_REVISION = "f5363cb51363078b3e58a568ddededacec24a820"
CARDCORPUS_WEIGHTS_REVISION = "7023a525f30e7f5c09a7d0f74a0aeabc3a0167be"
DOCCORNER_SOURCE_REVISION = "e9b2566410cb3edd0ecd2081f58f8c9a9d865456"

# Git blob SHA-1 and byte length, verified against the pinned upstream git trees.
_CARD_FILES = {
    "cardcorpus_scanner/detector.py": ("2ec950e3c574574c91f5e583447a4fdea459d6ef", 9901),
    "cardcorpus_scanner/tower.py": ("8cd5374bc0209ac7e4b6b2ba1373f1ae2486e036", 6000),
    "LICENSE": ("261eeb9e9f8b2b4b0d119366dda99c6fd7d35c64", 11357),
    "NOTICE": ("b6e0eb34cf52fdd4d7941326aa04b07be1c26bca", 929),
}
_DOC_FILES = {
    "model.py": ("0cafc7d3ff957a19a14e06961dba0459272e7fbb", 8750),
    "LICENSE": ("c13f99117e366fd54b4c097b67ca34dfb1fb8ba1", 1056),
    "checkpoints/best_320.pth": ("a64d7de3eab5ff12dbde78e15687d3e499c20b77", 12251088),
}


def _git_blob_sha1(path: Path) -> str:
    digest = hashlib.sha1(f"blob {path.stat().st_size}\0".encode())
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _github_file(root: Path, repo: str, revision: str, name: str,
                 expected_blob: str, expected_size: int) -> Path:
    """Fetch a single immutable upstream file; reject changed or truncated bytes."""
    target = root / name
    if target.is_file():
        if target.stat().st_size == expected_size and _git_blob_sha1(target) == expected_blob:
            return target
        raise RuntimeError(f"Cached upstream file failed integrity check: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    url = f"https://raw.githubusercontent.com/{repo}/{revision}/{name}"
    temporary = target.with_name(target.name + ".partial")
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "TCGer-outline-benchmark/1"})
            with urllib.request.urlopen(request, timeout=45) as response, temporary.open("wb") as stream:
                while chunk := response.read(1024 * 1024):
                    stream.write(chunk)
            if temporary.stat().st_size != expected_size or _git_blob_sha1(temporary) != expected_blob:
                raise RuntimeError(f"Upstream file failed integrity check: {url}")
            temporary.replace(target)
            return target
        except Exception as exc:
            last_error = exc
            temporary.unlink(missing_ok=True)
            if attempt < 2:
                time.sleep(attempt + 1)
    raise RuntimeError(f"Could not obtain pinned upstream file: {url}") from last_error


def _validate_rgb(rgb: np.ndarray) -> np.ndarray:
    if not isinstance(rgb, np.ndarray) or rgb.dtype != np.uint8:
        raise TypeError("predict expects an RGB numpy uint8 array")
    if rgb.ndim != 3 or rgb.shape[2] != 3 or min(rgb.shape[:2]) < 1:
        raise ValueError("predict expects a nonempty H x W x 3 RGB image")
    return np.ascontiguousarray(rgb)


def _choose_device(requested: str):
    import torch

    return torch.device("cuda" if torch.cuda.is_available() else "cpu") if requested == "auto" else torch.device(requested)


def _parameter_report(model, weight_file: Path, head_names: list[str]) -> dict[str, Any]:
    """Measure live tensors; file bytes include any optimizer/training state."""
    parameters = list(model.parameters())
    buffers = list(model.buffers())
    state = model.state_dict()
    heads = {}
    for name in head_names:
        module = model.get_submodule(name)
        heads[name] = {
            "type": type(module).__name__,
            "parameter_count": sum(p.numel() for p in module.parameters()),
            "tensors": {key: list(value.shape) for key, value in module.state_dict().items()},
        }
    return {
        "parameter_count": sum(p.numel() for p in parameters),
        "parameter_bytes": sum(p.numel() * p.element_size() for p in parameters),
        "buffer_bytes": sum(p.numel() * p.element_size() for p in buffers),
        "state_dict_tensor_bytes": sum(p.numel() * p.element_size() for p in state.values()),
        "checkpoint_file_bytes": weight_file.stat().st_size,
        "checkpoint_sha256": _sha256(weight_file),
        "dtype": str(parameters[0].dtype) if parameters else None,
        "heads": heads,
    }


class CardCorpusQuadDetAdapter:
    """Released QuadDet detector only; multiple perspective quads per image.

    Vertices remain in upstream cyclic order; the starting corner is not an
    upright-card label. Confidence defaults to pipeline.json (fallback 0.2).
    Containment defaults to the same file (fallback 0.75). Neither setting is
    tuned on TCGer evaluation labels. Returned vertices are not clipped.
    """

    name = "cardcorpus_quaddet"

    def __init__(self, device: str = "auto", confidence_threshold: float | None = None,
                 containment_threshold: float | None = None):
        self.requested_device = device
        self.requested_confidence = confidence_threshold
        self.requested_containment = containment_threshold
        self.model = None
        self.metadata: dict[str, Any] = {}

    def initialize(self, cache_dir: str):
        import torch
        import timm
        from huggingface_hub import hf_hub_download

        if timm.__version__ != "1.0.30":
            raise RuntimeError(f"QuadDet upstream requires timm==1.0.30, found {timm.__version__}")
        root = Path(cache_dir).expanduser().resolve() / self.name
        source_root = root / "upstream" / CARDCORPUS_SOURCE_REVISION
        for name, (blob, size) in _CARD_FILES.items():
            _github_file(source_root, "cardcorpus/pokemon-card-scanner", CARDCORPUS_SOURCE_REVISION,
                         name, blob, size)

        # A namespace package avoids executing upstream __init__.py, which imports
        # the full multi-model scanner. Detector and its state_dict helper remain
        # exact, unmodified upstream modules with their relative imports intact.
        namespace = f"_tcger_cardcorpus_{CARDCORPUS_SOURCE_REVISION[:12]}"
        if namespace not in sys.modules:
            package = types.ModuleType(namespace)
            package.__path__ = [str(source_root / "cardcorpus_scanner")]
            package.__package__ = namespace
            sys.modules[namespace] = package
        self._upstream = importlib.import_module(f"{namespace}.detector")

        def hub_file(filename: str) -> Path:
            return Path(hf_hub_download(
                repo_id="cardcorpus/pokemon-card-scanner", filename=filename,
                revision=CARDCORPUS_WEIGHTS_REVISION, cache_dir=str(root / "huggingface")))

        pipeline_path = hub_file("pipeline.json")
        weights_license = hub_file("LICENSE.md")
        weight_file = hub_file("models/detector.safetensors")
        if weight_file.stat().st_size != 5667108:
            raise RuntimeError("Pinned CardCorpus detector file has an unexpected byte length")
        pipeline = json.loads(pipeline_path.read_text())
        config = {"conf": 0.2, "contain": 0.75, "model": {}}
        config.update(pipeline.get("detector", {}))
        if config.get("model") != {"backbone": "mobilenetv4_conv_small", "corners": True}:
            raise RuntimeError("Pinned CardCorpus pipeline does not describe the inspected QuadDet corner-head checkpoint")
        self.confidence_threshold = float(config["conf"] if self.requested_confidence is None else self.requested_confidence)
        self.containment_threshold = float(config["contain"] if self.requested_containment is None else self.requested_containment)
        self.device = _choose_device(self.requested_device)
        self._detector = self._upstream.Detector(
            weight_file, config.get("model"), self.confidence_threshold, str(self.device))
        self.model = self._detector.model
        head_names = ["head", "heat", "reg"]
        if hasattr(self.model, "corner"):
            head_names.append("corner")
        self._measurements = _parameter_report(self.model, weight_file, head_names)
        self.metadata = {
            "adapter": self.name,
            "source_repository": "cardcorpus/pokemon-card-scanner",
            "source_revision": CARDCORPUS_SOURCE_REVISION,
            "weights_repository": "cardcorpus/pokemon-card-scanner",
            "weights_revision": CARDCORPUS_WEIGHTS_REVISION,
            "weights_file": "models/detector.safetensors",
            "source_license": "Apache-2.0",
            "weights_license": "Apache-2.0 (detector.safetensors section in pinned LICENSE.md)",
            "weights_license_file": str(weights_license),
            "weights_license_sha256": _sha256(weights_license),
            "pipeline_sha256": _sha256(pipeline_path),
            "model_config": config.get("model", {}),
            "output_heads": {"heat": "1 centre-ness logit", "reg": "2 centre offsets + log scale + 8 corner offsets",
                             "corner": "1 corner-peak logit + 2 offsets; upstream snapping enabled"},
            "input": {"color": "RGB", "range": "0..1", "layout": "NCHW",
                      "long_side": 1280, "placement": "top-left", "padding_rgb": [114, 114, 114],
                      "resize": "upstream detector.bilinear; no shrink antialiasing",
                      "canvases_wh": [[960, 1280], [1280, 960], [1280, 1280]]},
            "confidence_threshold": self.confidence_threshold,
            "containment_threshold": self.containment_threshold,
            "postprocessing": "upstream decode including optional corner-peak snap, then containment",
            "cut_off_removal": False,
            "identification_rescue": False,
            "coordinates": "float pixels in original RGB image; cyclic order, starting corner unspecified",
            "device": str(self.device),
            "torch_version": torch.__version__,
            "timm_version": timm.__version__,
            **self._measurements,
        }
        root.mkdir(parents=True, exist_ok=True)
        (root / "provenance.json").write_text(json.dumps(self.metadata, indent=2) + "\n")
        return self

    def predict(self, rgb: np.ndarray) -> list[dict[str, Any]]:
        if self.model is None:
            raise RuntimeError("initialize(cache_dir) must be called before predict")
        rgb = _validate_rgb(rgb)
        height, width = rgb.shape[:2]
        found = self._detector(rgb)
        found = self._upstream.containment(found, width, height, threshold=self.containment_threshold)
        rows = []
        for score, quad in found:
            points = np.asarray(quad, dtype=np.float64)
            if points.shape != (4, 2) or not np.isfinite(points).all() or not np.isfinite(score):
                raise RuntimeError("QuadDet returned a nonfinite or malformed prediction")
            rows.append({"quad": points.tolist(), "score": float(score),
                         "metadata": {"adapter": self.name, "source_revision": CARDCORPUS_SOURCE_REVISION,
                                      "weights_revision": CARDCORPUS_WEIGHTS_REVISION,
                                      "corner_order": "cyclic, starting corner unspecified",
                                      "postprocess": "upstream containment", "image_wh": [width, height]}})
        return rows

    def measure_model(self) -> dict[str, Any]:
        if self.model is None:
            raise RuntimeError("initialize(cache_dir) must be called before measurement")
        return dict(self._measurements)


class DocCornerNetAdapter:
    """The released best_320 Regression checkpoint, not the CoordClass variant.

    Upstream infer.py displays a prediction regardless of its score; by default
    this adapter also returns it. A common external benchmark threshold may filter
    it later. Set confidence_threshold explicitly to request filtering here.
    """

    name = "doccornernet_regression_320"

    def __init__(self, device: str = "auto", confidence_threshold: float = 0.0):
        self.requested_device = device
        self.confidence_threshold = float(confidence_threshold)
        self.model = None
        self.metadata: dict[str, Any] = {}

    def initialize(self, cache_dir: str):
        import torch
        import torchvision
        import torchvision.transforms.functional as TF
        from PIL import Image

        root = Path(cache_dir).expanduser().resolve() / self.name
        source_root = root / "upstream" / DOCCORNER_SOURCE_REVISION
        paths = {}
        for name, (blob, size) in _DOC_FILES.items():
            paths[name] = _github_file(source_root, "mapo80/DocCornerNet-Regression", DOCCORNER_SOURCE_REVISION,
                                       name, blob, size)
        namespace = f"_tcger_doccorner_{DOCCORNER_SOURCE_REVISION[:12]}"
        if namespace in sys.modules:
            upstream = sys.modules[namespace]
        else:
            spec = importlib.util.spec_from_file_location(namespace, paths["model.py"])
            if spec is None or spec.loader is None:
                raise RuntimeError("Cannot import the pinned DocCornerNet model module")
            upstream = importlib.util.module_from_spec(spec)
            sys.modules[namespace] = upstream
            spec.loader.exec_module(upstream)

        weight_file = paths["checkpoints/best_320.pth"]
        # No unrestricted pickle fallback. Training metrics may contain NumPy
        # scalar values; allow only their scalar/dtype reconstruction classes.
        import numpy.core.multiarray as numpy_multiarray
        # NumPy 2 moved this scalar constructor from numpy.core to numpy._core;
        # the checkpoint may have been serialized with NumPy 1. Both explicit
        # names map only to the same data-only scalar constructor (PyTorch 2.6+).
        allowed = [(numpy_multiarray.scalar, "numpy.core.multiarray.scalar"),
                   (numpy_multiarray.scalar, "numpy._core.multiarray.scalar"),
                   np.dtype, type(np.dtype("float64")), type(np.dtype("float32"))]
        with torch.serialization.safe_globals(allowed):
            checkpoint = torch.load(weight_file, map_location="cpu", weights_only=True)
        config = checkpoint["config"]
        self.img_size = int(config["img_size"])
        coord_activation = config["coord_activation"]
        if self.img_size != 320 or coord_activation != "clamp":
            raise RuntimeError(f"Unexpected best_320 checkpoint config: img_size={self.img_size}, activation={coord_activation}")
        model_kwargs = {
            "img_size": self.img_size,
            "width_mult": float(config.get("width_mult", 1.0)),
            "reduced_tail": bool(config.get("reduced_tail", True)),
            "dropout": float(config.get("dropout", 0.2)),
            "coord_activation": coord_activation,
            "pretrained": False,
        }
        self.model = upstream.create_model(**model_kwargs)
        self.model.load_state_dict(checkpoint["model_state_dict"], strict=True)
        self.device = _choose_device(self.requested_device)
        self.model.to(self.device).eval()
        self._torch, self._TF, self._Image = torch, TF, Image
        final_layer_name = f"head.{len(self.model.head) - 1}"
        self._measurements = _parameter_report(self.model, weight_file, ["head", final_layer_name])
        final_layer = self.model.head[-1]
        self._measurements["geometry_output_parameters"] = 8 * (final_layer.in_features + 1)
        self._measurements["presence_output_parameters"] = final_layer.in_features + 1
        self.metadata = {
            "adapter": self.name,
            "source_repository": "mapo80/DocCornerNet-Regression",
            "source_revision": DOCCORNER_SOURCE_REVISION,
            "weights_revision": DOCCORNER_SOURCE_REVISION,
            "weights_file": "checkpoints/best_320.pth",
            "license": "MIT",
            "model_config": model_kwargs,
            "checkpoint_config": config,
            "input": {"color": "RGB", "shape": [1, 3, 320, 320],
                      "resize": "PIL bilinear stretch to square; no letterbox",
                      "range_before_normalization": "0..1", "mean": [0.485, 0.456, 0.406],
                      "std": [0.229, 0.224, 0.225]},
            "output": "8 normalized clamp coordinates + independent document-presence logit",
            "coordinates": "float pixels in original image; TL, TR, BR, BL",
            "confidence_threshold": self.confidence_threshold,
            "max_detections": 1,
            "edge_refinement": False,
            "off_frame_extrapolation": False,
            "activation_note": "checkpoint config is honored; upstream infer.py currently omits coord_activation",
            "backbone_note": "upstream width_mult/reduced_tail do not actually reduce the backbone",
            "device": str(self.device),
            "torch_version": torch.__version__,
            "torchvision_version": torchvision.__version__,
            **self._measurements,
        }
        (root / "provenance.json").write_text(json.dumps(self.metadata, indent=2, default=str) + "\n")
        del checkpoint
        return self

    def predict(self, rgb: np.ndarray) -> list[dict[str, Any]]:
        if self.model is None:
            raise RuntimeError("initialize(cache_dir) must be called before predict")
        rgb = _validate_rgb(rgb)
        height, width = rgb.shape[:2]
        image = self._Image.fromarray(rgb).resize((self.img_size, self.img_size), self._Image.Resampling.BILINEAR)
        tensor = self._TF.to_tensor(image)
        tensor = self._TF.normalize(tensor, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
        with self._torch.inference_mode():
            coords, logit = self.model(tensor.unsqueeze(0).to(self.device))
            points = coords[0].float().cpu().numpy().reshape(4, 2).astype(np.float64)
            score = float(self._torch.sigmoid(logit[0]).item())
        points *= np.array([width, height], dtype=np.float64)
        if not np.isfinite(points).all() or not np.isfinite(score):
            raise RuntimeError("DocCornerNet returned a nonfinite prediction")
        if score < self.confidence_threshold:
            return []
        return [{"quad": points.tolist(), "score": score,
                 "metadata": {"adapter": self.name, "source_revision": DOCCORNER_SOURCE_REVISION,
                              "weights_revision": DOCCORNER_SOURCE_REVISION,
                              "corner_order": "TL,TR,BR,BL", "image_wh": [width, height],
                              "single_document": True, "coord_activation": "clamp"}}]

    def measure_model(self) -> dict[str, Any]:
        if self.model is None:
            raise RuntimeError("initialize(cache_dir) must be called before measurement")
        return dict(self._measurements)


ADAPTERS = {
    "cardcorpus": CardCorpusQuadDetAdapter,
    "doccornernet": DocCornerNetAdapter,
}
