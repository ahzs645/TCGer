# React Native migration inventory

The [preview](react-native-transition.md) has two ways to use the same iOS library. Shared screens call the Effect client. Advanced iOS tools open the maintained SwiftUI screens and invalidate the shared snapshot on return. **More → iOS tools** appears in the native build when a local library or server is open. The demo and Expo Go have no Swift bridge.

The project check verifies inclusion of the Swift files for all 120 records. A source file can contain conditional, developer-only or server-only behavior. Inclusion alone cannot establish that a workflow works on a device. The [release report](../mobile-parity/REPORT.md) tracks original platform status, prerequisites and independent execution evidence.

| Scope | Count | What to expect |
| --- | ---: | --- |
| Shared | 7 | Core React Native screens in the workspace. Data sources vary by mode. |
| Connected | 14 | A shared server workflow. Server permissions, providers and enabled capabilities apply. |
| Partial | 21 | A subset of the workflow in shared controls. See the iOS entry for advanced behavior. |
| iOS | 2 | Shared state or controls backed by an iOS-only adapter. |
| Swift | 75 | The existing Swift implementation is included in the iOS build. A dedicated React Native equivalent remains outstanding. |
| Release | 1 | Signing and device evidence are still required. |

## Inherited iOS limitations

- **scanner.model.queryNormalization** Grey-world autocontrast runs for games whose policy declares it (Magic). The raw + normalized blend is implemented with unit tests but no built-in game declares it, and it has not yet been compiled or replayed on a simulator or device.
- **games.capability.scannerDownload** Package scanner bundles install by stable game ID with integrity checks, recognition selectors still use built-in games, so arbitrary-game recognition remains unsupported.
- **navigation.appLinks** Custom-scheme and associated-domain routing exists, including pending binder/wishlist resolution, deployed association files and release-device cold starts are not verified.
- **security.biometricLock** Device-owner authentication supports biometrics and system passcode fallback and fails closed, physical-device enrollment, lockout and release lifecycle checks remain outstanding.
- **release.readiness** Release archive/export settings and artifact/physical-device readiness tooling are configured, no distribution signing identity, exported IPA or physical-device evidence is verified here.

## Feature-by-feature review

The iOS column gives the entry point to investigate. Follow its link to the Swift registration. App tabs, scanner settings and tools retain their original mode, game and developer restrictions.

