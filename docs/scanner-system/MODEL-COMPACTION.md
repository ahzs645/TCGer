# Compact geometry-model storage

The earlier 169.8 MB figure is the uncompressed FP32 baseline. It is not a
minimum installation size. A completed cloud experiment produced smaller
versions directly from the exact ONNX graphs, without retraining or replacing
the model architectures.

The most conservative compact candidate uses **89.5 MB of model files**, or
**74.8 MB when packaged with gzip**. It returns 40 outlines on the 15-photo
sample, with 39 matching the original pipeline at polygon IoU >= 0.99. The
remaining matched outline has IoU 0.98565. This is preliminary agreement with
the original model, not accuracy against human labels or a promotion decision.

## Measured sizes and geometry

The [Hugging Face job](https://huggingface.co/jobs/ahzs645/6b18c7c56c85904311531b92)
completed successfully. Its [full aggregate receipt](../../services/card-geometry/validation/model-compaction-validation.json)
retains the exact source/model hashes, conversion inventories, numerical
differences, browser results, and per-scene comparisons. Units below are
decimal MB (1,000,000 bytes).

| Weight storage | YOLO file | Cardstream file | Combined files | Combined gzip package | Original outlines matched at IoU >= 0.99 on CPU |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original FP32 | 38.9 MB | 130.9 MB | 169.8 MB | 147.1 MB | 40 / 40, exact final corners |
| FP16 storage | 19.5 MB | 70.0 MB | 89.5 MB | 74.8 MB | 39 / 40 |
| INT8 weight storage | 10.0 MB | 40.8 MB | 50.8 MB | 37.5 MB | 29 / 40 |
| FP16 YOLO + INT8 Cardstream | 19.5 MB | 40.8 MB | 60.3 MB | 46.9 MB | 32 / 40 |

The FP16 files are **47.3% smaller** than the original files; INT8 files are
**70.1% smaller**. Every variant returned 40 final outlines in total. Equal
counts do not by themselves prove equivalent outlines or correct detections.
The strict preliminary gate requires every reference outline to match at
IoU >= 0.99, with matching counts and a positive reference count. **None of the
compact candidates passed that complete CPU-plus-browser gate.**

FP16's single below-threshold match occurred on the second binder photo. Its
maximum normalized coordinate difference was 0.00240964, and its minimum
assigned overlap was 0.98564982. The mismatch remains when FP16 refinement uses
the original proposals, showing that refiner precision is sufficient to
produce it. The worst assigned overlaps were 0.98088556
for INT8 and 0.98050546 for the mixed pair. These overlaps describe changes
from FP32; they do not establish whether a changed edge is closer to truth.

Gzip is a separate lossless packaging step. The quoted gzip sizes were measured
on generated files with level 9 and deterministic headers. No compression
headers, client installation code, or deployed asset endpoint were changed.
After decompression, the graph has the size in the combined-files column.

## Actual browser execution

All three compact pairs loaded and executed in **Chromium 156.0.8078.4** and
**Linux WebKit 27.2**, using ONNX Runtime Web 1.30.0 with single-thread WASM.
The browser subset uses the first binder and handheld photos: ten original
outlines in total, tested separately in each engine.

| Compact pair | Chromium matches at IoU >= 0.99 | WebKit matches at IoU >= 0.99 |
| --- | ---: | ---: |
| FP16 storage | 10 / 10 | 10 / 10 |
| INT8 weight storage | 9 / 10 | 9 / 10 |
| FP16 YOLO + INT8 Cardstream | 10 / 10 | 10 / 10 |

These results separate successful graph execution from geometry agreement.
They also show why a two-photo browser pass cannot replace a wider evaluation:
the mixed pair passes this browser subset but matches only 32 / 40 original
outlines in the CPU sample. Precision-dependent mask/contour rounding can also
produce small differences between CPU and WASM outcomes.

As in the original compatibility experiment, **the browser runs the graphs;
the original Python functions prepare images and decode predictions**. This
does not implement a complete local TypeScript pipeline. It is not an iPhone,
iOS Safari, WebGPU, or Core ML execution test.

## What was compacted

The [conversion source](../../services/card-geometry/validation/model_compaction/transforms.py)
uses standard ONNX operations at the existing opset. It does not require a
PyTorch checkpoint for Cardstream.

- FP16 storage rounds eligible large floating initializers to 16 bits, then
  casts them back to FP32 before the original arithmetic. Small constants and
  unsafe or unsupported initializer cases remain unchanged. Eligible large
  bias, normalization, and position constants can be rounded too.
- INT8 storage quantizes eligible Conv/MatMul/Gemm weight operands with
  symmetric per-output-channel scales, then dequantizes them to FP32. Biases
  and other unsupported operands remain in their original form. Activations
  are not quantized and no calibration images are used for the conversion.
- The mixed pair combines the corresponding converted graphs without another
  transformation. Graph inputs, outputs, and original arithmetic nodes are
  checked for preservation; both converted files pass ONNX's full checker.

These are **storage transformations**. A runtime may expand the constants
when it loads or optimizes the graph. File-size savings therefore do not
establish lower peak RAM or faster inference. True low-precision execution
needs a separate provider and performance evaluation. The ONNX Runtime Web
[performance guide](https://onnxruntime.ai/docs/tutorials/web/performance-diagnosis.html)
specifically warns about full FP16 execution on the WASM CPU path; the FP16
storage experiment preserves FP32 arithmetic to avoid relying on that path.

## Recommendation and next acceptance work

Use the FP16-storage pair as the first candidate for broader quality evaluation:
it removes nearly half the model-file bytes with much less observed geometric
drift than the more aggressive INT8 variants. It is not yet a drop-in qualified
replacement under the existing strict comparison gate. The 15-photo sample
contains the first three records from each of five fixed scene slices, chosen
by manifest order without truth-label selection. It is not the full frozen
600-photo evaluation or an accuracy benchmark.

For further INT8 work, investigate selective quantization and representative
calibration with separate evaluation data. RF-DETR's official
[ONNX export guidance](https://rfdetr.roboflow.com/latest/exports/onnx/)
documents keeping sensitive operations and optional MLP projections in float;
its published examples use different model weights and data and cannot be
substituted for TCGer measurements. A substantially smaller architecture or
student model would require training and a new comparison.

The current production model pins and application defaults remain the FP32
pair. The [reproducible cloud runner](../../services/card-geometry/validation/model_compaction/README.md)
and this receipt make the compact candidates reviewable. No model weights,
private photos, or raw prediction tensors were downloaded into this checkout.
