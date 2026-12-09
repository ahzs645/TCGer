# Web and iOS runtime compatibility

## Current application support

The connected capture default introduced in commit
`7418a4529028529bc4c7802a6a002110366462a6` runs the exact
YOLO11s-pose → Cardstream v2 pair in the shared Python service. Both the web
and iOS clients submit a final photo through their authenticated backend and
use the returned outer-card quads. Their local preview and local-only paths
use older, different detectors.

Passing the existing web and Apple client tests verifies the behavior covered
by those tests. Those tests do not execute this pair of model weights inside
JavaScript or Core ML. Direct client inference is a separate capability and
has not been enabled by this compatibility investigation.

## Completed browser inference check

The [browser compatibility job](https://huggingface.co/jobs/ahzs645/6b18a3ea126924c4c851dea1)
completed successfully with the exact pinned models, ONNX Runtime Web 1.30.0,
and Playwright 1.64.0. The full aggregate
[receipt](../../services/card-geometry/validation/client-runtime-browser-validation.json)
records model and source hashes, numerical differences, versions, and timings.
The reproducible [cloud probe](../../services/card-geometry/validation/client_compatibility/README.md)
keeps all weights, photos, and raw prediction tensors on the worker.

Two frozen real photos were selected by manifest order: a nine-card binder
page and a single handheld card. Both exercised the production rectangular
YOLO tensor shape `[1, 3, 640, 512]`. Each engine executed both model graphs,
including ten individual Cardstream region refinements.

| Browser on the Linux CPU worker | Final outlines reproduced | Single card: graph inference | Nine-card page: graph inference |
| --- | ---: | ---: | ---: |
| Chromium 156.0.8078.4 | 10 / 10, exact final corners | 3.120 s | 20.017 s |
| WebKit 27.2 | 10 / 10, exact final corners | 2.841 s | 19.293 s |

These are the same ten cards tested in each browser, not twenty independent
cards. Every final assigned polygon had IoU 1.0 and maximum normalized corner
difference 0.0 from the Python production result on these photos. The proposal
export also matched the original PyTorch proposals at IoU above 0.999999.

**This was actual browser graph inference with Python preprocessing and
decoding.** The browser ran ONNX Runtime's single-thread WASM provider without
cross-origin isolation. The same production Python functions prepared the
tensors and decoded browser outputs; a complete TypeScript image-to-quad
pipeline was not implemented or exercised. Linux WebKit is not Safari on an
iPhone. WebGPU inference and native iOS execution were not tested.

The timings sum `session.run` time for YOLO and every Cardstream region. They
exclude model loading, image preparation, transport, decoding, and app work.
Each photo has one timed pass per engine; these observations are not a
performance study or an iPhone speed estimate. Raw mask logits were not
numerically identical and did not all satisfy the declared 0.001 absolute and
relative tolerances, even though all final quads matched exactly. The receipt
retains those differences rather than treating successful geometry as raw
tensor equivalence.

The dynamic YOLO export is 38,906,426 bytes and the released Cardstream graph
is 130,906,538 bytes: **169.8 MB combined** in decimal units. That is file size,
not peak browser or device memory. It is the uncompressed FP32 baseline;
the subsequent [compaction experiment](MODEL-COMPACTION.md) measured 89.5 MB
with FP16 storage and 50.8 MB with INT8 weight storage, with the observed
geometry changes retained in its report. These results support retaining the
connected service as the application default while a faithful local pipeline,
verified asset delivery, and device performance are developed and measured.

## Completed Cardstream static inspection

The [cloud inspection job](https://huggingface.co/jobs/ahzs645/6b18a25e6c8590431152e6bc)
downloaded and hash-verified the exact released archive and ONNX model. It
completed successfully; no weights were downloaded into this checkout.
The [receipt](../../services/card-geometry/validation/client-runtime-static-analysis.json)
includes the archive inventory, operator counts, versions, and full bounded
ONNX Runtime mobile-analyzer output. The exact submitted Python source is
[`archive_mobile_probe.py`](../../services/card-geometry/validation/archive_mobile_probe.py).
That script installs its pinned analysis dependencies and downloads the model;
run it on a cloud worker, not as a lightweight local source check.

The archive contains `labels.txt`, `model_info.json`, and a **130,906,538-byte
ONNX model**. It contains no `.pt` or `.pth` source checkpoint. The model uses
ONNX opset 17 and IR version 8.

ONNX Runtime 1.32.0's static analyzer reports these Core ML estimates after
its graph optimization:

| Core ML format | Supported nodes / optimized nodes | Partitions |
| --- | ---: | ---: |
| NeuralNetwork | 899 / 1,017 | 75 |
| MLProgram | 1,008 / 1,017 | 5 |

The MLProgram analysis identifies eight nodes using unsupported operators
(`Einsum`, `Expand`, `Gather`, `GatherElements`, `TopK`) plus one dynamic-shape
case. It recommends using the CPU provider as the starting point because
partitioning can erase acceleration gains. These are static estimates with
unchecked operator caveats: **99.1% node coverage is not 99.1% of execution
time**, and the analyzer did not execute Core ML or run on an iPhone. Measure
CPU/XNNPACK against the explicit MLProgram provider on Apple hardware before
choosing a performance default.

The browser job also analyzed the exact dynamic YOLO export. Its static Core
ML MLProgram estimate covers 29 / 466 optimized nodes in four partitions.
The analyzer separately reports 413 dynamic-shape exclusions and 30
operator-support exclusions; these reason counters are not additive.
The analyzer's hypothetical fixed-shape estimate rises to 436 / 466 nodes in
five partitions, but that is not an executed or exported alternative. Neither
estimate establishes Apple performance. Shape specialization must preserve
the existing rectangular preprocessing rather than silently replacing it
with square letterboxing.

## What a faithful local implementation must preserve

The authoritative artifact identities and numerical settings are in
[`models.json`](../../services/card-geometry/models.json). The processing
contract is implemented in
[`models.py`](../../services/card-geometry/card_geometry/models.py) and
[`pipeline.py`](../../services/card-geometry/card_geometry/pipeline.py).

- The current YOLO checkpoint is distinct from the older geometry export
  experiment retained in the September reports. Reusing those historical
  exports would change the proposal model.
- YOLO adds a 192-pixel black context margin and uses Ultralytics rectangular
  letterboxing. A static 640 × 640 export is a changed input transform for
  nonsquare images; dynamic ONNX dimensions can preserve the actual prepared
  tensors.
- Cardstream operates on each padded YOLO region. It resizes RGB pixels with
  OpenCV bilinear interpolation and applies ImageNet normalization.
- The decoder resizes mask logits to the region before thresholding, then
  extracts and simplifies the largest contour. It preserves exterior padding,
  validates quads, and performs polygon suppression. Executing the neural
  network alone does not reproduce these geometry operations.
- A refiner abstention does not substitute the original YOLO quad. Printed
  orientation remains unknown at this stage.

## Web implementation boundary

The web app already uses ONNX Runtime Web 1.30.0 for recognition. The exact
geometry pair still needs a dedicated inference worker, a pose decoder,
faithful mask/contour processing, and verified model delivery and caching.

Single-thread WebAssembly is the baseline that does not require cross-origin
isolation. WebGPU availability must be detected and the exact model tested;
Safari 26 added WebGPU on Apple platforms, but browser API support does not
establish the performance or operator coverage of this model.

The existing Pages demo does not establish offline delivery of the new model
assets. The private Hugging Face token must remain on the server; a local
client needs an appropriate model distribution path rather than that token.

## iOS implementation boundary

ONNX Runtime Mobile offers a route to reuse both ONNX graphs through native
iOS APIs, initially on the CPU and then with acceleration assessed against the
actual graphs. A Core ML-only route needs exports from the corresponding
source weights and a numerical comparison; current Core ML Tools does not
accept ONNX as a supported source format.

The existing iOS app has Core ML recognition-asset installation and
perspective-crop support, but no Cardstream runner or equivalent mask/contour
decoder. The checked-in Apple PR-test scripts and tests do not provide a
private geometry artifact download step. A Linux conversion or static
operator analysis is not Apple runtime execution.

Native acceptance requires the exact weights, equivalent preprocessing and
decoded quads, verified atomic installation, cold and warm timings, memory
measurements, and repeated-capture/cancellation checks on Apple hardware.
Physical iPhone latency remains a separate measurement from cloud browser
latency or Mac conversion success.

## Primary runtime references

- [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html)
- [ONNX Runtime mobile deployment](https://onnxruntime.ai/docs/tutorials/mobile/)
- [ONNX Runtime Core ML execution provider](https://onnxruntime.ai/docs/execution-providers/CoreML-ExecutionProvider.html)
- [Core ML supported source formats](https://apple.github.io/coremltools/docs-guides/source/target-conversion-formats.html)
- [Core ML prediction requires Apple runtime](https://apple.github.io/coremltools/docs-guides/source/model-prediction.html)
- [Ultralytics Core ML export](https://docs.ultralytics.com/integrations/coreml/)
- [RF-DETR native Core ML export](https://rfdetr.roboflow.com/latest/exports/coreml/)
- [WebKit features in Safari 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
