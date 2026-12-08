#!/usr/bin/env python3
"""Inference-only comparison of pinned external outline models on HF Jobs.

All images/checkpoints remain on the cloud worker. No training or promotion.
Reference labels are read only by the scorer, never by model inference or ROI
selection. Compact predictions and complete summary JSON are emitted to private
job logs so a read-repos OAuth connection can recover results without Hub writes.
"""
from __future__ import annotations

import argparse
import base64
import collections
import copy
import gc
import gzip
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import sys
import tarfile
import time
import traceback

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
CONFIG = json.loads((HERE / "contract.json").read_text())
OUTPUT_SCHEMA = "tcger-external-outline-comparison-v1"
MODELS = ("cardcorpus", "corndog", "cardstream", "docquadnet", "doccornernet")
REFINERS = {"corndog", "docquadnet", "doccornernet"}
EXPECTED_BASELINE = {
    "real": {"matches": 677, "tight": 521, "extra": 47, "duplicate": 2},
    "synthetic": {"matches": 3372, "tight": 2518, "extra": 843, "duplicate": 22},
}


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as f:
        for part in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(part)
    return digest.hexdigest()


def dump(path, value):
    Path(path).write_text(json.dumps(value, indent=2, sort_keys=True, default=str, allow_nan=False) + "\n")


def event(name, value):
    print(name + " " + json.dumps(value, sort_keys=True, default=str, allow_nan=False), flush=True)


def emit_artifact(name, content):
    """A hash-checked, lossless log transport; no raw image data is included."""
    if isinstance(content, str):
        content = content.encode()
    packed = gzip.compress(content, compresslevel=9, mtime=0)
    encoded = base64.b64encode(packed).decode()
    chunks = [encoded[i:i+16000] for i in range(0, len(encoded), 16000)]
    event("ARTIFACT_BEGIN", {"name": name, "bytes": len(content), "gzipBytes": len(packed),
          "sha256": hashlib.sha256(content).hexdigest(), "chunks": len(chunks)})
    for index, chunk in enumerate(chunks):
        event("ARTIFACT_CHUNK", {"name": name, "index": index, "data": chunk})
    event("ARTIFACT_END", {"name": name})


def bootstrap(work):
    from huggingface_hub import hf_hub_download
    spec = CONFIG["toolingArchive"]
    archive = Path(hf_hub_download(spec["repo"], filename=spec["path"], revision=spec["revision"]))
    if sha256(archive) != spec["sha256"]:
        raise RuntimeError("Historical scorer archive hash mismatch")
    source = work / "source"
    source.mkdir(exist_ok=False)
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar.getmembers():
            destination = (source / member.name).resolve()
            if not destination.is_relative_to(source.resolve()) or member.issym() or member.islnk():
                raise RuntimeError("Unsafe archive member")
        tar.extractall(source)
    sys.path.insert(0, str(source / "tools/card-geometry"))
    return source


def prepare_releases(work):
    from huggingface_hub import hf_hub_download
    from run_card_geometry_hf_job import _download_evaluation_release
    from benchmark_geometry import load_release, load_predictions
    token = os.environ.get("HF_TOKEN")
    releases = {}
    for name, spec in CONFIG["releases"].items():
        event("DATA_DOWNLOAD", {"release": name, "corpusHash": spec["corpusHash"]})
        root = _download_evaluation_release(spec, token, work, name)
        if sha256(root / "manifest.json") != spec["manifestSha256"]:
            raise RuntimeError("Manifest byte hash mismatch: " + name)
        manifest, policy, truths = load_release(root)
        if len(manifest["records"]) != spec["records"] or len(truths) != spec["truthInstances"]:
            raise RuntimeError("Unexpected release counts: " + name)
        filename = "real-v3.predictions.jsonl" if name == "real" else "synthetic-duel-field.predictions.jsonl"
        baseline = CONFIG["baseline"]
        artifact = baseline["files"][filename]
        prediction_path = Path(hf_hub_download(baseline["modelRepo"], filename=artifact["path"], revision=baseline["modelRevision"]))
        if sha256(prediction_path) != artifact["sha256"]:
            raise RuntimeError("Baseline predictions hash mismatch: " + name)
        _, baseline_rows = load_predictions(prediction_path, {r["recordId"] for r in manifest["records"]})
        releases[name] = {"root": root, "manifest": manifest, "policy": policy, "truths": truths,
                          "baseline": baseline_rows, "baselinePath": prediction_path}
        event("DATA_READY", {"release": name, "records": len(manifest["records"]), "truths": len(truths)})
    return releases


