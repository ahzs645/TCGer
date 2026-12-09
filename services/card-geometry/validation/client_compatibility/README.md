# Remote client graph compatibility probe

This code runs **only on the Hugging Face cloud worker**. It downloads the exact
model pins from the production service, a frozen manifest, and two source images
there. It never uploads models, images or prediction tensors, and no model is
downloaded by local syntax checks. The only externally reported artifact is JSON
containing counts, numerical differences, graph inventories and timings.

## Run

Use the existing pinned PyTorch 2.6.0 / torchvision 0.21.0 image:

```
pytorch/pytorch@sha256:77f17f843507062875ce8be2a6f76aa6aa3df7f9ef1e31d9d7432f4b0f563dee
```

Preserve repository-relative paths when packing the source. Include
`services/card-geometry/models.json`, `services/card-geometry/card_geometry/`, this
directory, and `tools/card-geometry/external-outline-benchmark/contract.json`.
The job requires the existing private repository read token through the worker's
`HF_TOKEN` secret binding. It requires no write token, Hub uploads or Git writes.

Run these commands on that worker from the repository root:

```sh
python -m pip install -r services/card-geometry/validation/client_compatibility/requirements.txt
python -m playwright install --with-deps chromium webkit
OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 HF_HUB_DISABLE_TELEMETRY=1 YOLO_CONFIG_DIR=/tmp/ultralytics python services/card-geometry/validation/client_compatibility/probe.py --output /tmp/client-compatibility-report.json
```

Use CPU-upgrade and a 30-minute outer job timeout. Each mobile analyzer has a
three-minute subprocess limit. Browser initialization and model inference are
reported independently, so partial engine failures remain visible in the JSON.
The mobile analyzer's bounded full text remains on the worker only.
If a separate receipt already covers the exact Cardstream SHA256, pass
`--skip-cardstream-mobile-analysis` to omit that duplicate static analysis.
Cardstream browser inference still runs in both engines.

## What the probe exercises

- Exact pinned YOLO11s checkpoint, exported with Ultralytics 8.4.138 to dynamic
  ONNX opset 17, no embedded NMS, no graph simplification. The separate export
  instance leaves the original PyTorch reference module unchanged.
- Actual production 192-pixel black context, BGR source convention, and
  `rect=True` letterbox tensors. The test passes those exact tensors unchanged
  to native ONNX Runtime and browser ONNX Runtime Web. A square-only export
  would not establish this preprocessing equivalence.
- Exact released Cardstream ONNX; all native confidence gates, ROI padding,
  mask-to-quad decoding and final NMS remain the service's original Python code.
- First `binder_page` and `single_handheld` records in the pinned manifest,
  without selecting on truth labels. At least one image must be nonsquare.
- Headless Chromium and Linux WebKit from Playwright 1.64.0. Both run ONNX
  Runtime Web 1.30.0 through WASM with one thread. No COOP/COEP headers or
  cross-origin isolation are assumed. The npm package is verified against the
  frozen SHA512 before regular files under its `dist/` directory are extracted.
- Named raw tensor differences, original PyTorch versus exported-ONNX YOLO
  proposals, browser versus native-ORT proposals, Cardstream on identical ROIs,
  and final pair geometry after the same Python decoder. Geometric comparison
  uses greedy greatest-IoU matching with a declared 0.99 threshold, not query
  index identity. Raw allclose uses absolute and relative tolerances of 0.001.
- Load time includes graph fetch and session creation. Inference time measures
  `session.run` only; it excludes preprocessing, encoding, IPC and decoding.
  These two-photo timings are diagnostic, not a hardware performance claim.
- Exact graph operator inventories and ONNX Runtime's static mobile-usability
  analyzer for both models. This may identify Core ML partitions or unsupported
  operators, but it does not execute the graphs on iOS.
- Verified Cardstream release inventory, including whether source checkpoints
  needed for the official RF-DETR Core ML exporter are actually present.

## Scope of a successful receipt

`status: completed` means the bounded probe finished; inspect
`browserInferencePassed`, `browserDecodedGeometryPassed`, both individual engine
statuses, and `mobileAnalysis`. An analyzer failure is retained rather than
mistaken for an inference failure. Raw numerical mismatches are retained even
when decoded geometry matches, because query order and threshold-adjacent
outputs can differ.

A successful process exit additionally requires decoded final geometry to
match in both browsers, with at least one positive reference detection per
engine. Empty outputs cannot establish positive geometry compatibility.

This is **actual browser graph inference with Python pre/postprocessing**. It is
not a completed TypeScript pipeline, an iOS app integration, an iPhone execution,
a Core ML conversion, a Safari/WKWebView guarantee, WebGPU hardware validation,
an accuracy benchmark, or an offline model-delivery implementation. Optional
Core ML conversion is deliberately deferred to keep this first probe bounded.