| Product ID | Scope | Shared behavior or remaining Swift feature | iOS entry |
| --- | --- | --- | --- |
| `home.dashboard` | Shared | Totals, game distribution and recent lists. Detailed metrics remain on the original dashboard. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/DashboardView.swift#L1) |
| `collections.browse` | Shared | Browse binders and filter contents by card or set. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Views/CollectionsView.swift#L1) |
| `collections.artworkBadges` | Partial | Quantity on the row and stored estimate in detail. Artwork badges remain separate. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Views/Components/CardArtworkBadges.swift#L1) · local, server, demo |
| `collections.create` | Shared | Create a named binder with a color. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Views/Components/CreateBinderSheet.swift#L1) |
| `cards.search` | Shared | Search by game and text. Installed catalogs are queried by the native iOS build. SQLite searches saved records. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/CardSearchView.swift#L1) |
| `cards.searchMarketPrices` | Swift | Market price estimates in card search | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Services/CardSearchMarketPrice.swift#L1) · local, demo |
| `wishlists.browse` | Shared | Browse, rename, add and remove wants. Imported lists respect exact or any-printing ownership. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/WishlistsView.swift#L1) |
| `wishlists.create` | Shared | Create a named list with a color. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/WishlistsView.swift#L2) |
| `settings.browse` | Partial | Pricing and card number switches. Local mode also offers portable import and export. | [iOS settings](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L2) |
| `sets.browse` | Connected | Find a set, inspect its cards and choose a printing. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/SetBrowserView.swift#L1) |
| `pokedex.browse` | Swift | Pokédex progress | [Pokédex](../mobile-apps/ios/TCGer/TCGer/Views/PokedexView.swift#L1) |
| `decks.browse` | Connected | Inspect zones and quantities, then expand a deck to reserve copies. | [Deck builder](../mobile-apps/ios/TCGer/TCGer/Views/DecksView.swift#L1) · server |
| `guides.browse` | Connected | Browse and follow a guide. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/CollectionGuidesView.swift#L1) |
| `sealed.inventory` | Partial | View product and quantity on the server. No ledger changes from this screen. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/SealedInventoryView.swift#L1) |
| `packOpening.browse` | Swift | Open the pack-opening experience | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L1) |
| `packOpening.selectSet` | Swift | Search and filter pack sets by download availability | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackSelectionSheet.swift#L1) |
| `packOpening.selectVariant` | Swift | Choose a pack-art variant within a set | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackSelectionSheet.swift#L2) |
| `packOpening.possibleCards` | Swift | Browse, search, and rarity-filter possible pulls | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackSelectionSheet.swift#L3) |
| `packOpening.oddsReference` | Swift | Source-backed pull-odds reference metadata | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L1) |
| `packOpening.count` | Swift | Choose 1, 5, or 10 packs | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L2) |
| `packOpening.mode.normal` | Swift | Normal animated pack-opening mode | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L2) |
| `packOpening.mode.quick` | Swift | Quick-open mode that skips animations | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L3) |
| `packOpening.orientation` | Swift | Front-facing or backwards pack orientation | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L4) |
| `packOpening.customArtwork` | Swift | Upload custom pack artwork | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L3) |
| `packOpening.animation.tear` | Swift | Interactive tear and opening animation | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L4) |
| `packOpening.reveal` | Swift | Card-by-card reveal, flip, slide, and show-all controls | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L5) |
| `packOpening.results.grouped` | Swift | Grouped multi-pack results and best-pull summary | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningResultsViews.swift#L1) |
| `packOpening.results.inspect` | Swift | Inspect, flip, zoom, share, favorite, and wishlist a pull | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningResultsViews.swift#L2) |
| `packOpening.save.collection` | Swift | Record reviewed physical-opening cards in a collection | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L1) · local, server |
| `packOpening.save.sealedLedger` | Swift | Link reviewed physical-opening cards and decrement sealed stock atomically | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L2) · server |
| `packOpening.offline.downloads` | Swift | Download, retry, remove, and open supported packs offline | [Open packs](../mobile-apps/ios/TCGer/TCGer/Services/PackOfflineDownloadManager.swift#L1) |
| `codes.vault` | Partial | View codes on demand in an authenticated session. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/OnlineCodesView.swift#L1) |
| `prices.browse` | Partial | Alerts, transactions, cash flow by currency and realized profit with cost-basis coverage. | [Prices and sales](../mobile-apps/ios/TCGer/TCGer/Views/PricesView.swift#L1) |
| `analytics.browse` | Partial | Connected value and count by binder. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/AnalyticsView.swift#L1) |
| `trades.browse` | Partial | View connected trade summaries and status. No settlement. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/TradesView.swift#L1) · server |
| `activity.browse` | Connected | Read notifications and mark all read. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/ActivityView.swift#L1) · server |
| `scanner.identify` | Partial | Send one photo to a configured TCGer server and review distinct printings. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L1) |
| `scanner.capture.manual` | Partial | Use the operating system camera to supply a still. No live scanner controls. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L2) |
| `scanner.capture.photo` | Connected | Select one photo and review server matches. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L3) |
| `scanner.capture.bulkPhoto` | Swift | Bulk-import and identify multiple photos | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L4) |
| `scanner.capture.automatic` | Swift | Automatic live capture with multi-frame consensus | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/LiveScanConsensus.swift#L1) |
| `scanner.geometry.yoloCardstream` | Swift | Precision card outlines using YOLO11s and Cardstream | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerServerGeometry.swift#L1) · server |
| `scanner.capture.binderPage` | Swift | Detect and identify multiple cards on binder pages | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/BinderPageScanner.swift#L1) |
| `scanner.mode.pokemon` | Partial | Send the selected game to the recognition endpoint. No dedicated local engine. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L1) |
| `scanner.mode.yugioh` | Partial | Send the selected game to the recognition endpoint. No dedicated local engine. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L2) |
| `scanner.mode.mtg` | Partial | Send the selected game to the recognition endpoint. No dedicated local engine. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L3) |
| `scanner.engine.automatic` | Partial | Server default recognition with optional game and set hints. Native engine selection is available in the iOS scanner. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L4) |
| `scanner.engine.localOnly` | Swift | Selectable fully on-device recognition engine | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L5) |
| `scanner.engine.serverHash` | Connected | Choose Image hash before sending a photo to a configured server. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/BackendHashScannerStrategy.swift#L1) · server |
| `scanner.engine.serverEmbedding` | Connected | Choose Embedding before sending a photo to a configured server. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/BackendHashScannerStrategy.swift#L2) · server |
| `scanner.model.arcface` | Swift | ArcFace model, matching index, thresholds, and rejection policy | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerEncoderVariant.swift#L1) |
| `scanner.model.dinov2` | Swift | DINOv2 model, matching index, thresholds, and rejection policy | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerEncoderVariant.swift#L2) |
| `scanner.model.queryNormalization` | Swift | Query colour normalization modes, including the raw + normalized embedding blend | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/Embedding/QueryColorNormalization.swift#L1) |
| `scanner.options.language` | Swift | Assumed card-language scanner default | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L1) |
| `scanner.options.torch` | Swift | Scanner flashlight control | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L2) |
| `scanner.results.autoOpen` | Swift | Automatically open each recognition result | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L3) |
| `scanner.results.priceMode` | Swift | Per-card market prices and running scan-session total | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPriceMode.swift#L1) |
| `scanner.results.sessionTray` | Swift | Persistent multi-card scan-session tray | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L4) |
| `scanner.results.sessionReview` | Swift | Select, remove, clear, and bulk-add scan-session results | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L3) |
| `scanner.results.addToBinder` | Partial | Review the exact choice and use normal add-to-binder. No atomic batch tray. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L5) |
| `scanner.results.cropCorrection` | Swift | Adjust card corners and retry recognition | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerCropAdjustView.swift#L1) |
| `scanner.sharedWebSession` | Swift | Sync scanner results into a shared web session | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L5) · server |
| `scanner.binder.savePagePhotos` | Swift | Save binder-page photos and replace them on retake | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L6) |
| `scanner.debug.serverCapture` | Swift | Persist server-side scan images, crops, timings, and metadata | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L6) · server |
| `scanner.debug.developerAccess` | Swift | Hidden developer-tools unlock and scanner-testing toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L3) |
| `scanner.debug.testingInputs` | Swift | Deterministic demo card and binder-page scanner inputs | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L7) |
| `scanner.debug.captureBrowser` | Swift | Browse, inspect, refresh, and label recent server debug captures | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerDebugCaptureBrowser.swift#L1) · server |
| `scanner.debug.livePipeline` | Swift | Live scanner debug camera, quad overlay, timing, and log | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDebugView.swift#L1) |
| `scanner.debug.liveConfiguration` | Swift | Debug game, embedding-only, and analysis-interval options | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDebugView.swift#L2) |
| `scanner.debug.recording` | Swift | Record, pause, clear, save, and share live analyzed frames | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDebugView.swift#L3) |
| `scanner.debug.devModeRecording` | Swift | Record production scans and decision evidence as training data | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerDevModeStore.swift#L1) |
| `scanner.debug.attemptImages` | Swift | Optionally persist every crop-attempt image | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerDevModeStore.swift#L2) |
| `scanner.debug.sessionManagement` | Swift | Browse, select, share, delete, and export recorded sessions | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDevModeSection.swift#L1) |
| `scanner.debug.replay` | Swift | Import and replay extracted scanner recordings | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerReplay.swift#L1) |
| `scanner.debug.referenceSets` | Swift | Browse labeled reference sets and compare expected results | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerReferenceBrowserView.swift#L1) |
| `scanner.debug.assetDiagnostics` | Swift | Validate scanner models, indexes, hashes, and reference assets | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerAssetDiagnostics.swift#L1) |
| `scanner.debug.decisionDiagnostics` | Swift | Capture per-attempt thresholds, geometry, OCR, gate, and timing evidence | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScanDiagnostics.swift#L1) |
| `scanner.debug.feedbackLabels` | Swift | Correct/wrong/review statuses and structured failure tags | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L6) · server |
| `scanner.debug.performance.vectorizedAnn` | Swift | Fast vectorized ANN index-search toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L1) |
| `scanner.debug.performance.scopeCache` | Swift | Allowed-index search-scope cache toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L2) |
| `scanner.debug.performance.stagedHypotheses` | Swift | Staged crop-retry hypotheses toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L3) |
| `scanner.debug.performance.batchedOrientation` | Swift | Batched orientation-check toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L4) |
| `scanner.debug.performance.concurrentOrientation` | Swift | Parallel orientation-check toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L5) |
| `scanner.debug.performance.warmStart` | Swift | Scanner-model warm-start toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L6) |
| `scanner.debug.performance.fastCapture` | Swift | Fast shutter-capture toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L7) |
| `scanner.debug.performance.fastFooterOcr` | Swift | Fast-first footer OCR toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L8) |
| `scanner.debug.performance.leanOcrStrips` | Swift | Lean OCR-strip processing toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L9) |
| `scanner.debug.performance.footerFirstOcr` | Swift | Footer-first OCR ordering toggle | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L10) |
| `data.portableBackup` | Partial | Export and merge portable backups through the active local store. Test recovery with a copy before switching apps. | [iOS settings](../mobile-apps/ios/TCGer/TCGer/Services/LocalStore.swift#L1) |
| `cards.filteredSearch` | Shared | Filter the full returned array before paging the visible rows. Server limits still apply. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/CardSearchView.swift#L2) |
| `scanner.binderCorners` | Swift | Correct and persist binder page crops | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/BinderPageReviewView.swift#L1) |
| `collections.copyMetadata` | Partial | Condition, language and notes. Other imported metadata survives edits. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Services/LocalStore.swift#L2) |
| `collections.smartFolders` | Swift | Condition and tag smart folders | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Models/SmartFolderModels.swift#L1) |
| `account.management` | Connected | Native registration and sign-in, profile updates, password changes, confirmation before deletion and session exit. Server access policy applies. | [Settings → Account or Profile](../mobile-apps/ios/TCGer/TCGer/Views/ProfileView.swift#L1) |
| `scanner.binderReview` | Swift | Save selected cards and reopen saved binder photos | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/BinderPageReviewView.swift#L2) |
| `pricing.gradingWorkspace` | Partial | Manual grade 8–10 outcomes, population, grading and sale costs, net gain and break-even. Full grading tools use SwiftUI. | [Grading workspace](../mobile-apps/ios/TCGer/TCGer/Views/GradingWorkspaceView.swift#L1) |
| `collections.manage` | Partial | Rename a binder. Deleting an entire binder stays in the original clients. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L2) |
| `server.capabilities` | Connected | Read health flags and hide disabled tools. Uses the existing web feature cache on legacy routes. | [iOS settings](../mobile-apps/ios/TCGer/TCGer/Services/EnvironmentStore.swift#L2) · server |
| `widgets.sessionPrivacy` | iOS | Preview app group, clear on sign-out, suppress when locked, refresh after a session reload. | [Widget extension](../mobile-apps/ios/TCGer/TCGer/Services/EnvironmentStore.swift#L1) |
| `storage.containers` | Connected | Create and rename containers and compartments. Respect existing locks. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L1) · server |
| `storage.placements` | Connected | Assign an unplaced physical copy to an empty slot and remove its placement. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L2) · server |
| `decks.checkout` | Connected | Check availability, add a note, reserve copies and display the pull list. | [Deck builder](../mobile-apps/ios/TCGer/TCGer/Views/DeckCheckoutView.swift#L1) · server |
| `decks.refile` | Connected | Check in a deck and inspect the returned allocations. Keep this view open while refiling. | [Deck builder](../mobile-apps/ios/TCGer/TCGer/Views/DeckCheckoutView.swift#L2) · server |
| `intake.rapidEntry` | Swift | Add copies by set and collector number with intake receipts | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L3) · server |
| `intake.acquisitionCosts` | Swift | Allocate purchase costs to physical copies in exact cents | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L4) · server |
| `intake.psaCertification` | Swift | Look up PSA certifications and confirm the acquired printing | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L5) · server |
| `pricing.provenance` | Swift | Read tracked quote source, coverage and provenance | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L6) · server |
| `storage.audit` | Swift | Preview and save read-only physical-location audits | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L7) · server |
| `collections.historyUndo` | Connected | Review recent changes and confirm an eligible undo. Also available in the web demo. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L8) · server |
| `games.catalogDownloads` | Swift | Download and verify publisher game catalogs for offline browsing | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L1) · local |
| `games.packageUpdates` | Swift | Check and install monotonic publisher game-package updates | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L2) · local |
| `games.capability.scannerDownload` | Swift | Download the game package scanner runtime separately from its catalog | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L3) · local |
| `games.capability.priceDownload` | Swift | Download verified game price snapshots separately from the catalog | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L4) · local |
| `games.capability.packDownload` | Swift | Download verified game pack libraries separately from the catalog | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L5) · local |
| `navigation.appLinks` | Partial | Preview scheme for list, binder, search and tab destinations. Some destinations need the native iOS tools. | [Preview URL handler](../mobile-apps/ios/TCGer/TCGer/ContentView.swift#L1) |
| `security.biometricLock` | Partial | Require device authentication, lock on background and suppress widget publication. Real hardware checks are pending. | [Settings](../mobile-apps/ios/TCGer/TCGer/Utils/BiometricAuthManager.swift#L1) |
| `release.readiness` | Release | Production signing, migration, device regression and distribution remain separate. | [Release checklist](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L1) |
| `collections.copies` | Partial | Add, edit, move and remove a single physical copy. No grouped removal. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L1) · server |
| `inventory.sales` | Swift | Record a sale of selected physical copies atomically with replayable receipts | [Prices and sales](../mobile-apps/ios/TCGer/TCGer/Services/InventoryOperations.swift#L1) · local, server |
| `packOpening.simulationHistory` | iOS | Shared reader for saved sessions, pulls and favorites from the iOS local simulator. | [Simulation history](../mobile-apps/ios/TCGer/TCGer/Services/PackSimulationStore.swift#L1) · local |