def human_corners(truth):
    corners = truth.instance.get("corners", [])
    return len(corners) == 4 and all(c.get("coordinateKnown") and c.get("cornerSource") == "human" for c in corners)


def quality_slices(truths, rows, metric_eligible_corner_sources):
    """Assign globally per image, then slice; zero IoU for every missed target.

    Separate from the historical greedy >=.5 primary matcher's counts.
    Geometric corner error permits cyclic starts, never reversed winding.
    """
    from scipy.optimize import linear_sum_assignment
    from benchmark_geometry import _prediction, _iou, distribution
    by_record = collections.defaultdict(list)
    for truth in truths:
        if truth.geometry is not None:
            by_record[truth.record_id].append(truth)
    eligible_sources = set(metric_eligible_corner_sources)
    groups = collections.defaultdict(lambda: {"ious": [], "cornerErrors": [], "cornerErrorEligibleTargets": 0,
                                               "cornerErrorMatchedTargets": 0})
    for record_id, targets in by_record.items():
        predictions = [_prediction(value, index) for index, value in enumerate(rows[record_id])]
        assigned = {}
        if predictions:
            matrix = np.asarray([[_iou(t, p) for p in predictions] for t in targets], dtype=np.float64)
            ri, ci = linear_sum_assignment(matrix, maximize=True)
            assigned = {int(r): (float(matrix[r, c]), predictions[c]) for r, c in zip(ri, ci) if matrix[r, c] > 0}
        for index, truth in enumerate(targets):
            overlap, prediction = assigned.get(index, (0.0, None))
            annotation = "humanCorners" if human_corners(truth) else "otherReferences"
            keys = ["all", annotation, "scene:" + truth.scene_slice]
            corners = truth.instance.get("corners", [])
            complete = len(corners) == 4 and all(c.get("coordinateKnown") for c in corners)
            # Imported mask-fit corners are useful secondary overlap references,
            # but are not independent ground truth for corner-error precision.
            corner_error_eligible = complete and all(c.get("cornerSource") in eligible_sources for c in corners)
            if complete:
                outside = any(not 0 <= c["point"][axis] <= 1 for c in corners for axis in ("x", "y"))
                keys.append("outsideFrame" if outside else "insideFrame")
            error = None
            if corner_error_eligible and overlap >= 0.5 and prediction is not None:
                scale = np.array([truth.width, truth.height], dtype=float)
                actual = np.array([[c["point"]["x"], c["point"]["y"]] for c in corners]) * scale
                predicted = np.array(prediction.quad) * scale
                denominator = np.linalg.norm(actual - np.roll(actual, -1, axis=0), axis=1).mean()
                if denominator > 0:
                    alternatives = [np.linalg.norm(actual - np.roll(predicted, k, axis=0), axis=1) / denominator for k in range(4)]
                    error = min(alternatives, key=lambda x: float(x.mean()))
            for key in keys:
                groups[key]["ious"].append(overlap)
                groups[key]["cornerErrorEligibleTargets"] += int(corner_error_eligible)
                if error is not None:
                    groups[key]["cornerErrors"].extend(error.tolist())
                    groups[key]["cornerErrorMatchedTargets"] += 1
    return {key: {"targets": len(v["ious"]), "found": sum(x >= .5 for x in v["ious"]),
                  "tight": sum(x >= .9 for x in v["ious"]), "assignedIoU": distribution(v["ious"]),
                  "cornerErrorEligibleTargets": v["cornerErrorEligibleTargets"],
                  "cornerErrorMatchedTargets": v["cornerErrorMatchedTargets"],
                  "cyclicNormalizedCornerErrorOnFound": distribution(v["cornerErrors"])}
            for key, v in sorted(groups.items())}


def score(release, rows):
    from benchmark_geometry import evaluate
    primary = evaluate(manifest=release["manifest"], policy=release["policy"], truths=release["truths"], prediction_rows=rows)
    return {"primary": primary, "annotationQuality": quality_slices(release["truths"], rows, release["policy"]["metricEligibleCornerSources"])}


