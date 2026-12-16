# Testing the shared TCGer clients

The Expo preview installs as **TCGer Preview** (`com.ahmadjalil.tcger.preview`). It has separate storage and leaves the current iOS and Android apps in place. The same collection screens run at `/workspace` in the web app and `/demo/workspace` in the browser demo. The existing dashboard also uses the shared distribution bar.

**Start with the demo.** Connected changes affect the signed-in account, including card removals, undo and physical storage changes. Use a disposable test account for those checks. Local preview storage is independent of the server. There is no automatic import from SwiftData, native files, Room or a browser profile.

## Laptop setup

Use Node 24 LTS and pnpm 12.29.0 (`corepack enable`). Run commands from the repository root. A fresh clone needs the pack submodule even for the browser demo. If you received the shared runtime archive, follow its README to choose the patch for your checkout.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm run clients:check
```

The client check builds the shared API types, checks TypeScript for the runtime, screens, Expo and the web app, then exercises the shared client and its recorded HTTP interactions. A [loopback test](../tools/library-sync.test.mjs) also connects two clients for one account and a third for another. It checks updates in both directions, suspension, account isolation and the exact write count using local fixtures. On a client-only machine, `pnpm install --frozen-lockfile` leaves dependency install scripts off, so the optional ONNX Runtime download never runs. Server recognition tests need their own model and backend setup.

### Browser

1. Run `pnpm run dev:frontend` and visit [the local demo](http://localhost:3003/demo).
2. Choose **Enter Demo** and then **Collection workspace** on the dashboard. The demo uses the browser's existing sample data and persists changes locally.
3. Use **Return to dashboard** for the original web routes. Sign in to a test server through the usual web login to test [the connected workspace](http://localhost:3003/workspace).

### iOS and Android

For the full iOS preview, use a Mac with Xcode and an iOS 26 or newer simulator, CocoaPods and the local TCGer sources. Run these commands from the repository root.

```sh
pnpm run mobile:ios:prepare
pnpm run mobile:ios
```

The first command regenerates the ignored Expo iOS project and checks its sources, widget dependency, app group, privacy files and resources. Keep custom changes in [the Expo plugin](../apps/mobile/apple/withTCGer.js) and Swift sources. Re-run preparation after changes to those sources or the plugin. The project check runs without Xcode. The second command installs native dependencies and compiles the app on the Mac.

For a physical device, configure signing for both `com.ahmadjalil.tcger.preview` and `com.ahmadjalil.tcger.preview.widgets`. Both need the app group `group.com.ahmadjalil.tcger.preview`. The preview uses its own URL scheme and storage. Its test links do not require modifying the release domain association.

Open **On this device → Open local library** and choose **More**. Seeing **iOS tools** confirms that the app loaded the native module. If the connection screen reports that iOS tools are unavailable, verify that the native preview is installed and rebuild it after preparation. A JavaScript update alone cannot install the bridge.

### Other development commands

| Command | Use |
| --- | --- |
| `pnpm run dev:mobile` | Start Metro for a compatible SDK 58 Expo Go client. Expo Go uses SQLite and has no custom Swift screens, widgets or native Face ID configuration. |
| `pnpm run mobile:ios` | Build and launch on macOS with Xcode, CocoaPods and a simulator. |
| `pnpm run mobile:android` | Build and launch with Android Studio, the Android SDK, JDK and a running emulator or USB device. |
| `pnpm run mobile:bundle` | Export the iOS and Android JavaScript bundles without installing apps. |
| `pnpm run mobile:ios:smoke` | On a fresh preview simulator with the device lock disabled, run the Maestro test that creates one binder per renderer and checks both, then opens a wishlist link. The test adds local data. |
| `pnpm run mobile:smoke` | Run the preview demo on one connected device using the Maestro CLI. Install the preview build first and keep Metro running for debug builds. Expo Go has a different application ID. |

The preview opens with three choices.

- **Try demo** uses temporary sample data. Closing the library discards it.
- **Open local library** uses the preview’s Swift `LocalStore` on native iOS. React Native and SwiftUI use the same copy IDs, wishlists, preferences and offline catalogs. Android and Expo Go store a portable v2 document in SQLite and search saved records. The iOS **Merge earlier preview data** action imports the earlier SQLite document when present in the same app sandbox. For data in the installed release app or Expo Go, export a portable backup there and merge a copy in the preview. To add an unseen card, choose **Search → Enter manually** and supply a stable provider printing ID. Under **More → Settings**, export a copy before choosing **Merge backup**. Matching IDs receive incoming metadata. Unknown sections survive re-export. Imported legacy quantity rows without individual copy identities cannot be edited as single physical copies.
- **Connect to a server** uses the API base including any proxy prefix. Enter it on the device or set `EXPO_PUBLIC_API_BASE_URL` before starting Metro. Keep passwords and tokens out of public environment variables. Use HTTPS. Development builds accept HTTP addresses subject to platform network policy. The direct Express host can be `http://127.0.0.1:3004` on the iOS simulator or `http://10.0.2.2:3004` on the Android emulator. A physical phone needs a reachable host. Check the [server setup](../README.md#quick-start-recommended-frontend-on-host-services-in-docker) and trusted origins. The preview keeps the bearer token in memory. Registration works when the server accepts sign-ups. **More → Settings → Account** provides profile, password and deletion controls. Deletion requires a current password and typed confirmation and affects the real server account. **Disconnect** closes the local session. It does not revoke the server session.

