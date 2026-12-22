---
library_name: timm
base_model: timm/fastvit_t8.apple_in1k
pipeline_tag: image-feature-extraction
tags:
  - trading-card-games
  - image-retrieval
  - arcface
  - onnx
  - coreml
---

# TCGer card recognition encoders

Small image encoders that turn a photo of a trading card into a 384-number
fingerprint. TCGer compares that fingerprint with a catalog index to name the
card, on the device and without a server.

The repository name says "universal" for historical reasons. The released
models are **three separate encoders**, one each for Pokémon, Magic: The
Gathering and Yu-Gi-Oh!. Never mix an encoder with another encoder's index or
thresholds.

## Which files are live

| Game | Release folder | Index rows |
| --- | --- | ---: |
| Pokémon | `exports/pokemon/full/physical-v2-107fe33b` | 19,507 cards |
| Magic | `exports/magic/full/visual-style-v2-5c27e506-r2` | 67,849 artwork families (109,546 printings) |
| Yu-Gi-Oh! | `exports/yugioh/full` | see `CardsIndexMetadata.json` |

Other recognition files are kept for provenance or rollback: older exports in
the parent folders, checkpoints and trainer snapshots under `training/`, job
scripts and settings under `jobs/` and `runs/`, source catalogs under
`catalogs/`, and the earlier Pokémon model under `baselines/`.

`geometry/` is separate work on finding card corners in a photo. This card does
not describe those models.

## Input and output

- Input: an upright, perspective-corrected crop of one card, RGB.
- Resize the short edge to 256 (bicubic), crop the centre 224 × 224, scale to
  0–1. ImageNet normalization is built into the exported graphs.
- Magic crops need grey-world white balance and a 1 % per-channel autocontrast
  before resizing. The other games must not use it.
- Output: a 384-value embedding, compared by cosine similarity.

## Training

FastViT-T8 (`fastvit_t8.apple_in1k`) with an ArcFace loss, one class per
recognition family, 12 epochs, 3 augmented views per card and epoch. Training
images are catalog images with synthetic perspective, colour, blur and noise.
Each release folder records its catalog revision, image library and settings in
`run-config.json`, `provenance.json` and `arcface-eval.json`.

## Results

**Synthetic queries** (augmented catalog images, not photos):

| Game | Recall@1 | Recall@5 | Queries |
| --- | ---: | ---: | --- |
| Pokémon | 97.8 % | 99.7 % | 2,005 held-out cards |
| Magic, artwork family | 99.3 % | 99.5 % | held-out families |
| Magic, exact printing | 94.5 % | 99.5 % | held-out families |
| Yu-Gi-Oh! | 99.4 % | 99.5 % | split not recorded in the evaluation file |

**Real phone photos**, through the full iOS pipeline:

| Game | Correct | Wrong accepts | No answer |
| --- | ---: | ---: | ---: |
| Pokémon | 47 / 76 | 0 | 29 |
| Magic, with title reading | 15 / 22 | 0 | 7 |

No real-photo result is recorded here for Yu-Gi-Oh!.

## Limits

- The synthetic scores are much higher than the real-photo scores. Judge a
  change by real photos.
- The photo sets are small and come from few sessions and devices.
- The models recognize artwork. Reprints that share artwork need the set code,
  collector number or a person to tell them apart.
- They always return a nearest card, even for a hand or an empty table. Use the
  app's acceptance thresholds and allow "no answer".
- They do not judge authenticity, condition or value.

## Licence and image rights

No licence has been chosen for these weights. Card artwork belongs to its
publishers. Settle both before making this repository public.
