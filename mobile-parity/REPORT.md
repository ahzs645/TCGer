# Cross-platform feature parity

Generated from [product definitions](features.definitions.json) and platform source registrations into [features.json](features.json). Do not edit generated files by hand. API boundary compatibility is tracked separately in the [API contract workflow](api-contracts/README.md); API passes do not substitute for UI verification.

- Platforms: Web, iOS, Android.
- 7 features are parity-required.
- 118 features are explicitly tracked.
- A declaration is backed by source paths in the manifest. “Verified” additionally requires passing current JUnit evidence on every declared platform; a declared test that was not supplied is “Not run.”

## Declaration summary

| Platform | Implemented | Partial | Planned | Unavailable | Not applicable | Waived |
|---|---|---|---|---|---|---|
| Web | 95 | 17 | 11 | 0 | 2 | 0 |
| iOS | 118 | 7 | 0 | 0 | 0 | 0 |
| Android | 94 | 16 | 14 | 0 | 1 | 0 |

## Feature matrix

| ID | Feature | Policy | Web declaration | Web evidence | iOS declaration | iOS evidence | Android declaration | Android evidence | Result |
|---|---|---|---|---|---|---|---|---|---|
| home.dashboard | Dashboard | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| collections.browse | Browse binders | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| collections.artworkBadges | Artwork quantity and per-card price badges | track | Partial | — | Implemented | Not run | Partial | — | Tracked gap |
| collections.create | Create a binder | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| cards.search | Search cards | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| cards.searchMarketPrices | Market price estimates in card search | track | Partial | — | Implemented | Not run | Planned | — | Tracked gap |
| wishlists.browse | Browse wishlists | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| wishlists.create | Create a wishlist | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| settings.browse | Settings | parity | Implemented | Not run | Implemented | Not run | Implemented | Not run | Declared |
| sets.browse | Browse card sets | track | Implemented | Not run | Implemented | — | Implemented | Not run | Aligned |
| pokedex.browse | Pokédex progress | track | Implemented | Not run | Implemented | — | Implemented | Not run | Aligned |
| decks.browse | Decks | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| guides.browse | Collection guides | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| sealed.inventory | Sealed inventory | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| packOpening.browse | Open the pack-opening experience | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.selectSet | Search and filter pack sets by download availability | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.selectVariant | Choose a pack-art variant within a set | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.possibleCards | Browse, search, and rarity-filter possible pulls | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.oddsReference | Source-backed pull-odds reference metadata | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| packOpening.count | Choose 1, 5, or 10 packs | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.mode.normal | Normal animated pack-opening mode | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.mode.quick | Quick-open mode that skips animations | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.orientation | Front-facing or backwards pack orientation | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.customArtwork | Upload custom pack artwork | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| packOpening.animation.tear | Interactive tear and opening animation | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.reveal | Card-by-card reveal, flip, slide, and show-all controls | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.results.grouped | Grouped multi-pack results and best-pull summary | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.results.inspect | Inspect, flip, zoom, share, favorite, and wishlist a pull | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.save.collection | Record reviewed physical-opening cards in a collection | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.save.sealedLedger | Link reviewed physical-opening cards and decrement sealed stock atomically | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| packOpening.offline.downloads | Download, retry, remove, and open supported packs offline | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| codes.vault | Online code vault | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| prices.browse | Prices | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| analytics.browse | Collection analytics | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| trades.browse | Trades | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| activity.browse | Activity and notifications | track | Implemented | Not run | Implemented | — | Implemented | Not run | Aligned |
| scanner.identify | Camera card scanner | track | Partial | Not run | Implemented | Not run | Partial | — | Tracked gap |
| scanner.capture.manual | Manually capture one card from the live camera | track | Implemented | — | Implemented | Not run | Implemented | — | Aligned |
| scanner.capture.gameRetry | Retry a missed shutter photo with another installed game on the device | track | Planned | — | Implemented | Not run | Planned | — | Tracked gap |
| scanner.capture.photo | Identify a card from an imported photo | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.capture.bulkPhoto | Bulk-import and identify multiple photos | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| scanner.capture.automatic | Automatic live capture with multi-frame consensus | track | Partial | Not run | Implemented | Not run | Implemented | Not run | Tracked gap |
| scanner.geometry.yoloCardstream | Precision card outlines using YOLO11s and Cardstream | track | Implemented | Not run | Implemented | Not run | Implemented | Not run | Aligned |
| scanner.capture.binderPage | Detect and identify multiple cards on binder pages | track | Partial | — | Implemented | — | Implemented | Not run | Tracked gap |
| scanner.mode.pokemon | Pokémon card scanning mode | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.mode.yugioh | Yu-Gi-Oh! card scanning mode | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.mode.mtg | Magic: The Gathering card scanning mode | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.engine.automatic | Selectable automatic recognition engine with fallback | track | Partial | — | Implemented | — | Implemented | — | Tracked gap |
| scanner.engine.localOnly | Selectable fully on-device recognition engine | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.engine.serverHash | Selectable server perceptual-hash recognition engine | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| scanner.engine.serverEmbedding | Selectable server embedding recognition engine | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| scanner.model.arcface | ArcFace model, matching index, thresholds, and rejection policy | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.model.dinov2 | DINOv2 model, matching index, thresholds, and rejection policy | track | Partial | — | Implemented | — | Implemented | — | Tracked gap |
| scanner.model.queryNormalization | Query colour normalization modes, including the raw + normalized embedding blend | track | Partial | Not run | Partial | Not run | Partial | Not run | Aligned |
| scanner.options.language | Assumed card-language scanner default | track | Implemented | Not run | Implemented | — | Partial | — | Tracked gap |
| scanner.options.torch | Scanner flashlight control | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.results.autoOpen | Automatically open each recognition result | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.results.priceMode | Per-card market prices and running scan-session total | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| scanner.results.sessionTray | Persistent multi-card scan-session tray | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.results.sessionReview | Select, remove, clear, and bulk-add scan-session results | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.results.addToBinder | Add a recognized card directly to a binder | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.results.cropCorrection | Adjust card corners and retry recognition | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.results.collectorOcr | Suggest a printing from the collector number on the card | track | Partial | Not run | Partial | Not run | Partial | — | Aligned |
| scanner.results.printingMode | Suggest the newest matching printing and search alternatives or require an exact choice | track | Partial | — | Implemented | Not run | Partial | — | Tracked gap |
| scanner.sharedWebSession | Sync scanner results into a shared web session | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| scanner.binder.savePagePhotos | Save binder-page photos and replace them on retake | track | Implemented | — | Implemented | Not run | Implemented | — | Aligned |
| scanner.debug.serverCapture | Persist server-side scan images, crops, timings, and metadata | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.debug.developerAccess | Hidden developer-tools unlock and scanner-testing toggle | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.debug.scanSounds | Preview and enable scan success and review sounds in Developer Tools | track | Planned | — | Implemented | Not run | Planned | — | Tracked gap |
| scanner.debug.testingInputs | Deterministic demo card and binder-page scanner inputs | track | Partial | Not run | Implemented | — | Implemented | Not run | Tracked gap |
| scanner.debug.captureBrowser | Browse, inspect, refresh, and label recent server debug captures | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.debug.livePipeline | Live scanner debug camera, quad overlay, timing, and log | track | Partial | — | Implemented | — | Implemented | — | Tracked gap |
| scanner.debug.liveConfiguration | Debug game, embedding-only, and analysis-interval options | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| scanner.debug.recording | Record, pause, clear, save, and share live analyzed frames | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.debug.devModeRecording | Record production scans and decision evidence as training data | track | Implemented | — | Implemented | — | Partial | — | Tracked gap |
| scanner.debug.attemptImages | Optionally persist every crop-attempt image | track | Partial | — | Implemented | — | Partial | — | Tracked gap |
| scanner.debug.sessionManagement | Browse, select, share, delete, and export recorded sessions | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.debug.replay | Import and replay extracted scanner recordings | track | Implemented | — | Implemented | Not run | Implemented | — | Aligned |
| scanner.debug.referenceSets | Browse labeled reference sets and compare expected results | track | Implemented | Not run | Implemented | — | Partial | — | Tracked gap |
| scanner.debug.assetDiagnostics | Validate scanner models, indexes, hashes, and reference assets | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| scanner.debug.decisionDiagnostics | Capture per-attempt thresholds, geometry, OCR, gate, and timing evidence | track | Implemented | — | Implemented | Not run | Partial | — | Tracked gap |
| scanner.debug.feedbackLabels | Correct/wrong/review statuses and structured failure tags | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.debug.performance.vectorizedAnn | Fast vectorized ANN index-search toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.scopeCache | Allowed-index search-scope cache toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.stagedHypotheses | Staged crop-retry hypotheses toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.batchedOrientation | Batched orientation-check toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.concurrentOrientation | Parallel orientation-check toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.warmStart | Scanner-model warm-start toggle | track | Implemented | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.fastCapture | Fast shutter-capture toggle | track | Planned | — | Implemented | — | Implemented | — | Tracked gap |
| scanner.debug.performance.fastFooterOcr | Fast-first footer OCR toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.leanOcrStrips | Lean OCR-strip processing toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| scanner.debug.performance.footerFirstOcr | Footer-first OCR ordering toggle | track | Planned | — | Implemented | — | Planned | — | Tracked gap |
| data.portableBackup | Portable backup fidelity and recovery | track | Implemented | Not run | Implemented | Not run | Implemented | Not run | Aligned |
| cards.filteredSearch | Filter cards beyond preview limits | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| scanner.binderCorners | Correct and persist binder page crops | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| collections.copyMetadata | Edit and retain physical-copy metadata | track | Implemented | Not run | Implemented | Not run | Implemented | Not run | Aligned |
| collections.smartFolders | Condition and tag smart folders | track | Implemented | Not run | Implemented | — | Implemented | Not run | Aligned |
| account.management | Profile password signup deletion and preferences | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| scanner.binderReview | Save selected cards and reopen saved binder photos | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| pricing.gradingWorkspace | Grading planner: prices, costs, decision, population, history and receipts | track | Implemented | Not run | Implemented | Not run | Implemented | Not run | Aligned |
| collections.manage | Rename and delete binders | track | Implemented | Not run | Implemented | Not run | Implemented | — | Aligned |
| server.capabilities | Server capability flags | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| widgets.sessionPrivacy | Clear home screen widget snapshots when sessions change | track | Not applicable | — | Implemented | — | Not applicable | — | Tracked gap |
| storage.containers | Create and edit physical containers and compartments | track | Implemented | — | Implemented | Not run | Implemented | — | Aligned |
| storage.placements | Assign and remove owned copies at physical storage slots | track | Implemented | — | Implemented | — | Implemented | Not run | Aligned |
| decks.checkout | Reserve owned deck copies and display a pull list | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| decks.refile | Check in a deck and retain its location snapshot as a refile guide | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| intake.rapidEntry | Add copies by set and collector number with intake receipts | track | Implemented | Not run | Implemented | — | Implemented | — | Aligned |
| intake.acquisitionCosts | Allocate purchase costs to physical copies in exact cents | track | Implemented | Not run | Implemented | — | Implemented | Not run | Aligned |
| intake.psaCertification | Look up PSA certifications and confirm the acquired printing | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| pricing.provenance | Read tracked quote source, coverage and provenance | track | Partial | — | Implemented | Not run | Implemented | Not run | Tracked gap |
| storage.audit | Preview and save read-only physical-location audits | track | Implemented | — | Implemented | Not run | Planned | — | Tracked gap |
| collections.historyUndo | Browse collection mutation history and undo eligible changes | track | Partial | Not run | Implemented | — | Partial | — | Tracked gap |
| games.catalogDownloads | Download and verify publisher game catalogs for offline browsing | track | Implemented | Not run | Implemented | Not run | Implemented | Not run | Aligned |
| games.packageUpdates | Check and install monotonic publisher game-package updates | track | Implemented | — | Implemented | Not run | Implemented | Not run | Aligned |
| games.capability.scannerDownload | Download the game package scanner runtime separately from its catalog | track | Implemented | — | Partial | Not run | Implemented | — | Tracked gap |
| games.capability.priceDownload | Download verified game price snapshots separately from the catalog | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| games.capability.packDownload | Download verified game pack libraries separately from the catalog | track | Implemented | — | Implemented | — | Implemented | — | Aligned |
| navigation.appLinks | Open scanner, search, binder and wishlist app links | track | Partial | Not run | Partial | Not run | Partial | Not run | Aligned |
| security.biometricLock | Lock the native app with device authentication | track | Not applicable | — | Partial | Not run | Partial | Not run | Tracked gap |
| release.readiness | Verify production release configuration and signed distribution | track | Partial | Not run | Partial | Not run | Partial | Not run | Aligned |
| collections.copies | Add, edit, move and delete physical copies; remove printing groups explicitly | track | Implemented | Not run | Implemented | Not run | Implemented | Not run | Aligned |
| inventory.sales | Record a sale of selected physical copies atomically with replayable receipts | track | Implemented | Not run | Implemented | Not run | Partial | Not run | Tracked gap |
| packOpening.simulationHistory | Save simulated pack history without changing physical inventory | track | Implemented | Not run | Implemented | — | Planned | — | Tracked gap |
| library.liveUpdates | Follow library changes across connected workspaces | track | Implemented | Not run | Partial | — | Partial | — | Tracked gap |