## Test updates between a browser and a phone

1. Use the updated Express server and one disposable account in both `/workspace` and the Expo preview. Configure the phone with the server URL reachable from the phone. The browser demo and device-only libraries have separate data.
2. Keep both apps visible. Rename a binder on the phone and check that the browser shows its new name without refreshing. Edit a wishlist in the browser and check the phone.
3. Start editing a physical copy in the browser. Change that copy on the phone. The browser keeps the draft visible and disables saving and removal until you cancel and review the new details. This is a client check against the latest observed data. Simultaneous writes can still race on the server.
4. Background the phone during a browser edit, then return and unlock it. Verify that it catches up. Interrupt the connection, attempt a refresh, and check for a stale-data warning. Restore the connection and verify recovery. A session rejected by the server requires signing in again.

## Check the new React Native screens

Use **More → Collection tools** in the shared workspace. The existing iOS screens remain under **iOS tools** for comparison. The demo uses a temporary store for the new tools. Native previews and connected accounts store workspace preferences, folders, pack history, pending receipts, recordings and trays on this device. A portable collection backup does not include all of this workspace data. Disconnecting ends the session and keeps its local data for the next sign-in to the same account.

| Entry | Check |
| --- | --- |
| Pokédex and Smart folders | Compare National and Kanto progress. Search by number, expand a species, then save a condition or tag filter and check it after editing a copy. |
| Pack studio | Choose a set, look up a possible pull and inspect the odds. Tear a pack and flip a card. Quick-open five packs and reopen the result in history. Verify inventory is unchanged. Download artwork, launch the local library offline and repeat. Browser and connected startup may still require a connection. |
| Pack studio → Record physical opening | Select actual cards from the pool and confirm the binder. On a test server, link one unit of sealed inventory. Verify one opening receipt and a single stock decrement. |
| Scan cards → On device (browser) | Open the connected `/workspace` scanner online, choose a game, then download and verify. Disconnect after “Available offline”. Import a photo or scan with the camera, check the set and collector number, and add a printing to the tray. Reconnect to sync. Starting a new authenticated session still needs a connection. See the [model review](scanner-system/workspace-model-review.md). |
| Scan cards → On device (mobile) | Use a native iOS or Android 8+ build. Download and verify a model, then open the local library in airplane mode. Test a known printing and a card with multiple printings. Check that ambiguity requires a choice. Expo Go lacks the native models. |
| Scan cards → On device → Read collector number | Use two printings of one card. Enable airplane mode. Check that a readable collector number can highlight one candidate. Obscure the number, then try a conflicting set. Confirm the printing manually. A suggestion alone must leave the tray untouched. |
| Scan cards → Rotate 90° and retry | Import sideways and upside-down shots. Check that an automatic correction asks for review. Retry a binder slot manually. Rotate four times to restore the original orientation. Try black, white, glare and empty-pocket images with and without a set hint. Record any incorrect tray entry. |
| Scan cards → Server hash | Each frame or selected image goes to your server. Check Pokémon, Magic and Yu-Gi-Oh! Try a set code that excludes the card. Import 25 photos. If throttled, check that the current image resumes after the indicated wait and that Cancel scan stops further requests. |
| Scan cards → Server embedding | Choose Pokémon on a server advertising `features.scanEmbedding`. Configure the model, index and metadata paths before starting Express. Older servers that omit this flag offer hash scanning in the workspace. |
| Scan cards → Camera | Check camera denial, torch and manual capture. In automatic mode, hold one card still for three matches. Briefly obscure it and verify the tray still contains one copy. Remove it for two clear frames, then re-present it for three matches. The tray should now contain two copies. Test the browser camera on localhost or HTTPS. |
| Scan cards → Binder page | Choose a grid or request server outlines. Use a skewed photo, adjust all four corners, retry and check the straightened crop. Select a printing for each matched slot and save the page. Reopen, retake and test a stale revision from a second client. Sending placements to the tray and committing them to a binder are separate actions. |
| Scan cards → Session tray | Reopen the workspace and check selections. Compare per-currency quotes, then send to a shared code or save the selected physical cards. After a dropped response, add another scan to the tray and retry the pending receipt. Reopen the tray and verify that the new scan remains and the original batch was saved just once. |
| More → Workspace v1 | Tap seven times and open Scanner diagnostics. Enable Scanner testing. Recording is opt-in for each visit. Use only test photos. Pause, save and export. Reopen diagnostics, import workspace JSON, enter a verified printing ID or mark a negative, then choose Replay locally. Check first position and first five choices, wrong picks, review count, misses, rejected negatives and timing. An unlabeled frame stays unscored even when it contains a prior prediction. The iOS DINOv2 option uses the bundled test index. Server replay and retained debug uploads expose photos to the configured server. |
| Add physical cards, Costs and sales, Storage audit | Use a test server to stage collector numbers, verify a PSA match, split costs, review a sale, then save a read-only compartment audit. Check the original copy IDs and exact totals. Inventory removal requires the sale switch. |
| Game downloads | In the native iOS preview, install a trusted publisher manifest, verify its update and install a supported capability. Search the catalog with networking disabled. |

