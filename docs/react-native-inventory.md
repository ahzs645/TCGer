# React Native migration inventory

The [preview](react-native-transition.md) adds React Native controls for the 75 workflows previously listed as Swift-only, including precision outlines added after the original count of 74. The table describes the implementation scope. Partial rows identify remaining differences. React Native screens call the Effect client and use platform services for hardware, storage and recognition. The existing SwiftUI tools remain available for comparison and advanced operations. **More → iOS tools** appears in the native build when a local library or server is open. The demo and Expo Go have no Swift bridge.

The project check verifies inclusion of the Swift files for all 121 records. A source file can contain conditional, developer-only or server-only behavior. Inclusion alone cannot establish that a workflow works on a device. The [release report](../mobile-parity/REPORT.md) tracks original platform status, prerequisites and independent execution evidence.

| Scope | Count | What to expect |
| --- | ---: | --- |
| Shared | 44 | React Native screens and controls in the workspace. Data sources and hardware requirements vary by mode. |
| Connected | 25 | A shared server workflow. Server permissions, providers and enabled capabilities apply. |
| Partial | 33 | A subset of the workflow in shared controls. See the iOS entry for advanced behavior. |
| iOS | 18 | Shared state or controls backed by an iOS-only adapter. |
| Release | 1 | Signing and device evidence are still required. |

## Where the new controls live

- [Library updates](../packages/client-runtime/src/library-state.ts) keep the connected web and Expo workspaces current. Both subscribe to the same account through the [Express endpoint](../backend/src/api/routes/library-changes.ts).
- [Pack studio](../packages/client-ui/src/packs.tsx) uses the shared [simulator](../packages/client-runtime/src/packs.ts) and keeps physical purchases separate.
- [Scanner](../packages/client-ui/src/scanner.tsx), [page review](../packages/client-ui/src/binder-camera.tsx) and [diagnostics](../packages/client-ui/src/diagnostics.tsx) share the [recognition pipeline](../packages/client-runtime/src/scanner.ts).
- [Inventory](../packages/client-ui/src/transactions.tsx), [prices](../packages/client-ui/src/market.tsx), [Pokédex, folders and downloads](../packages/client-ui/src/panels.tsx) use [connected operations](../packages/client-runtime/src/operations.ts) and supported device services.
- [Native iOS adapter](../mobile-apps/react-native/apple/LibraryBridge.swift) handles on-device operations. The original SwiftUI routes remain available under iOS tools.

## Inherited iOS limitations

- **scanner.model.queryNormalization** Grey-world autocontrast runs for games whose policy declares it (Magic). The raw + normalized blend is implemented with unit tests but no built-in game declares it, and it has not yet been compiled or replayed on a simulator or device.
- **games.capability.scannerDownload** Package scanner bundles install by stable game ID with integrity checks, recognition selectors still use built-in games, so arbitrary-game recognition remains unsupported.
- **navigation.appLinks** Custom-scheme and associated-domain routing exists, including pending binder/wishlist resolution, deployed association files and release-device cold starts are not verified.
- **security.biometricLock** Device-owner authentication supports biometrics and system passcode fallback and fails closed, physical-device enrollment, lockout and release lifecycle checks remain outstanding.
- **release.readiness** Release archive/export settings and artifact/physical-device readiness tooling are configured, no distribution signing identity, exported IPA or physical-device evidence is verified here.

## Feature-by-feature review

The iOS column gives the entry point to investigate. Follow its link to the Swift registration. App tabs, scanner settings and tools retain their original mode, game and developer restrictions.

