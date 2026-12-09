#!/usr/bin/env python3
"""Cloud-only storage-compaction experiment; never promotes model candidates.

Weights, photos, crops and prediction tensors remain on the worker. Only
aggregate comparison metadata is printed. Compact weight storage is distinct
from reduced-precision arithmetic, runtime memory savings and acceleration.
"""
from __future__ import annotations

import argparse
import collections
import functools
import gc
import gzip
import hashlib
import http.server
import importlib.util
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import sys
import threading
import time

import numpy as np
from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
SERVICE = HERE.parents[1]
REPOSITORY = HERE.parents[3]
compat_path = HERE.parent / "client_compatibility/probe.py"
spec = importlib.util.spec_from_file_location("client_compatibility_probe", compat_path)
compat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compat)
from transforms import compact_model

SCENES = ["binder_page", "duel_field", "single_card_archive", "single_handheld", "steep_playmat"]


def emit(label, value):
    print(label + " " + json.dumps(value, sort_keys=True, allow_nan=False), flush=True)


def report_parts(report):
    raw = json.dumps(report, sort_keys=True, allow_nan=False)
    count = (len(raw) + 5999) // 6000
    for index in range(count):
        emit("COMPACT_REPORT_PART", {"index": index, "count": count, "text": raw[index*6000:(index+1)*6000]})
    emit("COMPACT_REPORT_SHA256", {"sha256": hashlib.sha256(raw.encode()).hexdigest(), "characters": len(raw), "parts": count})


def session(path):
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])


def select_cases(contract):
    from huggingface_hub import hf_hub_download
    release = contract["releases"]["real"]
    def download(relative):
        path = PurePosixPath(relative)
        if path.is_absolute() or ".." in path.parts:
            raise ValueError("Unexpected frozen evaluation path")
        return Path(hf_hub_download(repo_id=release["datasetRepo"], repo_type="dataset",
                    revision=release["datasetRevision"], filename=release["releasePath"]+"/"+relative,
                    token=os.environ.get("HF_TOKEN")))
    manifest_path = download("manifest.json")
    if compat.sha256_file(manifest_path) != release["manifestSha256"]:
        raise ValueError("Frozen manifest checksum mismatch")
    manifest = json.loads(manifest_path.read_text())
    cases = []
    for scene in SCENES:
        selected = [row for row in manifest["records"] if row["sceneSlice"] == scene][:3]
        if len(selected) != 3:
            raise ValueError("Expected three records in every scene slice")
        for ordinal, entry in enumerate(selected):
            record = json.loads(download(entry["path"]).read_text())
            source = record["source"]
            image_path = download(source["path"])
            expected = next(row["sha256"] for row in entry["images"] if row["path"] == source["path"])
            if compat.sha256_file(image_path) != expected:
                raise ValueError("Frozen image checksum mismatch")
            with Image.open(image_path) as opened:
                orientation = opened.getexif().get(274, 1)
                image = opened.convert("RGB")
            if list(image.size) != [source["width"], source["height"]]:
                raise ValueError("Unexpected source dimensions")
            cases.append({"image": image, "scene": scene, "ordinal": ordinal,
                          "nonIdentityExif": orientation not in (None, 1)})
    return cases


def refine(image, proposals, refiner):
    rows = []
    for crop, offset in compat.crops(image, proposals):
        rows.extend(compat.map_refinements(refiner.predict(crop), offset, image.size))
    return compat.final_geometry(rows)


def prepare_reference(cases, pipeline):
    for case in cases:
        image = case["image"]
        proposals = compat.process_candidates(pipeline.proposer.predict(image), compat.MANIFEST["decoder"], compat.identity("proposal"))
        padded = ImageOps.expand(image, border=compat.MANIFEST["proposal"]["contextPixels"], fill=(0, 0, 0))
        bgr = np.ascontiguousarray(np.asarray(padded)[:, :, ::-1])
        tensor = pipeline.proposer.model.predictor.preprocess([bgr]).detach().cpu().numpy()
        case.update(bgr=bgr, tensor=tensor, referenceProposals=proposals,
                    referenceFinal=refine(image, proposals, pipeline.refiner))
    emit("COMPACT_REFERENCE_READY", {"photos": len(cases), "scenes": len(SCENES),
         "proposals": sum(len(case["referenceProposals"]) for case in cases),
         "finalDetections": sum(len(case["referenceFinal"]) for case in cases)})


def aggregate(comparisons):
    positive = sum(row["referenceCount"] for row in comparisons)
    ious = [row["minimumAssignedIoU"] for row in comparisons if row["minimumAssignedIoU"] is not None]
    corners = [row["maximumAssignedNormalizedCornerDifference"] for row in comparisons
               if row["maximumAssignedNormalizedCornerDifference"] is not None]
    return {"actualCount": sum(row["actualCount"] for row in comparisons), "referenceCount": positive,
            "matchedAtIoU099": sum(row["matchedAtIoU099"] for row in comparisons),
            "allMatchedAtIoU099": positive > 0 and all(row["allMatchedAtIoU099"] for row in comparisons),
            "minimumAssignedIoU": min(ious) if ious else None,
            "maximumAssignedNormalizedCornerDifference": max(corners) if corners else None}


