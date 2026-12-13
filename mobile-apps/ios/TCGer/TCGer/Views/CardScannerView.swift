// @tcger-feature {"id":"scanner.identify","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.capture.manual","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.capture.photo","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.capture.bulkPhoto","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.results.addToBinder","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.debug.serverCapture","platform":"ios","status":"implemented","modes":["server"],"requires":["authenticated-server"]}
// @tcger-feature {"id":"scanner.debug.testingInputs","platform":"ios","status":"implemented"}

import PhotosUI
import SwiftUI
import UIKit

private struct ScannerGuideFramePreferenceKey: PreferenceKey {
    static var defaultValue: CGRect = .zero

    static func reduce(value: inout CGRect, nextValue: () -> CGRect) {
        let next = nextValue()
        if next.width > 0, next.height > 0 {
            value = next
        }
    }
}

private enum ScannerGuideLayout {
    static let cornerRadius: CGFloat = 18
}

private enum ScannerPhotoPickerMode {
    case single
    case bulk
}

enum CardScannerInput: String, Identifiable {
    case camera
    case photoLibrary

    var id: String { rawValue }
}

private struct ScannerPhotoImportProgress {
    let captureMode: ScannerCaptureMode
    let current: Int
    let total: Int
}

private enum ScannerPriceModeAvailability: Equatable {
    case checking
    case available
    case unavailable(String)

    var isAvailable: Bool {
        self == .available
    }

    var message: String? {
        switch self {
        case .checking:
            return "Checking pricing availability…"
        case .available:
            return nil
        case .unavailable(let message):
            return message
        }
    }
}

private struct ScannerPriceAvailabilityRequestID: Hashable {
    let serverURL: String
    let authToken: String?
    let game: String
    let globalSource: String
    let gameSource: String?
}

private struct ScannerPriceLookupRequestID: Hashable {
    let enabled: Bool
    let available: Bool
    let resultSignature: String
    let assumedLanguage: String
}

@MainActor
private enum ScannerDemoFixture {
    private static let binderCardNames = [
        "BossOrders",
        "Peonia",
        "PokeStop",
        "ProfessorsResearch",
        "Rayquaza",
        "PokemonCardBack",
        "PokeStop",
        "BossOrders",
        "Peonia"
    ]

    static func image(for captureMode: ScannerCaptureMode) -> CGImage? {
        switch captureMode {
        case .card:
            return UIImage(named: "BossOrders")?.cgImage
        case .binder:
            return binderPageImage()
        }
    }

    private static func binderPageImage() -> CGImage? {
        let cards = binderCardNames.compactMap(UIImage.init(named:))
        guard cards.count == binderCardNames.count else { return nil }

        let pageSize = CGSize(width: 1_400, height: 1_980)
        let pageInset: CGFloat = 48
        let gutter: CGFloat = 20
        let cardWidth = (pageSize.width - pageInset * 2 - gutter * 2) / 3
        let cardHeight = cardWidth * 1.395
        let rendererFormat = UIGraphicsImageRendererFormat()
        rendererFormat.scale = 1
        rendererFormat.opaque = true

        return UIGraphicsImageRenderer(size: pageSize, format: rendererFormat).image { context in
            let bounds = CGRect(origin: .zero, size: pageSize)
            UIColor(red: 0.035, green: 0.055, blue: 0.08, alpha: 1).setFill()
            context.fill(bounds)

            for (index, card) in cards.enumerated() {
                let column = index % 3
                let row = index / 3
                let cardRect = CGRect(
                    x: pageInset + CGFloat(column) * (cardWidth + gutter),
                    y: pageInset + CGFloat(row) * (cardHeight + gutter),
                    width: cardWidth,
                    height: cardHeight
                )
                let pocketRect = cardRect.insetBy(dx: -6, dy: -6)

                UIColor.white.withAlphaComponent(0.16).setFill()
                UIBezierPath(roundedRect: pocketRect, cornerRadius: 14).fill()
                card.draw(in: cardRect)

                UIColor.white.withAlphaComponent(0.32).setStroke()
                let pocketOutline = UIBezierPath(roundedRect: pocketRect, cornerRadius: 14)
                pocketOutline.lineWidth = 3
                pocketOutline.stroke()
            }
        }.cgImage
    }
}

