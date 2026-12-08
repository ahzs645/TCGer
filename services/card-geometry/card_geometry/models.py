"""Inference only; heavy libraries and weights are loaded on the server.

Cardstream decoding follows Ximilar-com/cardstream at
1ba5fc8e3a3da131559dd0ed350f23b70c12cbff, src/cardstream/core/{detectors,quad}.py,
Apache-2.0, as reproduced by TCGer's frozen external-outline benchmark.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from .artifacts import MANIFEST, load_cardstream_path, load_proposal_path


def candidate(points, score: float, corner_scores=None, *, container="unknown") -> dict:
    if corner_scores is None:
        corner_scores = [score] * 4
    return {
        "corners": [
            {"point": {"x": float(x), "y": float(y)}, "confidence": float(confidence)}
            for (x, y), confidence in zip(points, corner_scores)
        ],
        "confidence": float(score), "cornerOrderConfidence": None,
        "side": "unknown", "container": container,
    }


def order_quad(points: np.ndarray) -> np.ndarray:
    """Clockwise in top-left-origin image coordinates; no printed orientation."""
    points = np.asarray(points, dtype=np.float64).reshape(4, 2)
    centre = points.mean(axis=0)
    points = points[np.argsort(np.arctan2(points[:, 1] - centre[1], points[:, 0] - centre[0]))]
    signed = np.sum(points[:, 0] * np.roll(points[:, 1], -1) - points[:, 1] * np.roll(points[:, 0], -1))
    if signed < 0:
        points = points[::-1]
    return np.roll(points, -int(np.argmin(points.sum(axis=1))), axis=0)


def valid_quad(quad: np.ndarray) -> bool:
    if quad.shape != (4, 2) or not np.isfinite(quad).all():
        return False
    edges = np.roll(quad, -1, axis=0) - quad
    next_edges = np.roll(edges, -1, axis=0)
    crosses = edges[:, 0] * next_edges[:, 1] - edges[:, 1] * next_edges[:, 0]
    return bool(np.all(crosses > 1e-8))


class YoloProposer:
    def __init__(self, model):
        self.model = model

    @classmethod
    def load(cls, cache_dir: Path, threads: int):
        import torch
        from ultralytics import YOLO

        torch.set_num_threads(threads)
        # This is process-global and can be set only before parallel work.
        # A failed initialization retry need not set it a second time.
        if torch.get_num_interop_threads() != 1:
            torch.set_num_interop_threads(1)
        model = YOLO(str(load_proposal_path(cache_dir)))
        model.to("cpu")
        return cls(model)

    def predict(self, image: Image.Image) -> list[dict]:
        pin = MANIFEST["proposal"]
        width, height = image.size
        context = pin["contextPixels"]
        padded = ImageOps.expand(image.convert("RGB"), border=context, fill=(0, 0, 0))
        # Ultralytics numpy sources are BGR. This is the corrected baseline
        # evaluation-v2 contract, not the older accidental RGB interpretation.
        bgr = np.ascontiguousarray(np.asarray(padded)[:, :, ::-1])
        result = self.model.predict(
            source=bgr, imgsz=pin["inputSize"], conf=pin["confidence"],
            iou=pin["iou"], max_det=pin["maxDetections"], verbose=False, device="cpu",
        )[0]
        if result.keypoints is None or result.boxes is None:
            return []
        coordinates = result.keypoints.xy.detach().cpu().numpy()
        keypoint_confidences = result.keypoints.conf
        confidences = result.boxes.conf.detach().cpu().numpy()
        rows = []
        for index, points in enumerate(coordinates):
            if len(points) != 4:
                continue
            score = float(confidences[index])
            corner_scores = (
                keypoint_confidences[index].detach().cpu().numpy().tolist()
                if keypoint_confidences is not None else [score] * 4
            )
            points = (points.astype(np.float64) - context) / [width, height]
            rows.append(candidate(points, score, corner_scores, container="rawCard"))
        return rows


class CardstreamRefiner:
    def __init__(self, session):
        self.session = session
        pin = MANIFEST["refiner"]
        inputs = session.get_inputs()
        if len(inputs) != 1 or inputs[0].name != pin["input"]["name"] or list(inputs[0].shape) != pin["input"]["shape"]:
            raise ValueError("Unexpected Cardstream input contract")
        outputs = {item.name: list(item.shape) for item in session.get_outputs()}
        if outputs != pin["outputs"]:
            raise ValueError("Unexpected Cardstream output contract")
        self.output_names = list(pin["outputs"])

    @classmethod
    def load(cls, cache_dir: Path, threads: int):
        import cv2
        import onnxruntime as ort

        cv2.setNumThreads(threads)
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        session = ort.InferenceSession(
            str(load_cardstream_path(cache_dir)), sess_options=options,
            providers=["CPUExecutionProvider"],
        )
        return cls(session)

    @staticmethod
    def input_tensor(rgb: np.ndarray) -> np.ndarray:
        import cv2

        size = MANIFEST["refiner"]["inputSize"]
        resized = cv2.resize(rgb, (size, size), interpolation=cv2.INTER_LINEAR)
        pixels = resized.astype(np.float32) / np.float32(255.0)
        pixels = (pixels - np.array([.485, .456, .406], dtype=np.float32)) / np.array([.229, .224, .225], dtype=np.float32)
        return np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])

    @staticmethod
    def quad_from_mask(mask: np.ndarray):
        import cv2

        contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            return None
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) <= 0:
            return None
        perimeter = cv2.arcLength(contour, True)
        for epsilon in np.arange(.01, .10, .005):
            approx = cv2.approxPolyDP(contour, float(epsilon) * perimeter, True)
            if len(approx) == 4:
                return order_quad(approx.reshape(4, 2))
        return order_quad(cv2.boxPoints(cv2.minAreaRect(contour)))

    def predict(self, rgb: np.ndarray) -> list[dict]:
        import cv2

        height, width = rgb.shape[:2]
        outputs = dict(zip(self.output_names, self.session.run(
            self.output_names, {MANIFEST["refiner"]["input"]["name"]: self.input_tensor(rgb)},
        )))
        if any(list(np.asarray(outputs[name]).shape) != shape for name, shape in MANIFEST["refiner"]["outputs"].items()):
            raise ValueError("Unexpected Cardstream output shape")
        logits = np.asarray(outputs["labels"])[0, :, :-1].astype(np.float64)
        # Upstream uses sigmoid after removing the final no-object column.
        scores = np.exp(-np.logaddexp(0.0, -logits)).max(axis=1)
        predictions = []
        for query in np.argsort(-scores, kind="stable")[:MANIFEST["refiner"]["maxDetections"]]:
            score = float(scores[query])
            if not np.isfinite(score) or score < MANIFEST["refiner"]["confidence"]:
                continue
            small_logits = np.asarray(outputs["masks"])[0, query].astype(np.float32)
            if not np.isfinite(small_logits).all():
                raise ValueError("Nonfinite Cardstream mask")
            # Resize logits before thresholding; resizing binary masks changes
            # the measured edge geometry.
            mask = cv2.resize(small_logits, (width, height), interpolation=cv2.INTER_LINEAR) > 0.0
            quad = self.quad_from_mask(mask)
            if quad is None or not valid_quad(quad):
                cx, cy, box_width, box_height = np.asarray(outputs["dets"])[0, query].astype(np.float64)
                box = np.array([
                    [cx-box_width/2, cy-box_height/2], [cx+box_width/2, cy-box_height/2],
                    [cx+box_width/2, cy+box_height/2], [cx-box_width/2, cy+box_height/2],
                ]) * [width, height]
                quad = order_quad(box)
            if valid_quad(quad):
                predictions.append({"quad": quad, "score": score})
        return predictions