## Availability and limitations

These declarations live beside platform implementations. Unspecified modes are unknown, not a promise of support in every mode. Requirements describe prerequisites; this metadata does not replace runtime server, package, or hardware checks.

| ID | Platform | Support | Modes | Requirements | Limitation or fallback | Registration |
|---|---|---|---|---|---|---|
| collections.artworkBadges | Web | Partial | Not specified | — | Collection rows display quantity and per-card prices; no artwork grid with overlaid badges. | [Source](../apps/web/src/components/collections/sandbox/collection-view.tsx#L1) |
| collections.artworkBadges | iOS | Implemented | local, server, demo | — | Collection badges display stored per-card estimates; search has separate market-reference refresh. Mixed finishes/conditions share the collection printing's stored estimate. | [Source](../mobile-apps/ios/TCGer/TCGer/Views/Components/CardArtworkBadges.swift#L1) |
| collections.artworkBadges | Android | Partial | Not specified | — | Binder grid/list shows quantity and per-card prices below artwork, without overlaid badges. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/BinderDetailScreen.kt#L1) |
| cards.searchMarketPrices | Web | Partial | Not specified | — | Search previews support manual authenticated server quote comparison and downloaded package price snapshots; automatic visible-result free-provider refresh matching iOS remains outstanding. The demo has no providers, so its comparison lists no quotes for a chosen finish. | [Source](../apps/web/src/components/cards/card-search-panel.tsx#L1) |
| cards.searchMarketPrices | iOS | Implemented | local, demo | internet-for-market-refresh | Phone-only Magic/Pokémon results load cached USD market references for visible cards. Other games, offline mode and unavailable quotes keep stored estimates. Search quotes do not rewrite owned copies; native/server/web search pricing is not equivalent. | [Source](../mobile-apps/ios/TCGer/TCGer/Services/CardSearchMarketPrice.swift#L1) |
| cards.searchMarketPrices | Android | Planned | Not specified | — | Search has no equivalent visible-result free-provider price refresh or quote provenance; the server search DTO does not consume returned prices. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/SearchScreen.kt#L1) |
| decks.browse | Web | Implemented | demo, server | — | — | [Source](../apps/web/app/decks/page.tsx#L1) |
| decks.browse | iOS | Implemented | server | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/DecksView.swift#L1) |
| decks.browse | Android | Implemented | server | — | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/features/social/DeckScreens.kt#L1) |
| packOpening.save.collection | Web | Implemented | server | authenticated-server, atomic-intake | — | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L1) |
| packOpening.save.collection | iOS | Implemented | local, server | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L1) |
| packOpening.save.sealedLedger | Web | Implemented | server | authenticated-server, atomic-intake | — | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L2) |
| packOpening.save.sealedLedger | iOS | Implemented | server | authenticated-server, atomic-intake | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L2) |
| trades.browse | Web | Implemented | demo, server | — | — | [Source](../apps/web/app/trades/page.tsx#L1) |
| trades.browse | iOS | Implemented | server | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/TradesView.swift#L1) |
| trades.browse | Android | Implemented | server | — | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/features/social/TradeScreens.kt#L1) |
| activity.browse | Web | Implemented | demo, server | — | — | [Source](../apps/web/src/components/dashboard/dashboard-content.tsx#L1) |
| activity.browse | iOS | Implemented | server | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/ActivityView.swift#L1) |
| activity.browse | Android | Implemented | server | — | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/features/social/ActivityScreen.kt#L1) |
| scanner.identify | Web | Partial | Not specified | — | Recognition engines and developer scenarios do not yet have equivalent coverage across all runtimes. | [Source](../apps/web/app/scan/page.tsx#L1) |
| scanner.identify | Android | Partial | Not specified | — | Language-aware recognition and granular internal developer diagnostics remain incomplete. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ScannerScreen.kt#L4) |
| scanner.capture.gameRetry | Web | Planned | Not specified | — | Switching games requires a new capture. The same-photo game retry is pending. | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L2) |
| scanner.capture.gameRetry | Android | Planned | Not specified | — | Switching games requires a new capture. The same-photo game retry is pending. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ScannerScreen.kt#L3) |
| scanner.capture.automatic | Web | Partial | Not specified | — | Consensus capture exists; equivalent camera recognition and acceptance evidence remain incomplete. | [Source](../apps/web/src/components/scan/video-scan-lab.tsx#L1) |
| scanner.geometry.yoloCardstream | Web | Implemented | server | authenticated-server, precision-geometry-service | — | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L4) |
| scanner.geometry.yoloCardstream | iOS | Implemented | server | authenticated-server | Final captures use the configured server's pinned YOLO11s and Cardstream runtime; previews, demos and Local Only remain local. Requires a running geometry service. | [Source](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerServerGeometry.swift#L1) |
| scanner.geometry.yoloCardstream | Android | Implemented | server | authenticated-server | Final captures use the configured server's pinned YOLO11s and Cardstream runtime; previews, demos and On-Device remain local. Requires a running geometry service. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerServerGeometry.kt#L1) |
| scanner.capture.binderPage | Web | Partial | Not specified | — | Grid and detection workbench exists; equivalent automatic page-recognition coverage remains incomplete. | [Source](../apps/web/src/components/scan/use-video-scan-processor.ts#L2) |
| scanner.engine.automatic | Web | Partial | Not specified | — | Automatic cross-engine and cross-game selection is not equivalent across runtimes. | [Source](../apps/web/app/scan/page.tsx#L2) |
| scanner.engine.serverHash | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L8) |
| scanner.engine.serverHash | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/CardScanner/BackendHashScannerStrategy.swift#L1) |
| scanner.engine.serverHash | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L3) |
| scanner.engine.serverEmbedding | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L3) |
| scanner.engine.serverEmbedding | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/CardScanner/BackendHashScannerStrategy.swift#L2) |
| scanner.engine.serverEmbedding | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L4) |
| scanner.model.dinov2 | Web | Partial | Not specified | — | DINOv2 browser paths exist, but production model, gate, and acceptance parity remain incomplete. | [Source](../apps/web/src/lib/scan/embedding-matcher.ts#L2) |
| scanner.model.queryNormalization | Web | Partial | Not specified | — | Grey-world autocontrast and the raw + normalized blend run on the canvas crop for ArcFace indexes, using the built-in per-game default (Magic) because the published browser index does not carry the acceptance policy. The connected workspace uses the same canvas path. Canvas resampling still differs from the native resize. | [Source](../apps/web/src/lib/scan/embedding-matcher.ts#L3) |
| scanner.model.queryNormalization | iOS | Partial | Not specified | — | Grey-world autocontrast runs for games whose policy declares it (Magic). The raw + normalized blend is implemented with unit tests but no built-in game declares it, and it has not yet been compiled or replayed on a simulator or device. | [Source](../mobile-apps/ios/TCGer/TCGer/CardScanner/Embedding/QueryColorNormalization.swift#L1) |
| scanner.model.queryNormalization | Android | Partial | Not specified | — | Grey-world autocontrast runs for games whose policy declares it (Magic). The raw + normalized blend is implemented with unit tests but no built-in game declares it, and it has not been exercised on a device. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/model/QueryColorNormalization.kt#L1) |
| scanner.options.language | Android | Partial | Not specified | — | Language selection is tracked; recognition does not yet implement equivalent language-aware behavior. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L5) |
| scanner.options.torch | Web | Implemented | Not specified | camera-torch | — | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L5) |
| scanner.options.torch | iOS | Implemented | Not specified | camera-torch | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L2) |
| scanner.options.torch | Android | Implemented | Not specified | camera-torch | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ScannerScreen.kt#L11) |
| scanner.results.priceMode | Web | Implemented | demo, server | pricing-provider | — | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L7) |
| scanner.results.collectorOcr | Web | Partial | Not specified | — | Offline English OCR can highlight a single candidate in the connected workspace. It requires installed language data and manual confirmation. | [Source](../apps/web/src/lib/scan/collector-ocr.ts#L1) |
| scanner.results.collectorOcr | iOS | Partial | Not specified | — | The shared scanner reads the footer with Vision and requires confirmation. Physical capture accuracy remains unverified. | [Source](../mobile-apps/ios/TCGer/TCGer/CardScanner/CollectorNumberOCR.swift#L1) |
| scanner.results.collectorOcr | Android | Partial | Not specified | — | The shared scanner reads the footer with bundled ML Kit and requires confirmation. Physical capture accuracy remains unverified. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/OnDeviceCardTextRecognizer.kt#L1) |
| scanner.results.printingMode | Web | Partial | Not specified | — | Video Scan supports Quick Scan and Exact Printing. A searchable printing picker is pending. | [Source](../apps/web/src/components/scan/video-scan-panels.tsx#L1) |
| scanner.results.printingMode | Android | Partial | Not specified | — | The Android scanner supports Quick Scan and Exact Printing. A searchable printing picker is pending. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ScannerScreen.kt#L2) |
| scanner.sharedWebSession | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/scan/shared-scan-session.tsx#L5) |
| scanner.sharedWebSession | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L5) |
| scanner.sharedWebSession | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerSharedSessionClient.kt#L1) |
| scanner.debug.serverCapture | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L10) |
| scanner.debug.serverCapture | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L6) |
| scanner.debug.serverCapture | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ScannerControls.kt#L1) |
| scanner.debug.scanSounds | Web | Planned | Not specified | — | Developer scan sounds and previews are pending. | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L1) |
| scanner.debug.scanSounds | Android | Planned | Not specified | — | Developer scan sounds and previews are pending. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ScannerScreen.kt#L1) |
| scanner.debug.testingInputs | Web | Partial | Not specified | — | Demo card/video fixtures exist; equivalent runnable binder-page source fixtures remain incomplete. | [Source](../apps/web/src/components/scan/scan-review-lab.tsx#L1) |
| scanner.debug.captureBrowser | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L11) |
| scanner.debug.captureBrowser | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerDebugCaptureBrowser.swift#L1) |
| scanner.debug.captureBrowser | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/screens/ServerDebugCapturesScreen.kt#L1) |
| scanner.debug.livePipeline | Web | Partial | Not specified | — | Imported-video diagnostics exist; developer live-camera capture remains incomplete. | [Source](../apps/web/src/components/scan/video-scan-lab.tsx#L3) |
| scanner.debug.devModeRecording | Android | Partial | Not specified | — | Production inputs and results are retained; internal per-model-stage hypotheses are not exposed. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerDebugRecorder.kt#L2) |
| scanner.debug.attemptImages | Web | Partial | Not specified | — | Source and derived artifacts are retained; every internal recognition-attempt crop is not exposed. | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L13) |
| scanner.debug.attemptImages | Android | Partial | Not specified | — | Source and canonical guide crop are retained; every internal recognition-attempt crop is not exposed. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerAttemptImages.kt#L1) |
| scanner.debug.referenceSets | Android | Partial | Not specified | — | The production-handler runner exists; its native reference-set browser is not wired. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerReferenceSetRunner.kt#L1) |
| scanner.debug.decisionDiagnostics | Android | Partial | Not specified | — | Boundary engine, OCR, candidates, and timing are available; internal gate, quad, and ANN stages are not exposed. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerBoundaryDiagnostics.kt#L1) |
| scanner.debug.feedbackLabels | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/scan/card-scan-panel.tsx#L16) |
| scanner.debug.feedbackLabels | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L7) |
| scanner.debug.feedbackLabels | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/domain/Models.kt#L1) |
| scanner.debug.performance.vectorizedAnn | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L12) |
| scanner.debug.performance.vectorizedAnn | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L7) |
| scanner.debug.performance.scopeCache | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L13) |
| scanner.debug.performance.scopeCache | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L8) |
| scanner.debug.performance.stagedHypotheses | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L14) |
| scanner.debug.performance.stagedHypotheses | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L9) |
| scanner.debug.performance.batchedOrientation | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L15) |
| scanner.debug.performance.batchedOrientation | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L10) |
| scanner.debug.performance.concurrentOrientation | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L16) |
| scanner.debug.performance.concurrentOrientation | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L11) |
| scanner.debug.performance.warmStart | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L12) |
| scanner.debug.performance.fastCapture | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L18) |
| scanner.debug.performance.fastFooterOcr | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L19) |
| scanner.debug.performance.fastFooterOcr | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L14) |
| scanner.debug.performance.leanOcrStrips | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L20) |
| scanner.debug.performance.leanOcrStrips | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L15) |
| scanner.debug.performance.footerFirstOcr | Web | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../apps/web/src/components/scan/scanner-workbench.tsx#L21) |
| scanner.debug.performance.footerFirstOcr | Android | Planned | Not specified | — | No equivalent operational A/B control exists in this runtime; platform optimizations are not claimed as control parity. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/scanner/ScannerOptions.kt#L16) |
| server.capabilities | Web | Implemented | server | — | — | [Source](../apps/web/src/lib/api/health.ts#L1) |
| server.capabilities | iOS | Implemented | server | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/EnvironmentStore.swift#L2) |
| server.capabilities | Android | Implemented | server | — | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/remote/ApiModels.kt#L1) |
| widgets.sessionPrivacy | Web | Not applicable | Not specified | — | No home screen widget extension is shipped on this surface. | [Source](../apps/web/src/components/account/account-settings-dialog.tsx#L2) |
| widgets.sessionPrivacy | Android | Not applicable | Not specified | — | No home screen widget extension is shipped on this surface. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/MainActivity.kt#L2) |
| storage.containers | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/collections/storage-editor.tsx#L1) |
| storage.containers | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L1) |
| storage.containers | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L1) |
| storage.placements | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/collections/storage-editor.tsx#L2) |
| storage.placements | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L2) |
| storage.placements | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L2) |
| decks.checkout | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/decks/deck-checkout-panel.tsx#L1) |
| decks.checkout | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/DeckCheckoutView.swift#L1) |
| decks.checkout | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L3) |
| decks.refile | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/decks/deck-checkout-panel.tsx#L2) |
| decks.refile | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/DeckCheckoutView.swift#L2) |
| decks.refile | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L4) |
| intake.rapidEntry | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/collections/intake-tools.tsx#L1) |
| intake.rapidEntry | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L3) |
| intake.rapidEntry | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L5) |
| intake.acquisitionCosts | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/collections/intake-tools.tsx#L2) |
| intake.acquisitionCosts | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L4) |
| intake.acquisitionCosts | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L6) |
| intake.psaCertification | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/collections/intake-tools.tsx#L3) |
| intake.psaCertification | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L5) |
| intake.psaCertification | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L7) |
| pricing.provenance | Web | Partial | server, local | — | Tracked quote APIs retain source/provenance and package snapshots; a dedicated native-style original-quote, FX and match-confidence inspection view is absent. | [Source](../apps/web/src/lib/api/pricing.ts#L1) |
| pricing.provenance | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L6) |
| pricing.provenance | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L8) |
| storage.audit | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/components/collections/storage-audit-dialog.tsx#L1) |
| storage.audit | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L7) |
| storage.audit | Android | Planned | Not specified | — | Storage placement editing exists; location audit observation, preview and commit UI/API calls are absent. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L9) |
| collections.historyUndo | Web | Partial | server, demo | — | Server mutation history and eligible undo are available; the offline demo retains 25 recent changes and only the latest may be undone. | [Source](../apps/web/src/components/collections/collection-history-dialog.tsx#L1) |
| collections.historyUndo | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L8) |
| collections.historyUndo | Android | Partial | server | authenticated-server | Rapid-entry receipts can be undone; a general collection mutation history browser and undo control are absent. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/feature/libraryoperations/LibraryOperationsScreens.kt#L10) |
| games.catalogDownloads | Web | Implemented | local | network-for-download, publisher-game-package | — | [Source](../apps/web/src/lib/game-packages/game-package-client.ts#L1) |
| games.catalogDownloads | iOS | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L1) |
| games.catalogDownloads | Android | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/gamepackage/GamePackageStore.kt#L1) |
| games.packageUpdates | Web | Implemented | local | network-for-download, publisher-game-package | — | [Source](../apps/web/src/lib/game-packages/game-package-client.ts#L2) |
| games.packageUpdates | iOS | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L2) |
| games.packageUpdates | Android | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/gamepackage/GamePackageStore.kt#L2) |
| games.capability.scannerDownload | Web | Implemented | local | network-for-download, package-web-scanner-bundle | — | [Source](../apps/web/src/lib/game-packages/game-package-client.ts#L3) |
| games.capability.scannerDownload | iOS | Partial | local | network-for-download, package-ios-scanner-bundle | Package scanner bundles install by stable game ID with integrity checks; recognition selectors still use built-in games, so arbitrary-game recognition remains unsupported. | [Source](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L3) |
| games.capability.scannerDownload | Android | Implemented | local | network-for-download, package-android-scanner-bundle | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/AppViewModel.kt#L1) |
| games.capability.priceDownload | Web | Implemented | local | network-for-download, publisher-game-package | — | [Source](../apps/web/src/lib/game-packages/game-package-client.ts#L4) |
| games.capability.priceDownload | iOS | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L4) |
| games.capability.priceDownload | Android | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/gamepackage/GamePackageStore.kt#L3) |
| games.capability.packDownload | Web | Implemented | local | network-for-download, publisher-game-package | — | [Source](../apps/web/src/lib/game-packages/game-package-client.ts#L5) |
| games.capability.packDownload | iOS | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L5) |
| games.capability.packDownload | Android | Implemented | local | network-for-download, publisher-game-package | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/gamepackage/GamePackageStore.kt#L4) |
| navigation.appLinks | Web | Partial | Not specified | — | Normal web aliases preserve targets. GitHub Pages publishes associations and a browser 404 fallback through demo entry; it uses sample/browser data and cannot access native private records. Hosted association headers and signed-device cold/warm links require verification. | [Source](../apps/web/app/layout.tsx#L1) |
| navigation.appLinks | iOS | Partial | Not specified | — | Custom-scheme and associated-domain routing exists, including pending binder/wishlist resolution; deployed association files and release-device cold starts are not verified. | [Source](../mobile-apps/ios/TCGer/TCGer/ContentView.swift#L1) |
| navigation.appLinks | Android | Partial | Not specified | — | Custom and HTTPS routes share tested destinations and reject untrusted inputs; configured hosted associations and signed-device cold starts remain unverified. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/AppLink.kt#L1) |
| security.biometricLock | Web | Not applicable | Not specified | — | No native app lock or device-authentication overlay is shipped for the browser; web account authentication is separate. | [Source](../apps/web/src/components/account/account-settings-dialog.tsx#L1) |
| security.biometricLock | iOS | Partial | Not specified | device-screen-lock | Device-owner authentication supports biometrics and system passcode fallback and fails closed; physical-device enrollment, lockout and release lifecycle checks remain outstanding. | [Source](../mobile-apps/ios/TCGer/TCGer/Utils/BiometricAuthManager.swift#L1) |
| security.biometricLock | Android | Partial | Not specified | device-authentication | Biometric or device-credential lock exists; unavailable authenticators remain locked with device-security setup access; physical-device enrollment, lockout and release lifecycle verification remain outstanding. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/MainActivity.kt#L1) |
| release.readiness | Web | Partial | Not specified | — | Normal production app build and readiness tooling exist. The canonical host currently serves GitHub Pages marketing/static demo with service-worker registration disabled; production PWA install/offline/update and hosted association headers remain unverified. | [Source](../apps/web/src/components/pwa/service-worker-register.tsx#L1) |
| release.readiness | iOS | Partial | Not specified | — | Release archive/export settings and artifact/physical-device readiness tooling are configured; no distribution signing identity, exported IPA or physical-device evidence is verified here. | [Source](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L1) |
| release.readiness | Android | Partial | Not specified | — | Direct-install release APK signing and certificate verification are configured; physical-device smoke and deployed domain association are outstanding. Play Store publishing is out of scope. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/TCGerApp.kt#L1) |
| collections.copies | Web | Implemented | server | authenticated-server | — | [Source](../apps/web/src/lib/api/collections.ts#L1) |
| collections.copies | iOS | Implemented | server | authenticated-server | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L2) |
| collections.copies | Android | Implemented | server | authenticated-server | — | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/remote/TCGerApi.kt#L3) |
| inventory.sales | Web | Implemented | server | authenticated-server, atomic-sales | — | [Source](../apps/web/src/components/collections/copy-inventory-actions.tsx#L1) |
| inventory.sales | iOS | Implemented | local, server | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/InventoryOperations.swift#L1) |
| inventory.sales | Android | Partial | server | authenticated-server, atomic-sales | Atomic sale transport and receipt decoding exist; the Android inventory sale interface is disabled until durable retry and receipt recovery are wired to this operation. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/remote/TCGerApi.kt#L2) |
| packOpening.simulationHistory | Web | Implemented | local, demo, server | browser-storage | — | [Source](../apps/web/src/components/packs/pack-opening-review-sheet.tsx#L1) |
| packOpening.simulationHistory | iOS | Implemented | local | — | — | [Source](../mobile-apps/ios/TCGer/TCGer/Services/PackSimulationStore.swift#L1) |
| packOpening.simulationHistory | Android | Planned | Not specified | — | The simulator exists; a separate durable simulation-only history is not implemented on Android. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/ui/packopening/PackOpeningScreen.kt#L1) |
| library.liveUpdates | Web | Implemented | server | authenticated-server | The shared workspace follows binders, wishlists and display preferences while visible. | [Source](../apps/web/src/components/collection-workspace.tsx#L57) |
| library.liveUpdates | iOS | Partial | server | authenticated-server | The shared Expo workspace follows library changes. The standalone SwiftUI app has the transport only. | [Source](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L1) |
| library.liveUpdates | Android | Partial | server | authenticated-server | The shared Expo workspace follows library changes. The standalone Compose app has the transport only. | [Source](../mobile-apps/android/app/src/main/java/com/ahmadjalil/tcger/data/remote/TCGerApi.kt#L1) |