struct CardScannerView: View {
    @EnvironmentObject private var environmentStore: EnvironmentStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.isPresented) private var isPresented
    @AppStorage("cardScannerShowTestingTools") private var showTestingTools = false
    @AppStorage(ScannerDevModeStore.enabledDefaultsKey) private var devModeRecordingEnabled = false
    @AppStorage("cardScannerAutomaticallyShowResults") private var automaticallyShowResults = false
    @AppStorage("binderScanner.savePageImages") private var savesBinderPageImages = true
    @AppStorage("binderScanner.replacePageImages") private var replacesBinderPageImages = true
    @AppStorage("scanner.sharedSessionCode") private var sharedSessionCode = ""
    @AppStorage("scanner.defaultLanguage") private var assumedScanLanguage = "English"
    @AppStorage("scanner.lastSelectedMode") private var lastSelectedScannerModeRaw = ""
    @StateObject private var viewModel = CardScannerViewModel()
    @StateObject private var scannerAssets = ScannerAssetStore.shared
    @State private var scannerGameChoicePrompt: ScannerGameChoiceRequest?
    @State private var pendingScannerGameChoice: ScanMode?
    @State private var photoRecovery: (ScannerMissedPhoto, ScannerPhotoRecoveryAction)?
    @State private var shouldDismissAfterScannerChoice = false
    @State private var shouldChooseAnotherScannerAfterPrompt = false
    @State private var scannerGameSelectionResolved = false
    @State private var scannerAssetPrompt: ScannerAssetPromptRequest?
    @State private var photoPickerMode: ScannerPhotoPickerMode?
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var photoImportProgress: ScannerPhotoImportProgress?
    @State private var bottomControlsHeight: CGFloat = 120
    @State private var didApplyBinderStart = false
    @State private var cameraEnabled: Bool
    @State private var pendingInitialPhotoPicker: Bool
    @State private var automaticallyShowBinderResults = true
    @State private var pendingCaptureMode: ScannerCaptureMode?
    @State private var sharedSessionSyncedIDs: Set<CardScanResult.ID> = []
    @State private var priceModeEnabled = false
    @State private var priceModeAvailability: ScannerPriceModeAvailability = .checking
    @State private var priceQuotesByLookupKey: [String: ScannerPriceQuote] = [:]
    @State private var attemptedPriceLookupKeys: Set<String> = []
    @State private var isLoadingSessionPrices = false
    @State private var activePriceLookupID: ScannerPriceLookupRequestID?
    @State private var yugiohDecks: [Deck] = []
    @State private var isLoadingYugiohDecks = false
    @State private var yugiohDeckLoadError: String?
    let scope: CardScanScope?
    let startingBinderID: String?
    let startingBinderPageNumber: Int?
    let startingGame: TCGGame?
    let onCardAdded: (String) async -> Void

    init(
        scope: CardScanScope? = nil,
        startingBinderID: String? = nil,
        startingBinderPageNumber: Int? = nil,
        startingGame: TCGGame? = nil,
        initialInput: CardScannerInput = .camera,
        onCardAdded: @escaping (String) async -> Void = { _ in }
    ) {
        self.scope = scope
        self.startingBinderID = startingBinderID
        self.startingBinderPageNumber = startingBinderPageNumber
        self.startingGame = startingGame
        self.onCardAdded = onCardAdded
        _cameraEnabled = State(initialValue: initialInput == .camera)
        _pendingInitialPhotoPicker = State(initialValue: initialInput == .photoLibrary)
    }

    var body: some View {
        ZStack {
            if cameraEnabled {
                CardScannerCameraPreview(controller: viewModel.cameraController)
                    .ignoresSafeArea()
            } else {
                Color.black.ignoresSafeArea()
            }

            if cameraEnabled {
                framingOverlay
            } else {
                ContentUnavailableView(
                    "Add from Photo",
                    systemImage: "photo",
                    description: Text("Choose a clear photo of one card, then review the match before adding it.")
                )
                .foregroundStyle(.white)
            }
        }
        .overlay(alignment: .top) {
            topStatusOverlay
                .padding(.horizontal, 16)
                .padding(.top, 8)
        }
        .overlay(alignment: .bottom) {
            bottomControls
                .padding(.horizontal, 16)
                .padding(.bottom, 8)
                .onGeometryChange(for: CGFloat.self) { proxy in
                    proxy.size.height
                } action: { height in
                    bottomControlsHeight = height
                }
        }
        .toolbar(.hidden, for: .navigationBar)
        .onChange(of: scenePhase, initial: true) { _, phase in
            viewModel.setApplicationActive(phase == .active)
        }
        .onDisappear { viewModel.cancelFinalCapture() }
        .onAppear {
            viewModel.setAutomaticallyPresentsResults(shouldPresentResults)
            viewModel.updateEnvironment(environmentStore, prepareCamera: cameraEnabled)
            viewModel.updateScope(scope)
            if let scopedMode = scope?.scanMode {
                selectScannerMode(scopedMode)
            } else {
                resolveInitialScannerGame(requestedMode: startingGame.map(ScanMode.game) ?? consumePendingScanMode())
            }
            applyBinderStartIfNeeded()
            Task { await loadYugiohDecks() }
        }
        .onReceive(environmentStore.$pendingDeepLinkTab) { tab in
            guard tab == .scan, scope == nil else { return }
            guard let requestedMode = consumePendingScanMode() else { return }
            selectScannerMode(requestedMode)
        }
        .onChange(of: showTestingTools) { _, enabled in
            if !enabled {
                viewModel.saveDebugCapture = false
                viewModel.captureNotes = ""
            }
        }
        .onChange(of: environmentStore.authToken, initial: false) { _, _ in
            viewModel.saveDebugCapture = false
            viewModel.captureNotes = ""
            viewModel.updateEnvironment(environmentStore, prepareCamera: cameraEnabled)
            Task { await loadYugiohDecks() }
        }
        .onChange(of: shouldPresentResults, initial: false) { _, _ in
            viewModel.setAutomaticallyPresentsResults(shouldPresentResults)
        }
        .onChange(of: environmentStore.enabledYugioh, initial: false) { _, _ in
            reconcileScannerGameSelection()
        }
        .onChange(of: environmentStore.enabledMagic, initial: false) { _, _ in
            reconcileScannerGameSelection()
        }
        .onChange(of: environmentStore.enabledPokemon, initial: false) { _, _ in
            reconcileScannerGameSelection()
        }
        .onChange(of: scannerAssets.installedVersions, initial: false) { _, _ in
            viewModel.reloadScannerAssets()
            scannerAssetPrompt = nil
        }
        .onChange(of: selectedPhotoItems, initial: false) { _, items in
            guard !items.isEmpty else { return }
            Task { await scanSelectedPhotos(items) }
        }
        .onChange(of: viewModel.sessionResults.map(\.id), initial: false) { _, _ in
            Task { await syncNewResultsToSharedSession() }
        }
        .onChange(of: sharedSessionCode, initial: false) { oldCode, newCode in
            guard oldCode != newCode else { return }
            sharedSessionSyncedIDs.removeAll()
            Task { await syncNewResultsToSharedSession() }
        }
        .task(id: priceAvailabilityRequestID) {
            await refreshPriceModeAvailability()
        }
        .task(id: priceLookupRequestID) {
            await refreshSessionPrices()
        }
        .task(id: viewModel.selectedMode) {
            guard scannerGameSelectionResolved else { return }
            await refreshScannerAssetPrompt()
        }
        .photosPicker(
            isPresented: photoPickerIsPresented,
            selection: $selectedPhotoItems,
            maxSelectionCount: photoPickerSelectionLimit,
            matching: .images
        )
        .sheet(item: $scannerAssetPrompt, onDismiss: completeScannerAssetPrompt) { request in
            ScannerAssetInstallPrompt(
                store: scannerAssets,
                request: request,
                onChooseAnotherScanner: request.kind == .install
                    ? { shouldChooseAnotherScannerAfterPrompt = true }
                    : nil
            )
        }
        .sheet(item: $scannerGameChoicePrompt, onDismiss: completePendingScannerGameChoice) { request in
            ScannerGameChoicePrompt(
                store: scannerAssets,
                request: request,
                onSelect: { pendingScannerGameChoice = $0 },
                onCancel: (scope != nil || isPresented)
                    ? { shouldDismissAfterScannerChoice = true }
                    : nil
            )
        }
        .onPreferenceChange(ScannerGuideFramePreferenceKey.self) { frame in
            viewModel.updateGuideFrame(frame)
        }
        .sheet(item: $viewModel.latestResult, onDismiss: {
            viewModel.clearResult()
        }) { result in
            ScanResultSheet(
                result: result,
                color: .blue,
                requiresConfirmation: !viewModel.sessionResults.contains(where: { $0.id == result.id }),
                alreadyAdded: viewModel.addedSessionResultIDs.contains(result.id),
                onKeep: { viewModel.keepReviewedResult(id: result.id, choosing: $0) },
                onSelectCandidate: { candidate in
                    viewModel.selectCandidate(candidate, for: result.id)
                },
                canAdjustCrop: viewModel.canRescueCrop(for: result.id),
                onAdjustCrop: {
                    viewModel.prepareCropRescue(for: result.id)
                },
                onDiscard: {
                    viewModel.removeSessionResult(id: result.id)
                },
                initialBinderID: startingBinderID,
                onAddCard: { card, binderId, details in
                    try await saveReviewedScan(resultID: result.id, card: card, binderID: binderId, details: details)
                }
            )
        }
        .fullScreenCover(isPresented: $viewModel.showingSessionReview) {
            ScannerSessionReviewView(
                viewModel: viewModel,
                color: .blue,
                showsPrices: priceModeEnabled,
                priceQuotes: sessionPriceQuotes,
                totalPriceText: sessionPriceTotalText,
                initialBinderID: startingBinderID,
                onCardAdded: onCardAdded
            )
            .environmentObject(environmentStore)
        }
        .fullScreenCover(item: $viewModel.binderReviewPresentation, onDismiss: {
            viewModel.finishBinderPageReview()
        }) { presentation in
            BinderPageReviewView(
                viewModel: viewModel,
                initialPageIndex: presentation.initialPageIndex
            )
            .environmentObject(environmentStore)
        }
        .sheet(item: $viewModel.missedPhoto, onDismiss: finishPhotoRecovery) { photo in
            ScannerPhotoRecoveryView(photo: photo, retryModes: retryModes) { action in
                photoRecovery = (photo, action)
            }
        }
        .sheet(item: $viewModel.cropRescueRequest, onDismiss: {
            viewModel.cancelCropRescue()
        }) { request in
            ScannerCropAdjustView(
                request: request,
                color: accentColor(for: viewModel.selectedMode),
                onRetry: { quad in
                    await viewModel.retryCropRescue(request, quad: quad)
                }
            )
        }
        .sheet(item: $viewModel.manualMatchRequest, onDismiss: {
            viewModel.cancelManualMatchSearch()
        }) { request in
            ScannerCardMatchSearchView(
                mode: request.mode,
                capturedCard: request.image
            ) { card in
                viewModel.applyManualMatch(card, request: request)
            }
            .environmentObject(environmentStore)
        }
        .alert("Scan Failed", isPresented: Binding(
            get: { viewModel.errorMessage != nil },
            set: { if !$0 { viewModel.errorMessage = nil } }
        )) {
            if viewModel.canSearchForManualMatch {
                Button("Find Match") {
                    viewModel.presentManualMatchSearch()
                }
            }
            Button("Scan Again", role: .cancel) {
                viewModel.clearResult()
            }
        } message: {
            Text(viewModel.errorMessage ?? "An unknown error occurred.")
        }
    }

    private var retryModes: [ScanMode] {
        guard scope == nil else { return [] }
        return availableGameScanModes.filter { mode in
            guard case .installed = scannerAssets.installState(for: mode.tcgGame) else { return false }
            return viewModel.supportsLocalRetry(mode)
        }
    }

    private func finishPhotoRecovery() {
        guard let (photo, action) = photoRecovery else { return }
        photoRecovery = nil
        Task {
            if case .retry(let mode) = action, !retryModes.contains(mode) { return }
            await viewModel.recoverPhoto(photo, action: action)
            if case .retry(let mode) = action, viewModel.selectedMode == mode {
                lastSelectedScannerModeRaw = mode.rawValue
            }
        }
    }

    private func applyBinderStartIfNeeded() {
        guard !didApplyBinderStart,
              let startingBinderID else { return }
        didApplyBinderStart = true
        viewModel.selectedBinderID = startingBinderID
        if let startingBinderPageNumber {
            viewModel.captureMode = .binder
            viewModel.setNextBinderPageNumber(startingBinderPageNumber)
        } else {
            viewModel.captureMode = .card
        }
    }

    private var shouldPresentResults: Bool {
        startingBinderID != nil ? automaticallyShowBinderResults : automaticallyShowResults
    }

    private var automaticResultsSelection: Binding<Bool> {
        Binding(
            get: { shouldPresentResults },
            set: { enabled in
                if startingBinderID != nil {
                    automaticallyShowBinderResults = enabled
                } else {
                    automaticallyShowResults = enabled
                }
            }
        )
    }

    @MainActor
    private func syncNewResultsToSharedSession() async {
        let code = sharedSessionCode.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.isEmpty,
              !environmentStore.serverConfiguration.isOnDevice,
              environmentStore.authToken != nil else { return }
        for result in viewModel.sessionResults where !sharedSessionSyncedIDs.contains(result.id) {
            do {
                try await APIService().sendToSharedScanSession(
                    config: environmentStore.serverConfiguration,
                    token: environmentStore.authToken,
                    code: code,
                    result: result,
                    language: assumedScanLanguage
                )
                sharedSessionSyncedIDs.insert(result.id)
            } catch {
                // Keep the item unsynced so the next scan or manual review can retry it.
                return
            }
        }
    }

    @ViewBuilder
    private var topStatusOverlay: some View {
        VStack(spacing: 10) {
            ScannerCameraToolbar(
                cameraController: viewModel.cameraController,
                scopeTitle: scope.map { "Scanning \($0.setName)" },
                onDismiss: (scope != nil || isPresented) ? { dismiss() } : nil,
                dismissIcon: scope == nil ? "chevron.left" : "xmark",
                scanner: viewModel,
                automaticallyShowResults: automaticResultsSelection,
                priceModeEnabled: $priceModeEnabled,
                savesBinderPageImages: $savesBinderPageImages,
                replacesBinderPageImages: $replacesBinderPageImages,
                assumedLanguage: $assumedScanLanguage,
                printingMode: $viewModel.printingMode,
                sharedSessionCode: $sharedSessionCode,
                availableScanEngines: availableScanEngines,
                sharedSessionUnavailableMessage: sharedSessionUnavailableMessage,
                priceModeAvailable: priceModeAvailability.isAvailable,
                priceModeAvailabilityMessage: priceModeAvailability.message,
                showsBinderOptions: viewModel.captureMode == .binder,
                showsTestInputs: showTestingTools || isSimulator,
                isProcessing: isProcessingPhoto,
                onLoadPhoto: { presentPhotoPicker(.single) },
                onLoadPhotos: { presentPhotoPicker(.bulk) },
                demoTitle: viewModel.captureMode == .binder ? "Demo Binder Page" : "Demo Card",
                onRunDemo: scanDemoImage
            ) {
                gameControl
            }

            if showsServerNotice {
                Label(viewModel.saveDebugCapture ? "Saving debug captures to server" : "Server outlines on capture",
                      systemImage: "icloud.and.arrow.up")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(.black.opacity(0.6), in: Capsule())
            }

            if devModeRecordingEnabled {
                devModeRecordingBadge
            }

            if let photoImportProgress {
                photoImportStatus(photoImportProgress)
            } else {
                statusContent
            }
        }
    }

    private var showsServerNotice: Bool {
        viewModel.saveDebugCapture || (viewModel.serverOutlinesAvailableForSession && viewModel.outlineMode == .serverPrecision)
    }

    private var sharedSessionUnavailableMessage: String? {
        if environmentStore.serverConfiguration.isOnDevice {
            return "Connect the app to your TCGer server before using a shared web session."
        }
        if environmentStore.authToken == nil {
            return "Sign in before connecting to a shared web session."
        }
        return nil
    }

    /// Always visible while dev-mode recording is on: every scan on this
    /// screen is being persisted, and that should never be a surprise.
    private var devModeRecordingBadge: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(Color.red)
                .frame(width: 8, height: 8)
            Text("Recording scans for model testing")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.white)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Color.black.opacity(0.6), in: Capsule())
        .accessibilityLabel("Dev mode is recording every scan")
    }

    private func photoImportStatus(_ progress: ScannerPhotoImportProgress) -> some View {
        HStack(spacing: 8) {
            ProgressView()
                .progressViewStyle(CircularProgressViewStyle(tint: .white))
            Text("Scanning \(progress.captureMode.displayName.lowercased()) photo \(progress.current) of \(progress.total)…")
                .font(.callout)
                .foregroundStyle(.white)
        }
        .padding(12)
        .background(Color.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var statusContent: some View {
        switch viewModel.state {
        case .unauthorized:
            VStack(spacing: 12) {
                Text("Camera access is required to scan cards.")
                    .font(.subheadline)
                    .foregroundColor(.white)
                    .multilineTextAlignment(.center)
                HStack(spacing: 10) {
                    Button {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    } label: {
                        Text("Open Settings")
                            .font(.callout.weight(.semibold))
                            .padding(.horizontal, 16)
                            .padding(.vertical, 8)
                            .background(Color.white)
                            .foregroundColor(.black)
                            .cornerRadius(10)
                    }
                    Button {
                        viewModel.prepareCameraIfPossible()
                    } label: {
                        Text("Try Again")
                            .font(.callout.weight(.semibold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 8)
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(Color.white.opacity(0.6), lineWidth: 1)
                            )
                    }
                }
            }
            .padding(16)
            .background(Color.black.opacity(0.6))
            .cornerRadius(12)
        case .processing:
            HStack(spacing: 8) {
                ProgressView()
                    .progressViewStyle(CircularProgressViewStyle(tint: .white))
                Text(
                    viewModel.isWaitingForRecognition
                        ? "Photo captured · Preparing scanner..."
                        : (viewModel.captureMode == .binder
                            ? "Scanning binder page..."
                            : "Identifying card...")
                )
                    .font(.callout)
                    .foregroundColor(.white)
            }
            .padding(12)
            .background(Color.black.opacity(0.6))
            .cornerRadius(12)
        case .error(let message):
            Text(message)
                .font(.subheadline)
                .foregroundColor(.white)
                .padding(12)
                .background(Color.red.opacity(0.7))
                .cornerRadius(12)
        default:
            if !hasEnabledScanModes {
                Text("Enable at least one scanner-supported game in Settings to scan cards.")
                    .font(.subheadline)
                    .foregroundColor(.white)
                    .padding(12)
                    .background(Color.black.opacity(0.6))
                    .cornerRadius(12)
            } else if scannerGameChoiceRequired {
                VStack(spacing: 8) {
                    Text("Choose which enabled game you want to scan.")
                        .font(.subheadline)
                        .multilineTextAlignment(.center)
                    Button("Choose game") {
                        presentScannerGameChoice()
                    }
                    .buttonStyle(.borderedProminent)
                }
                .foregroundColor(.white)
                .padding(12)
                .background(Color.black.opacity(0.68))
                .cornerRadius(12)
            } else if scannerPackageRequired {
                VStack(spacing: 8) {
                    Text("Install the \(viewModel.selectedMode.displayName) scanner package to continue.")
                        .font(.subheadline)
                        .multilineTextAlignment(.center)
                    Button("Install scanner") {
                        presentScannerAssetPrompt(force: true)
                    }
                    .buttonStyle(.borderedProminent)
                }
                .foregroundColor(.white)
                .padding(12)
                .background(Color.black.opacity(0.68))
                .cornerRadius(12)
            } else if !isModeSupported {
                Text("\(viewModel.selectedMode.displayName) scanning is coming soon.")
                    .font(.subheadline)
                    .foregroundColor(.white)
                    .padding(12)
                    .background(Color.black.opacity(0.6))
                    .cornerRadius(12)
            } else {
                EmptyView()
            }
        }
    }

    private var framingOverlay: some View {
        GeometryReader { geometry in
            // The game selector shares the camera toolbar row, so one row of
            // clearance keeps the guide large without putting controls over it.
            let topClearance: CGFloat = 72
                + (devModeRecordingEnabled ? 32 : 0)
                + (showsServerNotice ? 32 : 0)
            // The guide shrinks as the bottom controls grow (session tray,
            // testing tools) so they never cover it.
            let bottomClearance: CGFloat = bottomControlsHeight + 20
            let availableHeight = max(0, geometry.size.height - topClearance - bottomClearance)
            let width = min(geometry.size.width - 48, availableHeight / 1.4)
            let height = width * 1.4

            ZStack {
                RoundedRectangle(cornerRadius: ScannerGuideLayout.cornerRadius)
                    .strokeBorder(Color.white.opacity(0.42), lineWidth: 1)

                ScannerCornerGuide(cornerRadius: ScannerGuideLayout.cornerRadius)
                    .stroke(
                        accentColor(for: viewModel.selectedMode),
                        style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)
                    )

                if !isContinuous && (!viewModel.hasCompletedScanInCurrentSession || showsCorrectionHint) {
                    framingInstructionLabel
                        .padding(.horizontal, 12)
                        .padding(.bottom, 12)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .transition(.opacity.combined(with: .scale(scale: 0.96)))
                }
            }
                .frame(width: width, height: height)
                .background {
                    GeometryReader { guideGeometry in
                        Color.clear.preference(
                            key: ScannerGuideFramePreferenceKey.self,
                            value: guideGeometry.frame(in: .global)
                        )
                    }
                }
                .position(
                    x: geometry.size.width / 2,
                    y: topClearance + availableHeight / 2
                )
                .animation(.snappy, value: bottomControlsHeight)
                .animation(.snappy, value: viewModel.hasCompletedScanInCurrentSession)
        }
        .allowsHitTesting(false)
    }

    @ViewBuilder
    private var framingInstructionLabel: some View {
        if #available(iOS 26.0, *) {
            framingInstructionContent
                .foregroundStyle(.primary)
                .glassEffect(.regular, in: .capsule)
        } else {
            framingInstructionContent
                .foregroundStyle(.white)
                .background(.ultraThinMaterial, in: Capsule())
        }
    }

    private var showsCorrectionHint: Bool {
        guard viewModel.captureMode == .card, let issue = viewModel.liveGuidance.issue else { return false }
        return issue != .noCard
    }

    private var framingInstructionContent: some View {
        Label(
            viewModel.captureMode == .card
                ? (viewModel.liveGuidance.issue?.hint ?? framingInstruction)
                : framingInstruction,
            systemImage: qualityInstructionIcon
        )
            .font(.caption.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
    }

    private var qualityInstructionIcon: String {
        guard viewModel.captureMode == .card,
              let quality = viewModel.latestCaptureQuality
        else { return "viewfinder" }
        if quality.allPass { return "checkmark.circle.fill" }
        return showsCorrectionHint ? "exclamationmark.triangle.fill" : "viewfinder"
    }

    private var isContinuous: Bool {
        cameraEnabled && viewModel.captureMode == .card && viewModel.triggerMode == .automatic
    }

    private var continuousGuidance: String? {
        guard isContinuous else { return nil }
        if viewModel.isSessionFull { return "Session full · Review scans" }
        if !viewModel.supportsLivePreview(viewModel.selectedMode) { return "Use Tap Shutter for this scanner" }
        if showsCorrectionHint, let issue = viewModel.liveGuidance.issue { return issue.hint }
        if viewModel.automaticCaptureNeedsRearm { return "Swap cards · Tap Next for a copy" }
        return "Center one card and hold steady"
    }

    private var bottomControls: some View {
        VStack(spacing: 10) {
            if viewModel.selectedMode == .yugioh {
                deckScopeControl
            }

            if viewModel.captureMode == .binder, viewModel.binderPagesScanned > 0 {
                binderSessionSummary
            } else if !viewModel.sessionResults.isEmpty || isContinuous {
                ScannerSessionTray(
                    results: viewModel.sessionResults,
                    pendingCardName: viewModel.liveCandidateName,
                    pendingCount: viewModel.liveConfirmationCount,
                    pendingRequired: viewModel.liveConfirmationRequired,
                    color: accentColor(for: viewModel.selectedMode),
                    showsPrices: priceModeEnabled,
                    priceQuotes: sessionPriceQuotes,
                    totalPriceText: sessionPriceTotalText,
                    isLoadingPrices: isLoadingSessionPrices,
                    guidance: continuousGuidance,
                    onReview: { viewModel.showingSessionReview = true },
                    onSelect: viewModel.presentSessionResult,
                    onRemove: viewModel.removeSessionResult
                )
                .disabled(isProcessingPhoto)
            }

            adaptiveCaptureControls
        }
        .animation(.snappy, value: viewModel.sessionResults.count)
    }

    @ViewBuilder
    private var adaptiveCaptureControls: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 12) {
                captureControlsLayout
            }
        } else {
            captureControlsLayout
        }
    }

    @ViewBuilder
    private var captureControlsLayout: some View {
        if cameraEnabled {
            HStack(spacing: 8) {
                captureModeControl.frame(maxWidth: .infinity, alignment: .leading)
                captureActionControl
                Group {
                    if viewModel.captureMode == .card {
                        triggerModeControl
                    } else {
                        Color.clear.frame(height: 1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .trailing)
            }
        } else {
            VStack(spacing: 12) {
                captureActionControl
                captureModeControl
            }
        }
    }

    /// Selector for the capture trigger (shutter vs automatic live
    /// scanning), mirroring the capture-mode selector on the leading side.
    /// The same choice lives in the scanner-options menu, but changing how
    /// you capture is a mid-session decision — it deserves a visible control
    /// beside the shutter.
    private var triggerModeControl: some View {
        Menu {
            ForEach(ScannerTriggerMode.allCases) { mode in
                Button {
                    viewModel.triggerMode = mode
                } label: {
                    if viewModel.triggerMode == mode {
                        Label(mode.displayName, systemImage: "checkmark")
                    } else {
                        Label(mode.displayName, systemImage: mode.systemImage)
                    }
                }
                .accessibilityIdentifier(mode == .automatic
                    ? ParityControlID.optionScannerTriggerAutomatic : ParityControlID.optionScannerTriggerManual)
            }
        } label: {
            ScannerOptionLabel(
                title: viewModel.triggerMode.displayName,
                systemImage: viewModel.triggerMode.systemImage
            )
        }
        .disabled(isProcessingPhoto)
        .animation(.snappy, value: viewModel.triggerMode)
        .accessibilityLabel("Scan trigger")
        .accessibilityValue(viewModel.triggerMode.displayName)
    }

    @ViewBuilder
    private var captureActionControl: some View {
        if !cameraEnabled {
            VStack(spacing: 12) {
                Button {
                    presentPhotoPicker(.single)
                } label: {
                    Label("Choose photo", systemImage: "photo")
                }
                .buttonStyle(.borderedProminent)
                Button {
                    cameraEnabled = true
                    viewModel.prepareCameraIfPossible()
                } label: {
                    Label("Use camera", systemImage: "camera")
                }
                .buttonStyle(.bordered)
            }
            .disabled(isProcessingPhoto)
        } else if viewModel.captureMode == .binder || viewModel.triggerMode == .manual {
            Button {
                guard ensureScannerPackageIsReady() else { return }
                viewModel.capturePhoto()
            } label: {
                ZStack {
                    Circle()
                        .fill(Color.white.opacity(0.16))
                        .frame(width: 76, height: 76)
                    Circle()
                        .fill(accentColor(for: viewModel.selectedMode))
                        .frame(width: 62, height: 62)
                    if isProcessingPhoto {
                        ProgressView()
                            .progressViewStyle(CircularProgressViewStyle(tint: .white))
                    } else {
                        Image(systemName: "camera.aperture")
                            .font(.title2)
                            .foregroundColor(.white)
                    }
                }
            }
            .disabled(
                isProcessingPhoto ||
                isUnauthorized ||
                viewModel.latestResult != nil ||
                scannerGameChoiceRequired ||
                scannerPackageRequired ||
                !isModeSupported ||
                !hasEnabledScanModes
            )
            .buttonStyle(.plain)
            .accessibilityLabel(viewModel.captureMode == .binder ? "Scan binder page" : "Scan card")
            .accessibilityHint(viewModel.captureMode == .binder
                ? "Captures and identifies every card on the page"
                : "Captures the card inside the guide")
        } else {
            Button {
                if viewModel.automaticCaptureNeedsRearm {
                    viewModel.rearmAutomaticCapture()
                }
            } label: {
              ZStack {
                Circle()
                    .fill(Color.white.opacity(0.16))
                    .frame(width: 76, height: 76)
                Circle()
                    .fill(accentColor(for: viewModel.selectedMode).opacity(0.88))
                    .frame(width: 62, height: 62)
                if viewModel.automaticCaptureNeedsRearm {
                    Text("Next")
                        .font(.subheadline.bold())
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                        .frame(width: 54)
                        .foregroundStyle(.white)
                } else if viewModel.isAnalyzingFrame {
                    ProgressView()
                        .progressViewStyle(CircularProgressViewStyle(tint: .white))
                } else {
                    Image(systemName: "viewfinder")
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(.white)
                }
              }
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .disabled(!viewModel.automaticCaptureNeedsRearm || isProcessingPhoto || viewModel.isSessionFull)
            .accessibilityLabel(viewModel.automaticCaptureNeedsRearm ? "Next card" : "Continuous scanning active")
            .accessibilityHint(viewModel.automaticCaptureNeedsRearm
                ? "Swap in a different card or activate to scan another copy of the same card"
                : "Center one card and hold it steady")
        }
    }

    private var captureModeControl: some View {
        Menu {
            ForEach(ScannerCaptureMode.allCases) { mode in
                Button {
                    requestCaptureMode(mode)
                } label: {
                    if viewModel.captureMode == mode {
                        Label(mode.displayName, systemImage: "checkmark")
                    } else {
                        Label(mode.displayName, systemImage: mode.systemImage)
                    }
                }
            }
        } label: {
            ScannerOptionLabel(
                title: viewModel.captureMode.displayName,
                systemImage: viewModel.captureMode.systemImage
            )
        }
        .confirmationDialog(
            "Discard scanned cards?",
            isPresented: Binding(
                get: { pendingCaptureMode != nil },
                set: { if !$0 { pendingCaptureMode = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Switch & Discard", role: .destructive) {
                if let mode = pendingCaptureMode {
                    viewModel.switchCaptureMode(to: mode)
                }
                pendingCaptureMode = nil
            }
            Button("Cancel", role: .cancel) {
                pendingCaptureMode = nil
            }
        } message: {
            Text(modeSwitchWarningMessage)
        }
        .disabled(isProcessingPhoto)
        .animation(.snappy, value: viewModel.captureMode)
        .accessibilityLabel("Scanner capture mode")
        .accessibilityValue(viewModel.captureMode.displayName)
    }

    private var deckScopeControl: some View {
        Menu {
            Button {
                viewModel.selectDeckScope(nil)
            } label: {
                Label(
                    "Full Yu-Gi-Oh! catalog",
                    systemImage: viewModel.selectedDeckScope == nil ? "checkmark" : "square.stack.3d.up"
                )
            }
            if !yugiohDecks.isEmpty {
                Divider()
                ForEach(yugiohDecks) { deck in
                    Button {
                        viewModel.selectDeckScope(deck)
                    } label: {
                        Label(
                            "\(deck.name) (\(Set(deck.cards.map(\.externalId)).count))",
                            systemImage: viewModel.selectedDeckScope?.deckID == deck.id
                                ? "checkmark"
                                : "rectangle.stack"
                        )
                    }
                }
            }
            if environmentStore.authToken != nil {
                Divider()
                Button {
                    Task { await loadYugiohDecks() }
                } label: {
                    Label("Refresh decks", systemImage: "arrow.clockwise")
                }
            }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "rectangle.stack")
                VStack(alignment: .leading, spacing: 1) {
                    Text(viewModel.selectedDeckScope?.deckName ?? "Full Yu-Gi-Oh! catalog")
                        .font(.caption.weight(.semibold))
                    Text(deckScopeStatusText)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                if isLoadingYugiohDecks {
                    ProgressView().controlSize(.small)
                } else {
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.caption2.weight(.semibold))
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 12))
        }
        .disabled(isProcessingPhoto)
        .accessibilityLabel("Yu-Gi-Oh scan scope")
        .accessibilityValue(viewModel.selectedDeckScope?.deckName ?? "Full catalog")
    }

    private var deckScopeStatusText: String {
        if let scope = viewModel.selectedDeckScope {
            return "Deck Scan · \(scope.externalCardIDs.count) identities · may abstain · not catalog accuracy"
        }
        if let yugiohDeckLoadError { return yugiohDeckLoadError }
        if environmentStore.authToken == nil { return "Full-catalog scan · sign in to select a deck" }
        return "Full-catalog scan · deck restriction optional"
    }

    @MainActor
    private func loadYugiohDecks() async {
        guard !environmentStore.serverConfiguration.isOnDevice,
              let token = environmentStore.authToken else {
            yugiohDecks = []
            yugiohDeckLoadError = nil
            return
        }
        isLoadingYugiohDecks = true
        defer { isLoadingYugiohDecks = false }
        do {
            yugiohDecks = try await APIService().getDecks(
                config: environmentStore.serverConfiguration,
                token: token
            ).filter { CardScanDeckScope(deck: $0) != nil }
            yugiohDeckLoadError = nil
            if let selected = viewModel.selectedDeckScope,
               !yugiohDecks.contains(where: { $0.id == selected.deckID }) {
                viewModel.selectDeckScope(nil)
            }
        } catch {
            yugiohDecks = []
            yugiohDeckLoadError = "Decks unavailable"
        }
    }

    private var binderSessionSummary: some View {
        HStack(spacing: 10) {
            Button {
                viewModel.reopenBinderReview()
            } label: {
                HStack(spacing: 8) {
                    Text(
                        "\(viewModel.binderPagesScanned) pages · " +
                            "\(viewModel.binderCardsScanned) cards" +
                            (viewModel.binderCardsAdded > 0
                                ? " · \(viewModel.binderCardsAdded) added"
                                : "")
                    )
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .allowsTightening(true)
                    .layoutPriority(1)

                    Spacer(minLength: 0)

                    HStack(spacing: 4) {
                        Text("Review")
                        Image(systemName: "chevron.right")
                    }
                    .fontWeight(.semibold)
                    .fixedSize()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(Color.black.opacity(0.48), in: Capsule())
            }
            .buttonStyle(.plain)
            .foregroundStyle(.white)
            .accessibilityLabel(
                "Review \(viewModel.binderPagesScanned) binder pages, " +
                    "\(viewModel.binderCardsScanned) detected cards, " +
                    "\(viewModel.binderCardsAdded) added"
            )

            Button(role: .destructive) {
                viewModel.clearBinderSession()
            } label: {
                Text("Clear")
                    .fontWeight(.semibold)
                    .foregroundStyle(.red)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .background(Color.black.opacity(0.48), in: Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Clears all scanned binder pages and their review changes")
        }
        .font(.caption)
    }

    @ViewBuilder
    private var gameControl: some View {
        if scope == nil, availableScanModes.count > 1 {
            Menu {
                ForEach(availableScanModes) { mode in
                    Button {
                        selectScannerMode(mode)
                    } label: {
                        if mode == viewModel.selectedMode {
                            Label(mode.displayName, systemImage: "checkmark")
                        } else {
                            Text(mode.displayName)
                        }
                    }
                }
            } label: {
                ScannerOptionLabel(
                    title: viewModel.selectedMode.displayName,
                    systemImage: "rectangle.stack"
                )
            }
            .accessibilityLabel("Card game")
            .accessibilityValue(viewModel.selectedMode.displayName)
        } else if !hasEnabledScanModes {
            ScannerOptionLabel(
                title: "No games",
                systemImage: "rectangle.stack",
                isInteractive: false
            )
            .accessibilityLabel("Card game")
            .accessibilityValue("No enabled games")
        }
    }

    private func scanDemoImage() {
        guard !isProcessingPhoto else { return }
        guard ensureScannerPackageIsReady() else { return }
        guard let image = ScannerDemoFixture.image(for: viewModel.captureMode) else {
            viewModel.errorMessage = "The bundled scanner demo fixtures are unavailable."
            return
        }
        Task { await viewModel.scanCurrentCaptureMode(image: image, isDemo: true) }
    }

    private func presentPhotoPicker(_ mode: ScannerPhotoPickerMode) {
        guard ensureScannerPackageIsReady() else { return }
        pendingInitialPhotoPicker = false
        selectedPhotoItems = []
        photoPickerMode = mode
    }

    private func scanSelectedPhotos(_ items: [PhotosPickerItem]) async {
        let captureMode = viewModel.captureMode
        let isBulkImport = items.count > 1
        let shouldDeferBinderReview = isBulkImport && captureMode == .binder
        let shouldSuppressCardSheets = isBulkImport && captureMode == .card && shouldPresentResults
        let binderPageCountBeforeImport = viewModel.binderPagesScanned
        var loadFailureCount = 0

        viewModel.setPhotoImportActive(true)
        if shouldSuppressCardSheets {
            viewModel.setAutomaticallyPresentsResults(false)
        }

        for (index, item) in items.enumerated() {
            photoImportProgress = ScannerPhotoImportProgress(
                captureMode: captureMode,
                current: index + 1,
                total: items.count
            )

            do {
                guard let data = try await item.loadTransferable(type: Data.self) else {
                    loadFailureCount += 1
                    continue
                }
                await viewModel.scan(
                    imageData: data,
                    presentsBinderReview: !shouldDeferBinderReview
                )
            } catch is CancellationError {
                break
            } catch {
                loadFailureCount += 1
            }
        }

        if shouldDeferBinderReview, viewModel.binderPagesScanned > binderPageCountBeforeImport {
            viewModel.reopenBinderReview()
        }
        if shouldSuppressCardSheets {
            viewModel.setAutomaticallyPresentsResults(true)
        }
        viewModel.setPhotoImportActive(false)

        selectedPhotoItems = []
        photoImportProgress = nil

        if loadFailureCount > 0 {
            viewModel.errorMessage = "Unable to load \(loadFailureCount) of \(items.count) selected photos."
        }
    }

    private func accentColor(for mode: ScanMode) -> Color {
        switch mode {
        case .automatic: return Color.blue
        case .pokemon: return Color.red
        case .yugioh: return Color.purple
        case .mtg: return Color.green
            default: return Color.accentColor
        }
    }

}

private extension CardScannerView {
    var priceAvailabilityRequestID: ScannerPriceAvailabilityRequestID {
        let game = viewModel.selectedMode.tcgGame
        return ScannerPriceAvailabilityRequestID(
            serverURL: environmentStore.serverConfiguration.baseURL,
            authToken: environmentStore.authToken,
            game: game.rawValue,
            globalSource: environmentStore.pricingSource.rawValue,
            gameSource: environmentStore.preferredPricingSource(for: game)?.rawValue
        )
    }

    var priceLookupRequestID: ScannerPriceLookupRequestID {
        let signature = viewModel.sessionResults.map { result in
            let identity = result.primary.details.identity
            return "\(result.id.uuidString):\(identity.game.rawValue):\(identity.id)"
        }.joined(separator: "|")
        return ScannerPriceLookupRequestID(
            enabled: priceModeEnabled,
            available: priceModeAvailability.isAvailable,
            resultSignature: signature,
            assumedLanguage: assumedScanLanguage
        )
    }

    var sessionPriceQuotes: [CardScanResult.ID: ScannerPriceQuote] {
        viewModel.sessionResults.reduce(into: [:]) { quotes, result in
            if let quote = priceQuote(for: result) {
                quotes[result.id] = quote
            }
        }
    }

    var sessionPriceTotalText: String? {
        let totals = ScannerPriceModeSupport.totals(for: Array(sessionPriceQuotes.values))
        guard !totals.isEmpty else { return nil }
        return totals.map { total in
            total.amount.priceText(currency: total.currency)
        }.joined(separator: " · ")
    }

    @MainActor
    func refreshPriceModeAvailability() async {
        priceModeAvailability = .checking
        priceQuotesByLookupKey.removeAll()
        attemptedPriceLookupKeys.removeAll()

        let game = viewModel.selectedMode.tcgGame
        let selectedSource = ScannerPriceModeSupport.selectedSource(
            for: game,
            globalSource: environmentStore.pricingSource,
            gameSources: environmentStore.gamePricingSources
        )

        if environmentStore.serverConfiguration.isOnDevice {
            let hasJustTCGKey = (try? JustTCGCredentialStore.loadAPIKey()) != nil
            let hasCollectrConfiguration = (try? CollectrPrivateCredentialStore.load()) != nil
            let collectrGames = Set(
                CollectrProductMappingStore().mappings.map { $0.tcg.lowercased() }
            )
            let isAvailable = ScannerPriceModeSupport.hasOnDeviceProvider(
                for: game,
                selectedSource: selectedSource,
                hasJustTCGKey: hasJustTCGKey,
                hasCollectrConfiguration: hasCollectrConfiguration,
                collectrGames: collectrGames
            )
            priceModeAvailability = isAvailable
                ? .available
                : .unavailable("No on-device pricing API is available for \(game.shortName).")
            if !isAvailable { priceModeEnabled = false }
            return
        }

        guard let token = environmentStore.authToken else {
            priceModeAvailability = .unavailable("Sign in to check pricing for \(game.shortName).")
            priceModeEnabled = false
            return
        }

        do {
            let catalog = try await APIService().getAvailablePriceSources(
                config: environmentStore.serverConfiguration,
                token: token
            )
            guard !Task.isCancelled else { return }
            let isAvailable = ScannerPriceModeSupport.hasRemoteProvider(
                for: game,
                selectedSource: selectedSource,
                sources: catalog.sources
            )
            priceModeAvailability = isAvailable
                ? .available
                : .unavailable("No pricing API is available for \(game.shortName) on this server.")
            if !isAvailable { priceModeEnabled = false }
        } catch is CancellationError {
            return
        } catch {
            guard !Task.isCancelled else { return }
            priceModeAvailability = .unavailable("Pricing availability could not be confirmed.")
            priceModeEnabled = false
        }
    }

    @MainActor
    func refreshSessionPrices() async {
        guard priceModeEnabled,
              priceModeAvailability.isAvailable,
              !viewModel.sessionResults.isEmpty else { return }

        let items = viewModel.sessionResults.map(pricingLookupItem)
        let pendingItems = Array(Dictionary(
            items.filter { !attemptedPriceLookupKeys.contains($0.lookupKey) }
                .map { ($0.lookupKey, $0) },
            uniquingKeysWith: { _, latest in latest }
        ).values)
        guard !pendingItems.isEmpty else { return }

        let requestID = priceLookupRequestID
        activePriceLookupID = requestID
        isLoadingSessionPrices = true
        defer {
            if activePriceLookupID == requestID {
                activePriceLookupID = nil
                isLoadingSessionPrices = false
            }
        }

        let config = environmentStore.serverConfiguration
        guard config.isOnDevice || environmentStore.authToken != nil else { return }
        do {
            if config.isOnDevice {
                for result in await APIService().getCachedPokemonPrices(items: pendingItems) {
                    if let price = result.price, let currency = result.currency {
                        priceQuotesByLookupKey[result.lookupKey] = ScannerPriceQuote(price: price, currency: currency, source: result.source)
                    }
                }
            }
            let response = try await APIService().getTrackedPrices(
                config: config,
                token: environmentStore.authToken ?? "",
                items: pendingItems
            )
            guard !Task.isCancelled else { return }
            for result in response.prices {
                guard let price = result.price,
                      price > 0,
                      price.isFinite else { continue }
                priceQuotesByLookupKey[result.lookupKey] = ScannerPriceQuote(
                    price: price,
                    currency: result.currency ?? "USD",
                    source: result.source
                )
            }
            attemptedPriceLookupKeys.formUnion(pendingItems.map(\.lookupKey))
        } catch is CancellationError {
            return
        } catch {
            // Keep catalog prices visible and allow a later toggle or new scan
            // to retry the live lookup.
            return
        }
    }

    func pricingLookupItem(for result: CardScanResult) -> APIService.TrackedPriceItem {
        let details = result.primary.details
        let identity = details.identity
        let sourceCard = details.sourceCard
        return APIService.TrackedPriceItem(
            tcg: identity.game.rawValue,
            externalId: identity.id,
            condition: JustTCGPricingPreferences.resolvedCondition(
                preference: environmentStore.justTCGConditionPreference,
                cardValue: nil
            ),
            language: JustTCGPricingPreferences.resolvedLanguage(
                preference: environmentStore.justTCGLanguagePreference,
                cardValue: assumedScanLanguage
            ),
            identifiers: JustTCGIdentifiers.inferred(
                tcg: identity.game.rawValue,
                externalId: identity.id
            ),
            lookupHint: APIService.JustTCGCardLookupHint(
                name: identity.name,
                setCode: identity.setCode,
                setName: identity.setName,
                collectorNumber: sourceCard?.collectorNumber
            )
        )
    }

    func priceQuote(for result: CardScanResult) -> ScannerPriceQuote? {
        let item = pricingLookupItem(for: result)
        if let quote = priceQuotesByLookupKey[item.lookupKey] {
            return quote
        }
        guard let price = result.primary.details.price,
              price > 0,
              price.isFinite else { return nil }
        return ScannerPriceQuote(price: price, currency: "USD")
    }

    var isSimulator: Bool {
        #if targetEnvironment(simulator)
        true
        #else
        false
        #endif
    }

    var availableGameScanModes: [ScanMode] {
        ScannerAssetStore.downloadableGames.compactMap { game in
            guard environmentStore.isGameEnabled(game) else { return nil }
            return ScanMode.game(game)
        }
    }

    var availableScanModes: [ScanMode] {
        let specificModes = availableGameScanModes
        let supportsAutomatic = viewModel.isModeSupported(.automatic)
        return specificModes.count > 1 && supportsAutomatic
            ? [.automatic] + specificModes
            : specificModes
    }

    /// Server-backed matchers are hidden in phone-only mode — there is no
    /// backend to send the capture to.
    var availableScanEngines: [ScanEnginePreference] {
        let isOnDevice = environmentStore.serverConfiguration.isOnDevice
        return ScanEnginePreference.allCases.filter { engine in
            guard engine.supports(viewModel.selectedMode) else { return false }
            return !isOnDevice || !engine.requiresServerOnlyFlow
        }
    }

    var hasEnabledScanModes: Bool {
        !availableScanModes.isEmpty
    }

    var scannerGameChoiceRequired: Bool {
        scope == nil && !scannerGameSelectionResolved && availableGameScanModes.count > 1
    }

    func resolveInitialScannerGame(requestedMode: ScanMode? = nil) {
        let savedMode = ScanMode(rawValue: lastSelectedScannerModeRaw)
        if let preferredMode = requestedMode ?? savedMode,
           availableScanModes.contains(preferredMode) {
            selectScannerMode(preferredMode)
            return
        }

        switch ScannerGameChoiceRequest.resolve(
            availableModes: availableGameScanModes,
            requestedMode: nil
        ) {
        case .select(let mode):
            selectScannerMode(mode)
        case .choose(let request):
            scannerGameSelectionResolved = false
            scannerAssetPrompt = nil
            scannerGameChoicePrompt = request
        case .unavailable:
            scannerGameSelectionResolved = false
            scannerAssetPrompt = nil
            scannerGameChoicePrompt = nil
        }
    }

    func reconcileScannerGameSelection() {
        guard scope == nil else { return }
        if scannerGameSelectionResolved, availableScanModes.contains(viewModel.selectedMode) {
            return
        }
        resolveInitialScannerGame()
    }

    func selectScannerMode(_ mode: ScanMode) {
        guard availableScanModes.contains(mode) || scope?.scanMode == mode else { return }
        let selectionChanged = viewModel.selectedMode != mode
        scannerGameSelectionResolved = true
        scannerGameChoicePrompt = nil
        scannerAssetPrompt = nil
        viewModel.selectedMode = mode
        lastSelectedScannerModeRaw = mode.rawValue
        if !selectionChanged {
            Task { await refreshScannerAssetPrompt() }
        }
    }

    func presentScannerGameChoice() {
        switch ScannerGameChoiceRequest.resolve(availableModes: availableGameScanModes) {
        case .select(let mode):
            selectScannerMode(mode)
        case .choose(let request):
            scannerGameChoicePrompt = request
        case .unavailable:
            break
        }
    }

    func completePendingScannerGameChoice() {
        if shouldDismissAfterScannerChoice {
            shouldDismissAfterScannerChoice = false
            dismiss()
            return
        }
        guard let mode = pendingScannerGameChoice else { return }
        pendingScannerGameChoice = nil
        selectScannerMode(mode)
    }

    func completeScannerAssetPrompt() {
        guard shouldChooseAnotherScannerAfterPrompt else {
            presentInitialPhotoPickerIfReady()
            return
        }
        shouldChooseAnotherScannerAfterPrompt = false
        presentScannerGameChoice()
    }

    /// Deep links (tcger://scan?game=…) stash the requested game under this key
    /// because the scanner may not be on screen when the URL arrives.
    func consumePendingScanMode() -> ScanMode? {
        let defaults = UserDefaults.standard
        guard let raw = defaults.string(forKey: "scanner.pendingMode") else { return nil }
        defaults.removeObject(forKey: "scanner.pendingMode")
        guard let mode = ScanMode(rawValue: raw), availableScanModes.contains(mode) else { return nil }
        return mode
    }

    var isModeSupported: Bool {
        viewModel.isModeSupported(viewModel.selectedMode)
    }

    var selectedScannerAssetGame: TCGGame? {
        let game = viewModel.selectedMode.tcgGame
        return ScannerAssetStore.downloadableGames.contains(game) ? game : nil
    }

    var scannerPackageRequired: Bool {
        guard let game = selectedScannerAssetGame else { return false }
        if case .installed = scannerAssets.installState(for: game) {
            return false
        }
        return true
    }

    func ensureScannerPackageIsReady() -> Bool {
        guard scannerGameSelectionResolved else {
            presentScannerGameChoice()
            return false
        }
        guard scannerPackageRequired else { return true }
        presentScannerAssetPrompt(force: true)
        return false
    }

    func refreshScannerAssetPrompt() async {
        guard scannerGameSelectionResolved else {
            scannerAssetPrompt = nil
            return
        }
        guard let game = selectedScannerAssetGame else {
            scannerAssetPrompt = nil
            presentInitialPhotoPickerIfReady()
            return
        }
        try? await scannerAssets.refreshManifest(for: game)
        guard !Task.isCancelled else { return }
        presentScannerAssetPrompt(force: false)
        presentInitialPhotoPickerIfReady()
    }

    private func presentInitialPhotoPickerIfReady() {
        guard pendingInitialPhotoPicker,
              scannerGameSelectionResolved,
              scannerGameChoicePrompt == nil,
              scannerAssetPrompt == nil,
              !scannerPackageRequired else { return }
        pendingInitialPhotoPicker = false
        presentPhotoPicker(.single)
    }

    func presentScannerAssetPrompt(force: Bool) {
        guard let game = selectedScannerAssetGame else { return }
        if let recommendation = ScannerAssetPromptRequest.recommended(
            for: game,
            installState: scannerAssets.installState(for: game),
            updateAvailable: scannerAssets.isUpdateAvailable(game)
        ) {
            scannerAssetPrompt = recommendation
        } else if force {
            scannerAssetPrompt = nil
        }
    }

    var isProcessingPhoto: Bool {
        if photoImportProgress != nil {
            return true
        }
        if viewModel.isProcessingPhoto {
            return true
        }
        if case .processing = viewModel.state {
            return true
        }
        return false
    }

    var photoPickerIsPresented: Binding<Bool> {
        Binding(
            get: { photoPickerMode != nil },
            set: { isPresented in
                if !isPresented {
                    photoPickerMode = nil
                }
            }
        )
    }

    var photoPickerSelectionLimit: Int? {
        switch photoPickerMode {
        case .single:
            return 1
        case .bulk:
            return viewModel.captureMode == .binder ? 30 : 100
        case nil:
            return 1
        }
    }

    var isUnauthorized: Bool {
        if case .unauthorized = viewModel.state {
            return true
        }
        return false
    }

    var isErrorState: Bool {
        if case .error = viewModel.state {
            return true
        }
        return false
    }

    private func requestCaptureMode(_ mode: ScannerCaptureMode) {
        guard mode != viewModel.captureMode else { return }
        if viewModel.hasPendingScanWork {
            pendingCaptureMode = mode
        } else {
            viewModel.switchCaptureMode(to: mode)
        }
    }

    private var modeSwitchWarningMessage: String {
        if viewModel.captureMode == .binder {
            let cards = viewModel.binderCardsScanned
            let pages = viewModel.binderPagesScanned
            return "Switching modes deletes the \(cards) card\(cards == 1 ? "" : "s") "
                + "scanned across \(pages) page\(pages == 1 ? "" : "s") in this session."
        }
        let cards = viewModel.sessionResults.count
        return "Switching modes deletes the \(cards) card\(cards == 1 ? "" : "s") scanned in this session."
    }

    var framingInstruction: String {
        if viewModel.captureMode == .binder {
            // Framing is forgiving now: the page image auto-fits to the
            // detected cards, so rough framing is enough.
            return "Roughly fit the page · Tap to scan"
        }
        return viewModel.triggerMode == .automatic && viewModel.supportsLivePreview(viewModel.selectedMode)
            ? "Center one card · Hold steady"
            : "Center one card · Tap shutter"
    }

}

private struct ScannerOptionLabel: View {
    let title: String
    let systemImage: String
    var isInteractive = true

    var body: some View {
        adaptiveLabel
    }

    @ViewBuilder
    private var adaptiveLabel: some View {
        if #available(iOS 26.0, *) {
            labelContent
                .glassEffect(.regular.interactive(isInteractive), in: .capsule)
        } else {
            labelContent
                .background(.ultraThinMaterial, in: Capsule())
        }
    }

    private var labelContent: some View {
        ViewThatFits(in: .horizontal) {
            Label(title, systemImage: systemImage)
                .labelStyle(.titleAndIcon)
                .fixedSize()
            Text(title)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(.primary)
        .padding(.horizontal, 10)
        .frame(minWidth: 44, maxWidth: 116, minHeight: 44)
        .contentShape(Capsule())
    }
}

private struct ScannerCornerGuide: Shape {
    let cornerRadius: CGFloat

    func path(in rect: CGRect) -> Path {
        let cornerLength = min(34, min(rect.width, rect.height) * 0.16)
        let radius = min(cornerRadius, cornerLength, rect.width / 2, rect.height / 2)
        var path = Path()

        path.move(to: CGPoint(x: rect.minX, y: rect.minY + cornerLength))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + radius))
        path.addQuadCurve(
            to: CGPoint(x: rect.minX + radius, y: rect.minY),
            control: CGPoint(x: rect.minX, y: rect.minY)
        )
        path.addLine(to: CGPoint(x: rect.minX + cornerLength, y: rect.minY))

        path.move(to: CGPoint(x: rect.maxX - cornerLength, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX - radius, y: rect.minY))
        path.addQuadCurve(
            to: CGPoint(x: rect.maxX, y: rect.minY + radius),
            control: CGPoint(x: rect.maxX, y: rect.minY)
        )
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + cornerLength))

        path.move(to: CGPoint(x: rect.maxX, y: rect.maxY - cornerLength))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - radius))
        path.addQuadCurve(
            to: CGPoint(x: rect.maxX - radius, y: rect.maxY),
            control: CGPoint(x: rect.maxX, y: rect.maxY)
        )
        path.addLine(to: CGPoint(x: rect.maxX - cornerLength, y: rect.maxY))

        path.move(to: CGPoint(x: rect.minX + cornerLength, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + radius, y: rect.maxY))
        path.addQuadCurve(
            to: CGPoint(x: rect.minX, y: rect.maxY - radius),
            control: CGPoint(x: rect.minX, y: rect.maxY)
        )
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - cornerLength))

        return path
    }
}