The shared demo supports simulated packs, Pokédex, saved filters and scanner practice. Practice uses predefined results. It cannot establish camera or model accuracy. For trusted device acceptance, run the original checks below as well as the shared paths.

## iOS acceptance checks

Use test data and compare each result after **Return to workspace**. React Native reloads the library on dismissal. A native sign-out or account change ends the old workspace session.

| Entry | What to check |
| --- | --- |
| Search → Open iOS scanner | Allow or deny the camera. Check manual and automatic capture, OCR, game filters, model selection and candidate review. Verify the exact selected printing after adding it. Repeat in airplane mode with a supported scanner package installed. |
| More → Binder pages | Select a binder page, scan a grid, adjust corners, retake the image and review selected cards. Verify saved photos, copy counts and recovery after a failed save. Some server workflows require revision guards. |
| More → Download games and offline catalogs | In local mode, download a small compatible catalog. Check package updates, interrupted downloads, offline search and available scanner, pricing and pack assets. Remove only test downloads. |
| More → Open packs | Check set, variant, odds, normal and quick open, animations, voice and movement accessibility settings, results and favorites. Save a simulation and check **Simulation history**. Verify saving owned pulls is distinct from simulation and test sealed ledger changes only on a test server. |
| More → Grading calculator, Grading workspace, Prices and sales | Compare matching inputs, verify missing prices, costs, population, price history and currency separation. Review a disposable transaction with known fees and cost basis. |
| More → Decks, Inventory and reconciliation | With a test server, check out a deck, verify a conflicting checkout fails, check in, then follow the return list. Test a misplaced copy and an audit using the inventory tools. |
| More → Settings | Enable authentication and try cancelling. Background the app while editing and while in a native sheet. Test a cold start, successful unlock, failure and passcode fallback. Inspect widget snapshots before and after lock, disconnect and account switch. |
| Links | Run `xcrun simctl openurl booted 'tcger-preview://search?q=Pikachu'` and try `tcger-preview://binder/ID`, `tcger-preview://wishlists`, `tcger-preview://scan?game=pokemon` and `tcger-preview://packs`. Cold starts wait for the user to choose a library and unlock. |

