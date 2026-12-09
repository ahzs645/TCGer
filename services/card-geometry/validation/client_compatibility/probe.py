#!/usr/bin/env python3
"""Run only on the cloud worker: real browser inference, no artifact uploads.

Images/weights/tensors remain on that worker. The report contains aggregate
differences, counts, graph inventories and timings, never source image paths,
record identifiers, raw predictions or model bytes. This is graph compatibility
plus Python-decoder parity, not a complete browser or native iOS client port.
"""

from __future__ import annotations

import argparse
import base64
import collections
import contextlib
import functools
import hashlib
import http.server
import importlib.metadata
import io
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request

import numpy as np
from PIL import Image, ImageOps

SERVICE = Path(__file__).resolve().parents[2]
REPOSITORY = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(SERVICE))
from card_geometry.artifacts import MANIFEST, load_cardstream_path, load_proposal_path, sha256_file
from card_geometry.models import CardstreamRefiner, candidate
from card_geometry.pipeline import GeometryPipeline
from card_geometry.reference_geometry import process_candidates, quad_iou

ORT_WEB_VERSION = "1.30.0"
ORT_WEB_URL = "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.30.0.tgz"
ORT_WEB_SHA512 = "q0y+JrrtukXSzsBWEMccVfqX25LRmosXHF+CaRJmg8pZClzcV7svNc4rKY3jL02Vb7QmRMDs1SigqR4CXAfKYQ=="


def emit(name, value):
    print(name + " " + json.dumps(value, sort_keys=True, allow_nan=False), flush=True)


def identity(kind):
    return {"releaseVersion": 1, "artifactSha256": MANIFEST[kind]["sha256"]}


def normalized_points(row):
    return [(corner["point"]["x"], corner["point"]["y"]) for corner in row["corners"]]


def geometry_agreement(actual, expected):
    pairs = sorted((quad_iou(normalized_points(a), normalized_points(b)), i, j)
                   for i, a in enumerate(actual) for j, b in enumerate(expected))
    used_a, used_b, overlaps, differences = set(), set(), [], []
    for overlap, i, j in reversed(pairs):
        if overlap <= 0 or i in used_a or j in used_b:
            continue
        used_a.add(i)
        used_b.add(j)
        overlaps.append(overlap)
        a, b = np.array(normalized_points(actual[i])), np.array(normalized_points(expected[j]))
        differences.append(min(float(np.abs(a-np.roll(b, shift, axis=0)).max()) for shift in range(4)))
    found = sum(value >= .99 for value in overlaps)
    return {"actualCount": len(actual), "referenceCount": len(expected), "matchedAtIoU099": found,
            "allMatchedAtIoU099": found == len(actual) == len(expected),
            "minimumAssignedIoU": min(overlaps) if overlaps else None,
            "maximumAssignedNormalizedCornerDifference": max(differences) if differences else None}


def tensor_difference(actual, expected):
    result = {}
    for name, reference in expected.items():
        value = actual[name]
        if value.shape != reference.shape or not np.isfinite(value).all():
            raise ValueError("Browser returned unexpected output dimensions or nonfinite values")
        difference = np.abs(value.astype(np.float64)-reference.astype(np.float64))
        result[name] = {"shape": list(value.shape), "maximumAbsoluteDifference": float(difference.max()),
                        "meanAbsoluteDifference": float(difference.mean()),
                        "allcloseAtolRtol1e3": bool(np.allclose(value, reference, atol=1e-3, rtol=1e-3))}
    return result


class ReplaySession:
    """Use the original decoder on the browser's named raw output tensors."""
    def __init__(self, native, tensor, outputs):
        self.native, self.tensor, self.outputs = native, tensor, outputs

    def get_inputs(self):
        return self.native.get_inputs()

    def get_outputs(self):
        return self.native.get_outputs()

    def run(self, names, feeds):
        if not np.array_equal(next(iter(feeds.values())), self.tensor):
            raise ValueError("Replay input differs from browser input")
        return [self.outputs[name] for name in names]