def canonical_results(raw, width, height, weight_sha):
    from reference_geometry import process_candidates
    candidates = []
    for item in raw:
        quad = np.asarray(item["quad"], dtype=float)
        confidence = float(item["score"])
        if quad.shape != (4, 2) or not np.isfinite(quad).all() or not math.isfinite(confidence):
            raise ValueError("Nonfinite or malformed model output")
        points = quad / np.array([width, height])
        # Starting corner can be unknown. Normalize winding only, not a printed
        # orientation or a ground-truth-dependent corner correspondence.
        signed = np.sum(points[:, 0]*np.roll(points[:, 1], -1)-np.roll(points[:, 0], -1)*points[:, 1])
        if signed < 0:
            points = points[[0, 3, 2, 1]]
        confidence = min(1.0, max(0.0, confidence))
        candidates.append({"corners": [{"point": {"x": float(x), "y": float(y)}, "confidence": confidence} for x, y in points],
                           "confidence": confidence, "cornerOrderConfidence": None, "side": "unknown", "container": "unknown"})
    decoder = copy.deepcopy(CONFIG["decoderConfig"])
    # Scores have different meanings. Preserve native model gates; apply only
    # common structural validation and NMS after those gates.
    decoder["minimumConfidence"] = 0.0
    return process_candidates(candidates, decoder, {"releaseVersion": 1, "artifactSha256": weight_sha})


def refine_baseline(adapter, image, baseline):
    width, height = image.size
    output = []
    for detection in baseline:
        points = np.array([[c["point"]["x"]*width, c["point"]["y"]*height] for c in detection["corners"]])
        lo, hi = points.min(axis=0), points.max(axis=0)
        padding = .10 * (hi-lo)
        left, top = np.floor(lo-padding).astype(int)
        right, bottom = np.ceil(hi+padding).astype(int)
        if right <= left or bottom <= top:
            continue
        # PIL crop pads exterior regions black; no ground-truth or labels enter.
        crop = np.asarray(image.crop((left, top, right, bottom)).convert("RGB"))
        for item in adapter.predict(crop):
            mapped = dict(item)
            mapped["quad"] = (np.asarray(item["quad"]) + np.array([left, top])).tolist()
            # Refiner native score is retained; no extra confidence gate/fallback.
            output.append(mapped)
    return output


def adapter_factory(name):
    from adapters_primary import CardCorpusQuadDetAdapter, DocCornerNetAdapter
    from adapters_extra import CorndogAdapter, CardstreamAdapter, DocQuadNetAdapter
    factories = {
        "cardcorpus": lambda: CardCorpusQuadDetAdapter(device="cpu"),
        "doccornernet": lambda: DocCornerNetAdapter(device="cpu", confidence_threshold=0.0),
        "corndog": lambda: CorndogAdapter(min_sharpness=.02, num_threads=2),
        "cardstream": lambda: CardstreamAdapter(confidence=.5, max_detections=100, num_threads=2),
        "docquadnet": lambda: DocQuadNetAdapter(min_score=0.0, num_threads=2),
    }
    return factories[name]()


def identity(adapter):
    metadata = getattr(adapter, "metadata", None) or getattr(adapter, "provenance", {})
    for field in ("checkpoint_sha256", "onnx_sha256", "sha256", "weights_sha256"):
        value = metadata.get(field)
        if isinstance(value, str) and len(value) == 64:
            return metadata, value
    raise RuntimeError("Adapter has no measured/verified artifact identity")


def compact_predictions(rows):
    return [[record_id, [[r["confidence"], *[v for c in r["corners"] for v in (c["point"]["x"], c["point"]["y"])]] for r in results]]
            for record_id, results in sorted(rows.items())]