## Shared acceptance checks

| Scenario | Expected outcome |
| --- | --- |
| Demo on phone and desktop | Create a binder. Search for Pikachu, filter by printing and add two copies. Edit one copy and remove the other after confirmation. The edited one remains. In the web demo, undo the removal from **More → Collection history** and verify both copies. |
| Wishlist | Create and rename a list. Add a printing, then change the card number and pricing switches. Reopen the list and verify the name, counts and settings. |
| Device storage | Add a manual printing, relaunch and check that it is still there. Export and merge the same file twice. Verify the copy count and unrelated records. Try a malformed JSON file and verify the original library remains intact. |
| Connected clients | Create a binder on one device. Refresh the other client with the same test account. Move a copy between binders. Verify IDs and notes after refresh. Disconnect, change account and verify no private content remains. |
| Physical storage | Create a box and compartment, place a specific copy in an empty slot, then remove the placement. Verify the copy remains owned. Check that locked compartments stay read-only. |
| Photo review | On a server with recognition enabled, choose a game and a test photo or take a photo. The image goes to that server. Review the printing and destination before saving. Test denial of camera access, cancellation and a second photo with the same filename. |
| Failure recovery | Stop the test server during a read. Check for an error and retry after restarting. After an ambiguous write failure, refresh and inspect the account before submitting again. |

For the browser and API suites, run `pnpm --filter @tcg/web exec playwright install chromium`, `pnpm --filter @tcg/server exec prisma generate`, `pnpm run parity:check`, `pnpm run parity:web` and `pnpm run api-contracts:test`. The preview flow is separate from the existing [release checks](../mobile-parity/README.md). Run `pnpm run verify:ios:local` on macOS and the existing Android suites on a configured Android host. Keep the source and run identity unchanged when merging evidence.

## Architecture and remaining work

[Workspace panels](../packages/client-ui/src/panels.tsx) route to shared screens. The [media adapters](../apps/mobile/src/media.tsx) and [browser adapter](../apps/web/src/components/workspace-media.tsx) own camera, image, file and sharing APIs. The [inventory runtime](../packages/client-runtime/src/inventory.ts) saves a pending command before submission and keeps the last receipt. Native iOS commits use LocalStore and connected commands use the server. A changed request cannot replace an unresolved receipt. Only forget a pending request after reconciling the inventory.

### What TCGer shares across clients

