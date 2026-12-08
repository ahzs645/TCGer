from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from card_geometry.artifacts import MANIFEST
from card_geometry.models import YoloProposer, candidate
from card_geometry.pipeline import GeometryPipeline
from card_geometry.reference_geometry import canonical_round, process_candidates


class Tensor:
    def __init__(self, data):
        self.data = np.asarray(data)
    def detach(self): return self
    def cpu(self): return self
    def numpy(self): return self.data
    def __getitem__(self, key): return Tensor(self.data[key])


class GeometryTests(unittest.TestCase):
    def test_vendored_decoder_matches_pin_and_shared_golden_fixtures(self):
        decoder = ROOT / "card_geometry/reference_geometry.py"
        self.assertEqual(hashlib.sha256(decoder.read_bytes()).hexdigest(), MANIFEST["referenceDecoder"]["sha256"])
        fixtures = ROOT.parents[1] / "tools/card-geometry/fixtures/validation-nms.v1.json"
        if not fixtures.exists():
            self.skipTest("Repository fixture is unavailable in an isolated service package")
        data = json.loads(fixtures.read_text())
        for fixture in data["cases"]:
            with self.subTest(fixture["name"]):
                actual = process_candidates(fixture["candidates"], fixture["config"], data["modelIdentity"])
                self.assertEqual(canonical_round(actual, data["roundingDecimals"]), fixture["expected"])

    def test_yolo_context_bgr_settings_and_coordinate_inverse(self):
        calls = []
        class FakeYolo:
            def predict(self, **kwargs):
                calls.append(kwargs)
                return [SimpleNamespace(
                    keypoints=SimpleNamespace(xy=Tensor([[[202,212],[242,212],[242,262],[202,262]]]), conf=Tensor([[.9,.8,.7,.6]])),
                    boxes=SimpleNamespace(conf=Tensor([.95])),
                )]
        result = YoloProposer(FakeYolo()).predict(Image.new("RGB", (100,100), (10,20,30)))
        call = calls[0]
        self.assertEqual(call["source"].shape, (484,484,3))
        self.assertEqual(call["source"][192,192].tolist(), [30,20,10])
        self.assertEqual(call["source"][0,0].tolist(), [0,0,0])
        self.assertTrue(call["source"].flags.c_contiguous)
        self.assertEqual({k:call[k] for k in ("imgsz","conf","iou","max_det","device")}, {"imgsz":640,"conf":.01,"iou":.99,"max_det":100,"device":"cpu"})
        self.assertEqual(result[0]["corners"][0], {"point":{"x":.1,"y":.2},"confidence":.9})

    def test_predicted_roi_padding_black_exterior_and_native_score(self):
        proposal = candidate([[-.1,.1],[.4,.1],[.4,.8],[-.1,.8]], .95, container="rawCard")
        crops = []
        class Proposer:
            def predict(self, image): return [proposal]
        class Refiner:
            def predict(self, rgb):
                crops.append(rgb.copy())
                return [{"quad":np.array([[5,7],[55,7],[55,77],[5,77]]), "score":.8}]
        result = GeometryPipeline(Proposer(), Refiner()).infer(Image.new("RGB", (100,100), (255,255,255)))
        self.assertEqual(crops[0].shape, (84,60,3))
        self.assertEqual(crops[0][20,0].tolist(), [0,0,0])
        self.assertEqual(crops[0][20,20].tolist(), [255,255,255])
        self.assertEqual(result["detections"][0]["confidence"], .8)
        self.assertEqual(result["detections"][0]["quad"][0], {"x":-.1,"y":.1})
        self.assertFalse(result["printedOrientationKnown"])
        self.assertEqual(result["models"]["proposalSha256"], MANIFEST["proposal"]["sha256"])
        self.assertEqual(result["models"]["refinerSha256"], MANIFEST["refiner"]["sha256"])

    def test_refiner_abstention_never_returns_the_yolo_proposal(self):
        class Proposer:
            def predict(self, image): return [candidate([[.1,.1],[.5,.1],[.5,.7],[.1,.7]], .9)]
        class Refiner:
            def predict(self, rgb): return []
        result = GeometryPipeline(Proposer(), Refiner()).infer(Image.new("RGB", (100,100)))
        self.assertEqual(result["detections"], [])

    def test_final_nms_keeps_one_refinement_for_a_duplicate_query(self):
        class Proposer:
            def predict(self, image): return [candidate([[.1,.1],[.5,.1],[.5,.7],[.1,.7]], .9)]
        class Refiner:
            def predict(self, rgb):
                quad = np.array([[5,7],[40,7],[40,60],[5,60]])
                return [{"quad":quad,"score":.8},{"quad":quad,"score":.9}]
        result = GeometryPipeline(Proposer(), Refiner()).infer(Image.new("RGB", (100,100)))
        self.assertEqual(len(result["detections"]), 1)
        self.assertEqual(result["detections"][0]["confidence"], .9)

    def test_final_output_cap_retains_top100_across_proposals_after_nms(self):
        class Proposer:
            def predict(self, image):
                return [candidate([[.05,.05],[.45,.05],[.45,.95],[.05,.95]], .99),
                        candidate([[.55,.05],[.95,.05],[.95,.95],[.55,.95]], .98)]
        class Refiner:
            call = 0
            def predict(self, rgb):
                call = self.call
                self.call += 1
                outputs = []
                for index in range(51):
                    x, y = 40 + (index%5)*70, 90 + (index//5)*80
                    quad = np.array([[x,y],[x+30,y],[x+30,y+40],[x,y+40]])
                    outputs.append({"quad":quad,"score":.999-index*.001-call*.06})
                return outputs
        result = GeometryPipeline(Proposer(), Refiner()).infer(Image.new("RGB", (1000,1000)))
        detections = result["detections"]
        self.assertEqual(len(detections), 100)
        self.assertEqual([d["id"] for d in detections], [f"card-{i}" for i in range(100)])
        scores = [d["confidence"] for d in detections]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertAlmostEqual(scores[-1], .891)


if __name__ == "__main__":
    unittest.main()