def run_model(name, releases, work, output, smoke=False):
    from benchmark_geometry import load_predictions, distribution
    started = time.perf_counter()
    adapter = adapter_factory(name).initialize(str(work / "cache"))
    metadata, weight_sha = identity(adapter)
    event("MODEL_READY", {"model": name, "artifactSha256": weight_sha, "initSeconds": time.perf_counter()-started})
    result = {"status": "completed", "provenance": metadata, "releases": {}}
    modes = ["full", "baseline-roi"] if name in REFINERS else ["full"]
    for release_name, release in releases.items():
        entries = release["manifest"]["records"]
        if smoke:
            selected = {}
            for entry in entries:
                selected.setdefault(entry["sceneSlice"], entry)
            entries = list(selected.values())[:8]
        rows = {mode: {} for mode in modes}
        timings = {mode: [] for mode in modes}
        diagnostics = {mode: collections.Counter() for mode in modes}
        for index, entry in enumerate(entries):
            record = json.loads((release["root"] / entry["path"]).read_text())
            with Image.open(release["root"] / record["source"]["path"]) as opened:
                image = opened.convert("RGB")
            width, height = image.size
            if [width, height] != [record["source"]["width"], record["source"]["height"]]:
                raise RuntimeError("Decoded dimensions differ from canonical source")
            rgb = np.asarray(image)
            if index == 0:
                adapter.predict(rgb)  # untimed warmup, no label-based selection
            for mode in modes:
                t0 = time.perf_counter()
                raw = adapter.predict(rgb) if mode == "full" else refine_baseline(adapter, image, release["baseline"][entry["recordId"]])
                predictions = canonical_results(raw, width, height, weight_sha)
                timings[mode].append(time.perf_counter()-t0)
                rows[mode][entry["recordId"]] = predictions
                diagnostics[mode]["rawPredictions"] += len(raw)
                diagnostics[mode]["keptPredictions"] += len(predictions)
                for item in raw:
                    meta = item.get("metadata", {})
                    if meta.get("fallback"):
                        diagnostics[mode]["upstreamGeometryFallback"] += 1
                    if "geometry_kind" in meta:
                        diagnostics[mode]["geometry:"+meta["geometry_kind"]] += 1
            if (index+1) % 100 == 0 or index+1 == len(entries):
                event("PROGRESS", {"model": name, "release": release_name, "done": index+1, "total": len(entries)})
        result["releases"][release_name] = {}
        for mode in modes:
            localizer = "external." + name + "." + mode
            prediction_file = output / (localizer+"."+release_name+".predictions.jsonl")
            with prediction_file.open("w") as f:
                for record_id, predictions in rows[mode].items():
                    f.write(json.dumps({"recordId": record_id, "localizerId": localizer, "results": predictions}, separators=(",", ":"), allow_nan=False)+"\n")
            expected = {e["recordId"] for e in entries}
            _, validated = load_predictions(prediction_file, expected)
            report = {"predictionsSha256": sha256(prediction_file), "diagnostics": dict(diagnostics[mode]),
                      "latencySecondsPerPhoto": distribution(timings[mode]), "records": len(entries),
                      "printedOrientation": "unsupported; geometric clockwise ordering only"}
            if not smoke:
                report.update(score(release, validated))
            result["releases"][release_name][mode] = report
            dump(output/(localizer+"."+release_name+".report.json"), report)
            compact = {"schema": "tcger-compact-corner-predictions-v1", "localizerId": localizer,
                       "corpusHash": CONFIG["releases"][release_name]["corpusHash"], "artifactSha256": weight_sha,
                       "columns": ["confidence", "x0", "y0", "x1", "y1", "x2", "y2", "x3", "y3"],
                       "rows": compact_predictions(validated)}
            emit_artifact(localizer+"."+release_name+".compact.json", json.dumps(compact, separators=(",", ":")))
            event("SCORE", {"model": name, "mode": mode, "release": release_name,
                  "metrics": report.get("primary", {}).get("detection", {}).get("overall"), "diagnostics": report["diagnostics"]})
    result["wallSeconds"] = time.perf_counter()-started
    del adapter
    gc.collect()
    return result