[T3 Code](https://github.com/pingdotgg/t3code) has separate [React web](https://github.com/pingdotgg/t3code/blob/main/apps/web/package.json) and [Expo mobile](https://github.com/pingdotgg/t3code/blob/main/apps/mobile/package.json) entry points. Its [connection runtime](https://github.com/pingdotgg/t3code/blob/main/docs/internals/09_connection-runtime.md) owns state, subscriptions and recovery per environment. The platform supplies lifecycle events and credentials. TCGer follows that ownership model and also shares React Native components between Expo and React Native Web at `/workspace`. Classic web routes and the standalone SwiftUI and Compose apps keep their existing views.

The [library supervisor](../packages/client-runtime/src/library-state.ts) runs one Effect read loop per open account. It subscribes when a workspace is visible, interrupts work when hidden or locked, and reads again on resume. React reads the latest complete snapshot through `useSyncExternalStore`. Failed reads keep the last successful data visible with a warning. Authentication failure clears the workspace snapshot. Closing the account cancels the loop and discards the in-memory cache. The loop never retries writes.

T3 Code uses authenticated WebSocket RPC. TCGer uses an [authenticated HTTP long poll](../apps/server/src/api/routes/library-changes.ts) to fit the existing Express API. A client obtains a version before reading binders, wishlists and display preferences, then waits up to 20 seconds per request for a change. A successful write for the same account wakes pending readers. The response contains only an opaque cursor. The runtime publishes a cursor together with the complete read. The three existing REST responses are separate reads and do not form a database transaction.

Signals are local to an Express process. Active clients reconcile about every two minutes for writes through other replicas, background jobs or direct provider operations. Servers without the endpoint use a 30-second refresh. There is no persistent event log or offline edit queue. Tool-specific results such as price charts and scan sessions retain their own loading behavior.

### Existing services and adapters

The [T3 Code architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md) informed the split between platform entry points, contracts and shared client services. TCGer follows its workspace layout (`apps/*`, `packages/*`, pnpm with a version catalog, the Vite+ task runner) and builds its web app with Vite. It keeps its own route files, Better Auth integration, Express and Convex providers, and `@tcg/api-types` contracts. Its wire protocol remains REST. The [backend runtime](../apps/server/src/utils/service-runtime.ts) now runs Express request handlers, upstream HTTP, provider timeouts and parallel reads through Effect. Prisma transactions, Convex functions, existing service interfaces and platform SDKs retain their native interfaces. Ordinary Promise handlers can continue underlying work if an SDK ignores cancellation. Writes are never automatically replayed by the request runtime.

- [Client runtime](../packages/client-runtime/src/library.ts) owns an Effect service, layer and managed runtime per open library. Loading, changes and search share one interface. The [server adapter](../packages/client-runtime/src/remote.ts) loads independent resources concurrently. [Effect Schema checks](../packages/client-runtime/src/contracts.ts) validate key fields at the workspace boundary. Closing a library interrupts in-flight fibers. Commands have no automatic retry.
- [API factory](../packages/client-runtime/src/api.ts) groups 25 modules around an injected transport. Web compatibility exports retain existing imports and browser session checks. The native transport binds requests to its API base and credential. Browser-specific auth, demo interception, installed game packages and cache invalidation stay in the web app.
- [Apple adapter](../packages/client-runtime/src/device.ts) opens one [Swift owner](../apps/mobile/apple/LibraryBridge.swift) per local or connected session. The owner uses the existing iOS repositories. The bridge sends commands by session ID and rejects replies from a previous owner. Local writes go directly to the native store. Connected changes use the same configured API and bearer credential. Advanced Swift screens retain their own transient navigation, scanner and animation state until dismissal.
- [Local library](../packages/client-runtime/src/local.ts) serializes validated writes through an injected document store. [Expo adapters](../apps/mobile/src/device.ts) provide SQLite, UUIDs, file selection and sharing, and camera or gallery input.
- [Shared screens](../packages/client-ui/src/index.tsx) use native primitives, platform-specific icon entry points, generated accessibility selectors, and responsive navigation. [The web app](../apps/web/src/components/collection-workspace.tsx) mounts the client after auth hydration. [Expo](../apps/mobile/src/App.tsx) owns the native session and safe area.

See the [121-feature migration inventory](react-native-inventory.md) for coverage and gaps. The preview is suitable for development testing. The native iOS preview includes the existing Swift implementations for these workflows. They still need a signed build and device tests. The inventory identifies remaining workflow differences and hardware or service dependencies. Before replacing either native app, test upgrade and recovery on real data copies, verify platform accessibility, security and performance, and obtain fresh native execution evidence. A preview install cannot test an in-place upgrade of a release app.
