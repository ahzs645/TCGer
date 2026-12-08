#!/usr/bin/env python3
"""Read-only cloud validation of the actual production model pair.

Run only on the cloud worker. Model and evaluation-image bytes never enter the
checkout or logs. No upload, training, or repository mutation is performed.
The bundled reference files are the existing benchmark implementations, not
another copy of the production service under test.
"""

from __future__ import annotations

import ast
import collections
import copy
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path, PurePosixPath
import sys
import time
import types
from typing import Any

import numpy as np
from PIL import Image
from huggingface_hub import hf_hub_download
from huggingface_hub.errors import RemoteEntryNotFoundError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from card_geometry.artifacts import MANIFEST, sha256_file
from card_geometry.pipeline import GeometryPipeline
from card_geometry import reference_geometry
from card_geometry.reference_geometry import process_candidates, quad_iou


def emit(name, value):
    print(name + " " + json.dumps(value, sort_keys=True, allow_nan=False), flush=True)


def function_subset(path, names, globals):
    """Execute original inference definitions without importing training code."""
    tree = ast.parse(path.read_text())
    definitions = [node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in names]
    if {node.name for node in definitions} != set(names):
        raise ValueError("Reference source definitions changed")
    module = ast.Module(body=[ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0)] + definitions, type_ignores=[])
    ast.fix_missing_locations(module)
    exec(compile(module, str(path), "exec"), globals)
    return globals


def points(result):
    return [(c["point"]["x"], c["point"]["y"]) for c in result["corners"]]


def proposal_agreement(actual, saved):
    pairs = sorted([(quad_iou(points(a), points(b)), i, j) for i,a in enumerate(actual) for j,b in enumerate(saved)], reverse=True)
    used_a, used_b, overlaps = set(), set(), []
    for overlap, i, j in pairs:
        if i in used_a or j in used_b or overlap <= 0:
            continue
        used_a.add(i)
        used_b.add(j)
        overlaps.append(overlap)
    return {"live":len(actual),"saved":len(saved),"matchedAt099":sum(x >= .99 for x in overlaps),
            "matchedAt095":sum(x >= .95 for x in overlaps),"assignedIoUSum":sum(overlaps)}


def transport_path(relative, directories):
    path = PurePosixPath(relative)
    if path.is_absolute() or ".." in path.parts:
        raise ValueError("Invalid evaluation path")
    if path.parts[0] in directories:
        if len(path.parts) != 2:
            raise ValueError("Unexpected transport source path")
        shard = hashlib.sha256(relative.encode()).hexdigest()[:2]
        return str(PurePosixPath(path.parts[0], shard, path.parts[1]))
    return relative


