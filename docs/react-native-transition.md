# Testing the shared TCGer clients

The Expo preview installs as **TCGer Preview** (`com.ahmadjalil.tcger.preview`). It has separate storage and leaves the current iOS and Android apps in place. The same collection screens run at `/workspace` in Next.js and `/demo/workspace` in the browser demo. The existing dashboard also uses the shared distribution bar.

**Start with the demo.** Connected changes affect the signed-in account, including card removals, undo and physical storage changes. Use a disposable test account for those checks. Local preview storage is independent of the server. There is no automatic import from SwiftData, native files, Room or a browser profile.

## Laptop setup

Use Node 24 LTS and npm 11.19.0. Run commands from the repository root. A fresh clone needs the pack submodule even for the browser demo. If you received a patch, apply it to a clean checkout of `7c79cfc423d1255744699f7b91a757c9c3d26c05` first.

```sh
git submodule update --init --recursive
npm ci
npm run clients:check
```

The client check builds the shared API types, checks TypeScript for the runtime, screens, Expo and Next.js, then exercises the shared client and its recorded HTTP interactions. On a client-only machine, `ONNXRUNTIME_NODE_INSTALL=skip npm ci` skips the optional ONNX Runtime download. Server recognition tests need their own model and backend setup.

### Browser

1. Run `npm run dev:frontend` and visit [the local demo](http://localhost:3003/demo).
2. Choose **Enter Demo** and then **Collection workspace** on the dashboard. The demo uses the browser's existing sample data and persists changes locally.
3. Use **Return to dashboard** for the original web routes. Sign in to a test server through the usual web login to test [the connected workspace](http://localhost:3003/workspace).

### iOS and Android

For the full iOS preview, use a Mac with Xcode and an iOS 26 or newer simulator, CocoaPods and the local TCGer sources. Run these commands from the repository root.

```sh
npm run mobile:ios:prepare
npm run mobile:ios
```

The first command regenerates the ignored Expo iOS project and checks its sources, widget dependency, app group, privacy files and resources. Keep custom changes in [the Expo plugin](../mobile-apps/react-native/apple/withTCGer.js) and Swift sources. Re-run preparation after changes to those sources or the plugin. The project check runs without Xcode. The second command installs native dependencies and compiles the app on the Mac.

For a physical device, configure signing for both `com.ahmadjalil.tcger.preview` and `com.ahmadjalil.tcger.preview.widgets`. Both need the app group `group.com.ahmadjalil.tcger.preview`. The preview uses its own URL scheme and storage. Its test links do not require modifying the release domain association.

Open **On this device → Open local library** and choose **More**. Seeing **iOS tools** confirms that the app loaded the native module. If the connection screen reports that iOS tools are unavailable, verify that the native preview is installed and rebuild it after preparation. A JavaScript update alone cannot install the bridge.

### Other development commands

| Command | Use |
| --- | --- |
| `npm run dev:mobile` | Start Metro for a compatible SDK 58 Expo Go client. Expo Go uses SQLite and has no custom Swift screens, widgets or native Face ID configuration. |
| `npm run mobile:ios` | Build and launch on macOS with Xcode, CocoaPods and a simulator. |
| `npm run mobile:android` | Build and launch with Android Studio, the Android SDK, JDK and a running emulator or USB device. |
| `npm run mobile:bundle` | Export the iOS and Android JavaScript bundles without installing apps. |
| `npm run mobile:ios:smoke` | On a fresh preview simulator with the device lock disabled, run the Maestro test that creates one binder per renderer and checks both, then opens a wishlist link. The test adds local data. |
| `npm run mobile:smoke` | Run the preview demo on one connected device using the Maestro CLI. Install the preview build first and keep Metro running for debug builds. Expo Go has a different application ID. |

The preview opens with three choices.

- **Try demo** uses temporary sample data. Closing the library discards it.
- **Open local library** uses the preview’s Swift `LocalStore` on native iOS. React Native and SwiftUI use the same copy IDs, wishlists, preferences and offline catalogs. Android and Expo Go store a portable v2 document in SQLite and search saved records. The iOS **Merge earlier preview data** action imports the earlier SQLite document when present in the same app sandbox. For data in the installed release app or Expo Go, export a portable backup there and merge a copy in the preview. To add an unseen card, choose **Search → Enter manually** and supply a stable provider printing ID. Under **More → Settings**, export a copy before choosing **Merge backup**. Matching IDs receive incoming metadata. Unknown sections survive re-export. Imported legacy quantity rows without individual copy identities cannot be edited as single physical copies.
- **Connect to a server** uses the API base including any proxy prefix. Enter it on the device or set `EXPO_PUBLIC_API_BASE_URL` before starting Metro. Keep passwords and tokens out of public environment variables. Use HTTPS. Development builds accept HTTP addresses subject to platform network policy. The direct Express host can be `http://127.0.0.1:3004` on the iOS simulator or `http://10.0.2.2:3004` on the Android emulator. A physical phone needs a reachable host. Check the [server setup](../README.md#quick-start-recommended-frontend-on-host-services-in-docker) and trusted origins. The preview keeps the bearer token in memory. Registration works when the server accepts sign-ups. **More → Settings → Account** provides profile, password and deletion controls. Deletion requires a current password and typed confirmation and affects the real server account. **Disconnect** closes the local session. It does not revoke the server session.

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

For the browser and API suites, run `npx playwright install chromium`, `npx prisma generate --schema backend/prisma/schema.prisma`, `npm run parity:check`, `npm run parity:web` and `npm run api-contracts:test`. The preview flow is separate from the existing [release checks](../mobile-parity/README.md). Run `npm run verify:ios:local` on macOS and the existing Android suites on a configured Android host. Keep the source and run identity unchanged when merging evidence.

## Architecture and remaining work

The [T3 Code architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md) informed the split between platform entry points, contracts and shared client services. TCGer keeps its npm workspaces, Next.js routes, Better Auth integration, Express and Convex providers, and `@tcg/api-types` contracts. Its wire protocol remains REST. The [backend runtime](../backend/src/utils/service-runtime.ts) now runs Express request handlers, upstream HTTP, provider timeouts and parallel reads through Effect. Prisma transactions, Convex functions, existing service interfaces and platform SDKs retain their native interfaces. Ordinary Promise handlers can continue underlying work if an SDK ignores cancellation. Writes are never automatically replayed by the request runtime.

- [Client runtime](../packages/client-runtime/src/library.ts) owns an Effect service, layer and managed runtime per open library. Loading, changes and search share one interface. The [server adapter](../packages/client-runtime/src/remote.ts) loads independent resources concurrently. [Effect Schema checks](../packages/client-runtime/src/contracts.ts) validate key fields at the workspace boundary. Closing a library interrupts in-flight fibers. Commands have no automatic retry.
- [API factory](../packages/client-runtime/src/api.ts) groups 24 modules around an injected transport. Web compatibility exports retain existing imports and browser session checks. The native transport binds requests to its API base and credential. Browser-specific auth, demo interception, installed game packages and cache invalidation stay in the web app.
- [Apple adapter](../packages/client-runtime/src/device.ts) opens one [Swift owner](../mobile-apps/react-native/apple/LibraryBridge.swift) per local or connected session. The owner uses the existing iOS repositories. The bridge sends commands by session ID and rejects replies from a previous owner. Local writes go directly to the native store. Connected changes use the same configured API and bearer credential. Advanced Swift screens retain their own transient navigation, scanner and animation state until dismissal.
- [Local library](../packages/client-runtime/src/local.ts) serializes validated writes through an injected document store. [Expo adapters](../mobile-apps/react-native/src/device.ts) provide SQLite, UUIDs, file selection and sharing, and camera or gallery input.
- [Shared screens](../packages/client-ui/src/index.tsx) use native primitives, platform-specific icon entry points, generated accessibility selectors, and responsive navigation. [Next.js](../frontend/src/components/collection-workspace.tsx) mounts the client after auth hydration. [Expo](../mobile-apps/react-native/src/App.tsx) owns the native session and safe area.

See the [120-feature migration inventory](react-native-inventory.md) for coverage and gaps. The preview is suitable for development testing. The native iOS preview includes the existing Swift implementations for these workflows. They still need a signed build and device tests. The inventory distinguishes the remaining Swift workflows from the controls shared with Android and the web. Before replacing either native app, test upgrade and recovery on real data copies, verify platform accessibility, security and performance, and obtain fresh native execution evidence. A preview install cannot test an in-place upgrade of a release app.
