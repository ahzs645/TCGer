"""Cloud-only inference adapters for three independently released outline models.

Importing this module does not download or initialize a model. Call initialize()
on the cloud worker. Inputs are RGB uint8 HxWx3; output quads are original-image
pixel coordinates. No adapter clips returned geometry to the image boundary.

Runtime dependencies: numpy, opencv-python-headless, onnxruntime (or
onnxruntime-gpu), huggingface_hub, ncnn. NCNN is needed only by DocQuadNet.

Reference implementations inspected:
* CollectorVision 5b562f4ec62fed6938891c4f2209426ff5a07c0a,
  collector_vision/detectors/neural.py (RGB resize, normalization, sharpness).
* cardstream 1ba5fc8e3a3da131559dd0ed350f23b70c12cbff,
  src/cardstream/core/{detectors,quad}.py (named ONNX outputs and mask decoder).
* MakeACopy 76fb11245b4ae985cad762e285de0934eb2269b8,
  DocQuadDetector.java, DocQuadLetterbox.java, DocQuadPostprocessor.java.

DocQuadNet below tests the released model's refined heatmap output, not the
complete MakeACopy application: it does not port its mask/corner arbitration,
rotation retries, edge snapping, or Android rendering. Its score reproduces
the documented minimum corner-peak probability times corner/mask IoU.
"""

from __future__ import annotations

import base64
import hashlib
from pathlib import Path
import shutil
import tarfile
import urllib.request