private struct ScanResultSheet: View {
    @EnvironmentObject private var environmentStore: EnvironmentStore
    @Environment(\.dismiss) private var dismiss
    @State private var selectedCandidate: CardScanCandidate
    @State private var cardToAdd: Card?
    @State private var debugCapture: APIService.ScanDebugCaptureResponse?
    @State private var debugCaptureError: String?
    @State private var isUpdatingDebugCapture = false
    @State private var showingMatchSearch = false
    @State private var confirmingDiscard = false
    private static let compactDetent = PresentationDetent.fraction(0.60)
    @State private var detent = ScanResultSheet.compactDetent
    @State private var chosePrinting = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @AppStorage("cardScannerShowTestingTools") private var showTestingTools = false

    let result: CardScanResult
    let color: Color
    let requiresConfirmation: Bool
    let alreadyAdded: Bool
    let onKeep: (CardScanCandidate) -> Void
    let onSelectCandidate: (CardScanCandidate) -> Void
    let canAdjustCrop: Bool
    let onAdjustCrop: () -> Void
    let onDiscard: () -> Void
    let initialBinderID: String?
    let onAddCard: (Card, String, BinderCardAddDetails) async throws -> Void

    init(
        result: CardScanResult,
        color: Color,
        requiresConfirmation: Bool,
        alreadyAdded: Bool,
        onKeep: @escaping (CardScanCandidate) -> Void,
        onSelectCandidate: @escaping (CardScanCandidate) -> Void,
        canAdjustCrop: Bool,
        onAdjustCrop: @escaping () -> Void,
        onDiscard: @escaping () -> Void,
        initialBinderID: String? = nil,
        onAddCard: @escaping (Card, String, BinderCardAddDetails) async throws -> Void
    ) {
        self.result = result
        self.color = color
        self.requiresConfirmation = requiresConfirmation
        self.alreadyAdded = alreadyAdded
        self.onKeep = onKeep
        self.onSelectCandidate = onSelectCandidate
        self.canAdjustCrop = canAdjustCrop
        self.onAdjustCrop = onAdjustCrop
        self.onDiscard = onDiscard
        self.initialBinderID = initialBinderID
        self.onAddCard = onAddCard
        _selectedCandidate = State(initialValue: result.primary)
        _debugCapture = State(initialValue: result.debugCapture)
        _debugCaptureError = State(initialValue: result.debugCaptureError)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    headerSection
                    if !alreadyAdded, result.matchChoices.count > 1 {
                        alternativesSection
                    }
                    if showTestingTools {
                        matcherSection
                        if debugCapture != nil || debugCaptureError != nil {
                            debugCaptureSection
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            }
            .navigationTitle("Scan Result")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button(role: .destructive) { confirmingDiscard = true } label: {
                        Label("Discard Scan", systemImage: "trash")
                    }
                    .tint(.red)
                    .confirmationDialog("Discard this scan?", isPresented: $confirmingDiscard, titleVisibility: .visible) {
                        Button("Discard Scan", role: .destructive) {
                            dismiss()
                            onDiscard()
                        }
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Change") { showingMatchSearch = true }
                        .disabled(alreadyAdded)
                        .accessibilityLabel("Change Match")
                }
            }
            .safeAreaBar(edge: .bottom) { resultActions }
            .scrollEdgeEffectStyle(.soft, for: .vertical)
        }
        .presentationDetents([Self.compactDetent, .large], selection: $detent)
        .presentationDragIndicator(.visible)
        .onChange(of: typeSize, initial: true) { _, size in
            if size >= .xxLarge { detent = .large }
        }
        .sheet(item: $cardToAdd) { card in
            AddCardToBinderSheet(card: card, initialBinderId: initialBinderID) { selectedCard, binderId, details in
                try await onAddCard(selectedCard, binderId, details)
            }
        }
        .sheet(isPresented: $showingMatchSearch) {
            ScannerCardMatchSearchView(
                mode: result.mode,
                capturedCard: result.capturedImage
            ) { card in
                let candidate = CardScanCandidate(
                    details: CardDetails(card: card),
                    confidence: CardScanConfidence(score: 1, reason: "Selected manually"),
                    originatingStrategy: .manual
                )
                chosePrinting = true
                selectedCandidate = candidate
                onSelectCandidate(candidate)
                showingMatchSearch = false
            }
        }
    }

    private var needsPrintingChoice: Bool {
        result.resolution == .nameOnly && !chosePrinting
    }

    private var resultActions: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(spacing: 10))
            : AnyLayout(HStackLayout(spacing: 10))
        return GlassEffectContainer(spacing: 10) {
            layout {
                if !needsPrintingChoice && !requiresConfirmation {
                    Button {
                        cardToAdd = candidateCard
                    } label: {
                        Text(alreadyAdded ? "Added to Binder" : "Add to Binder").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.glass)
                    .disabled(candidateCard == nil || alreadyAdded)
                }

                Button {
                    onKeep(selectedCandidate)
                    dismiss()
                } label: {
                    Text("Keep in Session").frame(maxWidth: .infinity)
                }
                .buttonStyle(.glassProminent)
                .tint(.blue)
                .accessibilityHint("Return to scanning without adding the card to a binder")
            }
            .font(.subheadline.weight(.semibold))
            .controlSize(.large)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    private var candidateCard: Card? {
        if let existing = selectedCandidate.details.sourceCard {
            return existing
        }
        let details = selectedCandidate.details
        guard details.identity.game != .all else { return nil }
        return Card(
            id: details.identity.id,
            name: details.identity.name,
            tcg: details.identity.game.rawValue,
            setCode: details.identity.setCode,
            setName: details.identity.setName,
            rarity: details.rarity,
            imageUrl: details.imageURL?.absoluteString,
            imageUrlSmall: details.imageURL?.absoluteString,
            price: details.price,
            collectorNumber: details.identity.collectorNumber,
            releasedAt: nil
        )
    }

    private var headerSection: some View {
        let details = selectedCandidate.details
        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(details.identity.name)
                    .font(.title2.bold())
                    .fixedSize(horizontal: false, vertical: true)
                Text("\(selectedCandidate.printingLabel) · \(selectedCandidate.scoreLabel)")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            .accessibilityElement(children: .combine)

            if requiresConfirmation {
                Label("The final match changed. Check the card before keeping it.", systemImage: "exclamationmark.circle")
                    .font(.footnote.weight(.medium))
            }

            if !alreadyAdded, result.primary.details.identity.sharesArtwork(with: selectedCandidate.details.identity) {
                ScannerPrintingPicker(
                    result: result, selection: needsPrintingChoice ? nil : selectedCandidate, confirmed: chosePrinting
                ) { printing in
                    chosePrinting = true
                    selectedCandidate = printing
                    onSelectCandidate(printing)
                }
            }

            HStack(alignment: .top, spacing: 14) {
                comparisonImage(title: "Your scan") {
                    Image(uiImage: UIImage(cgImage: result.capturedImage))
                        .resizable()
                        .scaledToFit()
                }
                comparisonImage(title: "Catalog") {
                    ScanCandidateArtwork(imageURL: details.imageURL, placeholderAspectRatio: 0.72)
                }
            }

            if let set = details.identity.setName, details.identity.setCode != nil {
                Text(set)
                    .font(.subheadline)
            }
            HStack {
                Text([details.identity.game.displayName, details.rarity].compactMap { $0 }.joined(separator: " · "))
                Spacer(minLength: 6)
                if environmentStore.showPricing, let price = details.price {
                    Text(price.priceText).monospacedDigit()
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)

            if canAdjustCrop {
                Button {
                    dismiss()
                    onAdjustCrop()
                } label: {
                    Label("Adjust Crop & Retry", systemImage: "crop")
                }
                .buttonStyle(.bordered)
            }
        }
    }

    private func comparisonImage<Content: View>(
        title: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(spacing: 6) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            content()
                .frame(height: detent == .large ? 236 : 132)
                .frame(maxWidth: .infinity)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity)
    }

    private var matcherSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Matcher")
                .font(.headline)

            if let reason = selectedCandidate.confidence.reason {
                Text(reason).font(.footnote).foregroundStyle(.secondary)
            }
            ScanMetricRow(label: "Strategy", value: selectedCandidate.originatingStrategy.displayName)
            ScanMetricRow(label: "Elapsed", value: String(format: "%.2fs", result.elapsed))

            ForEach(selectedCandidate.debugInfo.keys.sorted(), id: \.self) { key in
                if let value = selectedCandidate.debugInfo[key] {
                    ScanMetricRow(label: key, value: value)
                }
            }
        }
        .padding()
        .background(Color(.secondarySystemBackground))
        .cornerRadius(12)
    }

    private var debugCaptureSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Debug Capture")
                    .font(.headline)
                Spacer()
                if isUpdatingDebugCapture {
                    ProgressView()
                        .progressViewStyle(.circular)
                }
            }

            if let debugCaptureError, !debugCaptureError.isEmpty {
                Text(debugCaptureError)
                    .font(.footnote)
                    .foregroundColor(.red)
            }

            if let capture = debugCapture {
                HStack(spacing: 8) {
                    statusBadge(for: capture.feedbackStatus)
                    if let createdAt = formattedTimestamp(capture.createdAt) {
                        Text(createdAt)
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }

                ScanMetricRow(label: "Capture ID", value: shortIdentifier(capture.id))
                if let captureSource = capture.captureSource, !captureSource.isEmpty {
                    ScanMetricRow(label: "Source", value: captureSource)
                }
                if let notes = capture.notes, !notes.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Notes")
                            .font(.footnote)
                            .foregroundColor(.secondary)
                        Text(notes)
                            .font(.subheadline)
                            .foregroundColor(.primary)
                    }
                }

                reviewStatusSection(capture: capture)
                reviewTagsSection(capture: capture)

                if hasArtifactImages(for: capture) {
                    DisclosureGroup("Artifact Crops") {
                        artifactImagesSection(capture: capture)
                            .padding(.top, 8)
                    }
                }

                if let timings = capture.diagnostics?.timings {
                    DisclosureGroup("Timings") {
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(timingRows(for: timings), id: \.label) { row in
                                ScanMetricRow(label: row.label, value: row.value)
                            }
                        }
                        .padding(.top, 8)
                    }
                }

                if let geometry = capture.diagnostics?.geometry {
                    DisclosureGroup("Geometry") {
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(geometryRows(for: geometry), id: \.label) { row in
                                ScanMetricRow(label: row.label, value: row.value)
                            }
                        }
                        .padding(.top, 8)
                    }
                }

                if let pipeline = capture.pipeline {
                    DisclosureGroup("Pipeline") {
                        VStack(alignment: .leading, spacing: 6) {
                            ScanMetricRow(label: "Git SHA", value: shortIdentifier(pipeline.build.gitSha))
                            if let imageTag = pipeline.build.imageTag, !imageTag.isEmpty {
                                ScanMetricRow(label: "Image", value: imageTag)
                            }
                            if let backendMode = pipeline.build.backendMode, !backendMode.isEmpty {
                                ScanMetricRow(label: "Backend", value: backendMode)
                            }
                            ScanMetricRow(label: "Hash DB", value: formatRevision(pipeline.hashDatabase.dataset))
                            ScanMetricRow(label: "Artwork DB", value: formatRevision(pipeline.artworkDatabase.dataset))
                            ScanMetricRow(label: "pHash", value: pipeline.matcher.phashVersion)
                            ScanMetricRow(label: "Artwork", value: pipeline.matcher.artworkVersion)
                            if let detectorModelVersion = pipeline.matcher.detectorModelVersion, !detectorModelVersion.isEmpty {
                                ScanMetricRow(label: "Detector", value: detectorModelVersion)
                            }
                            if let ocrModelVersion = pipeline.matcher.ocrModelVersion, !ocrModelVersion.isEmpty {
                                ScanMetricRow(label: "OCR", value: ocrModelVersion)
                            }
                        }
                        .padding(.top, 8)
                    }
                }

                if let artwork = capture.diagnostics?.artwork,
                   !artwork.prefilterTopMatches.isEmpty || !artwork.rerankTopMatches.isEmpty {
                    DisclosureGroup("Artwork Diagnostics") {
                        VStack(alignment: .leading, spacing: 10) {
                            if !artwork.prefilterTopMatches.isEmpty {
                                diagnosticCandidateList(
                                    title: artwork.prefilterApplied ? "Prefilter Top Matches" : "Artwork Top Matches",
                                    rows: artwork.prefilterTopMatches.map {
                                        DiagnosticRow(
                                            title: $0.name,
                                            subtitle: $0.setCode,
                                            trailing: String(format: "%.3f", $0.similarity)
                                        )
                                    }
                                )
                            }
                            if !artwork.rerankTopMatches.isEmpty {
                                diagnosticCandidateList(
                                    title: "Rerank Top Matches",
                                    rows: artwork.rerankTopMatches.map {
                                        DiagnosticRow(
                                            title: $0.name,
                                            subtitle: $0.setCode,
                                            trailing: String(format: "%.3f", $0.similarity)
                                        )
                                    }
                                )
                            }
                        }
                        .padding(.top, 8)
                    }
                }

                if let ocr = capture.diagnostics?.ocr, ocr.attempted || !ocr.candidates.isEmpty {
                    DisclosureGroup("OCR Diagnostics") {
                        VStack(alignment: .leading, spacing: 6) {
                            ScanMetricRow(label: "Attempted", value: ocr.attempted ? "Yes" : "No")
                            if let duration = formatDuration(ocr.durationMs) {
                                ScanMetricRow(label: "OCR Time", value: duration)
                            }
                            ForEach(Array(ocr.candidates.prefix(5).enumerated()), id: \.offset) { entry in
                                let candidate = entry.element
                                ScanMetricRow(
                                    label: candidate.text,
                                    value: String(format: "%.2f", candidate.confidence)
                                )
                            }
                        }
                        .padding(.top, 8)
                    }
                }

                if let attempts = capture.diagnostics?.attempts, !attempts.isEmpty {
                    DisclosureGroup("Variant Attempts") {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(Array(attempts.prefix(4).enumerated()), id: \.offset) { entry in
                                let attempt = entry.element
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("\(attempt.variant) · threshold \(attempt.threshold)")
                                        .font(.subheadline.weight(.medium))
                                    HStack(spacing: 12) {
                                        if let hashMs = formatDuration(attempt.hashMs) {
                                            Text("hash \(hashMs)")
                                        }
                                        if let rankingMs = formatDuration(attempt.rankingMs) {
                                            Text("rank \(rankingMs)")
                                        }
                                        Text("shortlist \(attempt.shortlistSize)")
                                    }
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                                }
                                .padding(.vertical, 8)

                                if entry.offset < min(attempts.count, 4) - 1 {
                                    Divider()
                                }
                            }
                        }
                        .padding(.top, 8)
                    }
                }

                if let nearMisses = capture.diagnostics?.rejectedNearMisses, !nearMisses.isEmpty {
                    DisclosureGroup("Rejected Near Misses") {
                        diagnosticCandidateList(
                            title: nil,
                            rows: nearMisses.prefix(6).map {
                                DiagnosticRow(
                                    title: $0.name,
                                    subtitle: $0.setCode,
                                    trailing: "d \($0.distance)"
                                )
                            }
                        )
                        .padding(.top, 8)
                    }
                }
            } else {
                Text("Enable Save Debug Capture before scanning to persist crops and diagnostics from the phone.")
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
        }
        .padding()
        .background(Color(.secondarySystemBackground))
        .cornerRadius(12)
    }

    private var alternativesSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Possible matches")
                .font(.headline)
            ForEach(Array(result.matchChoices.enumerated()), id: \.element.id) { index, candidate in
                let isSelected = !needsPrintingChoice && candidate.id == selectedCandidate.id
                Button {
                    chosePrinting = true
                    selectedCandidate = candidate
                    onSelectCandidate(candidate)
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(candidate.details.identity.name)
                                .font(.subheadline)
                                .foregroundColor(.primary)
                            Text(candidate.printingLabel)
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                        Spacer()
                        Text(String(format: "%.0f%%", candidate.confidence.score * 100))
                            .font(.footnote)
                            .foregroundColor(.secondary)
                        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                            .foregroundColor(isSelected ? color : .secondary)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(candidate.details.identity.name), \(candidate.printingLabel)")
                .accessibilityValue(candidate.scoreLabel)
                .accessibilityAddTraits(isSelected ? .isSelected : [])

                if index + 1 < result.matchChoices.count {
                    Divider()
                }
            }
        }
        .padding()
        .background(Color(.secondarySystemBackground))
        .cornerRadius(12)
    }

    private func reviewStatusSection(capture: APIService.ScanDebugCaptureResponse) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Review Status")
                .font(.subheadline.weight(.medium))
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                ForEach(reviewStatuses, id: \.rawValue) { status in
                    Button {
                        Task { await updateDebugCapture(feedbackStatus: status, reviewTags: nil) }
                    } label: {
                        Text(status.displayLabel)
                            .font(.footnote.weight(.medium))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(
                                RoundedRectangle(cornerRadius: 10)
                                    .fill(capture.feedbackStatus == status ? feedbackColor(for: status).opacity(0.18) : Color(.tertiarySystemBackground))
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(capture.feedbackStatus == status ? feedbackColor(for: status) : Color.gray.opacity(0.2), lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                    .disabled(isUpdatingDebugCapture)
                }
            }
        }
    }

    private func reviewTagsSection(capture: APIService.ScanDebugCaptureResponse) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Failure Tags")
                .font(.subheadline.weight(.medium))
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), spacing: 8)], spacing: 8) {
                ForEach(CardScanReviewTag.allCases) { tag in
                    let isSelected = capture.reviewTags.contains(tag)
                    Button {
                        var nextTags = capture.reviewTags
                        if isSelected {
                            nextTags.removeAll { $0 == tag }
                        } else {
                            nextTags.append(tag)
                        }
                        Task { await updateDebugCapture(feedbackStatus: nil, reviewTags: nextTags) }
                    } label: {
                        Text(tag.displayLabel)
                            .font(.caption.weight(.medium))
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 9)
                            .background(
                                RoundedRectangle(cornerRadius: 10)
                                    .fill(isSelected ? color.opacity(0.16) : Color(.tertiarySystemBackground))
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(isSelected ? color : Color.gray.opacity(0.2), lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                    .disabled(isUpdatingDebugCapture)
                }
            }
        }
    }

    private func artifactImagesSection(capture: APIService.ScanDebugCaptureResponse) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 12) {
                ForEach(artifactImageItems(for: capture), id: \.title) { item in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(item.title)
                            .font(.caption.weight(.medium))
                        CachedAsyncImage(url: item.url) { phase in
                            switch phase {
                            case .success(let image):
                                image
                                    .resizable()
                                    .aspectRatio(contentMode: .fill)
                            case .failure:
                                Color.red.opacity(0.1)
                                    .overlay(Image(systemName: "exclamationmark.triangle").foregroundColor(.red))
                            default:
                                Color.gray.opacity(0.12)
                                    .overlay(ProgressView())
                            }
                        }
                        .frame(width: 140, height: 196)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(Color.gray.opacity(0.2), lineWidth: 1)
                        )
                    }
                    .frame(width: 140, alignment: .leading)
                }
            }
        }
    }

    private func diagnosticCandidateList(
        title: String?,
        rows: [DiagnosticRow]
    ) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let title {
                Text(title)
                    .font(.subheadline.weight(.medium))
                    .padding(.bottom, 4)
            }
            ForEach(Array(rows.enumerated()), id: \.offset) { entry in
                let row = entry.element
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(row.title)
                            .font(.subheadline)
                        Spacer()
                        Text(row.trailing)
                            .font(.system(.caption, design: .monospaced))
                            .foregroundColor(.secondary)
                    }
                    if let subtitle = row.subtitle, !subtitle.isEmpty {
                        Text(subtitle)
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
                .padding(.vertical, 8)

                if entry.offset < rows.count - 1 {
                    Divider()
                }
            }
        }
    }

    private func updateDebugCapture(
        feedbackStatus: CardScanDebugFeedbackStatus?,
        reviewTags: [CardScanReviewTag]?
    ) async {
        guard let capture = debugCapture else { return }
        guard let token = environmentStore.authToken else {
            debugCaptureError = "You need to be logged in to update debug captures."
            return
        }

        isUpdatingDebugCapture = true
        defer { isUpdatingDebugCapture = false }

        do {
            let updatedCapture = try await APIService().updateScanDebugCapture(
                config: environmentStore.serverConfiguration,
                token: token,
                captureId: capture.id,
                feedbackStatus: feedbackStatus,
                reviewTags: reviewTags
            )
            debugCapture = updatedCapture
            debugCaptureError = nil
        } catch {
            debugCaptureError = error.localizedDescription
        }
    }

    private var reviewStatuses: [CardScanDebugFeedbackStatus] {
        [.correct, .incorrect, .needsReview, .unreviewed]
    }

    private func statusBadge(for status: CardScanDebugFeedbackStatus) -> some View {
        Text(status.displayLabel)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(feedbackColor(for: status).opacity(0.14))
            .foregroundColor(feedbackColor(for: status))
            .clipShape(Capsule())
    }

    private func feedbackColor(for status: CardScanDebugFeedbackStatus) -> Color {
        switch status {
        case .correct:
            return .green
        case .incorrect:
            return .red
        case .needsReview:
            return .orange
        case .unreviewed:
            return .secondary
        }
    }

    private func hasArtifactImages(for capture: APIService.ScanDebugCaptureResponse) -> Bool {
        !artifactImageItems(for: capture).isEmpty
    }

    private func artifactImageItems(
        for capture: APIService.ScanDebugCaptureResponse
    ) -> [ArtifactImageItem] {
        [
            ArtifactImageItem(title: "Original", url: URL(string: capture.sourceImageUrl)),
            ArtifactImageItem(title: "Corrected", url: URL(string: capture.artifactImages.correctedImageUrl ?? "")),
            ArtifactImageItem(title: "Artwork", url: URL(string: capture.artifactImages.artworkImageUrl ?? "")),
            ArtifactImageItem(title: "Title", url: URL(string: capture.artifactImages.titleImageUrl ?? "")),
            ArtifactImageItem(title: "Footer", url: URL(string: capture.artifactImages.footerImageUrl ?? ""))
        ]
        .filter { $0.url != nil }
    }

    private func timingRows(
        for timings: APIService.ScanTimingMetricsResponse
    ) -> [MetricRowValue] {
        let entries: [(String, Double?)] = [
            ("Preprocess", timings.preprocessMs),
            ("Perspective", timings.perspectiveCorrectionMs),
            ("Quality", timings.qualityMs),
            ("Hash", timings.hashMs),
            ("Feature Hash", timings.featureHashMs),
            ("Ranking", timings.rankingMs),
            ("Artwork Prefilter", timings.artworkPrefilterMs),
            ("Artwork Rerank", timings.artworkRerankMs),
            ("OCR", timings.ocrMs),
            ("Total", timings.totalMs)
        ]

        return entries.compactMap { entry in
            guard let value = formatDuration(entry.1) else { return nil }
            return MetricRowValue(label: entry.0, value: value)
        }
    }

    private func geometryRows(
        for geometry: APIService.ScanGeometryResponse
    ) -> [MetricRowValue] {
        var rows: [MetricRowValue] = []
        if let corrected = geometry.perspectiveCorrected {
            rows.append(MetricRowValue(label: "Perspective", value: corrected ? "Corrected" : "Raw"))
        }
        if let contourAreaRatio = geometry.contourAreaRatio {
            rows.append(MetricRowValue(label: "Contour Area", value: String(format: "%.3f", contourAreaRatio)))
        }
        if let contourConfidence = geometry.contourConfidence {
            rows.append(MetricRowValue(label: "Contour Confidence", value: String(format: "%.3f", contourConfidence)))
        }
        if let rotationAngle = geometry.rotationAngle {
            rows.append(MetricRowValue(label: "Rotation", value: String(format: "%.1f°", rotationAngle)))
        }
        if let cropAspectRatio = geometry.cropAspectRatio {
            rows.append(MetricRowValue(label: "Crop Aspect", value: String(format: "%.3f", cropAspectRatio)))
        }
        if let cropWidth = geometry.cropWidth, let cropHeight = geometry.cropHeight {
            rows.append(MetricRowValue(label: "Crop Size", value: "\(Int(cropWidth))×\(Int(cropHeight))"))
        }
        if let cropCandidateScore = geometry.cropCandidateScore {
            rows.append(MetricRowValue(label: "Crop Score", value: String(format: "%.3f", cropCandidateScore)))
        }
        if let maskVariant = geometry.maskVariant, !maskVariant.isEmpty {
            rows.append(MetricRowValue(label: "Mask", value: maskVariant))
        }
        return rows
    }

    private func formattedTimestamp(_ value: String?) -> String? {
        guard let value else { return nil }
        let formatter = ISO8601DateFormatter()
        let date = formatter.date(from: value)
        if let date {
            return date.formatted(date: .abbreviated, time: .shortened)
        }
        return value
    }

    private func shortIdentifier(_ value: String?) -> String {
        guard let value, !value.isEmpty else { return "unknown" }
        if value.count <= 12 {
            return value
        }
        return String(value.prefix(7))
    }

    private func formatRevision(_ revision: APIService.ScanDatasetRevisionResponse?) -> String {
        guard let revision else { return "unknown" }
        if let total = revision.total {
            return "\(revision.revision) · \(total) entries"
        }
        return revision.revision
    }

    private func formatDuration(_ milliseconds: Double?) -> String? {
        guard let milliseconds, milliseconds.isFinite else { return nil }
        if milliseconds >= 1000 {
            return String(format: "%.2fs", milliseconds / 1000)
        }
        return String(format: "%.0fms", milliseconds)
    }
}

