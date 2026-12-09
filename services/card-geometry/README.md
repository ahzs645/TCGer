# Server-assisted card outlines

This internal service runs the measured **YOLO11s-pose → Cardstream v2** pair for
connected final captures. It detects the outside card quadrilateral. It does not
identify a card, measure the printed inner border, or determine printed top.
Local/offline capture paths do not contact this service.

## Inference contract

`POST /v1/geometry` accepts raw JPEG, PNG or WebP bytes with `image/jpeg`,
`image/png`, `image/webp`, or `application/octet-stream`. The service rejects bodies over **10 MiB** and
decoded images over **24 megapixels**, or either side over **16,384 pixels**,
before inference. The side limit also bounds the fixed-context allocation for
unusually thin images. It supports a single still image, rejects animated WebP
and PNG, applies EXIF orientation, and reports the resulting image dimensions.

```json
{
  "schemaVersion": 1,
  "pipeline": "yolo11s-cardstream-v1",
  "image": {"width": 1200, "height": 1600},
  "detections": [{
    "id": "card-0",
    "confidence": 0.91,
    "quad": [
      {"x": 0.1, "y": 0.1}, {"x": 0.7, "y": 0.1},
      {"x": 0.7, "y": 0.8}, {"x": 0.1, "y": 0.8}
    ]
  }],
  "timings": {"proposalMs": 100, "refinementMs": 500, "totalMs": 600},
  "models": {
    "proposalSha256": "0f5bc3e2509c98837b4c57745af55b75f5acac5739a76d68122c46f0b9995327",
    "refinerSha256": "49ed13661765c7a09118000e5f2f6fa3e59071d1e4676ed0b2523b60e052ba2d"
  },
  "printedOrientationKnown": false
}
```

The numbers in this example illustrate the schema, not measured timings.
Coordinates use a top-left image origin and are normalized by corrected image
width/height. Quads have clockwise winding and a geometric top-left-most first
corner. The accepted exterior margin is **0.25**: a corner can be outside the
image in `[-0.25, 1.25]` and must not be silently clamped by a consumer. Corner
order conveys geometry only. `confidence` is Cardstream's native sigmoid class
score; it is not calibrated outline accuracy or a product of both model scores.

`GET /healthz` starts model initialization in a background thread on first use.
It returns `{pipeline, ready, status}` with HTTP 503 while `starting` or
`unavailable`, and 200 when `ready`. A failed initialization may retry after
30 seconds. Health remains responsive during inference. POST also starts
initialization if needed and returns 503 until ready. This avoids requiring a
photo upload to make an availability probe succeed.

Only one capture can be received/decoded/inferred at a time. Another capture
gets 503 `geometry_busy`; it is not queued. Other failures use
`{"error":{"code":"...","message":"..."}}`: 400 for malformed image input,
413 for image limits, 401 for a configured token mismatch, and 503 for temporary
model unavailability. Responses and failure logs omit exception messages,
stack traces, credentials and image bytes. Captures are processed in memory;
this service does not persist them.

## Model and decoder identity

`models.json` pins the private YOLO checkpoint revision and SHA256, the public
Cardstream release archive and extracted ONNX hashes, input/output tensors and
all measured decoder settings. The Cardstream ONNX is **130,906,538 bytes**;
only the server downloads it. Both fresh and cached files are verified before
loading. The release tar is never unpacked wholesale and no downloaded source
code is executed. The private, pickle-based YOLO checkpoint is loaded only
after it matches its trusted fixed digest. HTTP callers cannot select artifacts.

The pipeline preserves these benchmark decisions:

1. Add 192 black pixels to each side of the source. Pass contiguous **BGR**
   NumPy pixels to Ultralytics 8.4.138 at 640 px, confidence 0.01, IoU 0.99 and
   at most 100 proposals. Map keypoints back out of the fixed context.
2. Apply the existing dependency-free reference quad validator and NMS:
   confidence 0.05, area 0.001, exterior margin 0.25, NMS IoU 0.5 and the
   existing aspect bands. `reference_geometry.py` is vendored unchanged;
   its provenance and SHA are recorded in the manifest and `NOTICE`.
3. Bound each retained predicted quad, add 10% of its width/height on each
   side, floor/ceil to pixel boundaries, and black-pad outside the image.
   No labels or reference images enter ROI selection.
4. Stretch each ROI as **RGB** to 312×312 with OpenCV bilinear resize and
   ImageNet normalization. Decode all 100 Cardstream queries, drop the final
   no-object logit, apply sigmoid and keep native scores of at least 0.5.