| Product ID | Scope | Workspace behavior and remaining gaps | iOS entry |
| --- | --- | --- | --- |
| `home.dashboard` | Shared | Totals, game distribution and recent lists. Detailed metrics remain on the original dashboard. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/DashboardView.swift#L1) |
| `collections.browse` | Shared | Browse binders and filter contents by card or set. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Views/CollectionsView.swift#L1) |
| `collections.artworkBadges` | Partial | Quantity on the row and stored estimate in detail. Artwork badges remain separate. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Views/Components/CardArtworkBadges.swift#L1) · local, server, demo |
| `collections.create` | Shared | Create a named binder with a color. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Views/Components/CreateBinderSheet.swift#L1) |
| `cards.search` | Shared | Search by game and text. Installed catalogs are queried by the native iOS build. SQLite searches saved records. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/CardSearchView.swift#L1) |
| `cards.searchMarketPrices` | Partial | Request tracked quotes for visible connected or native iOS results. Demo pricing and automatic visible-row loading still differ. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Services/CardSearchMarketPrice.swift#L1) · local, demo |
| `wishlists.browse` | Shared | Browse, rename, add and remove wants. Imported lists respect exact or any-printing ownership. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/WishlistsView.swift#L1) |
| `wishlists.create` | Shared | Create a named list with a color. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/WishlistsView.swift#L2) |
| `settings.browse` | Partial | Pricing and card number switches. Local mode also offers portable import and export. | [iOS settings](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L2) |
| `sets.browse` | Connected | Find a set, inspect its cards and choose a printing. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/SetBrowserView.swift#L1) |
| `pokedex.browse` | Partial | National and generation progress, name, number and ownership filters, and owned printings. Missing species have no full catalog detail in this view. | [Pokédex](../mobile-apps/ios/TCGer/TCGer/Views/PokedexView.swift#L1) |
| `decks.browse` | Connected | Inspect zones and quantities, then expand a deck to reserve copies. | [Deck builder](../mobile-apps/ios/TCGer/TCGer/Views/DecksView.swift#L1) · server |
| `guides.browse` | Connected | Browse and follow a guide. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/CollectionGuidesView.swift#L1) |
| `sealed.inventory` | Partial | View product and quantity on the server. No ledger changes from this screen. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/SealedInventoryView.swift#L1) |
| `packOpening.browse` | Shared | Open Pack studio from More. Simulations and physical openings have separate entry points. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L1) |
| `packOpening.selectSet` | Shared | Search three simulator sets and filter by artwork downloaded in this workspace. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackSelectionSheet.swift#L1) |
| `packOpening.selectVariant` | Shared | Choose one of the four built-in wrapper palettes. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackSelectionSheet.swift#L2) |
| `packOpening.possibleCards` | Shared | Search the simulator pool by name or collector number and filter by rarity. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackSelectionSheet.swift#L3) |
| `packOpening.oddsReference` | Shared | Read sample sizes and simulator assumptions. Open the linked source. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L1) |
| `packOpening.count` | Shared | Choose 1, 5, or 10 packs. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L2) |
| `packOpening.mode.normal` | Shared | Animated wrapper, card flips and slide controls. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L2) |
| `packOpening.mode.quick` | Shared | Quick-open mode that skips animations. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L3) |
| `packOpening.orientation` | Shared | Front-facing or backwards pack orientation. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Models/PackOpeningInterface.swift#L4) |
| `packOpening.customArtwork` | Shared | Choose a photo for the current wrapper and remove it. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L3) |
| `packOpening.animation.tear` | Shared | Drag the wrapper seam or use Tear pack. The shared animation uses React Native Animated. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L4) |
| `packOpening.reveal` | Shared | Card-by-card reveal, flip, slide, and show-all controls. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningView.swift#L5) |
| `packOpening.results.grouped` | Shared | Review pull tiers, best pull and pack class per pack. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningResultsViews.swift#L1) |
| `packOpening.results.inspect` | Partial | Inspect and zoom a pull, share text, favorite it and choose an existing wishlist. The shared flip uses a generic card back. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/PackOpeningResultsViews.swift#L2) |
| `packOpening.save.collection` | Shared | Select actual cards from a supported set, choose a binder and confirm a physical intake. Simulations cannot create owned copies. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L1) · local, server |
| `packOpening.save.sealedLedger` | Connected | Submit reviewed rows, selected sealed stock and opened units in one server intake. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L2) · server |
| `packOpening.offline.downloads` | Partial | Download, retry and remove artwork for three sets. A loaded app can simulate offline. Browser startup and connected library restoration still need their usual services. | [Open packs](../mobile-apps/ios/TCGer/TCGer/Services/PackOfflineDownloadManager.swift#L1) |
| `codes.vault` | Partial | View codes on demand in an authenticated session. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/OnlineCodesView.swift#L1) |
| `prices.browse` | Partial | Alerts, transactions, cash flow by currency and realized profit with cost-basis coverage. | [Prices and sales](../mobile-apps/ios/TCGer/TCGer/Views/PricesView.swift#L1) |
| `analytics.browse` | Partial | Connected value and count by binder. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/AnalyticsView.swift#L1) |
| `trades.browse` | Partial | View connected trade summaries and status. No settlement. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/TradesView.swift#L1) · server |
| `activity.browse` | Connected | Read notifications and mark all read. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/ActivityView.swift#L1) · server |
| `scanner.identify` | Shared | Review exact printings from an installed iOS model or a connected server. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L1) |
| `scanner.capture.manual` | Shared | Request camera access and capture an individual frame in the workspace. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L2) |
| `scanner.capture.photo` | Shared | Select a photo, choose a game and review returned candidates. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L3) |
| `scanner.capture.bulkPhoto` | Shared | Queue up to 25 photos. Standard card imports analyze the batch. Page, recording and outline modes step through each image. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L4) |
| `scanner.capture.automatic` | Shared | Require three consecutive accepted IDs before staging. Held cards stay suppressed until a different result or a miss. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/LiveScanConsensus.swift#L1) |
| `scanner.geometry.yoloCardstream` | Connected | Request versioned server outlines, check dimensions, edit corners and retry a crop. Requires a configured geometry endpoint. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerServerGeometry.swift#L1) · server |
| `scanner.capture.binderPage` | Shared | Scan 2×2, 3×3 or 4×4 grids. A compatible server can also detect arbitrary outlines. Review each pocket. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/BinderPageScanner.swift#L1) |
| `scanner.mode.pokemon` | Shared | Select Pokémon for server or installed iOS recognition. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L1) |
| `scanner.mode.yugioh` | Shared | Select Yu-Gi-Oh! for server or installed iOS recognition. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L2) |
| `scanner.mode.mtg` | Shared | Select Magic for server or installed iOS recognition. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L3) |
| `scanner.engine.automatic` | Partial | The original search path supports the server default. The shared live scanner uses an explicit engine choice. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L4) |
| `scanner.engine.localOnly` | iOS | Choose On device to run the existing local-only coordinator with no server fallback. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L5) |
| `scanner.engine.serverHash` | Connected | Choose Image hash before sending a photo to a configured server. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/BackendHashScannerStrategy.swift#L1) · server |
| `scanner.engine.serverEmbedding` | Connected | Choose Embedding before sending a photo to a configured server. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/BackendHashScannerStrategy.swift#L2) · server |
| `scanner.model.arcface` | iOS | Install a verified model and its matching index. The iOS coordinator applies the declared acceptance policy. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerEncoderVariant.swift#L1) |
| `scanner.model.dinov2` | Partial | Replay recordings through the bundled iOS DINOv2 test index and rejection gate for supported games. Production scans keep the downloadable model. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerEncoderVariant.swift#L2) |
| `scanner.model.queryNormalization` | Partial | Display and use the installed policy through the iOS engine. Blend calibration and device replay remain open. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/Embedding/QueryColorNormalization.swift#L1) |
| `scanner.options.language` | Shared | Assumed card-language scanner default. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L1) |
| `scanner.options.torch` | Shared | Scanner flashlight control. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L2) |
| `scanner.results.autoOpen` | Shared | Automatically open each recognition result. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L3) |
| `scanner.results.priceMode` | Partial | Show per-card quotes and totals per currency for selected results on demand. Continuous updates remain open. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPriceMode.swift#L1) |
| `scanner.results.sessionTray` | Shared | Reopen the device-local tray for this account. Simulated cards are excluded. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L4) |
| `scanner.results.sessionReview` | Shared | Select, remove, clear, and bulk-add scan-session results. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionReviewView.swift#L3) |
| `scanner.results.addToBinder` | Shared | Choose printings in the tray, select a binder and confirm a batch with a replayable receipt. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L5) |
| `scanner.results.cropCorrection` | Partial | Adjust corners by steps and retry. Browser and iOS use perspective correction. Android currently crops the enclosing rectangle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerCropAdjustView.swift#L1) |
| `scanner.sharedWebSession` | Connected | Create a session, send selected tray items with stable event IDs or refresh the received list. Use the existing web session for final reconciliation. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L5) · server |
| `scanner.binder.savePagePhotos` | Shared | Save and retake page images, with revision checks on placement and image updates. SQLite preview pages live in workspace storage. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerSessionControls.swift#L6) |
| `scanner.debug.serverCapture` | Connected | Explicitly retain images and diagnostics on the connected server. The server controls available artifacts. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L6) · server |
| `scanner.debug.developerAccess` | Shared | Tap Workspace v1 seven times under More, then enable Scanner testing. Recording and server capture have separate opt-ins. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L3) |
| `scanner.debug.testingInputs` | Partial | Practice selecting from a fixed demo card or nine-slot result set. This does not exercise image inference. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerView.swift#L7) |
| `scanner.debug.captureBrowser` | Connected | Refresh the last 50 captures for this account, inspect images and metadata, and save feedback. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/CardScannerDebugCaptureBrowser.swift#L1) · server |
| `scanner.debug.livePipeline` | Partial | View analysis time, predictions, outlines and a short decision log. This samples still frames. Native live video telemetry is more detailed. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDebugView.swift#L1) |
| `scanner.debug.liveConfiguration` | Partial | Choose a game, sampling interval and server embedding or hash engine. Local embedding-only experimentation remains native. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDebugView.swift#L2) |
| `scanner.debug.recording` | Shared | Record analyzed inputs and timing, pause, clear, save or export up to 60 frames or 64 MB per session. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDebugView.swift#L3) |
| `scanner.debug.devModeRecording` | Partial | Opt in per screen to store analyzed inputs and available evidence. The workspace export format differs from the original training archive. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerDevModeStore.swift#L1) |
| `scanner.debug.attemptImages` | iOS | Opt in to available per-attempt images when recording iOS model decisions. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerDevModeStore.swift#L2) |
| `scanner.debug.sessionManagement` | Shared | Review, label, remove and export saved recordings. Browser exports download a file. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerDevModeSection.swift#L1) |
| `scanner.debug.replay` | Partial | Import workspace JSON and rerun labeled JPEG frames. Legacy extracted iOS archives still need the original tools. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerReplay.swift#L1) |
| `scanner.debug.referenceSets` | Partial | Create and compare labeled workspace recordings. Bundled iOS benchmark sets remain in the native tools. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/ScannerReferenceBrowserView.swift#L1) |
| `scanner.debug.assetDiagnostics` | iOS | Inspect installed scanner policy and recheck vector and metadata hashes against the installed manifest. Model packages are validated during install. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerAssetDiagnostics.swift#L1) |
| `scanner.debug.decisionDiagnostics` | Partial | Inspect returned thresholds, timings, attempts and OCR evidence when supplied. The workspace does not reconstruct missing native traces. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScanDiagnostics.swift#L1) |
| `scanner.debug.feedbackLabels` | Connected | Set review status, failure tags, expected printing ID and notes. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/CardScannerModels.swift#L6) · server |
| `scanner.debug.performance.vectorizedAnn` | iOS | Fast vectorized ANN index-search toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L1) |
| `scanner.debug.performance.scopeCache` | iOS | Allowed-index search-scope cache toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L2) |
| `scanner.debug.performance.stagedHypotheses` | iOS | Staged crop-retry hypotheses toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L3) |
| `scanner.debug.performance.batchedOrientation` | iOS | Batched orientation-check toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L4) |
| `scanner.debug.performance.concurrentOrientation` | iOS | Parallel orientation-check toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L5) |
| `scanner.debug.performance.warmStart` | iOS | Scanner-model warm-start toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L6) |
| `scanner.debug.performance.fastCapture` | Partial | Change the iOS shutter preference. The Expo camera uses its own capture API. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L7) |
| `scanner.debug.performance.fastFooterOcr` | iOS | Fast-first footer OCR toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L8) |
| `scanner.debug.performance.leanOcrStrips` | iOS | Lean OCR-strip processing toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L9) |
| `scanner.debug.performance.footerFirstOcr` | iOS | Footer-first OCR ordering toggle. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/CardScanner/ScannerPerfOptions.swift#L10) |
| `data.portableBackup` | Partial | Export and merge portable backups through the active local store. Test recovery with a copy before switching apps. | [iOS settings](../mobile-apps/ios/TCGer/TCGer/Services/LocalStore.swift#L1) |
| `cards.filteredSearch` | Shared | Filter the full returned array before paging the visible rows. Server limits still apply. | [All iOS tabs](../mobile-apps/ios/TCGer/TCGer/Views/CardSearchView.swift#L2) |
| `scanner.binderCorners` | Partial | Edit and persist normalized quadrilaterals for selected slots. Empty slots are excluded. Android retries use rectangular bounds. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/BinderPageReviewView.swift#L1) |
| `collections.copyMetadata` | Partial | Condition, language and notes. Other imported metadata survives edits. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Services/LocalStore.swift#L2) |
| `collections.smartFolders` | Shared | Save named condition and tag filters across this device’s individual copies. Imported aggregate quantities are excluded. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Models/SmartFolderModels.swift#L1) |
| `account.management` | Connected | Native registration and sign-in, profile updates, password changes, confirmation before deletion and session exit. Server access policy applies. | [Settings → Account or Profile](../mobile-apps/ios/TCGer/TCGer/Views/ProfileView.swift#L1) |
| `scanner.binderReview` | Shared | Reopen saved page photos and send reviewed cards to the tray. Committing inventory is a separate step. | [Camera and binder scanner](../mobile-apps/ios/TCGer/TCGer/Views/BinderPageReviewView.swift#L2) |
| `pricing.gradingWorkspace` | Partial | Manual grade 8–10 outcomes, population, grading and sale costs, net gain and break-even. Full grading tools use SwiftUI. | [Grading workspace](../mobile-apps/ios/TCGer/TCGer/Views/GradingWorkspaceView.swift#L1) |
| `collections.manage` | Partial | Rename a binder. Deleting an entire binder stays in the original clients. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L2) |
| `server.capabilities` | Connected | Read health flags and hide disabled tools. Uses the existing web feature cache on legacy routes. | [iOS settings](../mobile-apps/ios/TCGer/TCGer/Services/EnvironmentStore.swift#L2) · server |
| `widgets.sessionPrivacy` | iOS | Preview app group, clear on sign-out, suppress when locked, refresh after a session reload. | [Widget extension](../mobile-apps/ios/TCGer/TCGer/Services/EnvironmentStore.swift#L1) |
| `storage.containers` | Connected | Create and rename containers and compartments. Respect existing locks. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L1) · server |
| `storage.placements` | Connected | Assign an unplaced physical copy to an empty slot and remove its placement. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L2) · server |
| `decks.checkout` | Connected | Check availability, add a note, reserve copies and display the pull list. | [Deck builder](../mobile-apps/ios/TCGer/TCGer/Views/DeckCheckoutView.swift#L1) · server |
| `decks.refile` | Connected | Check in a deck and inspect the returned allocations. Keep this view open while refiling. | [Deck builder](../mobile-apps/ios/TCGer/TCGer/Views/DeckCheckoutView.swift#L2) · server |
| `intake.rapidEntry` | Connected | Look up a set and exact collector number, stage reviewed printings and submit for a server receipt. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L3) · server |
| `intake.acquisitionCosts` | Connected | Allocate integer cents equally or by positive weight across selected copy IDs. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L4) · server |
| `intake.psaCertification` | Connected | Look up a certificate, review grade and population, then choose the printing to acquire. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L5) · server |
| `pricing.provenance` | Connected | Inspect coverage, timestamps and source data returned for a quote. The provider controls provenance fields. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L6) · server |
| `storage.audit` | Connected | Preview manual slot observations or the latest binder scan and save an audit without moving inventory. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L7) · server |
| `collections.historyUndo` | Connected | Review recent changes and confirm an eligible undo. Also available in the web demo. | [Inventory and reconciliation](../mobile-apps/ios/TCGer/TCGer/Views/LibraryOperationsView.swift#L8) · server |
| `games.catalogDownloads` | iOS | Install a publisher manifest and browse the verified catalog through the existing on-device package store. | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L1) · local |
| `games.packageUpdates` | iOS | Check for updates and install available releases using publisher sequence and trust checks. | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L2) · local |
| `games.capability.scannerDownload` | Partial | Install scanner assets for a supported game package. The recognition menu uses built-in game IDs. | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L3) · local |
| `games.capability.priceDownload` | iOS | Install a package price snapshot through the existing verification service. | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L4) · local |
| `games.capability.packDownload` | iOS | Download a publisher pack library. Pack studio uses the three shared simulator pools. | [Download games and offline catalogs](../mobile-apps/ios/TCGer/TCGer/Services/GamePackageStore.swift#L5) · local |
| `navigation.appLinks` | Partial | Preview scheme for list, binder, search and tab destinations. Some destinations need the native iOS tools. | [Preview URL handler](../mobile-apps/ios/TCGer/TCGer/ContentView.swift#L1) |
| `security.biometricLock` | Partial | Require device authentication, lock on background and suppress widget publication. Real hardware checks are pending. | [Settings](../mobile-apps/ios/TCGer/TCGer/Utils/BiometricAuthManager.swift#L1) |
| `release.readiness` | Release | Production signing, migration, device regression and distribution remain separate. | [Release checklist](../mobile-apps/ios/TCGer/TCGer/SettingsView.swift#L1) |
| `collections.copies` | Partial | Add, edit, move and remove a single physical copy. No grouped removal. | [Binder pages](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L1) · server |
| `inventory.sales` | Shared | Choose physical copies and confirm removal separately. Recover the pending receipt across restarts. SQLite records the sale in the portable document. | [Prices and sales](../mobile-apps/ios/TCGer/TCGer/Services/InventoryOperations.swift#L1) · local, server |
| `packOpening.simulationHistory` | Shared | Review the latest 100 workspace simulations and favorites. Local iOS also writes to the existing simulator history. | [Simulation history](../mobile-apps/ios/TCGer/TCGer/Services/PackSimulationStore.swift#L1) · local |
| `library.liveUpdates` | Connected | Follow binders, wishlists and display preferences in the visible web and Expo workspaces. The standalone apps have transport support only. | [Library updates](../mobile-apps/ios/TCGer/TCGer/Services/APIService+Collections.swift#L1) · server |