def native_evaluate(cases, pipeline, paths):
    started = time.perf_counter()
    proposer = session(paths["yolo"])
    refiner = compat.CardstreamRefiner(session(paths["cardstream"]))
    output_names = [item.name for item in proposer.get_outputs()]
    if len(output_names) != 1:
        raise ValueError("Unexpected YOLO output contract")
    rows = []
    for case in cases:
        begin = time.perf_counter()
        raw = proposer.run(output_names, {proposer.get_inputs()[0].name: case["tensor"]})[0]
        if not np.isfinite(raw).all():
            raise ValueError("Nonfinite compact YOLO output")
        proposals = compat.decode_yolo(raw, case["tensor"], case["bgr"], case["image"], pipeline.proposer.model.predictor)
        final = refine(case["image"], proposals, refiner)
        elapsed = (time.perf_counter()-begin)*1000
        # This additional isolation check helps identify which network changed
        # geometry without conflating a changed crop with refiner precision.
        original_crop_final = refine(case["image"], case["referenceProposals"], refiner)
        rows.append({"scene": case["scene"], "ordinalInScene": case["ordinal"],
                     "imageDimensions": list(case["image"].size), "yoloTensorShape": list(case["tensor"].shape),
                     "nonIdentityExif": case["nonIdentityExif"], "inferenceAndDecodeMs": elapsed,
                     "proposals": compat.geometry_agreement(proposals, case["referenceProposals"]),
                     "completePair": compat.geometry_agreement(final, case["referenceFinal"]),
                     "refinerOnOriginalCrops": compat.geometry_agreement(original_crop_final, case["referenceFinal"])})
    result = {"status": "completed", "photos": len(rows), "cases": rows,
              "completePair": aggregate([row["completePair"] for row in rows]),
              "proposals": aggregate([row["proposals"] for row in rows]),
              "refinerOnOriginalCrops": aggregate([row["refinerOnOriginalCrops"] for row in rows]),
              "elapsedSeconds": time.perf_counter()-started}
    del proposer, refiner
    gc.collect()
    return result


def compressed_inventory(path):
    # Gzip affects transfer/storage only; it does not change numerical values.
    target = path.with_suffix(path.suffix + ".gz")
    with path.open("rb") as source, target.open("wb") as dest:
        with gzip.GzipFile(filename="", mode="wb", fileobj=dest, compresslevel=9, mtime=0) as zipped:
            shutil.copyfileobj(source, zipped)
    info = {"bytes": path.stat().st_size, "sha256": compat.sha256_file(path),
            "gzip9Bytes": target.stat().st_size, "gzip9Sha256": compat.sha256_file(target)}
    target.unlink()
    return info


