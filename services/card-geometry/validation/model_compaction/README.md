# Cloud-only compact model experiment

This experiment measures smaller serialized versions of the exact production
YOLO11s-pose and Cardstream ONNX graphs. It does not change deployed model pins,
application defaults, precision settings, or client asset delivery.

## Variants

- `fp32-baseline`: the unchanged Cardstream release and a dynamic ONNX export
  of the exact trusted YOLO checkpoint, using the existing export settings.
- `fp16-storage`: eligible FLOAT initializers with at least 512 elements are
  stored as FP16 and restored to FP32 through standard ONNX Cast nodes.
  This includes eligible large bias/norm/position constants. Small constants,
  graph-input/subgraph-referenced tensors, nonfinite tensors and tensors
  outside the finite FP16 range remain unchanged.
- `int8-weight-storage`: eligible Conv, MatMul and Gemm weight operands use
  symmetric INT8 values and per-output-channel scales, restored through
  DequantizeLinear. Biases, unsupported uses and ambiguous shared weights
  remain unchanged. Activations are not quantized; no calibration set is used.
- `mixed-fp16-yolo-int8-cardstream`: the two corresponding compact graphs
  combined without changing either conversion.

All original arithmetic nodes and graph input/output definitions remain
unchanged. Both transforms are lossy. They target download and installed file
size; a runtime optimizer may expand the stored weights before inference.
They do not establish lower peak RAM use, faster computation, or equivalence
to a full FP16/INT8 execution pipeline.

## Remote execution

Use the previously tested image:

```
pytorch/pytorch@sha256:77f17f843507062875ce8be2a6f76aa6aa3df7f9ef1e31d9d7432f4b0f563dee
```

Pack the service's `models.json` and `card_geometry/*.py`, both validation
directories (`client_compatibility` and `model_compaction`), and the frozen
`tools/card-geometry/external-outline-benchmark/contract.json`. Preserve
repository-relative paths. Exclude caches, images and model binaries.

On a bounded CPU-upgrade Hugging Face worker with the existing read-only
`HF_TOKEN` secret binding:

```sh
python -m pip install -r services/card-geometry/validation/client_compatibility/requirements.txt
python -m playwright install --with-deps chromium webkit
OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 HF_HUB_DISABLE_TELEMETRY=1 YOLO_CONFIG_DIR=/tmp/ultralytics python services/card-geometry/validation/model_compaction/probe.py
```

Use a 30-minute outer job timeout. Playwright's default timeout does not bound
arbitrary model promises; the job timeout provides the hard execution bound.
No models or evaluation images are fetched by local syntax checks.

## Evidence and limits

The probe records raw ONNX and gzip-level-9 sizes and hashes. Gzip is lossless
transport compression; it does not further reduce the decoded graph's size.

The CPU comparison uses the first three photos in each of five fixed scene
slices from the pinned real evaluation manifest (15 total). Selection uses
scene and manifest order, never truth labels. The original PyTorch proposal
model and original Cardstream graph provide the reference. Every candidate's
own proposals determine its refinement crops. A separate original-crop check
isolates the refiner's contribution to differences.

All three compact pairs run in actual Chromium and Linux WebKit through the
existing ONNX Runtime Web 1.30.0 single-thread WASM harness, on the first binder
and handheld photos. The comparison reuses the original Python preprocessing
and decoder and compares against the original FP32 production pipeline. The
prior FP32 browser receipt remains separate; this job reruns FP32 on CPU only.

Geometry agreement requires matching counts and every matched polygon's IoU
to be at least 0.99, with a positive reference count. A completed job means the
experiment finished; each candidate retains its own runtime and geometry
results. A candidate's preliminary gate must pass CPU and both browser checks.
That gate is not a full accuracy evaluation or automatic promotion. Raw tensor
differences remain diagnostics and do not replace decoded-geometry comparison.

Weights, photos and raw tensors stay on the worker. The output contains only
aggregate counts, numerical differences, source/model hashes and timings.
`COMPACT_REPORT_PART` lines carry indexed JSON text fragments; concatenate
their `text` fields in index order and verify `COMPACT_REPORT_SHA256` before
parsing. This avoids long-log-line fragmentation. No native iOS, Safari on a
device, WebGPU/CoreML, offline installation, or peak-memory test is implied.