5. Bilinearly resize mask logits before thresholding at zero; use the largest
   contour and the first four-vertex polygon in the measured epsilon sweep.
   Cardstream's minimum-area-rectangle and detection-box fallbacks remain.
   If Cardstream abstains, there is **no per-proposal YOLO fallback**.
6. Map ROI quads to the corrected source image and run the same structural
   validation/NMS, preserving Cardstream's native confidence gate. Return
   quads without asserting printed orientation.

The response adds a **100-detection safety cap after NMS**, retaining the
highest-confidence results with stable ties. This bounds the shared response
contract even if several ROIs each return many queries. It is a serving limit,
not a change to the published benchmark's scoring procedure.

The served model pair is the measured pair; it is not a newly trained or
quantized model. Runtime-equivalence smoke checks are distinct from the
recorded 600-photo external-outline benchmark. The service adds EXIF transpose
at its HTTP boundary; the frozen benchmark compares stored image pixels.

## Internal deployment

Build with the repository root as context and
`-f services/card-geometry/Dockerfile`. Run one Uvicorn worker, two CPU
threads per model, and mount a persistent model volume at `/models`. The image
uses CPU Torch wheels. Its health check starts warmup; the initial download and
graph warmup can take minutes. No model weights are included in the repository
or Docker build context.

| Variable | Purpose |
| --- | --- |
| `HF_TOKEN` | Server-side read access to the pinned private YOLO model repository. |
| `CARD_GEOMETRY_CACHE_DIR` | Verified model cache; defaults to `/models`. |
| `CARD_GEOMETRY_SERVICE_TOKEN` | Optional shared Bearer secret for Express→service calls, including health. |

Expose port **8080 only on the private application network**, with no host port
mapping. Express owns end-user authentication and proxies bounded requests.
If no shared service token is configured, the service deliberately accepts
private-network callers; that mode is not suitable for a public port. Never
send `HF_TOKEN` or the shared service token to a browser/mobile client. A local
fallback is a client policy for unavailable service or zero final detections,
not a change to this model pipeline.

## Validation

The [web and iOS runtime compatibility audit](../../docs/scanner-system/CLIENT-RUNTIME-COMPATIBILITY.md)
separates the connected application path from direct client execution. Its
cloud-only probe uses the exact pinned weights; local syntax checks do not
download models or evaluation photos.

Fast tests need neither model files nor Torch/ONNX:

```sh
python -m pip install -r requirements-test.txt
python -m unittest discover -s tests -v
```

Tests cover the shared golden decoder fixtures, exact proposal color/context,
ROI/exterior mapping, NMS, abstention, EXIF dimensions, HTTP limits, token checks,
single-capture concurrency, responsive readiness and atomic artifact hashes.

`validation/cloud_smoke.py` runs only on a cloud worker with the pinned weights
and a read token. It checks deterministic examples across scene slices against
the original evaluated YOLO source, saved YOLO proposals and the independently
written benchmark Cardstream adapter, then exercises actual HTTP inference.
The validation runner expects the existing reference files bundled under
`validation/reference/`; they are transport inputs, not runtime dependencies.
Its summary contains aggregate counts, versions, timings and parity checks;
private image bytes and identifying per-photo predictions stay on the worker.

### Recorded runtime check — 8 December 2026

The cloud check passed on **15 photos across five scene slices**, using the
actual pinned models on a CPU worker with two threads per model. All **41 fresh
YOLO proposals** matched the saved proposals at IoU ≥ 0.99; their mean assigned
IoU was 0.99976. The production proposal decoder exactly matched the original
evaluated source. The **40 resulting Cardstream quads** exactly matched the
benchmark adapter on the same fresh ROIs (maximum normalized corner difference
0.0), and an authenticated HTTP request ran both real models successfully.

Measured inference time was **399 ms median**, **2.82 s p95**, and **2.84 s
maximum** for this sample; three nine-card binder pages account for the slower
cases. These times exclude model download/warmup, HTTP transit and image decode.
They are a runtime sample, not a new full-corpus accuracy result.

The exact job, source hashes, versions, aggregate scene results and the first
helper-only failed attempt are retained in
`validation/runtime-validation-2026-12-08.json`. That receipt distinguishes the
model-path check from the final serving changes: still/animated WebP handling
and the post-NMS top100 bound were added afterward and covered by the final
**18 passing local tests**, including the repository golden fixtures. No cloud
sample exceeded nine outputs, so none would hit that final bound. No Docker
image build or native-device runtime test is implied by this receipt.

Cardstream source/checkpoint attribution is in `NOTICE` and
`LICENSE.cardstream`. Ultralytics has its own AGPL-3.0 / Enterprise licensing;
this service continues to use the project's existing Ultralytics model lineage.