def compact_browser_evaluate(variants, cases, pipeline, baseline_yolo, webroot):
    from playwright.sync_api import sync_playwright
    browser_cases = [next(case for case in cases if case["scene"] == scene) for scene in ["binder_page", "single_handheld"]]
    handler = functools.partial(compat.QuietHandler, directory=str(webroot))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            for name, variant in variants.items():
                if name == "fp32-baseline":
                    continue  # Previous exact-pair browser receipt is retained separately.
                paths = variant["_paths"]
                for model, path in paths.items():
                    target = webroot / "models" / (model+".onnx")
                    target.unlink(missing_ok=True)
                    target.symlink_to(path.resolve())
                emit("COMPACT_BROWSER_START", {"variant": name})
                variant["browsers"] = []
                for engine in ["chromium", "webkit"]:
                    value = compat.run_browser(engine, playwright, browser_cases, pipeline, baseline_yolo, webroot,
                                               f"http://127.0.0.1:{server.server_port}/")
                    variant["browsers"].append(value)
                    emit("COMPACT_BROWSER_FINISHED", {"variant": name, "engine": engine,
                         "status": value["status"], "geometryMatched": value.get("allFinalGeometryMatchedAtIoU099", False),
                         "referenceFinalDetections": value.get("referenceFinalDetections", 0),
                         "error": value.get("error")})
    finally:
        server.shutdown()
        server.server_close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--work-dir", type=Path, default=Path("/tmp/tcger-model-compaction"))
    parser.add_argument("--output", type=Path, default=Path("/tmp/tcger-model-compaction-report.json"))
    args = parser.parse_args()
    args.work_dir.mkdir(parents=True, exist_ok=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    contract = json.loads((REPOSITORY / "tools/card-geometry/external-outline-benchmark/contract.json").read_text())
    report = {"schemaVersion": 1, "status": "started", "scope": "Compact ONNX weight storage with FP32 graph arithmetic",
              "datasetRevision": contract["releases"]["real"]["datasetRevision"],
              "selection": "First three records per each of five fixed scene slices, by manifest order; no truth labels or calibration",
              "sourceHashes": {str(path.relative_to(SERVICE)): compat.sha256_file(path) for path in
                  [SERVICE / "models.json", *sorted((SERVICE/"card_geometry").glob("*.py")),
                   *sorted((HERE.parent/"client_compatibility").glob("*.py")),
                   *sorted((HERE.parent/"client_compatibility").glob("*.js")),
                   HERE.parent/"client_compatibility/requirements.txt", *sorted(HERE.glob("*.py"))]},
              "versions": {name: compat.importlib.metadata.version(name) for name in
                  ["numpy", "Pillow", "torch", "torchvision", "ultralytics", "onnx", "onnxruntime", "playwright"]},
              "ortWeb": {"version": compat.ORT_WEB_VERSION, "tarballSha512Base64": compat.ORT_WEB_SHA512},
              "parentModelPins": {"yoloCheckpointSha256": compat.MANIFEST["proposal"]["sha256"],
                                  "cardstreamSha256": compat.MANIFEST["refiner"]["sha256"]},
              "limitations": ["Storage transforms restore FP32 weights before original arithmetic; they do not establish lower RAM use or faster inference.",
                  "Compact weights change numerical values; agreement with FP32 is not accuracy against ground truth.",
                  "15-photo CPU comparison and two-photo browser comparison are preliminary, not the full600-photo evaluation.",
                  "Browser executes graphs only; production Python owns preprocessing, mask contours and final decoding.",
                  "Linux Chromium/WebKit is not iOS Safari or native iPhone execution; no WebGPU/CoreML/device performance was tested.",
                  "No production model, application default, or model-delivery path is changed."]}
    variants = {}
    try:
        from ultralytics import YOLO
        cache = Path(os.environ.get("CARD_GEOMETRY_CACHE_DIR", "/tmp/card-geometry-models"))
        pipeline = compat.GeometryPipeline.load(cache, 2)
        cases = select_cases(contract)
        exported = Path(YOLO(str(compat.load_proposal_path(cache))).export(format="onnx", imgsz=640,
                        dynamic=True, batch=1, nms=False, simplify=False, opset=17, device="cpu"))
        yolo = args.work_dir / "yolo-fp32.onnx"
        shutil.copyfile(exported, yolo)
        baseline_paths = {"yolo": yolo, "cardstream": compat.load_cardstream_path(cache)}
        variants["fp32-baseline"] = {"_paths": baseline_paths}
        for mode in ["fp16-storage", "int8-weight-storage"]:
            paths, transforms = {}, {}
            for model, source in baseline_paths.items():
                paths[model] = args.work_dir / (model+"-"+mode+".onnx")
                transforms[model] = compact_model(source, paths[model], mode)
            variants[mode] = {"_paths": paths, "transforms": transforms}
        variants["mixed-fp16-yolo-int8-cardstream"] = {"_paths": {
            "yolo": variants["fp16-storage"]["_paths"]["yolo"],
            "cardstream": variants["int8-weight-storage"]["_paths"]["cardstream"]}}
        seen = {}
        for name, variant in variants.items():
            variant["models"] = {}
            for model, path in variant["_paths"].items():
                if path not in seen:
                    seen[path] = compressed_inventory(path)
                variant["models"][model] = seen[path]
            variant["combinedBytes"] = sum(row["bytes"] for row in variant["models"].values())
            variant["combinedGzip9Bytes"] = sum(row["gzip9Bytes"] for row in variant["models"].values())
            emit("COMPACT_MODEL_SIZES", {"variant": name, "combinedBytes": variant["combinedBytes"],
                 "combinedGzip9Bytes": variant["combinedGzip9Bytes"], "models": variant["models"]})
        prepare_reference(cases, pipeline)
        for name, variant in variants.items():
            try:
                variant["cpuEvaluation"] = native_evaluate(cases, pipeline, variant["_paths"])
            except Exception as error:
                variant["cpuEvaluation"] = {"status": "failed", "errorType": type(error).__name__, "error": str(error)[-2000:]}
            emit("COMPACT_CPU_FINISHED", {"variant": name, "status": variant["cpuEvaluation"]["status"],
                 "geometry": variant["cpuEvaluation"].get("completePair"), "error": variant["cpuEvaluation"].get("error")})
        baseline_yolo = session(yolo)
        webroot = args.work_dir / "web"
        compat.prepare_webroot(webroot, yolo, baseline_paths["cardstream"])
        compact_browser_evaluate(variants, cases, pipeline, baseline_yolo, webroot)
        report["status"] = "completed"
    except Exception as error:
        report.update(status="failed", errorType=type(error).__name__, error=str(error)[-2000:])
    for name, variant in variants.items():
        variant.pop("_paths", None)
        if name == "fp32-baseline":
            variant["preliminaryGeometryGatePassed"] = None
            variant["browserScope"] = "Not rerun here; original browser receipt is client-runtime-browser-validation.json"
            continue
        variant["preliminaryGeometryGatePassed"] = bool(
            variant.get("cpuEvaluation", {}).get("completePair", {}).get("allMatchedAtIoU099", False)
            and len(variant.get("browsers", [])) == 2
            and all(row.get("allFinalGeometryMatchedAtIoU099", False) and row["status"] == "completed"
                    for row in variant["browsers"]))
    report["variants"] = variants
    report["candidatePromoted"] = False
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False)+"\n")
    report_parts(report)
    # Completion means the experiment ran; individual gates retain failures.
    return 0 if report["status"] == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