def browser_run(page, webroot, name, input_name, tensor, serial):
    tensor = np.ascontiguousarray(tensor, dtype="<f4")
    relative = f"inputs/{serial}.f32"
    path = webroot / relative
    path.write_bytes(tensor.tobytes())
    try:
        result = page.evaluate("args => graphProbe.run(args)",
                               {"name": name, "inputName": input_name, "url": "/"+relative, "shape": list(tensor.shape)})
    finally:
        path.unlink(missing_ok=True)
    outputs = {key: np.frombuffer(base64.b64decode(value["base64"], validate=True), dtype="<f4").reshape(value["shape"]).copy()
               for key, value in result["outputs"].items()}
    return outputs, result["inferenceMs"]


def decode_yolo(raw, tensor, bgr, image, predictor):
    import torch
    predictor.batch = (["compatibility-fixture"], [bgr], [""])
    result = predictor.postprocess(torch.from_numpy(raw.copy()), torch.from_numpy(tensor.copy()), [bgr])[0]
    rows = []
    if result.keypoints is not None and result.boxes is not None:
        for index, points in enumerate(result.keypoints.xy.detach().cpu().numpy()):
            if len(points) != 4:
                continue
            confidence = float(result.boxes.conf[index])
            corner_scores = result.keypoints.conf[index].tolist() if result.keypoints.conf is not None else [confidence]*4
            points = (points.astype(np.float64)-MANIFEST["proposal"]["contextPixels"]) / image.size
            rows.append(candidate(points, confidence, corner_scores, container="rawCard"))
    return process_candidates(rows, MANIFEST["decoder"], identity("proposal"))


def crops(image, proposals):
    width, height = image.size
    for proposal in proposals:
        points = np.array(normalized_points(proposal)) * [width, height]
        lo, hi = points.min(axis=0), points.max(axis=0)
        padding = MANIFEST["refiner"]["roiPaddingFraction"]*(hi-lo)
        left, top = np.floor(lo-padding).astype(int)
        right, bottom = np.ceil(hi+padding).astype(int)
        if right > left and bottom > top:
            yield np.asarray(image.crop((left, top, right, bottom)).convert("RGB")), (left, top)


def map_refinements(rows, offset, size):
    result = []
    for row in rows:
        points = (np.asarray(row["quad"], dtype=np.float64)+offset)/size
        if np.sum(points[:, 0]*np.roll(points[:, 1], -1)-np.roll(points[:, 0], -1)*points[:, 1]) < 0:
            points = points[[0, 3, 2, 1]]
        result.append(candidate(points, min(1.0, max(0.0, float(row["score"])))))
    return result


def final_geometry(rows):
    return process_candidates(rows, {**MANIFEST["decoder"], "minimumConfidence": 0.0}, identity("refiner"))[:MANIFEST["maxReturnedDetections"]]


def select_cases(contract):
    from huggingface_hub import hf_hub_download
    spec = contract["releases"]["real"]
    def download(relative):
        path = PurePosixPath(relative)
        if path.is_absolute() or ".." in path.parts:
            raise ValueError("Unexpected release path")
        return Path(hf_hub_download(repo_id=spec["datasetRepo"], repo_type="dataset", revision=spec["datasetRevision"],
                                   filename=spec["releasePath"]+"/"+relative, token=os.environ.get("HF_TOKEN")))
    manifest_path = download("manifest.json")
    if sha256_file(manifest_path) != spec["manifestSha256"]:
        raise ValueError("Frozen dataset manifest mismatch")
    manifest = json.loads(manifest_path.read_text())
    cases = []
    # Selection uses only scene category and manifest order, never truth labels.
    for scene in ["binder_page", "single_handheld"]:
        entry = next(row for row in manifest["records"] if row["sceneSlice"] == scene)
        record = json.loads(download(entry["path"]).read_text())
        source = record["source"]
        image_path = download(source["path"])
        expected_hash = next(row["sha256"] for row in entry["images"] if row["path"] == source["path"])
        if sha256_file(image_path) != expected_hash:
            raise ValueError("Frozen source image mismatch")
        with Image.open(image_path) as opened:
            orientation = opened.getexif().get(274, 1)
            image = opened.convert("RGB")
        if list(image.size) != [source["width"], source["height"]]:
            raise ValueError("Unexpected frozen source dimensions")
        cases.append({"image": image, "scene": scene, "nonIdentityExif": orientation not in (None, 1)})
    if not any(case["image"].width != case["image"].height for case in cases):
        raise ValueError("Probe must include a nonsquare fixture")
    return cases


