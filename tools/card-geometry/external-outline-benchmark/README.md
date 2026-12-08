# External card-outline comparison — 8 December 2026

Cloud jobs:

- [Five-model load and inference smoke](https://huggingface.co/jobs/ahzs645/6b186fe6126924c4c8518ff3): all five completed; baseline score parity passed.
- [Full frozen benchmark](https://huggingface.co/jobs/ahzs645/6b1870a7126924c4c851917f): completed all five models and eight variants on both releases; baseline parity passed.
- [Cardstream real-photo refinement follow-up](https://huggingface.co/jobs/ahzs645/6b187707126924c4c8519cf9): completed full-photo inference and baseline-proposed ROI refinement on all 600 real photos; repeated full-photo predictions matched the original run.

Read the [complete results and interpretation](../../../docs/scanner-system/benchmarks/2026-12-08-external-outline-models/RESULTS.md).
Cardstream refining YOLO regions produced 89 tight human-labeled outlines out of
139, versus 46 for the saved baseline, while finding 129 versus 128 cards.
Corndog is the faster alternative at 72 tight / 123 found. Cardstream's synthetic
ROI behavior and mobile runtime remain unevaluated.

This is an inference-only comparison of five released models against TCGer's
retained September 8 YOLO11s-pose predictions. It does not train, edit weights,
export mobile models, change production scanner behavior, or promote a model.

## Frozen inputs

`contract.json` pins the private dataset release, baseline prediction files,
byte hashes, corpus hashes and historical scorer archive. The worker runs the
existing corpus preflight, validates every record ID, and re-scores the baseline
before testing candidates. Expected baseline found/tight counts are 677/521 of
700 real cards and 3372/2518 of 3651 synthetic cards. Both releases have canonical
files at the selected revision; the existing downloader also supports sharded
transport layouts if present.

Images and checkpoints are downloaded only by the Hugging Face worker. No
training labels are passed to model inference or used to select ROIs.

## Predeclared variants

| Model | Full-photo variant | Additional variant |
| --- | --- | --- |
| CardCorpus QuadDet | Released detector, confidence 0.2, containment 0.75, corner snapping; no recognition rescue/cut-off removal | None |
| Corndog Fastweb Single 1.39 | One card, native sharpness gate 0.02 | Same model on every saved baseline predicted card ROI |
| Cardstream RF-DETR Seg Nano v2 | Up to 100 score-ranked queries, sigmoid score >=0.5, native mask-to-quad conversion | None in original run; real-only ROI follow-up below |
| MakeACopy DocQuadNet256 | Released NCNN, refined heatmap corners | Same model on every saved baseline predicted card ROI |
| DocCornerNet Regression 320 | Released checkpoint, checkpoint's clamp activation, no added presence gate | Same model on every saved baseline predicted card ROI |

ROI bounds come only from the saved baseline's predicted quads, expanded by 10%
of their width and height on each side. Exterior canvas is black. There is no
ground-truth crop and no fallback to the baseline quad when a refiner abstains.
The ROI variants depend on the baseline's proposed regions and cannot search
outside those padded regions. They can turn a loose baseline proposal into a
valid match, so their matched-card recall is not capped at the baseline's recall.

DocQuadNet here is the released network with its subpixel heatmap decoder, not
the complete MakeACopy application: mask/corner arbitration, rotation retries,
edge snapping and Android rasterization are outside this experiment.

After native confidence gates, all candidates use TCGer's structural quad checks
and 0.5 quad-NMS. The shared minimum score is zero because scores are not mutually
calibrated; Corndog's sharpness must not receive YOLO's unrelated 0.05 cutoff.
No threshold is tuned on the evaluation labels.

### Cardstream real-photo refinement follow-up

The Cardstream ROI experiment was selected after examining the original
full-photo results. Report it separately as an exploratory follow-up to the
predeclared comparison. `run_cardstream_real_refinement.py` imports the unchanged
runner, keeps only the real release, and enables Cardstream's baseline-ROI
variant. It repeats full-photo inference as a consistency check and evaluates
both variants on all 600 real photos. It uses the same 10% padded baseline
proposals, confidence gate and structural filters; the synthetic release is
outside this follow-up.

## Evaluation

The primary score uses the existing deterministic greedy polygon matcher and
reports found/tight counts, misses, duplicates, extras and scene slices. Separate
diagnostic metrics use maximum-total-IoU assignment over the full photo, then
divide targets into 139 human-corner labels and 561 imported references. Every
target stays in the overlap denominator: unassigned targets have zero overlap,
while assigned overlaps below the 0.5 found threshold retain their actual value.
This diagnostic's matching is distinct from the primary score and must not be
mixed with its counts.

External models predict geometry without printed-card orientation. Their
orientation confidence is null. The primary report retains legacy orientation
metrics for traceability, but these are unsupported capabilities for the external
models. Cyclic corner error is reported separately on eligible human/synthetic
corner labels, with counts of eligible and matched targets. Imported fitted
corners do not enter this precision metric.

The 75-photo September 9 phone session is not part of these HF releases and is
not evaluated here. This first pass does not establish improvement on that
session's out-of-frame and device-angle slices, nor downstream identification
or phone performance.

## Runtime and results

Use the pinned PyTorch container and packages in `requirements-cloud.txt`.
The measured runner is CPU Upgrade (8 vCPU / 32 GB); model runtimes use two
threads. Latency includes model-native preprocessing, inference, decoding and
shared quad filtering, and excludes image file reading. ROI latency includes
crop creation and all refinement calls for a photo, but excludes the already
saved upstream detector's inference time. These are cloud CPU timings, not
mobile latency predictions.

The smoke mode exercises one image per scene slice and checks all model
artifacts and output contracts. The full mode processes all 1600 images. Every
completed candidate emits exactly one schema-valid row per release record.
Candidate exceptions are reported as failures, never as a completed all-miss
evaluation.

### Reproduce on Hugging Face Jobs

`launch_hf.py` packages the exact runner, two adapters and contract from this
directory into a hash-checked inline source bundle. The Cardstream refinement
profile additionally includes its fixed wrapper. The worker uses the immutable
PyTorch image and exact package pins in `requirements-cloud.txt`; installation,
image downloads and model downloads all happen in the cloud worker.

Inspect a launch without installing any dependencies or contacting Hugging Face:

```bash
python launch_hf.py --dry-run
python launch_hf.py --dry-run --smoke --models cardcorpus doccornernet
python launch_hf.py --dry-run --cardstream-real-refinement
```

For submission, install only the pinned Hub client locally and use a Hugging
Face account with Jobs permission and read access to the private repositories
named in `contract.json`:

```bash
python -m pip install huggingface_hub==1.28.0
hf auth login
python launch_hf.py --smoke
python launch_hf.py
python launch_hf.py --cardstream-real-refinement
```

`--models cardcorpus doccornernet` selects a subset; omitting it runs all five.
The launcher selects CPU Upgrade and sets a 30-minute timeout for smoke or a
two-hour timeout for the full benchmark. `--cardstream-real-refinement` selects
the fixed real-only follow-up with a 45-minute timeout and cannot be combined
with `--smoke` or `--models`. It prints source hashes, configuration
and the submitted job URL. The cached login or `HF_TOKEN` is transferred through
the Jobs secrets field. The launcher does not print credentials or its bundled
command.

`run_benchmark.py` is the worker entry point. Its `/work/tcger-external` default
directory assumes the prepared container; the launcher prepares that container
and a separate `/work/tcger-external-source` source directory automatically.

The worker emits hash-checked gzip/base64 artifacts in private HF job logs:
compact per-image corner predictions, checkpoint summaries, a final summary,
and one small private visual sheet (yellow reference, cyan prediction). This
works with the connected account's read-repos/jobs scopes without requiring a
repository write token. Private source photographs and per-image outputs are
not included in the public Git repository. Code and aggregate results can be
retained in the experiment branch.

Recover those artifacts locally after saving the job log:

```bash
hf jobs logs JOB_ID > job.log
python recover_artifacts.py job.log --output-dir recovered
```

`recover_artifacts.py` also accepts saved connector JSON containing
`structuredContent.outcome.lines`, or `-` for standard input. It validates every
announced byte count and SHA-256 before writing any artifact, rejects missing or
conflicting chunks and unsafe filenames, and reuses identical existing files.
Overlapping log pages may repeat identical chunks. Partial logs must be completed
before recovery. Keep recovered predictions and the diagnostic image private.
The Cardstream follow-up uses the same artifact filenames as the original run,
so recover its log into a separate directory such as
`--output-dir recovered-cardstream-real-refinement`.

External sources and licenses are pinned in the adapters. They download exact
upstream implementations where practical instead of copying model definitions.
The detector-only CardCorpus weights are Apache-2.0; Corndog is AGPL-3.0;
Cardstream and DocQuadNet are Apache-2.0; DocCornerNet is MIT. Model weights are
not redistributed with this code.