import numpy as np


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _download(url: str, path: Path, sha256: str) -> Path:
    """Fetch an explicitly pinned artifact, checking both cached and fresh bytes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and _sha256(path) == sha256:
        return path
    temporary = path.with_name(path.name + ".partial")
    request = urllib.request.Request(url, headers={"User-Agent": "TCGer-outline-benchmark/1"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response, temporary.open("wb") as out:
            shutil.copyfileobj(response, out)
        actual = _sha256(temporary)
        if actual != sha256:
            raise RuntimeError(f"Artifact SHA256 mismatch for {url}: {actual}")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return path


def _rgb(rgb: np.ndarray) -> np.ndarray:
    rgb = np.asarray(rgb)
    if rgb.dtype != np.uint8 or rgb.ndim != 3 or rgb.shape[2] != 3 or min(rgb.shape[:2]) < 1:
        raise ValueError("Expected a nonempty RGB uint8 HxWx3 image")
    return np.ascontiguousarray(rgb)


def _sigmoid(values):
    values = np.asarray(values, dtype=np.float64)
    return np.exp(-np.logaddexp(0.0, -values))


def _order_quad(points: np.ndarray) -> np.ndarray:
    """Canonical clockwise image-space cycle without sum/difference duplicates."""
    points = np.asarray(points, dtype=np.float64).reshape(4, 2)
    centre = points.mean(axis=0)
    points = points[np.argsort(np.arctan2(points[:, 1] - centre[1], points[:, 0] - centre[0]))]
    area2 = np.sum(points[:, 0] * np.roll(points[:, 1], -1) - points[:, 1] * np.roll(points[:, 0], -1))
    if area2 < 0:
        points = points[::-1]
    return np.roll(points, -int(np.argmin(points.sum(axis=1))), axis=0)


def _valid_quad(quad: np.ndarray) -> bool:
    if quad.shape != (4, 2) or not np.isfinite(quad).all():
        return False
    edges = np.roll(quad, -1, axis=0) - quad
    next_edges = np.roll(edges, -1, axis=0)
    crosses = edges[:, 0] * next_edges[:, 1] - edges[:, 1] * next_edges[:, 0]
    return bool(np.all(crosses > 1e-8))


def _mask_metadata(mask: np.ndarray, *, coordinate_space: str) -> dict:
    """Keep a small lossless low-resolution binary mask, not a full-frame array."""
    import cv2

    binary = np.asarray(mask, dtype=np.uint8)
    ok, encoded = cv2.imencode(".png", binary * 255)
    if not ok:
        raise RuntimeError("Could not encode diagnostic mask")
    return {
        "shape_hw": list(binary.shape),
        "coordinate_space": coordinate_space,
        "foreground_pixels": int(binary.sum()),
        "binary_png_base64": base64.b64encode(encoded.tobytes()).decode("ascii"),
        "meaning": "logit > 0 before any full-resolution interpolation",
    }


def _ort_session(path: Path, providers, num_threads: int):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = num_threads
    options.inter_op_num_threads = 1
    requested = list(providers or ["CPUExecutionProvider"])
    missing = [p for p in requested if p not in ort.get_available_providers()]
    if missing:
        raise RuntimeError(f"Requested ONNX providers unavailable: {missing}")
    return ort.InferenceSession(str(path), sess_options=options, providers=requested)


def _imagenet_input(rgb: np.ndarray, size: int) -> np.ndarray:
    import cv2

    resized = cv2.resize(rgb, (size, size), interpolation=cv2.INTER_LINEAR)
    x = resized.astype(np.float32) / np.float32(255.0)
    x = (x - np.array([0.485, 0.456, 0.406], dtype=np.float32)) / np.array([0.229, 0.224, 0.225], dtype=np.float32)
    return np.ascontiguousarray(x.transpose(2, 0, 1)[None])


class CorndogAdapter:
    """Fastweb Single 1.39, a single-card SimCC corner regressor (AGPL-3.0)."""

    REPO = "HanClinto/ccgdetector-fastweb-single"
    REVISION = "2ef37ff78ee80ad4c3558e4a15341e447ff8a1be"
    FILENAME = "fastweb-single-1.39.onnx"
    SHA256 = "05d2b90b928a5a3bf0f49aa90aa86211b2103d9c347c238fd18b4f544b3cb8ca"

    def __init__(self, min_sharpness: float = 0.02, providers=None, num_threads: int = 2):
        self.min_sharpness = float(min_sharpness)
        self.providers = providers
        self.num_threads = num_threads
        self.session = None
        self.provenance = {
            "model": "corndog-fastweb-single-1.39",
            "repo": self.REPO, "revision": self.REVISION,
            "filename": self.FILENAME, "sha256": self.SHA256,
            "license": "AGPL-3.0",
            "inference_source_revision": "5b562f4ec62fed6938891c4f2209426ff5a07c0a",
            "single_card": True,
        }

    def initialize(self, cache_dir: str):
        from huggingface_hub import hf_hub_download

        path = Path(hf_hub_download(repo_id=self.REPO, filename=self.FILENAME,
                                   revision=self.REVISION, cache_dir=str(Path(cache_dir) / "hf")))
        if _sha256(path) != self.SHA256:
            raise RuntimeError("Corndog checkpoint does not match the inspected artifact")
        self.session = _ort_session(path, self.providers, self.num_threads)
        input_info = self.session.get_inputs()[0]
        self.input_name = input_info.name
        self.input_size = int(input_info.shape[2]) if isinstance(input_info.shape[2], int) else 384
        self.output_names = [o.name for o in self.session.get_outputs()]
        if not {"corners", "presence", "sharpness"}.issubset(self.output_names):
            raise RuntimeError(f"Unexpected Corndog outputs: {self.output_names}")
        self.provenance["providers"] = self.session.get_providers()
        return self

    def predict(self, rgb: np.ndarray) -> list[dict]:
        if self.session is None:
            raise RuntimeError("Call initialize(cache_dir) on the cloud worker first")
        rgb = _rgb(rgb)
        h, w = rgb.shape[:2]
        values = self.session.run(self.output_names, {self.input_name: _imagenet_input(rgb, self.input_size)})
        outputs = dict(zip(self.output_names, values))
        sharpness = float(np.asarray(outputs["sharpness"]).reshape(-1)[0])
        if not np.isfinite(sharpness) or sharpness < self.min_sharpness:
            return []
        raw = np.asarray(outputs["corners"], dtype=np.float64).reshape(4, 2)
        # Match the released detector's normalized clipping. Preserve raw values
        # in diagnostics so bounded output is not mistaken for amodal geometry.
        quad = _order_quad(np.clip(raw, 0.0, 1.0) * np.array([w, h]))
        if not _valid_quad(quad):
            return []
        presence_logit = float(np.asarray(outputs["presence"]).reshape(-1)[0])
        return [{
            "quad": quad.tolist(), "score": sharpness,
            "metadata": {
                "model": self.provenance["model"],
                "score_kind": "SimCC mean-peak sharpness; not calibrated card probability",
                "presence_logit_diagnostic_only": presence_logit,
                "presence_sigmoid_diagnostic_only": float(_sigmoid(presence_logit)),
                "raw_normalized_corners": raw.tolist(),
                "normalized_clipping_applied": bool(np.any((raw < 0) | (raw > 1))),
                "input_size": self.input_size, "single_card": True,
                "preprocess": "RGB, OpenCV bilinear square resize, ImageNet normalization",
                "ordering": "clockwise angular cycle; top-left-most first",
            },
        }]


class CardstreamAdapter:
    """RF-DETR Seg Nano card instance segmentation, release v2.0.0 (Apache-2.0).

    The upstream app selects one best query. max_detections=1 matches that;
    a larger explicit value exposes more queries without adding heuristic NMS.
    """

    URL = "https://github.com/Ximilar-com/cardstream/releases/download/v2.0.0/cardstream-segmentation-v2.tar.gz"
    SHA256 = "c740782cdab1a65408b6fd55fe6e9a5070307189e036361597201714eb3bce61"
    SOURCE_REVISION = "1ba5fc8e3a3da131559dd0ed350f23b70c12cbff"

    def __init__(self, confidence: float = 0.5, max_detections: int = 1, providers=None, num_threads: int = 2):
        if max_detections < 1:
            raise ValueError("max_detections must be positive")
        self.confidence = float(confidence)
        self.max_detections = int(max_detections)
        self.providers = providers
        self.num_threads = num_threads
        self.session = None
        self.provenance = {
            "model": "cardstream-rfdetr-seg-nano-v2", "artifact_url": self.URL,
            "archive_sha256": self.SHA256, "source_revision": self.SOURCE_REVISION,
            "license": "Apache-2.0", "max_detections": self.max_detections,
        }

    def initialize(self, cache_dir: str):
        cache = Path(cache_dir) / "cardstream-v2"
        archive = _download(self.URL, cache / "cardstream-segmentation-v2.tar.gz", self.SHA256)
        # Extract only the ONNX payload as a fixed local filename. Never load the
        # archive's training checkpoint or execute bundled source.
        with tarfile.open(archive, "r:gz") as tar:
            candidates = [m for m in tar.getmembers() if m.isfile() and m.name.lower().endswith(".onnx")]
            if len(candidates) != 1:
                raise RuntimeError(f"Expected one segmentation ONNX file, found {[m.name for m in candidates]}")
            member = candidates[0]
            model_path = cache / "segmentation.onnx"
            source = tar.extractfile(member)
            if source is None:
                raise RuntimeError("Could not read ONNX member from verified Cardstream archive")
            with source, model_path.open("wb") as out:
                shutil.copyfileobj(source, out)
            self.provenance.update({"archive_member": member.name, "onnx_sha256": _sha256(model_path),
                                    "onnx_size_bytes": model_path.stat().st_size})
        self.session = _ort_session(model_path, self.providers, self.num_threads)
        info = self.session.get_inputs()[0]
        self.input_name = info.name
        self.input_size = int(info.shape[2]) if isinstance(info.shape[2], int) else 312
        self.output_names = [o.name for o in self.session.get_outputs()]
        if not {"labels", "dets", "masks"}.issubset(self.output_names):
            raise RuntimeError(f"Unexpected Cardstream ONNX outputs: {self.output_names}")
        self.provenance["providers"] = self.session.get_providers()
        return self

    @staticmethod
    def _quad_from_mask(mask: np.ndarray):
        import cv2

        contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            return None, "empty_mask"
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) <= 0:
            return None, "zero_area_mask"
        perimeter = cv2.arcLength(contour, True)
        for epsilon in np.arange(0.01, 0.10, 0.005):
            approx = cv2.approxPolyDP(contour, float(epsilon) * perimeter, True)
            if len(approx) == 4:
                return _order_quad(approx.reshape(4, 2)), "mask_four_vertex_polygon"
        return _order_quad(cv2.boxPoints(cv2.minAreaRect(contour))), "mask_minimum_area_rectangle_fallback"

    def predict(self, rgb: np.ndarray) -> list[dict]:
        import cv2

        if self.session is None:
            raise RuntimeError("Call initialize(cache_dir) on the cloud worker first")
        rgb = _rgb(rgb)
        h, w = rgb.shape[:2]
        outputs = dict(zip(self.output_names, self.session.run(
            self.output_names, {self.input_name: _imagenet_input(rgb, self.input_size)})))
        logits = np.asarray(outputs["labels"])[0, :, :-1]  # exclude final no-object column
        if logits.ndim != 2 or logits.shape[1] < 1:
            raise RuntimeError(f"Unexpected Cardstream labels shape: {outputs['labels'].shape}")
        scores = _sigmoid(logits).max(axis=1)
        query_ids = np.argsort(-scores, kind="stable")[:self.max_detections]
        predictions = []
        for query in query_ids:
            score = float(scores[query])
            if not np.isfinite(score) or score < self.confidence:
                continue
            small_logits = np.asarray(outputs["masks"])[0, query].astype(np.float32)
            mask = cv2.resize(small_logits, (w, h), interpolation=cv2.INTER_LINEAR) > 0.0
            quad, geometry_kind = self._quad_from_mask(mask)
            box = np.asarray(outputs["dets"])[0, query].astype(np.float64)
            cx, cy, bw, bh = box
            bbox = np.array([[cx-bw/2, cy-bh/2], [cx+bw/2, cy-bh/2],
                             [cx+bw/2, cy+bh/2], [cx-bw/2, cy+bh/2]]) * [w, h]
            if quad is None or not _valid_quad(quad):
                quad = _order_quad(bbox)
                geometry_kind = "axis_aligned_detection_box_fallback"
            if not _valid_quad(quad):
                continue
            predictions.append({
                "quad": quad.tolist(), "score": score,
                "metadata": {
                    "model": self.provenance["model"], "query": int(query),
                    "score_kind": "maximum sigmoid class score after dropping no-object",
                    "geometry_kind": geometry_kind,
                    "fallback": geometry_kind != "mask_four_vertex_polygon",
                    "source_box_normalized_cxcywh": box.tolist(),
                    "full_resolution_mask_area_pixels": int(mask.sum()),
                    "mask": _mask_metadata(small_logits > 0.0, coordinate_space="whole resized input plane"),
                    "mask_to_original": {"width": w, "height": h, "method": "bilinear logits then >0"},
                    "input_size": self.input_size,
                    "max_detections": self.max_detections,
                    "preprocess": "RGB, OpenCV bilinear square resize, ImageNet normalization",
                },
            })
        return predictions


def _docquad_refine_heatmaps(heatmaps: np.ndarray) -> np.ndarray:
    """MakeACopy REFINE_5X5_QUADRATIC, returning coordinates in the 256 plane."""
    # Algorithm adapted from DocQuadPostprocessor.java, Copyright 2026
    # Christian Kierdorf, Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0
    heatmaps = np.asarray(heatmaps, dtype=np.float64).reshape(4, 64, 64)
    if not np.isfinite(heatmaps).all():
        raise ValueError("Non-finite DocQuadNet heatmaps")
    corners = []
    for hm in heatmaps:
        iy, ix = np.unravel_index(int(np.argmax(hm)), hm.shape)
        offsets = [0.0, 0.0]
        valid = [False, False]
        if 0 < ix < 63:
            left, centre, right = hm[iy, ix-1:ix+2]
            denom = left - 2.0 * centre + right
            if denom < -1e-12:
                offsets[0] = float(np.clip(0.5 * (left-right) / denom, -0.5, 0.5))
                valid[0] = True
        if 0 < iy < 63:
            top, centre, bottom = hm[iy-1:iy+2, ix]
            denom = top - 2.0 * centre + bottom
            if denom < -1e-12:
                offsets[1] = float(np.clip(0.5 * (top-bottom) / denom, -0.5, 0.5))
                valid[1] = True
        if any(valid):
            point = np.array([ix+0.5+offsets[0], iy+0.5+offsets[1]])
        else:
            x0, x1 = max(0, ix-2), min(63, ix+2)
            y0, y1 = max(0, iy-2), min(63, iy+2)
            window = hm[y0:y1+1, x0:x1+1]
            weights = np.exp(window - window.max())
            yy, xx = np.mgrid[y0:y1+1, x0:x1+1]
            point = np.array([np.sum(weights*(xx+0.5)), np.sum(weights*(yy+0.5))]) / weights.sum()
        corners.append(point * 4.0)
    return np.asarray(corners)


def _docquad_mask_iou(corners256: np.ndarray, binary_mask: np.ndarray) -> float:
    """Same even/odd scanline cell-centre test as the released Java decoder."""
    quad = np.asarray(corners256, dtype=np.float64) / 4.0
    polygon = np.zeros((64, 64), dtype=bool)
    centres = np.arange(64, dtype=np.float64) + 0.5
    for y in range(64):
        cy = y + 0.5
        intersections = []
        for i in range(4):
            a, b = quad[i], quad[(i+1) % 4]
            if (a[1] > cy) != (b[1] > cy):
                intersections.append(a[0] + (cy-a[1]) * (b[0]-a[0]) / (b[1]-a[1]))
        if intersections:
            polygon[y] = np.sum(np.asarray(intersections)[:, None] <= centres[None], axis=0) % 2 == 1
    binary_mask = np.asarray(binary_mask, dtype=bool).reshape(64, 64)
    union = np.logical_or(polygon, binary_mask).sum()
    return float(np.logical_and(polygon, binary_mask).sum() / union) if union else 0.0


class DocQuadNetAdapter:
    """Released DocQuadNet256 NCNN, CPU, refined heatmap decoding (Apache-2.0)."""

    REVISION = "76fb11245b4ae985cad762e285de0934eb2269b8"
    BASE_URL = "https://raw.githubusercontent.com/egdels/makeacopy/" + REVISION + "/app/src/main/assets/docquad/"
    PARAM = "docquadnet256_trained_opset17.ncnn.param"
    BIN = "docquadnet256_trained_opset17.ncnn.bin"
    PARAM_SHA256 = "121915af06b3f5856cd15c42c0e5ed8d28b7de93d2ea9f0adf62b84637cece9f"
    BIN_SHA256 = "e48a54ab5d9ca1a2b4f23aa1f2b56b2480c3bb19caa036e02e1d7d0413b41c0a"

    def __init__(self, min_score: float = 0.0, num_threads: int = 2):
        self.min_score = float(min_score)
        self.num_threads = int(num_threads)
        self.net = None
        self.provenance = {
            "model": "docquadnet256-refined-heatmaps-ncnn",
            "revision": self.REVISION, "param_sha256": self.PARAM_SHA256,
            "weights_sha256": self.BIN_SHA256, "license": "Apache-2.0",
            "variant": "raw model plus 5x5/quadratic heatmap refinement",
            "not_included": ["mask/corner arbitration", "rotation retries", "edge snapping", "Android Canvas rasterization"],
            "backend": "NCNN CPU", "num_threads": self.num_threads,
        }

    def initialize(self, cache_dir: str):
        import ncnn

        cache = Path(cache_dir) / ("docquadnet-" + self.REVISION[:12])
        param = _download(self.BASE_URL+self.PARAM, cache/self.PARAM, self.PARAM_SHA256)
        weights = _download(self.BASE_URL+self.BIN, cache/self.BIN, self.BIN_SHA256)
        net = ncnn.Net()
        net.opt.num_threads = self.num_threads
        net.opt.use_vulkan_compute = False
        # Produce unpacked FP32 NumPy-compatible outputs, consistently on x86.
        net.opt.use_packing_layout = False
        net.opt.use_fp16_storage = False
        net.opt.use_fp16_arithmetic = False
        if net.load_param(str(param)) != 0 or net.load_model(str(weights)) != 0:
            raise RuntimeError("NCNN could not load the verified DocQuadNet export")
        self.net = net
        self.ncnn = ncnn
        return self

    def predict(self, rgb: np.ndarray) -> list[dict]:
        import cv2

        if self.net is None:
            raise RuntimeError("Call initialize(cache_dir) on the cloud worker first")
        rgb = _rgb(rgb)
        h, w = rgb.shape[:2]
        scale = min(256.0/w, 256.0/h)
        offset = np.array([(256.0-w*scale)/2, (256.0-h*scale)/2])
        # Preserve fractional geometric offsets. OpenCV uses integer pixel
        # centres, so this translation implements the half-pixel resize rule.
        affine = np.array([[scale, 0, offset[0]+(scale-1)/2],
                           [0, scale, offset[1]+(scale-1)/2]], dtype=np.float64)
        letterbox = cv2.warpAffine(rgb, affine, (256, 256), flags=cv2.INTER_LINEAR,
                                  borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        chw = np.ascontiguousarray(letterbox.astype(np.float32).transpose(2, 0, 1) / np.float32(255.0))
        mat = self.ncnn.Mat(chw)
        extractor = self.net.create_extractor()
        if extractor.input("in0", mat) != 0:
            raise RuntimeError("NCNN rejected DocQuadNet input in0")
        status_c, corner_mat = extractor.extract("out0")
        status_m, mask_mat = extractor.extract("out1")
        if status_c != 0 or status_m != 0:
            raise RuntimeError(f"NCNN DocQuadNet extraction failed: {status_c}, {status_m}")
        heatmaps = np.asarray(corner_mat).reshape(4, 64, 64).copy()
        logits = np.asarray(mask_mat).reshape(64, 64).copy()
        corners256 = _docquad_refine_heatmaps(heatmaps)
        # Preserve the head's ordered corners for its own IoU before normalizing
        # the returned winding. No image-boundary clipping is added.
        iou = _docquad_mask_iou(corners256, logits > 0.0)
        min_peak = float(_sigmoid(heatmaps.max(axis=(1, 2))).min())
        score = min_peak * iou
        quad = _order_quad((corners256-offset) / scale)
        if not np.isfinite(score) or score < self.min_score or not _valid_quad(quad):
            return []
        return [{
            "quad": quad.tolist(), "score": float(score),
            "metadata": {
                "model": self.provenance["model"], "single_document": True,
                "score_kind": "minimum sigmoid corner peak multiplied by heatmap-quad/mask IoU",
                "min_peak_probability": min_peak, "corner_mask_iou": iou,
                "corners_in_256_plane": corners256.tolist(),
                "letterbox": {"scale": scale, "offset_xy": offset.tolist(), "size": 256, "padding": "black"},
                "mask": _mask_metadata(logits > 0.0, coordinate_space="64x64 covering letterboxed 256x256 plane"),
                "preprocess": "RGB float32 /255; fractional black letterbox; OpenCV bilinear rasterization",
                "decoder": "REFINE_5X5_QUADRATIC heatmaps; no application-level arbitration/refinement",
            },
        }]


ADAPTERS = {
    "corndog": CorndogAdapter,
    "cardstream": CardstreamAdapter,
    "docquadnet": DocQuadNetAdapter,
}