def main():
    reference = ROOT / "validation/reference"
    config = json.loads((reference / "contract.json").read_text())
    sys.path.insert(0, str(reference))
    # The existing benchmark's dependency-free decoder has the same pinned
    # bytes as the production vendor; its import remains unchanged.
    sys.modules["reference_geometry"] = reference_geometry
    from adapters_extra import CardstreamAdapter

    start = time.perf_counter()
    pipeline = GeometryPipeline.load(Path(os.environ.get("CARD_GEOMETRY_CACHE_DIR", "/tmp/card-geometry-models")), 2)
    emit("MODELS_READY", {"initializationSeconds":time.perf_counter()-start,
        "proposalSha256":MANIFEST["proposal"]["sha256"],"refinerSha256":MANIFEST["refiner"]["sha256"],
        "inputs":[{"name":v.name,"shape":v.shape,"type":v.type} for v in pipeline.refiner.session.get_inputs()],
        "outputs":[{"name":v.name,"shape":v.shape,"type":v.type} for v in pipeline.refiner.session.get_outputs()]})

    yolo_globals = function_subset(reference / "evaluate_geometry_candidate.py", {"Predictor","candidate_result","source_point"},
        {"np":np,"Image":Image,"Path":Path,"Any":Any,"YOLO_INPUT_COLORS":("bgr","rgb"),
         "CONTEXT_MARGIN":{"left":192,"top":192,"right":192,"bottom":192}})
    original = yolo_globals["Predictor"].__new__(yolo_globals["Predictor"])
    original.model, original.resolution = pipeline.proposer.model, 640
    benchmark = function_subset(reference / "run_benchmark.py", {"refine_baseline","canonical_results"},
        {"np":np,"copy":copy,"math":math,"CONFIG":config})
    adapter = CardstreamAdapter(confidence=.5, max_detections=100, num_threads=2)
    adapter.session = pipeline.refiner.session
    adapter.input_name, adapter.input_size = "input", 312
    adapter.output_names = [o.name for o in adapter.session.get_outputs()]

    spec = config["releases"]["real"]
    def download(relative):
        return Path(hf_hub_download(repo_id=spec["datasetRepo"], repo_type="dataset", revision=spec["datasetRevision"],
                    filename=spec["releasePath"] + "/" + relative, token=os.environ.get("HF_TOKEN")))
    manifest_path = download("manifest.json")
    if sha256_file(manifest_path) != spec["manifestSha256"]:
        raise ValueError("Evaluation manifest hash mismatch")
    manifest = json.loads(manifest_path.read_text())
    try:
        layout = json.loads(download("_transport-layout.v1.json").read_text())
    except RemoteEntryNotFoundError:
        # Some pinned releases already use canonical paths; only transport-
        # sharded releases contain the optional layout descriptor.
        layout = {"algorithm":"sha256-relative-path-prefix","prefixLength":2,"directories":[]}
    if layout["algorithm"] != "sha256-relative-path-prefix" or layout["prefixLength"] != 2:
        raise ValueError("Unexpected release transport")
    baseline_pin = config["baseline"]["files"]["real-v3.predictions.jsonl"]
    saved_path = Path(hf_hub_download(config["baseline"]["modelRepo"], filename=baseline_pin["path"], revision=config["baseline"]["modelRevision"], token=os.environ.get("HF_TOKEN")))
    if sha256_file(saved_path) != baseline_pin["sha256"]:
        raise ValueError("Saved proposal hash mismatch")
    saved = {row["recordId"]:row["results"] for row in map(json.loads, saved_path.read_text().splitlines())}
    scenes = collections.defaultdict(list)
    for entry in manifest["records"]:
        if len(scenes[entry["sceneSlice"]]) < 3:
            scenes[entry["sceneSlice"]].append(entry)
    # Round-robin gives every scene a turn before adding its second example.
    selected = [rows[i] for i in range(3) for rows in scenes.values() if len(rows)>i][:24]
    totals = collections.Counter()
    scene_totals = collections.defaultdict(collections.Counter)
    timings = []
    maximum_difference = 0.0
    http_checked = False
    for index, entry in enumerate(selected):
        record_path = download(transport_path(entry["path"], layout["directories"]))
        record = json.loads(record_path.read_text())
        image_spec = record["source"]
        image_path = download(transport_path(image_spec["path"], layout["directories"]))
        image_hash = next(item["sha256"] for item in entry["images"] if item["path"] == image_spec["path"])
        if sha256_file(image_path) != image_hash:
            raise ValueError("Evaluation image hash mismatch")
        with Image.open(image_path) as opened:
            orientation = opened.getexif().get(274, 1)
            image = opened.convert("RGB")  # Stored pixels match the frozen benchmark.
        width,height = image.size
        if [width,height] != [image_spec["width"],image_spec["height"]]:
            raise ValueError("Source dimensions changed")
        live = process_candidates(pipeline.proposer.predict(image), MANIFEST["decoder"], {"releaseVersion":1,"artifactSha256":MANIFEST["proposal"]["sha256"]})
        padded = Image.new("RGB",(width+384,height+384))
        padded.paste(image,(192,192))
        expected_proposals = process_candidates(original.predict_yolo(padded,width,height), config["decoderConfig"], {"releaseVersion":1,"artifactSha256":MANIFEST["proposal"]["sha256"]})
        if live != expected_proposals:
            raise AssertionError("Production proposal path differs from original evaluated source")
        expected = benchmark["canonical_results"](benchmark["refine_baseline"](adapter,image,live),width,height,MANIFEST["refiner"]["sha256"])
        actual = pipeline.infer(image)
        if len(actual["detections"]) != len(expected):
            raise AssertionError("Production refinement detection count differs from measured adapter")
        for got,want in zip(actual["detections"],expected):
            got_points = np.array([[p["x"],p["y"]] for p in got["quad"]])
            difference = float(np.max(np.abs(got_points-np.asarray(points(want)))))
            maximum_difference = max(maximum_difference,difference)
            if difference > 1e-9 or abs(got["confidence"]-want["confidence"]) > 1e-12:
                raise AssertionError("Production refinement differs from measured adapter")
        agreement = proposal_agreement(live,saved[entry["recordId"]])
        values = {**agreement,"images":1,"refined":len(actual["detections"]),"nonIdentityExif":int(orientation not in (None,1)),
                  "returnedAtOutputLimit":int(len(actual["detections"]) >= MANIFEST.get("maxReturnedDetections",100))}
        totals.update(values)
        scene_totals[entry["sceneSlice"]].update(values)
        timings.append(actual["timings"]["totalMs"])
        if not http_checked:
            from app import create_app
            from card_geometry.runtime import Runtime, Settings
            from fastapi.testclient import TestClient
            settings = Settings(token="cloud-smoke-internal-token")
            runtime = Runtime(settings, loader=lambda *_:pipeline)
            runtime._initialize()
            client = TestClient(create_app(runtime,settings))
            response = client.post("/v1/geometry", content=image_path.read_bytes(), headers={"Content-Type":"application/octet-stream","Authorization":"Bearer cloud-smoke-internal-token"})
            if response.status_code != 200:
                raise AssertionError("Production HTTP model inference failed")
            body = response.json()
            expected_size = (height,width) if orientation in (5,6,7,8) else (width,height)
            if body["image"] != {"width":expected_size[0],"height":expected_size[1]} or body["printedOrientationKnown"] is not False:
                raise AssertionError("Production HTTP response coordinates are inconsistent")
            http_checked = True
        emit("SCENE_CHECKED", {"index":index,"scene":entry["sceneSlice"],"savedProposals":agreement["saved"],"liveProposals":agreement["live"],"refined":len(actual["detections"]),"totalMs":actual["timings"]["totalMs"]})
    summary = {"schemaVersion":1,"pipeline":MANIFEST["pipeline"],"status":"passed","datasetRevision":spec["datasetRevision"],
        "selection":"up to three records per scene in manifest order, round-robin, capped at 24; no label-based selection",
        "totals":dict(totals),"byScene":{k:dict(v) for k,v in scene_totals.items()},
        "productionVsOriginalProposalExact":True,"productionVsBenchmarkMaximumNormalizedCornerDifference":maximum_difference,
        "liveHttpInferencePassed":http_checked,"pipelineLatencyMs":{"median":float(np.median(timings)),"p95":float(np.percentile(timings,95)),"maximum":max(timings)},
        "versions":{name:importlib.metadata.version(name) for name in ["numpy","Pillow","torch","torchvision","ultralytics","opencv-python","onnxruntime","fastapi","uvicorn"]},
        "models":{"proposalSha256":MANIFEST["proposal"]["sha256"],"refinerSha256":MANIFEST["refiner"]["sha256"]},
        "limitations":["Sample validates runtime equivalence, not a new full-corpus accuracy benchmark.","Stored-pixel comparison follows benchmark; HTTP additionally applies EXIF transpose.","CPU live proposals can have small numerical differences from saved GPU proposals."]}
    emit("VALIDATION_SUMMARY",summary)


if __name__ == "__main__":
    main()