def prepare_webroot(webroot, yolo_path, cardstream_path):
    webroot.mkdir(parents=True, exist_ok=True)
    (webroot/"inputs").mkdir(exist_ok=True)
    (webroot/"models").mkdir(exist_ok=True)
    request = urllib.request.Request(ORT_WEB_URL, headers={"User-Agent": "TCGer-client-compatibility/1"})
    with urllib.request.urlopen(request, timeout=120) as response:
        package = response.read(120*1024*1024+1)
    if len(package) > 120*1024*1024 or base64.b64encode(hashlib.sha512(package).digest()).decode() != ORT_WEB_SHA512:
        raise ValueError("ORT Web npm package checksum mismatch")
    with tarfile.open(fileobj=io.BytesIO(package), mode="r:gz") as bundle:
        for member in bundle.getmembers():
            parts = PurePosixPath(member.name).parts
            if parts[:2] != ("package", "dist") or not member.isfile() or ".." in parts:
                continue
            destination = webroot/"ort"/Path(*parts[2:])
            destination.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as source, destination.open("wb") as target:
                shutil.copyfileobj(source, target)
    for name, source in [("yolo.onnx", yolo_path), ("cardstream.onnx", cardstream_path)]:
        target = webroot/"models"/name
        target.unlink(missing_ok=True)
        target.symlink_to(source.resolve())
    shutil.copyfile(Path(__file__).with_name("browser.js"), webroot/"browser.js")
    (webroot/"index.html").write_text('<!doctype html><meta charset="utf-8"><title>Cloud graph probe</title>'
                                    '<script src="/ort/ort.wasm.min.js"></script><script src="/browser.js"></script>')


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def graph_inventory(path):
    import onnx
    graph = onnx.load(str(path), load_external_data=False)
    return {"sha256": sha256_file(path), "bytes": path.stat().st_size,
            "irVersion": graph.ir_version, "opsets": {item.domain or "ai.onnx": item.version for item in graph.opset_import},
            "operators": dict(sorted(collections.Counter((node.domain+"::" if node.domain else "")+node.op_type for node in graph.graph.node).items()))}


def mobile_analysis(path, output):
    command = [sys.executable, "-m", "onnxruntime.tools.check_onnx_model_mobile_usability", str(path)]
    started = time.perf_counter()
    try:
        completed = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=180, check=False)
        log = completed.stdout
        # Local worker-only diagnostic; never includes model data or image data.
        output.write_text(log[-100000:])
        relevant = [line for line in log.splitlines() if any(word in line.lower() for word in
                    ("coreml", "nnapi", "partition", "unsupported", "supported nodes", "suitability", "benefit", "dynamic", "warning", "error"))]
        return {"status": "completed" if completed.returncode == 0 else "failed", "exitCode": completed.returncode,
                "durationSeconds": time.perf_counter()-started, "summary": [line[-700:] for line in relevant[-35:]],
                "scope": "static graph/partition analysis; no iOS execution"}
    except subprocess.TimeoutExpired:
        return {"status": "timed_out", "durationSeconds": time.perf_counter()-started,
                "scope": "static graph/partition analysis; no iOS execution"}


def archive_inventory(cache):
    archive = cache/"cardstream-v2/release.tar.gz"
    if not archive.exists():
        return {"status": "unavailable", "reason": "Verified model cache present but original release archive absent"}
    if sha256_file(archive) != MANIFEST["refiner"]["archiveSha256"]:
        raise ValueError("Cardstream archive checksum mismatch")
    with tarfile.open(archive, "r:gz") as bundle:
        entries = [{"path": member.name, "bytes": member.size} for member in bundle if member.isfile()]
    checkpoints = [entry for entry in entries if Path(entry["path"]).suffix.lower() in (".pt", ".pth", ".ckpt", ".safetensors")]
    return {"status": "verified", "files": entries[:100], "checkpointFiles": checkpoints,
            "nativeCoreMLConversion": "not attempted in this bounded browser probe",
            "nativeCoreMLBlocker": "Exact source checkpoint absent from pinned archive" if not checkpoints else
                                  "Checkpoint exists; RFDETR configuration/state and released-ONNX parity require verification"}


