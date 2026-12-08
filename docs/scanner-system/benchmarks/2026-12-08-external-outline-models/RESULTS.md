# TCGer: five external card-outline models

8 December 2026. This report records completed inference experiments on Hugging Face Jobs. The reference baseline is the retained September 8 YOLO11s-pose prediction set.

## Findings

**Cardstream used to refine YOLO-proposed regions is the strongest real-photo outline candidate in this experiment. Corndog is the faster alternative.** The completed follow-up nearly doubles tight human-labeled outlines while preserving overall human coverage. This supports further refinement integration work, not a general detector replacement across all scenes. QuadDet's strong aggregate outline precision comes with a substantial human-scene recall loss, and the tested document-corner implementations are below the baseline.

Cardstream on YOLO regions found **129/139 human-labeled cards**, with **89/139 tight outlines** and mean assigned IoU **0.8311**. Across all real references it found **677/700**, with **625/700 tight**, **25 extras** and **0 duplicates**. Its mean additional refinement time was **367.3 ms per real photo**. This is an exploratory real-release follow-up selected after observing strong single-card geometry in the original run; its synthetic ROI behavior remains unevaluated.

Corndog on YOLO regions improves the human-labeled tight count from **46 to 72**, while found cards decrease from **128 to 123**. Its mean assigned IoU across every human target changes from **0.7793 to 0.7879**. The improvement is uneven: binder tight outlines fall from 27 to 19, while duel-field tight outlines rise from 8 to 17 and steep-playmat tight outlines rise from 2 to 10. On synthetic scenes, this same fixed refinement loses both coverage and tight outlines relative to baseline.

QuadDet increases all-real tight outlines from **521 to 577**, but **49 of the 56 additional tight outlines come from imported references**. Human tight outlines increase only from 46 to 53 while found cards fall from 128 to 102. Its low extra-detection count is therefore a precision/coverage tradeoff, not an overall improvement on the human-labeled scenes.

## Runs and frozen inputs

