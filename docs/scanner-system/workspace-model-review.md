# TCGer scanner model review

12 December 2026 · Connected collection workspace

**Keep the game-specific FastViT-T8 encoders for the next release.** The immediate risks are confident matches on empty inputs, inconsistent release thresholds and picking the wrong edition of a correctly recognized card. Spend the next evaluation cycle on those risks before paying for a larger training run.

## Published baseline

The private [Hugging Face model repository](https://huggingface.co/ahzs645/tcger-universal-arcface) contains the exports referenced by the Android manifests. Each manifest names a different epoch-11 checkpoint. Each game has its own 384-dimensional embedding space. A query should only be compared with the gallery built by its own encoder.

The [private scanner image library](https://huggingface.co/datasets/ahzs645/tcger-scanner-images) describes a reproducible image manifest, deterministic shards and coverage reports. Preserve that approach. The Hub connector exposed the model record and dataset description but did not return a detailed model card or private file inventory. I checked the shipped files via the [public release manifest](https://assets.tcger.ahmadjalil.com/scan-index/manifest.json) and mobile manifests. I did not audit the private training corpus or run training.

| Game | Web index | References | Web index size | Published minimum | Workspace minimum | ONNX SHA-256 prefix |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Pokémon | v4 | 19,507 | 18.8 MB | 0.65 | 0.65 | `cf29f497cd93` |
| Magic | v2 | 67,849 | 105.6 MB | 0.65 | 0.70 | `9c1b7c94e3f1` |
| Yu-Gi-Oh! | v1 | 14,683 | 10.1 MB | 0.60 | 0.65 | `b304bde2171d` |

Sizes are decoded decimal MB, excluding the 14.3 MB FP32 encoder per game and one shared 14.2 MB browser WASM runtime. Actual transfer, storage and peak memory differ. Each browser index and ONNX object matched its content hash. For each game the browser and Android ONNX bytes were identical. Decoding the web int8 gallery yielded the exact Android vector payload after its eight-byte header. The Android and iOS vector and metadata checksums also agreed. iOS uses Core ML. These checks establish artifact agreement. Device camera output, resampling, OCR, speed and final decisions can still differ.

The Android export reports compare two synthetic inputs per game. Near-identical output vectors on those probes are useful export checks, with no estimate of phone accuracy. The published web indexes currently omit the full acceptance profile. The workspace applies the stricter score and margin from the index and the [calibrated game profiles](../../tools/scanner-acceptance-policies.json). The separate classic scanner retains its own decision flow.

## Initial controls and failure cases

- In Chromium, I installed the published packages, disconnected the browser and imported one clean catalog image per game. Dark Alakazam, The Convincing General and “A Case for K9” each returned the intended card and could be added to the tray. The browser fetched the manifest, index, encoder and local WASM asset. No photo went to the scan API. These are catalog controls, with a fixture account. They cannot establish accuracy on independent photos.
- I ran 33 desktop ONNX probes using the published web galleries. Each model saw the three catalog images, solid black, gray and white, its own sample with blur and with a border, and rotations at 90°, 180° and 270°. I used a linear resize and the Magic normalization profile. These scores describe the embedding stage before the new browser blank-frame check. Browser resizing can change them.
- A black frame reached **0.994** for two Pokémon candidates. White and gray also exceeded 0.98. A gray crop reached **0.681** against Magic even after excluding 242 helper references. A Pokémon card queried against Magic reached 0.590. None of the 15 solid or wrong-game probes qualified for automatic capture under the workspace rules. The blurred Magic sample had the correct top result at 0.856 and a competitor at 0.844. It required review. Cosine similarity is not a probability.
- **Orientation matters.** The Magic control ranked the wrong card first at all three rotations (0.563–0.603). All three required review. Pokémon and Yu-Gi-Oh! retained the correct top match at each angle. Across 18 positive inputs, 15 ranked the expected ID first and 13 qualified under the embedding rules. All 13 were correct. The 18 inputs derive from only three clean cards, so these counts cannot estimate field accuracy. See the follow-up results below for orientation recovery.
- Magic has 109,546 printing records. **22,117 of 67,849 gallery rows contain multiple printings**, with up to 33 per row. A high artwork score alone cannot resolve the exact edition. The workspace preserves the printing IDs, scopes results to a supplied set and requires a choice when more than one remains.
- The existing [calibration notes](game-acceptance-policy.md) report three wrong accepts at the lower Magic setting and zero at 0.70 on 49 labeled frames. Another 108-frame comparison ranked the right Magic family first on 79 raw crops and 104 normalized crops. Pokémon's empty negative at 0.6476 was very close to 0.65. Yu-Gi-Oh! inherits a threshold without a labeled phone calibration set. Treat these samples as development evidence.
- The [outline benchmark](benchmarks/2026-12-08-external-outline-models/RESULTS.md) reports 677 of 700 real cards found and 625 tight outlines with Cardstream refinement, up from 521 tight outlines. The human-labeled subset had 129 of 139 found and 89 tight. An outline can be correct while card identity or printing is wrong. Connected outline refinement is a separate stage. On-device mode keeps the photo local.

## Changes in this checkout

- **Blank frames**. A luminance check rejects nearly uniform frames before inference, even with a single set chosen. It discards the brightest and darkest 1% and requires a range of at least 12 levels. The browser also checks focus. This targets empty images and isolated noise. Glare, backs and patterned tables still need phone testing.
- **Framing**. The web workspace rechecks uncertain Pokémon and Magic results below 0.85 on centered 90% and 80% crops. A winning printing must appear in at least two views without a close rival to qualify. Three views of one image count as one camera observation. Clear, empty and degenerate results skip this retry. Yu-Gi-Oh! has no corresponding development sessions.
- **Orientation**. An individual weak local photo can trigger retries at 90°, 180° and 270°. An automatic correction remains a suggestion for manual review. Live automatic capture, recordings and binder pages skip this sweep. The shared review screen offers **Rotate 90° and retry**. With the original 33 controls, the expected ID ranked first on 15 of 18 positives before angle recovery and 18 of 18 after it. All nine rotated controls ended with the intended first choice. Four needed correction. The original 13 qualifying positives remained correct. None of the 15 solid or wrong-game controls qualified. These probes deliberately bypass camera quality checks.
- **Printing verification**. For multiple candidates, **Read collector number** uses Tesseract in the browser, Vision on iOS and bundled ML Kit on Android. The shared code highlights a unique number match among candidates of the same name and game. Known conflicting sets and duplicate matches leave the choice open. It never adds a printing by itself. This uses text, with no set-symbol classifier. A synthetic footer reading `042/123` passed the offline browser test. Accuracy on real phone footers remains unknown.
- **Diagnostics**. Local replay uses only supplied reference IDs or explicit negatives for scoring. It reports decisions, abstentions, missed frames, first and first-five choices, median and p95 latency. Prior scanner output is never the reference. A server replay sends photos to that server.

## Archived phone captures

I replayed 160 labeled phone JPEG crops from seven project reference sessions using the [reviewed labels](../../mobile-apps/ios/TCGer/TCGerTests/DevModeSessionReplayTests.swift). Several frames show the same card. The sessions were used for development and calibration. They include no labeled Yu-Gi-Oh! cards or negative examples. No original photos are included in this change.

The desktop CPU run used the released ONNX weights and linear resizing. It measures one frame before the camera focus gate, orientation recovery, text verification or multi-frame consensus. Family recall counts a hit if a returned family contains the expected printing. Correct and wrong count only single-frame decisions eligible for acceptance.

| CPU evaluation | Frames | Family first | Family in first five | Correct | Wrong | Review | Missed | Median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pokémon, original crop | 52 | 27 | 36 | 13 | 0 | 13 | 26 | 65 / 109 |
| Pokémon, crop retry | 52 | 34 | 36 | 25 | 0 | 12 | 15 | 179 / 239 |
| Magic, original crop | 108 | 83 | 96 | 37 | 1 | 60 | 10 | 111 / 253 |
| Magic, crop retry | 108 | 98 | 101 | 53 | 0 | 50 | 5 | 334 / 523 |

The original Magic error was Foot Headquarters at 0.713 on a Forsaken Sanctuary image. The tighter crop retrieved Forsaken Sanctuary at 0.782. The improvement from 50 correct picks to 78 on the same frames comes with roughly triple the median CPU time. It needs a fresh benchmark before any claim about production accuracy or speed.

I also imported all seven recordings into the connected workspace in Chromium, installed the released packages and disconnected the browser before replay. Browser canvas resampling and quality checks differ from the CPU harness. These columns refer to **individual printing IDs** in the displayed choices. The diagnostics page fetched its debug list before going offline. Replay did not submit a scan image.

| Browser replay | Frames | First ID | First five IDs | Correct | Wrong | Review | Missed | Session median range |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pokémon | 52 | 33 | 33 | 24 | 0 | 13 | 15 | 357–377 ms |
| Magic | 108 | 72 | 100 | 52 | 0 | 54 | 2 | 460–498 ms |
| Total | 160 | 105 | 133 | 76 | 0 | 67 | 17 | |

These are replay decisions. They do not measure actual automatic tray additions. A no-candidate frame counts as missed. A list without a qualifying pick counts as review.

## Package size

New browser installations store compact text and signed bytes in IndexedDB, including when the server still serves JSON. Future releases can serve the same binary directly next to the classic JSON. The compact format omits remote artwork URLs. The comparison uses the same released inputs and gzip level 6 for both columns. Actual transfer depends on hosting.

| Game | Current JSON, decoded | Stored after legacy install | New binary, decoded | JSON / binary gzip |
| --- | ---: | ---: | ---: | ---: |
| Pokémon | 18.78 MB | 9.23 MB | 9.23 MB | 6.51 / 4.90 MB |
| Magic | 105.59 MB | 45.86 MB | 45.71 MB | 31.28 / 23.25 MB |
| Yu-Gi-Oh! | 10.14 MB | 6.88 MB | 6.88 MB | 4.80 / 3.77 MB |

The proposed Magic package removes 242 helper rows and retains 67,607 references and 109,273 printing records. The decoded gallery shrinks by about 57%. Web also needs the ONNX model per game and two shared downloads, 14.24 MB for the inference runtime and 9.26 MB for English OCR. Legacy JSON still costs memory during first-time conversion. The smaller network download requires publishing the binary. No release was published.

## Compare release candidates

Use the existing web, Android and iOS publisher commands with their usual local inputs and append `--dry-run --manifest-out PATH` to each. Choose different files for each platform. Compare those three candidates for one game from the repository root.

```sh
node --test tools/r2/*.test.mjs
node tools/r2/scanner-release.mjs web.json android.json ios.json
```

The checker verifies the declared policy against the repository, gallery exclusions, ordered printing IDs, signed vector bytes, counts, dimension, legacy Android thresholds and shared ONNX digest. These are publisher-generated fingerprints. The checker compares manifests and does not itself download or rehash assets. Core ML still needs output comparison on Apple hardware. Run this check before publishing the same inputs and retain the previous package for rollback.

Local rebuilds with released Pokémon and Magic data passed the three-platform check. Yu-Gi-Oh! has a legacy card-level catalog without nested exact printings. Its original IDs and vectors agree across platforms. Its web binary passed the catalog smoke test. The native publishers reject that legacy metadata until a catalog with verified edition IDs is supplied. A representative set code cannot establish every printing.

## Remaining release evidence

1. Record fresh, independent sessions on iPhone and Android. Include Yu-Gi-Oh!, Magic reprints, glare, foils, sleeves, binder pockets, tilt, alternate languages, backs, packs, empty surfaces, wrong games and unknown cards. Hold out whole devices, copies and sessions. Label family and printing independently of model predictions.
2. Compare actual wrong tray additions, review rate, text errors, latency and peak memory on each device. As a planning example, zero wrong accepts in 600 independent negatives gives an approximate one-sided 95% upper bound of 0.5% for that population. Repeated frames do not count as independent trials.
3. Add verified Yu-Gi-Oh! edition data. Document checkpoint, dataset revision, catalog fingerprint, preprocessing and held-out results on the model card before replacing an encoder. Consider retraining only for confirmed family errors that persist on well-framed inputs.

## Repeat the release check

After `pnpm install --frozen-lockfile` at the repository root, run the following on a connected development machine with Node 24 and ONNX Runtime for Node. The command downloads the public release and three hash-pinned catalog controls. It does not require a paid Hugging Face job.

```sh
pnpm exec tsx tools/scanner-workspace-probe.ts > scanner-probes.jsonl
```

Each game has one artifact record followed by 11 probes. Compare the artifact hashes before comparing results. `correctTop` measures the top candidate for a positive example. `eligible` evaluates one frame before focus filtering or the three-frame stability rule. The command fails if an eligible pick is wrong, a clean control disappears from the results, an input changes unexpectedly, or verification fails. Inspect incorrect first choices even when the scanner abstains.

For the seven reference sessions, point the tool at the parent of the extracted `scan-session-*/frame-*.jpg` directories. Only labeled frames are read. The command downloads the released model assets, reads photos locally and outputs aggregate JSON per game.

```sh
pnpm exec tsx tools/scanner-workspace-probe.ts --sessions /path/to/reference-sessions
```

## Browser verification

Use **Connected library → More → Scan cards → On device**, select a game and confirm the download. Once the scanner reports “Available offline”, disconnect and scan. Restore connectivity for library synchronization. The installed package survives reloads in IndexedDB, subject to browser storage eviction. Opening a new authenticated workspace still needs connectivity. Removing a package deletes the local model and gallery. Removing the last package also clears the stored runtime.

The deterministic browser test in `apps/web/tests/parity/workspace.spec.ts` uses a tiny test graph and the real WASM runtime. It exercises cancellation, hash failure, retaining the previous installation, reload, offline selection, a blank frame and removal. A separate narrow Chromium check installed all three locally built compact packages, reloaded the page and recognized the three catalog controls offline. Physical iPhone and Android camera qualification remains open.

## Follow-up tests with public catalog images

A simulated Chromium camera added *Sleight of Hand* to the Magic tray after seeing a Lorcana card back three times. The shared workspace now checks the brightness pattern of six known backs, including rotated and mirrored versions. The check runs before automatic selection and survives a restrictive set hint. It covers the reference artwork in `apps/web/public/card-backs`. Other backs, sleeves and real lighting remain open test cases.

The web scanner also missed Pokémon *Cheerleader's Cheer* when two printings differed by a straight or curly apostrophe. It now normalizes titles when comparing the candidates and offers the printings for review. The expected ID appeared first on replay.

The following results come from a separate offline Chromium replay with the released encoders and compact galleries built locally. Each game received 12 matching and 24 other-game images. The same 36 images were reused across games. The older 160-frame evaluation above is unchanged.

| Game | Correct automatic picks | Review | Wrong | Missed | Expected ID first | In first five | Other-game inputs rejected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pokémon | 10 | 2 | 0 | 0 | 12/12 | 12/12 | 24/24 |
| Magic | 4 | 8 | 0 | 0 | 5/12 | 9/12 | 24/24 |
| Yu-Gi-Oh! | 12 | 0 | 0 | 0 | 12/12 | 12/12 | 24/24 |

These are individual frame decisions on catalog images. They cannot establish camera accuracy. All six selected Magic reprints with shared artwork went to review. In three of the 12 Magic cases the expected printing was absent from the first five choices. Keep manual confirmation and test set and collector-number evidence before changing thresholds. Yu-Gi-Oh! results measure card identity only.

### Repeat the catalog replay

With Node 24 and dependencies installed, run from the repository root. Choose a new output directory. The script downloads 36 public images from TCGdex, Scryfall and YGOPRODeck and checks each SHA-256 digest against `tools/scanner/catalog-controls.json` before writing the recordings.

```sh
node tools/scanner/make-scanner-recordings.mjs ~/tcger-recordings
```

In the connected test workspace open **More**, tap **Workspace v1** seven times and open **Scanner diagnostics**. Enable **Scanner testing**. Download and verify the model for one game. Disconnect, choose **Import recording**, select the corresponding JSON file and choose **Replay locally**. Compare all seven result columns. Repeat for the other games. Check for changes to the installed model and gallery before interpreting a discrepancy.

For a separate automatic capture check, show black, white, gray, the other two card fronts and each of the six backs for three observations apiece. The tray should stay empty. Show a known unambiguous card for three observations. Expect one addition on the third observation. Briefly obscure it for one observation and show it four more times. The count should remain one. After two clear observations and another three matching observations, expect two. Close the camera and verify that the video track stops.

## Printing, reflection and binder regression tests

This follow-up used the same published models. The browser tests ran in headless Chromium at 390 × 844 on Linux. The scanner installed the downloaded packages, reloaded the workspace scanner module and ran offline. The web workflow also exercised the connected workspace through a test account with intercepted backend responses and a locally packed Magic gallery. No device camera, Core ML or Android hardware execution is implied.

### Magic review

All 12 public Magic controls now contain the expected printing in the first five suggestions, up from 9. Six rank first. Four qualify for automatic selection and eight stay in review. Supplying the correct set made 11 rank first, with seven eligible and five still requiring review.

| Previously missing card | Evidence used in this run | Expected printing position |
| --- | --- | ---: |
| Frie, Displaced in Time | Original colors gave a strong, separated first match after color correction favored another card | 1 |
| Cryptolith Rite | Exact printed title on a visual candidate above the evidence floor | 3 |
| Black Lotus | Additional artwork with the same name and a different collector number | 4 |

The browser performs the additional color pass for ambiguous manual Magic scans. Title OCR is local, optional and limited to weak competing names in a single-card scan. A title cannot resolve an edition. These retries never create an automatic decision. Automatic capture skips this work. The shared workspace orders distinct collector numbers first for the leading Magic title during review, retaining every printing. The native encoders and their preprocessing are unchanged.

### Camera recordings

The browser replayed 160 previously labeled phone photos against the labels in `DevModeSessionReplayTests.swift`. This is a regression set with repeated copies. The timings below include browser decoding and test overhead on a shared Linux runner. They cannot predict phone performance.

| Session group | Frames | Correct eligible | Wrong eligible | Review | Miss | ID in first five | Median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pokémon | 52 | 24 | 0 | 13 | 15 | 33 | 339 / 812 |
| Magic | 108 | 52 | 0 | 54 | 2 | 101 | 521 / 710 |

The Pokémon lighting and foil session had 17 of 29 expected IDs in the first five. The glare and overlap session had 10 of 16, including one miss on stacked sleeved cards. The Magic foil session had 20 of 22. These subsets combine multiple conditions. A review indicates an abstention with suggestions, which can still omit the intended ID.

### Binder pages

The shared workspace now supports **Align binder grid** on an unselected page. Choose a grid size, import a photo and tap the corners of the outer card area clockwise from the top left. Use **Scan aligned pockets** to apply the perspective grid to the original photo. Each pocket can still be corrected separately. The tray requires explicit selection.

For nine archived Pokémon pages, the test joined the reviewed correction JPEGs to saved pocket attempts using SHA-256 and kept the last edit per pocket, following `BinderPocketLabels.swift`. These 24 pockets were chosen for correction because they were difficult. The same slots were evaluated first with a full-image grid and then with four manually supplied outer corners per page. No individual corners were tuned per pocket.

| Input | Correct eligible | Wrong eligible | Review | Miss | ID in first five |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full-image 3 × 3 grid | 5 | 0 | 9 | 10 | 9/24 |
| Manually aligned grid | 17 | 0 | 6 | 1 | 23/24 |
| Already rectified archived pocket crops | 17 | 0 | 7 | 0 | 24/24 |

A separate attempt to reuse historical detection coordinates directly yielded 12/24 on saved page images and 1/24 on uncropped originals. Those coordinates refer to a different viewport or fitted page and are unsuitable for replay on arbitrary image sizes. The new grid uses coordinates from the actual displayed photo. This exercise tests assisted alignment and recognition. It does not measure automatic page detection.

### Synthetic conditions

Run the catalog generator above first, then run this command once per new output directory.

```sh
node tools/scanner/make-stress-recordings.mjs ~/tcger-recordings
```

The script writes a `stress` directory. For each game, import the 48-frame mixed recording and the 60-frame negatives recording separately in diagnostics. The mixed recording has three blocks of 16 frames, in glare, sleeve and foil order. Each block has 12 matching images and four wrong-game images. The negatives recording adds 20 wrong-game images per condition. The script also generates nine page JPEGs covering 2 × 2, 3 × 3 and 4 × 4 grids, with zero-based row-major labels in `pages.json`. Import page JPEGs in binder mode.

| Effect across games | Eligible correct | Eligible wrong | Review | Miss | ID in first five |
| --- | ---: | ---: | ---: | ---: | ---: |
| Diagonal white glare | 18 | 0 | 17 | 1 | 30/36 |
| Tinted sleeve with seam | 26 | 0 | 10 | 0 | 35/36 |
| Spectral foil streaks | 7 | 0 | 19 | 10 | 17/36 |

The severe synthetic foil treatment yielded only 1/12 expected Magic IDs in the first five. Real foil captures and this artificial color pattern have different distributions. Synthetic pages returned 52/72 expected IDs in the first five and rejected all 15 empty or wrong-game slots.

The original Yu-Gi-Oh! acceptance rule allowed three wrong-game automatic picks with scores of 0.652, 0.671 and 0.730. A second crop still allowed two. Pending real device calibration, the shared local scanner now requires review below 0.75 for Yu-Gi-Oh! and continues to honor stricter model rules. All 216 wrong-game perturbations were rejected on rerun. Six formerly eligible correct Yu-Gi-Oh! picks also moved to review. This result uses the same controls that exposed the errors. New capture sessions are needed to estimate accuracy independently.

### Physical testing still required

Use development builds on a real iPhone and Android phone. Test permission denial, focus, torch, backgrounding, airplane mode after installation and restart, and three-frame automatic capture. Record frame processing time, time to tray, peak memory and temperature on each device. Compare first and repeat runs. In **Scanner diagnostics**, use **Export timings and results without photos** after each complete replay. The measurements contain frame order, game, mode flags, outcomes and durations. Replay measures decoding and identification and omits camera startup and tray writes. Device-side performance, memory, and thermal behavior remain unverified.
