# iOS scanner resources

Packaging policy: all scanner assets ship bundled in the app for now; R2
delivery is planned later (fingerprint DB first, then the index — see
`docs/scanner-asset-packaging.md`).

The CoreML model and embedding index bundled by the iOS scanner are generated
build outputs that are **tracked in git** — the app is built by Xcode Cloud
from a fresh clone, so anything not committed simply never ships (which is
exactly how the scanner silently broke before these were tracked):

- `CardEmbeddings.mlpackage` — DINOv2-small image encoder (`image` 224→`embedding` 384-d).
- `CardDetector.mlpackage` — one-class YOLO11s detector (ultralytics, trained on GPU, exported to Core ML with NMS) used to locate a card before Vision corner refinement. Compiled to `CardDetector.mlmodelc` in the bundle.
- `CardsIndexVectors.bin` — packed int8 index (header `[Int32 count, Int32 dim]` + int8 rows, scale 127).
- `CardsIndexMetadata.json` — `annIndex → {cardId, name, game, setCode, …}`.

Refreshing the index (new sets) therefore means regenerating and committing
these files. `CardFaceGate.json` is the small rejection-gate artifact; its
canonical fixture is
`apps/server/fixtures/models/card-face-rejection-gate-dinov2.v1.json`.

Xcode (synchronized folder groups) auto-includes them once present; the
`.mlpackage` is compiled to `CardEmbeddings.mlmodelc` in the app bundle.

## Regenerate

From the repository root, use the complete iOS asset pipeline:

```bash
bash scripts/ios-assets.sh build
bash scripts/ios-assets.sh check
```

The lower-level model and index commands used by that pipeline are:

```bash
# 1. CoreML model (needs the py3.11 venv — coremltools lacks a 3.14 BlobWriter).
python3.11 -m venv mobile-apps/ios/scripts/.venv-coreml
mobile-apps/ios/scripts/.venv-coreml/bin/pip install coremltools torch transformers pillow
mobile-apps/ios/scripts/.venv-coreml/bin/python mobile-apps/ios/scripts/convert-dinov2-coreml.py

# 2. Index files (from the web index artifact).
cd apps/server && pnpm exec tsx src/scripts/build-ios-index.ts \
  --index ../apps/web/public/scan-index/pokemon-embeddings.json

# 3. Card detector (after preparing the downloaded Roboflow archives).
#    --tight-crops adds the borderless-card training regime — without it the
#    detector fires on interior panels of already-cropped cards.
python3 scripts/prepare_createml_card_detector.py \
  /path/to/ios-replay/datasets /path/to/createml-card-detector --tight-crops
python3 scripts/createml_to_yolo.py \
  /path/to/createml-card-detector /path/to/yolo-dataset
# Train YOLO11s on GPU (Colab: unzip dataset, `pip install ultralytics`, then):
#   YOLO('yolo11s.pt').train(data='data.yaml', epochs=60, imgsz=640, batch=32)
#   model.export(format='coreml', nms=True, imgsz=640)  -> CardDetector.mlpackage
# Score any candidate model against Create ML splits without rebuilding the app:
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun swift \
  mobile-apps/ios/scripts/evaluate-card-detector.swift \
  CardDetector.mlpackage /path/to/createml-card-detector/tight-test
# (Legacy on-Mac Create ML path: mobile-apps/ios/scripts/train-card-detector.swift;
#  clear $TMPDIR/CreateMLModels first — it leaks ~30 MB per training iteration.)
```

**Parity note:** the model bakes ImageNet normalization. `CardEmbeddingEncoder`
matches the web HF processor's geometry before inference (resize shortest edge
to 256 → center-crop 224). Validate web↔iOS top-K agreement on real crops when
refreshing either model or index artifact.