- [Five-model smoke job](https://huggingface.co/jobs/ahzs645/6b186fe6126924c4c8518ff3): all five loaded and ran; baseline parity passed.
- [Original full comparison](https://huggingface.co/jobs/ahzs645/6b1870a7126924c4c851917f): all five completed. Eight variants each processed 600 real photos and 1,000 synthetic photos. Runner time was 28.25 minutes, excluding container/package preparation before the entry point.
- [Cardstream real refinement follow-up](https://huggingface.co/jobs/ahzs645/6b187707126924c4c8519cf9): Cardstream full-photo inference plus YOLO-region refinement on all 600 real photos; no synthetic ROI pass.

The original result is retained in [results-summary.json](results-summary.json). The completed follow-up result is retained separately in [cardstream-real-refinement-summary.json](cardstream-real-refinement-summary.json). [run-verification.json](run-verification.json) records summary hashes, source hashes and the validation outcome. Reproduction instructions and pinned implementations are in [the benchmark source directory](../../../../tools/card-geometry/external-outline-benchmark/README.md).

| Release | Photos | Reference cards | Annotation detail |
| --- | ---: | ---: | --- |
| Real v6 | 600 | 700 | 139 human-corner cards in 98 photos; 561 imported references in 502 archive photos |
| Synthetic multigame | 1,000 | 3,651 | Generated reference geometry across five scene slices |

The private dataset revision is `3e03b753158b602b9f4ec3bdace2de05a5b2e5f2`. The exact corpus hashes, manifest hashes, baseline prediction hashes, checkpoint hashes and historical scorer archive are pinned in the source contract and summary. Both baseline score sets were reproduced before candidate inference: real **677 found / 521 tight / 47 extras / 2 duplicates**, synthetic **3,372 found / 2,518 tight / 843 extras / 22 duplicates**.

## Human-corner results

**Found** means polygon IoU at least 0.5; **tight** means IoU at least 0.9. IoU is the intersection area divided by the union area of the predicted and reference outlines. These are geometry scores, not card-identification accuracy.

The following diagnostic uses a maximum-total-IoU one-to-one assignment across each complete photo, then selects the 139 human-corner targets. Every target stays in the mean-IoU denominator. An unassigned target contributes zero; an assigned overlap below 0.5 retains its actual value. Counts from this diagnostic must not be silently mixed with the historical primary matcher below.

| Variant | Found / 139 | Tight / 139 | Mean assigned IoU |
| --- | --- | --- | --- |
| YOLO11s saved baseline | 128 | 46 | 0.7793 |
| QuadDet — full photo | 102 | 53 | 0.6374 |
| Corndog 1.39 — full photo | 88 | 45 | 0.5609 |
| Corndog 1.39 — YOLO regions | 123 | 72 | 0.7879 |
| Cardstream v2 — full photo | 91 | 59 | 0.5882 |
| DocQuadNet256 — full photo | 64 | 12 | 0.4033 |
| DocQuadNet256 — YOLO regions | 82 | 26 | 0.5381 |
| DocCornerNet320 — full photo | 77 | 3 | 0.4335 |
| DocCornerNet320 — YOLO regions | 111 | 12 | 0.6251 |
| Cardstream v2 — YOLO regions (follow-up) | 129 | 89 | 0.8311 |

### Human scenes and off-frame cases

Each cell is **found / tight**, with the target count in the column heading. Binder pages contain only three photos, so the 27 card instances should not be interpreted as 27 independent scenes. Off-frame is an overlapping subset of 62 human targets, not an additional scene category. This subset is distinct from the project's separate September phone capture session.

| Variant | Binder (27) | Duel field (33) | Handheld (57) | Steep playmat (22) | Off-frame (62) |
| --- | --- | --- | --- | --- | --- |
| YOLO11s saved baseline | 27 / 27 | 27 / 8 | 55 / 9 | 19 / 2 | 54 / 6 |
| QuadDet — full photo | 25 / 25 | 17 / 5 | 48 / 20 | 12 / 3 | 37 / 5 |
| Corndog 1.39 — full photo | 2 / 0 | 17 / 12 | 52 / 25 | 17 / 8 | 38 / 7 |
| Corndog 1.39 — YOLO regions | 27 / 19 | 27 / 17 | 50 / 26 | 19 / 10 | 48 / 16 |
| Cardstream v2 — full photo | 0 / 0 | 18 / 17 | 55 / 31 | 18 / 11 | 45 / 16 |
| DocQuadNet256 — full photo | 0 / 0 | 11 / 1 | 42 / 10 | 11 / 1 | 24 / 1 |
| DocQuadNet256 — YOLO regions | 27 / 11 | 11 / 5 | 37 / 9 | 7 / 1 | 20 / 2 |
| DocCornerNet320 — full photo | 0 / 0 | 13 / 0 | 50 / 2 | 14 / 1 | 39 / 0 |
| DocCornerNet320 — YOLO regions | 24 / 1 | 23 / 0 | 47 / 8 | 17 / 3 | 50 / 4 |
| Cardstream v2 — YOLO regions (follow-up) | 27 / 27 | 26 / 19 | 57 / 34 | 19 / 9 | 56 / 18 |

## Complete real-photo release

These counts use the historical deterministic greedy polygon matcher, preserved for comparability with existing TCGer reports. Extras and duplicates are separate categories. The 561 imported references are useful secondary overlap targets; they are not independent human corner measurements.

| Variant | Found / 700 | Tight / 700 | Extras | Duplicates |
| --- | --- | --- | --- | --- |
| YOLO11s saved baseline | 677 | 521 | 47 | 2 |
| QuadDet — full photo | 654 | 577 | 3 | 0 |
| Corndog 1.39 — full photo | 579 | 489 | 11 | 0 |
| Corndog 1.39 — YOLO regions | 669 | 553 | 20 | 1 |
| Cardstream v2 — full photo | 600 | 564 | 2 | 0 |
| DocQuadNet256 — full photo | 453 | 194 | 103 | 0 |
| DocQuadNet256 — YOLO regions | 559 | 259 | 100 | 0 |
| DocCornerNet320 — full photo | 491 | 126 | 88 | 0 |
| DocCornerNet320 — YOLO regions | 560 | 108 | 133 | 0 |
| Cardstream v2 — YOLO regions (follow-up) | 677 | 625 | 25 | 0 |

## Synthetic release

This is the same frozen threshold configuration, with no label-based tuning. The original comparison's eight candidate variants all completed this release. The added Cardstream region-refinement follow-up is explicitly unevaluated here.

| Variant | Found / 3,651 | Tight / 3,651 | Extras | Duplicates |
| --- | --- | --- | --- | --- |
| YOLO11s saved baseline | 3372 | 2518 | 843 | 22 |
| QuadDet — full photo | 2621 | 1672 | 228 | 1 |
| Corndog 1.39 — full photo | 734 | 341 | 114 | 0 |
| Corndog 1.39 — YOLO regions | 2888 | 2152 | 410 | 4 |
| Cardstream v2 — full photo | 642 | 348 | 17 | 0 |
| DocQuadNet256 — full photo | 192 | 43 | 679 | 0 |
| DocQuadNet256 — YOLO regions | 1833 | 662 | 1031 | 1 |
| DocCornerNet320 — full photo | 258 | 14 | 559 | 0 |
| DocCornerNet320 — YOLO regions | 2531 | 368 | 1161 | 6 |
| Cardstream v2 — YOLO regions (follow-up) | Not evaluated | Not evaluated | — | — |

All eight original external variants trail the saved baseline in both synthetic found and tight counts. Whole-photo single-target document/card regressors are structurally disadvantaged on multiple-card scenes; their ROI variants test the more practical refinement use. The corpus does not establish universal model quality or training-set independence.

## What was actually tested

| Model | Implementation and fixed configuration | Additional mode |
| --- | --- | --- |
| [CardCorpus QuadDet](https://github.com/cardcorpus/pokemon-card-scanner) | Released corner-enabled detector; native confidence 0.2, containment 0.75 and corner snapping; no recognition rescue or cut-off removal | None |
| [Corndog Fastweb Single 1.39](https://huggingface.co/HanClinto/ccgdetector-fastweb-single) | Released ONNX; 384-square input; native sharpness gate 0.02 | YOLO proposed regions |
| [Cardstream RF-DETR Seg Nano v2](https://github.com/Ximilar-com/cardstream) | Released ONNX; model-declared input shape; up to 100 score-ranked queries at sigmoid score >=0.5; masks converted to quads | Real-only YOLO proposed regions in the follow-up |
| [DocQuadNet256](https://github.com/egdels/makeacopy) | Released NCNN network and refined heatmap decoder; minimum score 0 | YOLO proposed regions |
| [DocCornerNet Regression 320](https://github.com/mapo80/DocCornerNet-Regression) | Released checkpoint, its configured clamp coordinate activation, no additional presence cutoff | YOLO proposed regions |

The ROI path expands each saved YOLO predicted quad's bounding rectangle by 10% of its width and height on each side. Crops outside the photo receive black padding. Crop coordinates are mapped back before shared filtering. The refiner never sees truth labels, and there is no fallback to the original YOLO outline when refinement abstains. A refiner can turn a loose proposal into a valid match, but it cannot search outside the proposed padded regions.

All models keep their native confidence semantics. The common score gate is zero, followed by the same convexity/area/aspect/frame checks and 0.5 quad NMS. Corndog sharpness is not a probability and does not receive YOLO's unrelated score cutoff. No model is trained, no weights are edited, and no threshold is selected using these evaluation labels.

DocQuadNet is **network plus refined heatmaps**, not the complete MakeACopy app. Mask/corner arbitration, rotation retries, edge snapping and Android rasterization are outside this test. Its result cannot be generalized to that complete app pipeline.

Cardstream's original real pass used four-vertex mask polygons for all 603 raw candidates. The synthetic pass used 701 such polygons and three minimum-area-rectangle fallbacks before common filtering. These are raw candidate diagnostics, not retained-detection percentages. Compact prediction artifacts contain quads and scores, not full masks.

The external models supply cyclic geometric corners without identifying the printed top of a card. Printed-order fields retained by the historical scorer are not a valid capability ranking here. The aggregate JSON also records cyclic corner error on eligible human/synthetic corner labels; imported fitted corners are excluded from that precision metric. Matched-only corner errors can cover different target subsets, so they must be read alongside recall.

## Cloud CPU timings

Hugging Face CPU Upgrade (8 vCPU, 32 GB), with two threads per model runtime. These measurements include native preprocessing, forward inference, decoding and common geometry filtering; image file reading is excluded. Region-refinement timings include every crop and model call for that photo but **exclude the saved upstream YOLO inference time**. Baseline latency was not remeasured. These are cloud timings, not mobile-device measurements.

| Variant | Real mean ms/photo | Real p95 ms/photo | Synthetic mean ms/photo |
| --- | --- | --- | --- |
| QuadDet — full photo | 548.4 | 641.3 | 355.7 |
| Corndog 1.39 — full photo | 12.0 | 12.2 | 12.2 |
| Corndog 1.39 — YOLO regions | 16.1 | 26.6 | 50.6 |
| Cardstream v2 — full photo | 301.6 | 304.9 | 303.4 |
| DocQuadNet256 — full photo | 31.0 | 31.6 | 30.8 |
| DocQuadNet256 — YOLO regions | 38.6 | 63.6 | 128.4 |
| DocCornerNet320 — full photo | 18.2 | 18.9 | 17.0 |
| DocCornerNet320 — YOLO regions | 19.8 | 32.8 | 47.8 |
| Cardstream v2 — YOLO regions (follow-up) | 367.3 | 606.2 | Not evaluated |

QuadDet's loaded network was measured at **1,383,151 parameters**, with a **5,667,108-byte** checkpoint. DocCornerNet was measured at **1,002,025 parameters**, with **4,008,100 parameter bytes** and a **12,251,088-byte** checkpoint containing additional state. These measurements describe storage, not accuracy or end-to-end memory demand. Cardstream's tested ONNX file is **130,906,538 bytes**. Original weights remain on the cloud workers.

## Interpretation and next validation

**Prioritize Cardstream as an outline-refinement candidate after an existing detector proposes the card.** On human references it changes found/tight counts from 128/46 to 129/89, and mean assigned IoU from 0.7793 to 0.8311. It preserves all 27 tight binder outlines, increases handheld found/tight from 55/9 to 57/34, and improves off-frame found/tight from 54/6 to 56/18. The duel-field found count still drops from 27 to 26, so this is not a per-case guarantee. Whole-photo Cardstream alone finds no binder cards in the three-page slice; the two-stage use is essential to the observed result.

Cardstream's mean additional refinement cost is about 367 ms per real photo, versus 16 ms for Corndog on this cloud CPU. That makes Cardstream the stronger measured accuracy candidate and Corndog the lighter alternative, pending actual device/runtime testing. Corndog's binder and synthetic regressions argue against applying it unconditionally. Cardstream's synthetic ROI behavior is still unevaluated. QuadDet is interesting for clean archive-style card images, while the tested DocQuadNet and DocCornerNet paths do not merit integration on this evidence. Keep the retained YOLO11s prediction set as the comparison baseline for subsequent work.

Before a production choice, validate the shortlisted refinement path on the separate **75-photo September phone session**, including its cut-off and device-angle cases, and measure the actual exported model on the intended devices. This run does not evaluate that phone set, printed orientation, an inner artwork border, downstream identity recognition, temporal tracking or mobile export. No external training-set overlap audit was performed; neither overlap nor independence is established by this experiment.

Code and aggregate results are retained in an experiment branch. Private source photos, per-image predictions and the small visual diagnostic remain outside the public Git repository. Per-image outputs can be recovered from the private HF job logs using the supplied hash-verifying recovery utility.