def run_browser(engine, playwright, cases, pipeline, yolo_session, webroot, address):
    browser = None
    report = {"engine": engine, "status": "started", "cases": []}
    try:
        options = {"headless": True}
        if engine == "chromium":
            options["args"] = ["--no-sandbox", "--disable-dev-shm-usage"]
        browser = getattr(playwright, engine).launch(**options)
        report["browserVersion"] = browser.version
        page = browser.new_page()
        page.set_default_timeout(180000)
        page.goto(address, wait_until="load", timeout=180000)
        report["environment"] = page.evaluate("() => graphProbe.initialize()")
        report["models"] = {}
        for name in ["yolo", "cardstream"]:
            report["models"][name] = page.evaluate("args => graphProbe.load(args)", {"name": name, "url": f"/models/{name}.onnx"})
            emit("CLIENT_MODEL_LOADED", {"engine": engine, "model": name, **report["models"][name]})
        for case_index, case in enumerate(cases):
            image = case["image"]
            # Invoke the actual PyTorch predictor to establish its rect=True
            # letterbox state, then export its actual input tensor unchanged.
            native_proposals = process_candidates(pipeline.proposer.predict(image), MANIFEST["decoder"], identity("proposal"))
            padded = ImageOps.expand(image, border=MANIFEST["proposal"]["contextPixels"], fill=(0, 0, 0))
            bgr = np.ascontiguousarray(np.asarray(padded)[:, :, ::-1])
            predictor = pipeline.proposer.model.predictor
            tensor = predictor.preprocess([bgr]).detach().cpu().numpy()
            input_name = yolo_session.get_inputs()[0].name
            output_names = [value.name for value in yolo_session.get_outputs()]
            if len(output_names) != 1:
                raise ValueError("YOLO dynamic export changed its single-output contract")
            native_raw = dict(zip(output_names, yolo_session.run(output_names, {input_name: tensor})))
            browser_raw, yolo_ms = browser_run(page, webroot, "yolo", input_name, tensor, f"{engine}-{case_index}-yolo")
            exported_proposals = decode_yolo(native_raw[output_names[0]], tensor, bgr, image, predictor)
            browser_proposals = decode_yolo(browser_raw[output_names[0]], tensor, bgr, image, predictor)
            case_report = {"scene": case["scene"], "imageDimensions": list(image.size), "nonIdentityExif": case["nonIdentityExif"],
                           "yoloTensorShape": list(tensor.shape), "yoloInferenceMs": yolo_ms,
                           "yoloRawComparison": tensor_difference(browser_raw, native_raw),
                           "yoloExportVsTorch": geometry_agreement(exported_proposals, native_proposals),
                           "yoloBrowserVsNativeOrt": geometry_agreement(browser_proposals, exported_proposals),
                           "cardstreamRois": []}
            browser_rows, same_roi_native_rows = [], []
            for roi_index, (crop, offset) in enumerate(crops(image, browser_proposals)):
                input_tensor = CardstreamRefiner.input_tensor(crop)
                session = pipeline.refiner.session
                names = pipeline.refiner.output_names
                native_outputs = dict(zip(names, session.run(names, {"input": input_tensor})))
                browser_outputs, card_ms = browser_run(page, webroot, "cardstream", "input", input_tensor,
                                                       f"{engine}-{case_index}-cardstream-{roi_index}")
                browser_decoded = CardstreamRefiner(ReplaySession(session, input_tensor, browser_outputs)).predict(crop)
                native_decoded = CardstreamRefiner(ReplaySession(session, input_tensor, native_outputs)).predict(crop)
                browser_mapped = map_refinements(browser_decoded, offset, image.size)
                native_mapped = map_refinements(native_decoded, offset, image.size)
                browser_rows.extend(browser_mapped)
                same_roi_native_rows.extend(native_mapped)
                case_report["cardstreamRois"].append({"index": roi_index, "inferenceMs": card_ms,
                    "rawComparison": tensor_difference(browser_outputs, native_outputs),
                    "decodedGeometry": geometry_agreement(final_geometry(browser_mapped), final_geometry(native_mapped))})
            reference_rows = []
            for crop, offset in crops(image, native_proposals):
                reference_rows.extend(map_refinements(pipeline.refiner.predict(crop), offset, image.size))
            final_browser = final_geometry(browser_rows)
            case_report["cardstreamSameRoiGeometry"] = geometry_agreement(final_browser, final_geometry(same_roi_native_rows))
            case_report["completePairVsPythonProduction"] = geometry_agreement(final_browser, final_geometry(reference_rows))
            report["cases"].append(case_report)
            emit("CLIENT_SCENE_CHECKED", {"engine": engine, "scene": case["scene"], "yoloTensorShape": list(tensor.shape),
                                         "rois": len(case_report["cardstreamRois"]),
                                         "geometry": case_report["completePairVsPythonProduction"]})
        report["cardstreamInferenceRuns"] = sum(len(row["cardstreamRois"]) for row in report["cases"])
        if report["cardstreamInferenceRuns"] == 0:
            raise ValueError("No proposal ROI exercised Cardstream browser inference")
        report["status"] = "completed"
        report["referenceFinalDetections"] = sum(row["completePairVsPythonProduction"]["referenceCount"] for row in report["cases"])
        # Empty/empty agreement is useful per scene, but cannot establish the
        # browser's ability to reproduce any positive final card geometry.
        report["allFinalGeometryMatchedAtIoU099"] = report["referenceFinalDetections"] > 0 and all(
            row["completePairVsPythonProduction"]["allMatchedAtIoU099"] for row in report["cases"])
        page.evaluate("() => graphProbe.release()")
    except Exception as error:
        report["status"] = "failed"
        report["errorType"] = type(error).__name__
        report["error"] = str(error)[-2000:]
    finally:
        if browser is not None:
            browser.close()
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--contract", type=Path, default=REPOSITORY/"tools/card-geometry/external-outline-benchmark/contract.json")
    parser.add_argument("--output", type=Path, default=Path("/tmp/client-compatibility-report.json"))
    parser.add_argument("--work-dir", type=Path, default=Path("/tmp/tcger-client-compatibility"))
    parser.add_argument("--skip-cardstream-mobile-analysis", action="store_true",
                        help="Retain a separate verified Cardstream analyzer receipt; still execute its browser graph")
    args = parser.parse_args()
    args.work_dir.mkdir(parents=True, exist_ok=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    cache = Path(os.environ.get("CARD_GEOMETRY_CACHE_DIR", "/tmp/card-geometry-models"))
    contract = json.loads(args.contract.read_text())
    report = {"schemaVersion": 1, "pipeline": MANIFEST["pipeline"], "status": "started",
              "scope": "Headless Chromium and Linux WebKit ONNX Runtime Web WASM inference; original Python pre/postprocessing",
              "selection": "First binder_page and single_handheld records in frozen manifest; no label-based selection",
              "datasetRevision": contract["releases"]["real"]["datasetRevision"],
              "sourceHashes": {path.name: sha256_file(path) for path in Path(__file__).parent.iterdir() if path.is_file()},
              "productionSourceHashes": {str(path.relative_to(SERVICE)): sha256_file(path)
                                         for path in [SERVICE/"models.json", *sorted((SERVICE/"card_geometry").glob("*.py"))]},
              "modelPins": {"proposalSha256": MANIFEST["proposal"]["sha256"], "cardstreamSha256": MANIFEST["refiner"]["sha256"]},
              "versions": {name: importlib.metadata.version(name) for name in
                           ["numpy", "Pillow", "torch", "torchvision", "ultralytics", "opencv-python", "onnx", "onnxruntime", "playwright"]},
              "ortWeb": {"version": ORT_WEB_VERSION, "tarballSha512Base64": ORT_WEB_SHA512},
              "limitations": ["Two-photo compatibility probe, not an accuracy benchmark or performance study.",
                              "Python performs exact production preprocessing and decoding; a TypeScript pipeline is not implemented by this probe.",
                              "Linux headless WebKit is not iOS Safari, WKWebView or an iPhone.",
                              "Static mobile analyzer does not execute Core ML or ONNX Runtime on iOS.",
                              "No WebGPU hardware inference, mobile thermals, memory-pressure, offline caching or app delivery is tested.",
                              "Raw query tensors can differ or permute; decoded geometric agreement is reported separately.",
                              "Stored image pixels match the frozen benchmark; this bypasses application EXIF ingestion."]}
    try:
        import onnxruntime as ort
        from ultralytics import YOLO
        from playwright.sync_api import sync_playwright
        started = time.perf_counter()
        pipeline = GeometryPipeline.load(cache, 2)
        cases = select_cases(contract)
        checkpoint = load_proposal_path(cache)
        # Export a separate instance: exporter mutates the module's heads.
        export_model = YOLO(str(checkpoint))
        with contextlib.redirect_stdout(io.StringIO()):
            exported = Path(export_model.export(format="onnx", imgsz=640, dynamic=True, batch=1,
                                                nms=False, simplify=False, opset=17, device="cpu"))
        yolo_path = args.work_dir/"yolo11s-dynamic.onnx"
        shutil.copyfile(exported, yolo_path)
        cardstream_path = load_cardstream_path(cache)
        report["yoloExport"] = {"format": "onnx", "opset": 17, "dynamic": True, "nms": False,
                                "simplify": False, "imgsz": 640, "usesActualRectangularPredictorTensors": True}
        report["graphs"] = {"yolo": graph_inventory(yolo_path), "cardstream": graph_inventory(cardstream_path)}
        report["cardstreamArchive"] = archive_inventory(cache)
        options = ort.SessionOptions()
        options.intra_op_num_threads, options.inter_op_num_threads = 2, 1
        yolo_session = ort.InferenceSession(str(yolo_path), sess_options=options, providers=["CPUExecutionProvider"])
        report["preparationSeconds"] = time.perf_counter()-started
        emit("CLIENT_PROBE_READY", {"preparationSeconds": report["preparationSeconds"],
                                    "graphBytes": {key: value["bytes"] for key, value in report["graphs"].items()}})
        webroot = args.work_dir/"web"
        prepare_webroot(webroot, yolo_path, cardstream_path)
        handler = functools.partial(QuietHandler, directory=str(webroot))
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as playwright:
                report["browsers"] = []
                for engine in ["chromium", "webkit"]:
                    result = run_browser(engine, playwright, cases, pipeline, yolo_session, webroot,
                                         f"http://127.0.0.1:{server.server_port}/")
                    report["browsers"].append(result)
                    emit("CLIENT_BROWSER_RESULT", result)
                    args.output.write_text(json.dumps(report, indent=2, allow_nan=False)+"\n")
        finally:
            server.shutdown()
            server.server_close()
        report["mobileAnalysis"] = {"yolo": mobile_analysis(yolo_path, args.work_dir/"mobile-yolo.txt"),
                                    "cardstream": {"status": "skipped", "reason": "Separate exact-model analyzer receipt requested"}
                                    if args.skip_cardstream_mobile_analysis else
                                    mobile_analysis(cardstream_path, args.work_dir/"mobile-cardstream.txt")}
        report["status"] = "completed"
        report["browserInferencePassed"] = all(item["status"] == "completed" for item in report["browsers"])
        report["browserDecodedGeometryPassed"] = all(item.get("allFinalGeometryMatchedAtIoU099", False) for item in report["browsers"])
    except Exception as error:
        report["status"] = "failed"
        report["errorType"] = type(error).__name__
        report["error"] = str(error)[-2000:]
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False)+"\n")
    emit("CLIENT_COMPATIBILITY_REPORT", report)
    return 0 if (report["status"] == "completed" and report.get("browserInferencePassed")
                 and report.get("browserDecodedGeometryPassed")) else 1


if __name__ == "__main__":
    raise SystemExit(main())