def render_preview(release, output, results):
    """Small private diagnostic sheet; never commit source photographs to Git."""
    from PIL import ImageDraw
    chosen = {}
    for entry in release["manifest"]["records"]:
        chosen.setdefault(entry["sceneSlice"], entry)
    entries = list(chosen.values())[:5]
    variants = [("YOLO11s saved baseline", release["baseline"])]
    for name, model in results["models"].items():
        if model["status"] != "completed":
            continue
        path = output / ("external."+name+".full.real.predictions.jsonl")
        if path.is_file():
            rows = {r["recordId"]: r["results"] for r in map(json.loads, path.read_text().splitlines())}
            variants.append((name+" full image", rows))
    cell_w, cell_h = 300, 290
    sheet = Image.new("RGB", (cell_w*len(entries), cell_h*len(variants)), "#18202a")
    for row_index, (name, predictions) in enumerate(variants):
        for column, entry in enumerate(entries):
            record = json.loads((release["root"] / entry["path"]).read_text())
            with Image.open(release["root"] / record["source"]["path"]) as image:
                thumb = image.convert("RGB")
            thumb.thumbnail((cell_w-12, cell_h-42))
            draw = ImageDraw.Draw(thumb)
            for instance in record["instances"]:
                corners = instance.get("corners", [])
                if len(corners) == 4 and all(c.get("coordinateKnown") for c in corners):
                    pts = [(c["point"]["x"]*thumb.width, c["point"]["y"]*thumb.height) for c in corners]
                    draw.line(pts+[pts[0]], fill="#ffd34e", width=2)
            for prediction in predictions.get(entry["recordId"], []):
                pts = [(c["point"]["x"]*thumb.width, c["point"]["y"]*thumb.height) for c in prediction["corners"]]
                draw.line(pts+[pts[0]], fill="#00e5ff", width=2)
            x, y = column*cell_w, row_index*cell_h
            sheet.paste(thumb, (x+6, y+36))
            label = ImageDraw.Draw(sheet)
            label.text((x+6, y+5), name, fill="white")
            label.text((x+6, y+19), entry["sceneSlice"], fill="#b8c7d8")
    path = output / "private-comparison-preview-real.jpg"
    sheet.save(path, quality=83)
    emit_artifact(path.name, path.read_bytes())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", default="/work/tcger-external")
    parser.add_argument("--models", nargs="+", choices=MODELS, default=list(MODELS))
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args()
    import cv2
    import torch
    cv2.setNumThreads(2)
    torch.set_num_threads(2)
    torch.set_num_interop_threads(1)
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    output = work / "results"
    output.mkdir(exist_ok=True)
    start = time.perf_counter()
    bootstrap(work)
    results = {"schema": OUTPUT_SCHEMA, "runKind": "smoke" if args.smoke else "full-inference",
               "contract": CONFIG, "jobId": os.environ.get("HF_JOB_ID", os.environ.get("JOB_ID")),
               "protocol": {"imageCoordinates": "stored RGB pixels, no EXIF transpose", "threadsPerRuntime": 2,
                   "nativeConfidenceGates": True, "commonMinimumConfidence": 0.0,
                   "roi": "saved baseline predicted quad bounds, 10% padding per side, black outside image; no truth crops or fallback",
                   "orientation": "geometric corners; cyclic normalized error is separate from printed-order legacy metrics",
                   "docquadnetScope": "NCNN refined heatmap corners; not full MakeACopy application"},
               "runtime": {"python": platform.python_version(), "platform": platform.platform(),
                   "packages": {d.metadata["Name"]: d.version for d in importlib.metadata.distributions()}},
               "baseline": {}, "models": {}}
    event("PROTOCOL", {"models": args.models, "kind": results["runKind"], "scorerRevision": CONFIG["toolingArchive"]["toolingRevision"], **results["protocol"]})
    releases = prepare_releases(work)
    for name, release in releases.items():
        report = score(release, release["baseline"])
        overall = report["primary"]["detection"]["overall"]
        expected = EXPECTED_BASELINE[name]
        actual = {"matches": overall["matches"], "tight": round(overall["recall@0.9"]*overall["truthInstances"]),
                  "extra": overall["extra"], "duplicate": overall["duplicate"]}
        if actual != expected:
            raise RuntimeError(f"Baseline scorer parity failed for {name}: {actual} != {expected}")
        results["baseline"][name] = report
        event("BASELINE_PARITY", {"release": name, **actual})
    for name in args.models:
        try:
            results["models"][name] = run_model(name, releases, work, output, args.smoke)
        except Exception as error:
            results["models"][name] = {"status": "failed", "error": str(error), "traceback": traceback.format_exc()}
            event("MODEL_FAILED", {"model": name, **results["models"][name]})
        dump(output/"summary.json", results)
        emit_artifact("checkpoint-summary-"+name+".json", json.dumps(results, separators=(",", ":"), default=str))
    results["wallSeconds"] = time.perf_counter()-start
    results["status"] = "completed" if all(m["status"] == "completed" for m in results["models"].values()) else "partial"
    render_preview(releases["real"], output, results)
    dump(output/"summary.json", results)
    emit_artifact("summary.json", json.dumps(results, separators=(",", ":"), default=str))
    event("BENCHMARK_FINISHED", {"status": results["status"], "models": {k:v["status"] for k,v in results["models"].items()}, "wallSeconds": results["wallSeconds"]})


if __name__ == "__main__":
    main()
