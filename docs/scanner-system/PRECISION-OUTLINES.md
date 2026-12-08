# Default connected capture outlines

## Decision

Connected final captures use **YOLO11s-pose proposals followed by Cardstream v2
segmentation** through the shared server geometry service. The browser camera
and binder workbench, ordinary image uploads, and native camera/photo capture
paths share this model pair. Local camera previews keep their existing fast
detectors. Card identity, printing review and saving continue through the chosen
recognizer and existing collection workflow.

The decision follows the [December 8 external-outline benchmark](benchmarks/2026-12-08-external-outline-models/RESULTS.md).
On the frozen 600-photo / 700-card real set, Cardstream refinement retained
677 found cards and increased tight outlines from 521 to 625. On the narrower
human-labeled subset it found 129/139 cards, with 89 tight outlines, compared
with 128/139 and 46 for the proposal baseline. These are geometry results, not
recognition accuracy or phone latency. The additional refinement measurement
was a CPU measurement; new phone sessions and the synthetic ROI comparison
remain separate qualification work.

## User behavior

- **Precision / server outlines** is the connected capture default. It sends
  the final photo once to the user's configured authenticated server. The UI
  labels the server processing choice; web recognition can still run locally.
- An explicit **On this device / Local Only / On-Device** selection remains
  local. Local backends, demo data and unauthenticated flows do not upload
  captures to obtain precision geometry.
- The client checks service availability before submitting a photo. Missing
  configuration, model warmup, a busy worker, transport failure or zero final
  detections keep the existing local/manual fallback available.
- Manual corner corrections are authoritative. A returned outline cannot
  overwrite a newer capture, a changed account/session or manual edits.
- A binder photo is detected once before its cards enter review; individual
  pocket crops do not each trigger another server detection. Android retains
  its existing nine-pocket review limit and reports overflow explicitly.
- Perspective correction preserves valid corners beyond the photo boundary
  using black padding. Clients do not clamp server quads into the image.
- The returned geometry does **not** establish the printed top of the card.
  Rotation and identity/printing review still matter. The experimental video
  tools retain their existing experimental inference path.

## Request path and contract

The existing authenticated scanner router exposes:

| Request | Purpose |
| --- | --- |
| `GET /cards/scan/geometry` | Returns `available`, the pinned `pipeline` ID and an optional unavailability reason. It sends no photo. |
| `POST /cards/scan/geometry` | Accepts one `image` multipart file and returns the versioned geometry response without a wrapper. |

Express enforces authentication and existing scanner admission limits, accepts
only JPEG/PNG/WebP within 10 MiB and 24 megapixels, and keeps upload bytes in
memory. It sends raw bytes to the internal service and validates the response
against [`card-geometry.ts`](../../packages/api-types/src/card-geometry.ts).
The default worker timeout is 45 seconds. A disconnected client cancels the
upstream request. Client-side generation/session checks also discard late data.

The pipeline ID is `yolo11s-cardstream-v1`. Responses include both pinned
checkpoint SHA256 digests, EXIF-oriented image dimensions, up to 100 unique
detections, normalized convex clockwise quads and stage timings. The accepted
coordinate range is `[-0.25, 1.25]`, with an image-relative area minimum of
0.001. `printedOrientationKnown` must be false. Invalid identities, hashes,
winding, dimensions or response bounds are rejected before publication.

Six shared API interactions exercise available/unconfigured/unauthenticated
health probes and successful/unavailable/unauthenticated multipart inference.
They verify exact image bytes and the fields used by all three clients. The
provider suite uses the real Express authentication, multipart parsing and
image validation boundaries with an isolated geometry worker. It does not
substitute for actual model execution or phone-camera qualification.

## Deployment

Both Compose definitions include an internal `card-geometry` service with no
published host port. The backend defaults to `http://card-geometry:8080`. The
release image matrix builds `ghcr.io/ahzs645/tcger-card-geometry` using the
repository-root Docker context. Merging this source does not itself provision
an external worker or publish a mobile app.

Configure these values in the deployment's environment/secret store:

| Setting | Configuration |
| --- | --- |
| `HF_TOKEN` | Read access to the pinned private `ahzs645/tcger-universal-arcface` checkpoint. Passed only to the geometry service. |
| `CARD_GEOMETRY_URL` | Backend-only internal URL; defaults to the Compose service. Outside Compose, unset means local fallback. |
| `CARD_GEOMETRY_SERVICE_TOKEN` | Optional shared bearer secret on both backend and worker, including health probes. Keep a worker without this secret on a private network. |
| `CARD_GEOMETRY_TIMEOUT_MS` | Backend request deadline; defaults to 45000. |
| `CARD_GEOMETRY_CACHE_DIR` | Worker cache path; the Compose named volume mounts at `/models`. |

The image contains code and CPU inference dependencies. It downloads and
hash-verifies model artifacts inside the running service, then warms them in a
background thread. Health probes return unavailable/starting until that
finishes. Backend startup and local scanning remain possible during warmup.
No model checkpoint or capture photo is added to the repository or bundled in
the clients. Existing preview detectors and installed recognition packs are
unchanged by this service.

See the [service README](../../services/card-geometry/README.md) for the exact
decoder, provenance, limits and runtime checks, and
[`models.json`](../../services/card-geometry/models.json) for immutable artifact
identities. The feature registry records `scanner.geometry.yoloCardstream` as
**track**. Implemented client code and passing Linux tests are not a claim of
executed iOS or full three-platform camera parity; iOS verification requires
the repository's local Mac/Xcode workflow.
