"""Measured YOLO proposals → Cardstream ROI refinement → shared quad NMS."""

from __future__ import annotations

from pathlib import Path
from time import perf_counter

import numpy as np
from PIL import Image

from .artifacts import MANIFEST, PIPELINE
from .models import CardstreamRefiner, YoloProposer, candidate
from .reference_geometry import process_candidates


class GeometryPipeline:
    def __init__(self, proposer, refiner):
        self.proposer = proposer
        self.refiner = refiner

    @classmethod
    def load(cls, cache_dir: Path, threads: int):
        proposer = YoloProposer.load(cache_dir, threads)
        refiner = CardstreamRefiner.load(cache_dir, threads)
        # Exercise both graphs before reporting readiness. Warmup contains no
        # user image and is excluded from per-capture inference timings.
        proposer.predict(Image.new("RGB", (640, 640)))
        refiner.predict(np.zeros((312, 312, 3), dtype=np.uint8))
        return cls(proposer, refiner)

    def infer(self, image: Image.Image) -> dict:
        start = perf_counter()
        width, height = image.size
        proposal_identity = {"releaseVersion": 1, "artifactSha256": MANIFEST["proposal"]["sha256"]}
        proposals = process_candidates(self.proposer.predict(image), MANIFEST["decoder"], proposal_identity)
        proposal_end = perf_counter()
        refinements = []
        for proposal in proposals:
            points = np.array([
                [corner["point"]["x"] * width, corner["point"]["y"] * height]
                for corner in proposal["corners"]
            ])
            lo, hi = points.min(axis=0), points.max(axis=0)
            padding = MANIFEST["refiner"]["roiPaddingFraction"] * (hi-lo)
            left, top = np.floor(lo-padding).astype(int)
            right, bottom = np.ceil(hi+padding).astype(int)
            if right <= left or bottom <= top:
                continue
            # Preserve the benchmark's outside-frame black padding. Do not
            # clip a crop to the image or substitute the YOLO quad on abstention.
            crop = np.asarray(image.crop((left, top, right, bottom)).convert("RGB"))
            for prediction in self.refiner.predict(crop):
                points = (np.asarray(prediction["quad"], dtype=np.float64) + [left, top]) / [width, height]
                score = float(prediction["score"])
                if points.shape != (4, 2) or not np.isfinite(points).all() or not np.isfinite(score):
                    raise ValueError("Malformed refiner output")
                signed = np.sum(points[:, 0]*np.roll(points[:, 1], -1)-np.roll(points[:, 0], -1)*points[:, 1])
                if signed < 0:
                    points = points[[0, 3, 2, 1]]
                refinements.append(candidate(points, min(1.0, max(0.0, score))))
        decoder = {**MANIFEST["decoder"], "minimumConfidence": 0.0}
        refiner_identity = {"releaseVersion": 1, "artifactSha256": MANIFEST["refiner"]["sha256"]}
        # The wire contract is bounded to 100 results. NMS already ranks by
        # confidence with stable ties, so this retains the strongest quads.
        results = process_candidates(refinements, decoder, refiner_identity)[:MANIFEST["maxReturnedDetections"]]
        end = perf_counter()
        return {
            "schemaVersion": 1, "pipeline": PIPELINE,
            "image": {"width": width, "height": height},
            "detections": [
                {"id": f"card-{index}", "confidence": float(result["confidence"]),
                 "quad": [corner["point"] for corner in result["corners"]]}
                for index, result in enumerate(results)
            ],
            "timings": {
                "proposalMs": (proposal_end-start)*1000,
                "refinementMs": (end-proposal_end)*1000,
                "totalMs": (end-start)*1000,
            },
            "models": {
                "proposalSha256": MANIFEST["proposal"]["sha256"],
                "refinerSha256": MANIFEST["refiner"]["sha256"],
            },
            "printedOrientationKnown": False,
        }