private extension ScanResultSheet {
    var capturedImage: Image? {
        Image(
            uiImage: UIImage(cgImage: result.capturedImage)
        )
    }
}

private struct ArtifactImageItem {
    let title: String
    let url: URL?
}

private struct DiagnosticRow {
    let title: String
    let subtitle: String?
    let trailing: String
}

private struct MetricRowValue {
    let label: String
    let value: String
}

private struct ScanMetricRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .font(.footnote)
                .foregroundColor(.secondary)
            Spacer()
            Text(value)
                .font(.system(.footnote, design: .monospaced))
                .foregroundColor(.primary)
                .multilineTextAlignment(.trailing)
        }
    }
}

private extension CardScannerView {
    @MainActor
    func saveReviewedScan(resultID: UUID, card: Card, binderID: String, details: BinderCardAddDetails) async throws {
        guard let token = environmentStore.authToken else { throw APIService.APIError.unauthorized }
        let session = environmentStore.sessionIdentity
        guard session.configuration.isOnDevice || environmentStore.serverFeatures.atomicIntake else {
            throw APIService.APIError.serverError(status: 501, message: "This server requires atomic intake support. Use a fully Convex-backed server or phone-only mode.")
        }
        let scope = InventoryOperationJournal.scope(config: session.configuration, userID: environmentStore.currentUser?.id, token: token)
        let saved = try InventoryOperationJournal.shared.pending(scope: scope).compactMap { operation -> InventoryIntakeDraft? in
            guard case .intake(let draft) = operation, draft.rows.contains(where: { $0.rowId == resultID.uuidString }) else { return nil }
            return draft
        }.first
        let draft = saved ?? InventoryIntakeDraft(operationId: UUID().uuidString, collectionId: binderID, source: "scanner", rows: [InventoryIntakeRow(rowId: resultID.uuidString, card: card, details: details)])
        try InventoryOperationJournal.shared.save(.intake(draft), scope: scope)
        let receipt = try await APIService().commitInventoryIntake(config: session.configuration, token: token, draft: draft)
        guard environmentStore.matches(session), !Task.isCancelled else { throw CancellationError() }
        let addedIDs = Set(receipt.rows.compactMap { UUID(uuidString: $0.rowId) })
        try await ScannerStagingStore.shared.markAddedDurably(addedIDs)
        guard environmentStore.matches(session), !Task.isCancelled else { throw CancellationError() }
        viewModel.markSessionResultsAdded(addedIDs)
        try InventoryOperationJournal.shared.complete(id: draft.operationId, scope: scope)
        CollectionMutationNotice.post(config: session.configuration, token: token)
        await onCardAdded(draft.collectionId)
    }
}
