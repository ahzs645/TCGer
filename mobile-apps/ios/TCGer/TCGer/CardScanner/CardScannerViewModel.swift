import AVFoundation
import Combine
import CoreVideo
import Foundation
import ImageIO
import SwiftUI
import VideoToolbox
import Vision

@MainActor
final class CardScannerViewModel: ObservableObject {
    enum BinderDestinationMode: String, CaseIterable, Identifiable {
        case oneBinder
        case pageByPage

        var id: Self { self }

        var displayName: String {
            switch self {
            case .oneBinder: return "One Binder"
            case .pageByPage: return "Page by Page"
            }
        }
    }

    enum ViewState {
        case idle
        case ready
        case processing
        case result(CardScanResult)
        case error(String)
        case unauthorized
    }

    @Published var state: ViewState = .idle
    @Published var selectedMode: ScanMode = .pokemon {
        didSet {
            if selectedMode != oldValue { rearmAutomaticCapture() }
            if selectedMode != .yugioh {
                selectedDeckScope = nil
            }
            normalizeSelectedEngine()
            rebuildContext()
            prepareRecognitionInBackgroundIfPossible()
        }
    }
    @Published var selectedEngine: ScanEnginePreference = .automatic {
        didSet {
            normalizeSelectedEngine()
            rebuildContext()
            prepareRecognitionInBackgroundIfPossible()
        }
    }
    @Published var outlineMode: ScannerOutlineMode = ScannerOutlineMode(
        rawValue: UserDefaults.standard.string(forKey: ScannerOutlineMode.defaultsKey) ?? ""
    ) ?? .serverPrecision {
        didSet {
            UserDefaults.standard.set(outlineMode.rawValue, forKey: ScannerOutlineMode.defaultsKey)
            cancelFinalCapture()
        }
    }
    @Published private(set) var outlineStatus: String?
    @Published var captureMode: ScannerCaptureMode = .card {
        didSet {
            guard oldValue != captureMode else { return }
            lastQualityAnalysisDate = .distantPast
            latestCaptureQuality = nil
            rearmAutomaticCapture()
        }
    }
    @Published var triggerMode: ScannerTriggerMode = .manual {
        didSet {
            guard oldValue != triggerMode else { return }
            rearmAutomaticCapture()
        }
    }
    @Published var printingMode: ScannerPrintingMode = ScannerPrintingMode(
        rawValue: UserDefaults.standard.string(forKey: ScannerPrintingMode.defaultsKey) ?? ""
    ) ?? .quickLatest {
        didSet {
            UserDefaults.standard.set(printingMode.rawValue, forKey: ScannerPrintingMode.defaultsKey)
            rebuildContext()
        }
    }
    @Published private(set) var selectedDeckScope: CardScanDeckScope?
    @Published var latestResult: CardScanResult? {
        didSet { syncCameraOverlayState() }
    }
    @Published var binderPages: [BinderPageRecord] = []
    @Published var binderReviewPresentation: BinderReviewPresentation? {
        didSet { syncCameraOverlayState() }
    }
    @Published var selectedBinderID: String?
    @Published var binderDestinationMode: BinderDestinationMode = .oneBinder
    @Published private(set) var binderPageDestinationIDs: [Int: String] = [:]
    @Published var errorMessage: String?
    @Published var missedPhoto: ScannerMissedPhoto? {
        didSet { syncCameraOverlayState() }
    }
    @Published private(set) var liveGuidance = ScannerLiveGuidance()
    @Published var isProcessingPhoto = false
    @Published var isAnalyzingFrame = false
    @Published private(set) var isWaitingForRecognition = false
    @Published private(set) var sessionResults: [CardScanResult] = []
    var isSessionFull: Bool { sessionResults.count >= ScannerStagingStore.maxStagedScans }
    @Published private(set) var addedSessionResultIDs: Set<CardScanResult.ID> = []

    var addableSessionResultIDs: Set<CardScanResult.ID> {
        Set(sessionResults.filter { $0.resolution == .exactPrinting }.map(\.id))
            .subtracting(addedSessionResultIDs)
    }

    @Published private(set) var liveCandidateName: String?
    @Published private(set) var liveConfirmationCount = 0
    @Published private(set) var liveConfirmationRequired = 2
    var automaticCaptureNeedsRearm: Bool { liveConsensus.hasAcceptedCard }
    @Published var showingScannerOptions = false {
        didSet { syncCameraOverlayState() }
    }
    @Published var showingSessionReview = false {
        didSet { syncCameraOverlayState() }
    }
    @Published private(set) var nextBinderPageNumber = 1
    @Published private(set) var latestCaptureQuality: ScannerCaptureQualityReport?
    @Published private(set) var hasCompletedScanInCurrentSession = false
    @Published var cropRescueRequest: ScannerCropRescueRequest? {
        didSet { syncCameraOverlayState() }
    }
    @Published var manualMatchRequest: ScannerManualMatchRequest? {
        didSet { syncCameraOverlayState() }
    }
    // Off by default: debug captures upload the scan image + crops for training.
    // Opt-in via the testing tools rather than silently shipping every scan.
    @Published var saveDebugCapture = false {
        didSet { rebuildContext() }
    }
    @Published var captureNotes = "" {
        didSet { rebuildContext() }
    }
    private(set) var scanScope: CardScanScope?
    private var pendingManualMatchRequest: ScannerManualMatchRequest?

    /// Selects an explicit Yu-Gi-Oh deck gallery. Passing nil restores the full
    /// catalog. A deck selection also selects Yu-Gi-Oh mode so the restricted
    /// gallery cannot silently be applied to another game's encoder.
    func selectDeckScope(_ deck: Deck?) {
        selectedDeckScope = deck.flatMap(CardScanDeckScope.init(deck:))
        if selectedDeckScope != nil, selectedMode != .yugioh {
            selectedMode = .yugioh
        } else {
            rebuildContext()
        }
    }

    let cameraController = CardScannerCameraController()
    private var coordinator: CardScannerCoordinator
    private var binderPageScanner: BinderPageScanner
    private var environmentStore: EnvironmentStore?
    private var context: CardScannerContext?
    private let isSimulator: Bool
    private var lastAnalysisDate: Date = .distantPast
    private var liveMissFeedback = ScannerMissFeedback()

    private var analysisInterval: TimeInterval {
        let device = ProcessInfo.processInfo
        return ScannerFrameAnalysisSchedule.recognitionInterval(
            confirming: pendingFrame != nil, idle: cameraThrottle.isIdle,
            conservingPower: device.isLowPowerModeEnabled || device.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue
        )
    }
    private var lastQualityAnalysisDate: Date = .distantPast
    private let qualityAnalysisInterval: TimeInterval = 0.45
    private var cameraThrottle = ScannerCameraThrottle()
    private var frameConsumerTask: Task<Void, Never>?
    private var liveAnalysisLifecycle = ScannerLiveAnalysisLifecycle()
    private var isPreviewVisible = false
    private var isApplicationActive = true
    private var recognitionGeneration = UUID()
    private var finalCaptureID = UUID()
    private var geometryTask: Task<ScannerServerGeometry?, Error>?
    private var previewFrame: CGRect?
    private var guideFrame: CGRect?
    private var liveConsensus = LiveScanConsensus()
    private var pendingFrame: LiveScanFrame<(result: CardScanResult, image: CGImage)>?
    private var automaticallyPresentsResults = false
    private var isPhotoImportActive = false
    private var hasProducedCameraFrame = false
    private struct RecognitionPreparationKey: Hashable {
        let mode: ScanMode
        let engine: ScanEnginePreference
    }
    private var recognitionPreparationTasks: [RecognitionPreparationKey: Task<Void, Never>] = [:]
    private var preparedRecognitionKeys: Set<RecognitionPreparationKey> = []
    private var rescueSources: [CardScanResult.ID: ScannerCropRescueRequest] = [:]

    var binderPagesScanned: Int { binderPages.count }

    /// True when the current capture mode holds scan results that a mode
    /// switch would discard — used to gate the switch behind a confirmation.
    var hasPendingScanWork: Bool {
        switch captureMode {
        case .binder: return !binderPages.isEmpty
        case .card: return !sessionResults.isEmpty
        }
    }

    /// Switches capture mode, discarding the previous mode's session so the
    /// scanner never carries hidden state across modes.
    func switchCaptureMode(to mode: ScannerCaptureMode) {
        guard mode != captureMode else { return }
        clearSession()
        clearBinderSession()
        captureMode = mode
    }

    var binderCardsScanned: Int {
        binderPages.reduce(0) { $0 + $1.detections.count }
    }

    var binderCardsSelected: Int {
        binderPages.reduce(0) { count, page in
            count + page.detections.filter { $0.isIncluded && $0.selectedCandidate != nil }.count
        }
    }

    var binderCardsAdded: Int {
        binderPages.reduce(0) { $0 + $1.addedDetectionIDs.count }
    }

    /// `restoresStagedSession` exists for tests: the staging tray is a
    /// process-wide persistent store, and the asynchronous restore otherwise
    /// races earlier tests' detached persists into later tests' fresh view
    /// models. Production always restores.
    init(coordinator: CardScannerCoordinator? = nil, restoresStagedSession: Bool = true) {
#if targetEnvironment(simulator)
        isSimulator = true
#else
        isSimulator = false
#endif
        let resolvedCoordinator = coordinator ?? CardScannerCoordinator.makeDefault()
        self.coordinator = resolvedCoordinator
        self.binderPageScanner = BinderPageScanner(coordinator: resolvedCoordinator)
        cameraController.onPhotoCapture = { [weak self] photo in
            Task { await self?.handleCapturedPhoto(photo) }
        }
        cameraController.onPhotoCaptureError = { [weak self] error in
            Task { await self?.handleCaptureFailure(error) }
        }
        cameraController.onPreviewFrameChange = { [weak self] frame in
            Task { @MainActor in
                self?.previewFrame = frame
            }
        }
        cameraController.onFirstFrame = { [weak self] in
            Task { @MainActor in
                guard let self else { return }
                self.hasProducedCameraFrame = true
                self.prepareRecognitionInBackgroundIfPossible()
            }
        }
        cameraController.onPreviewVisibilityChange = { [weak self] visible in
            self?.setPreviewVisible(visible)
        }
        if restoresStagedSession {
            restoreStagedSession()
        }
    }

    private var isOverlayCoveringPreview: Bool {
        showingScannerOptions || showingSessionReview || latestResult != nil || binderReviewPresentation != nil
            || cropRescueRequest != nil || manualMatchRequest != nil || missedPhoto != nil
    }

    /// Pushes the overlay state into the camera the moment it changes, so
    /// analysis delivery idles for the whole time a sheet is up and resumes
    /// the instant it dismisses. The sensor itself is never touched — a
    /// device-level rate change shows up on screen as a freeze or exposure
    /// ramp during the sheet transition itself.
    private func syncCameraOverlayState() {
        if isOverlayCoveringPreview {
            liveGuidance = ScannerLiveGuidance()
            liveAnalysisLifecycle.invalidate()
            liveMissFeedback.interrupt()
            _ = liveConsensus.observeNoMatch(cardPresent: true)
            resetLiveConfirmation()
        }
        cameraController.setIdle(cameraThrottle.noteOverlay(isOverlayCoveringPreview))
    }

    /// The staging tray is persistent: the view model dies with the scanner
    /// sheet, but staged scans live in `ScannerStagingStore` until the user
    /// adds or discards them — reopening the scanner (or relaunching the app)
    /// restores them here.
    private func restoreStagedSession() {
        Task { [weak self] in
            let restored = await ScannerStagingStore.shared.restore()
            guard let self, !restored.isEmpty else { return }
            let existingIDs = Set(self.sessionResults.map(\.id))
            let fresh = restored.filter { !existingIDs.contains($0.result.id) }
            guard !fresh.isEmpty else { return }
            self.sessionResults = fresh.map(\.result) + self.sessionResults
            self.hasCompletedScanInCurrentSession = true
            self.addedSessionResultIDs.formUnion(
                fresh.filter(\.addedToCollection).map(\.result.id)
            )
        }
    }

    deinit {
        frameConsumerTask?.cancel()
        geometryTask?.cancel()
        recognitionPreparationTasks.values.forEach { $0.cancel() }
    }

    /// Rebuilds the recognition graph after a downloadable runtime is
    /// installed, updated, or removed. Camera/session state stays intact;
    /// only the immutable model/index strategy graph is replaced.
    func reloadScannerAssets() {
        recognitionGeneration = UUID()
        recognitionPreparationTasks.values.forEach { $0.cancel() }
        recognitionPreparationTasks.removeAll()
        preparedRecognitionKeys.removeAll()
        let replacement = CardScannerCoordinator.makeDefault()
        coordinator = replacement
        binderPageScanner = BinderPageScanner(coordinator: replacement)
        rebuildContext()
        prepareRecognitionInBackgroundIfPossible()
    }

    /// The first delivered camera frame is the readiness signal: the preview
    /// is visible, so recognition can begin preparing without delaying the
    /// transition. Only the selected mode's primary strategy is warmed.
    private func prepareRecognitionInBackgroundIfPossible() {
        guard liveAnalysisLifecycle.isActive, hasProducedCameraFrame,
              ScannerPerfOptions.isWarmStartEnabled else { return }
        _ = recognitionPreparationTask(
            for: RecognitionPreparationKey(mode: selectedMode, engine: selectedEngine),
            priority: .utility
        )
    }

    /// Returns the single preparation task for this mode/engine. An early
    /// shutter press awaits the same task warm-up started—never a duplicate
    /// Core ML compile or index load.
    private func recognitionPreparationTask(
        for key: RecognitionPreparationKey,
        priority: TaskPriority
    ) -> Task<Void, Never> {
        if preparedRecognitionKeys.contains(key) {
            return Task {}
        }
        if let existing = recognitionPreparationTasks[key] {
            return existing
        }

        let coordinator = self.coordinator
        let generation = recognitionGeneration
        let task = Task.detached(priority: priority) {
            guard !Task.isCancelled else { return }
            await coordinator.warmUpPrimary(for: key.mode, preferredEngine: key.engine)
        }
        recognitionPreparationTasks[key] = task
        Task { [weak self] in
            await task.value
            guard let self, self.recognitionGeneration == generation, !task.isCancelled else { return }
            self.preparedRecognitionKeys.insert(key)
            self.recognitionPreparationTasks.removeValue(forKey: key)
        }
        return task
    }

    /// Capture is never gated on ML readiness. Once pixels are safely in
    /// memory, the scan waits here and resumes automatically when the primary
    /// recognizer is ready.
    private func awaitRecognitionPreparation() async {
        guard ScannerPerfOptions.isWarmStartEnabled else { return }
        let key = RecognitionPreparationKey(mode: selectedMode, engine: selectedEngine)
        guard !preparedRecognitionKeys.contains(key) else { return }
        let generation = recognitionGeneration
        let task = recognitionPreparationTask(for: key, priority: .userInitiated)
        isWaitingForRecognition = true
        defer { isWaitingForRecognition = false }
        await task.value
        guard recognitionGeneration == generation, !task.isCancelled else { return }
        preparedRecognitionKeys.insert(key)
        recognitionPreparationTasks.removeValue(forKey: key)
    }

    /// One serial consumer over the camera's newest-1 frame stream. While an
    /// analysis is in flight the loop is suspended, so incoming frames collapse
    /// into the stream's single buffered slot instead of each allocating a Task
    /// and queueing a main-actor hop — the back-pressure lives in the stream,
    /// not in an unbounded actor mailbox.
    func setPreviewVisible(_ visible: Bool) {
        isPreviewVisible = visible
        updateLiveAnalysisActivity()
    }

    func setApplicationActive(_ active: Bool) {
        isApplicationActive = active
        if !active { cancelFinalCapture() }
        updateLiveAnalysisActivity()
    }

    var serverOutlinesAvailableForSession: Bool {
        guard let context else { return false }
        return !context.serverConfiguration.isOnDevice && context.authToken?.isEmpty == false && selectedEngine != .localOnly
    }

    func cancelFinalCapture() {
        if missedPhoto != nil { missedPhoto = nil }
        if cropRescueRequest?.localRetry == true { cropRescueRequest = nil }
        finalCaptureID = UUID()
        geometryTask?.cancel()
        geometryTask = nil
        isProcessingPhoto = false
        if case .processing = state { state = .ready }
        outlineStatus = nil
    }

    private func captureIsCurrent(_ id: UUID, session: EnvironmentStore.SessionIdentity?) -> Bool {
        guard id == finalCaptureID, !Task.isCancelled else { return false }
        if let session { return environmentStore?.matches(session) == true }
        return environmentStore == nil
    }

    private func captureGeometry(image: CGImage, context: CardScannerContext,
                                 source: ScanInvocationKind, isDemo: Bool,
                                 enabled: Bool = true) async throws -> ScannerServerGeometry? {
        guard enabled, outlineMode.permitsUpload(isOnDevice: context.serverConfiguration.isOnDevice,
            hasToken: context.authToken?.isEmpty == false, engine: context.enginePreference, source: source, isDemo: isDemo)
        else { return nil }
        outlineStatus = "Finding precise outlines on your server…"
        let requestID = finalCaptureID
        let session = environmentStore?.sessionIdentity
        let task = Task { try await coordinator.serverGeometry(image: image, context: context) }
        geometryTask = task
        do {
            let response = try await withTaskCancellationHandler {
                try await task.value
            } onCancel: { task.cancel() }
            try Task.checkCancellation()
            guard !task.isCancelled, captureIsCurrent(requestID, session: session) else { throw CancellationError() }
            guard let geometry = response else {
                outlineStatus = "Server outlines are not ready; using local outlines."
                return nil
            }
            outlineStatus = geometry.detections.isEmpty
                ? "No server outlines found; using local outlines."
                : "Precision outlines ready. Review the match and card rotation."
            return geometry.detections.isEmpty ? nil : geometry
        } catch is CancellationError { throw CancellationError() }
        catch {
            guard !task.isCancelled, captureIsCurrent(requestID, session: session) else { throw CancellationError() }
            outlineStatus = "Server outlines unavailable; using local outlines. You can adjust corners after scanning."
            return nil
        }
    }

    private func updateLiveAnalysisActivity() {
        let active = isPreviewVisible && isApplicationActive
        guard liveAnalysisLifecycle.isActive != active else { return }
        liveAnalysisLifecycle.setActive(active)
        liveGuidance = ScannerLiveGuidance()
        liveMissFeedback.interrupt()
        _ = liveConsensus.observeNoMatch(cardPresent: true)
        resetLiveConfirmation()
        if active {
            lastQualityAnalysisDate = .distantPast
            lastAnalysisDate = .distantPast
            startFrameConsumer()
            prepareRecognitionInBackgroundIfPossible()
        } else {
            frameConsumerTask?.cancel()
            cameraController.finishFrameStream()
            if !isProcessingPhoto {
                recognitionGeneration = UUID()
                recognitionPreparationTasks.values.forEach { $0.cancel() }
                recognitionPreparationTasks.removeAll()
            }
        }
    }

    private func startFrameConsumer() {
        let previous = frameConsumerTask
        previous?.cancel()
        let stream = cameraController.makeFrameStream()
        frameConsumerTask = Task { [weak self] in
            // A cancelled Vision/Core ML request may still be finishing. Wait
            // for it so a rapid tab switch cannot create concurrent analyses.
            await previous?.value
            guard !Task.isCancelled else { return }
            for await pixelBuffer in stream {
                guard let self, !Task.isCancelled else { return }
                await self.consumeLiveFrame(pixelBuffer)
            }
        }
    }

    func updateGuideFrame(_ frame: CGRect) {
        guideFrame = frame
    }

    func setAutomaticallyPresentsResults(_ enabled: Bool) {
        automaticallyPresentsResults = enabled
    }

    func setPhotoImportActive(_ active: Bool) {
        if active {
            liveAnalysisLifecycle.invalidate()
            liveMissFeedback.interrupt()
            _ = liveConsensus.observeNoMatch(cardPresent: true)
            resetLiveConfirmation()
        }
        isPhotoImportActive = active
    }

    func updateEnvironment(_ environment: EnvironmentStore, prepareCamera: Bool = true) {
        environmentStore = environment
        // Recognition routing is an implementation detail for regular scans:
        // stay fully on-device in phone-only mode, otherwise use the local-first
        // automatic chain. Developer tools can still override this afterward.
        selectedEngine = environment.serverConfiguration.isOnDevice ? .localOnly : .automatic
        rebuildContext()
        if prepareCamera {
            prepareCameraIfPossible()
        }
    }

    func updateScope(_ scope: CardScanScope?) {
        scanScope = scope
        if let mode = scope?.scanMode {
            selectedMode = mode
        }
        rebuildContext()
    }

    func prepareCameraIfPossible() {
        if isSimulator {
            state = .error("Card scanning requires a device with a camera. Please run TCGer on real hardware.")
            return
        }

        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            cameraController.configureIfNeeded()
            cameraController.startRunning()
            state = .ready
        case .notDetermined:
            requestCameraPermission()
        case .denied, .restricted:
            state = .unauthorized
        @unknown default:
            state = .unauthorized
        }
    }

    func requestCameraPermission() {
        if isSimulator {
            state = .error("Card scanning requires a device with a camera. Please run TCGer on real hardware.")
            return
        }

        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
            DispatchQueue.main.async {
                guard let self else { return }
                if granted {
                    self.cameraController.configureIfNeeded()
                    self.cameraController.startRunning()
                    self.state = .ready
                } else {
                    self.state = .unauthorized
                }
            }
        }
    }

    func capturePhoto() {
        if isSimulator {
            state = .error("Card scanning is not supported in the iOS Simulator.")
            return
        }

        guard case .ready = state else { return }
        guard captureMode == .binder || triggerMode == .manual else { return }
        guard isModeSupported(selectedMode) else {
            var message = "\(selectedMode.displayName) scanning is not available yet."
            if let hint = ScannerAssetDiagnostics.missingAssetHint(for: selectedMode) {
                message = hint
            }
            state = .error(message)
            return
        }
        // Local mode needs no auth token; only require it when a backend is in use.
        if context?.serverConfiguration.isOnDevice != true, context?.authToken == nil {
            state = .error(CardScannerError.missingAuthToken.errorDescription ?? "Not authenticated")
            return
        }

        guard cameraController.canCapturePhoto() else {
            state = .error("Camera is not ready yet. Please try again in a moment.")
            return
        }

        isProcessingPhoto = true
        state = .processing
        cameraController.capturePhoto()
    }

    /// Runs the production recognition pipeline on an already-decoded image.
    /// This is deliberately camera-independent so Simulator, fixtures, and
    /// imported recordings exercise the same coordinator as a real capture.
    /// The default source is `.importedPhoto` because every caller except the
    /// camera shutter supplies an image that never saw the guide crop; the
    /// shutter path passes `.photoCapture` explicitly.
    func scan(
        image: CGImage,
        source: ScanInvocationKind = .importedPhoto,
        originalImage: CGImage? = nil,
        inputCropRect: CGRect? = nil,
        cameraIntrinsics: ScannerCameraIntrinsics? = nil,
        allowsCropRescue: Bool = true,
        manualCropQuad: ScannerCropQuad? = nil,
        isDemo: Bool = false,
        expectedAutomaticIdentity: String? = nil,
        localRetry: Bool = false
    ) async {
        guard var context else {
            state = .error("Scanner context unavailable.")
            return
        }
        if localRetry {
            context.enginePreference = .localOnly
            context.saveDebugCapture = false
        }
        if !isDemo, context.enginePreference != .localOnly, !context.serverConfiguration.isOnDevice, context.authToken == nil {
            state = .error(CardScannerError.missingAuthToken.errorDescription ?? "Not authenticated")
            return
        }

        cancelFinalCapture()
        let requestID = finalCaptureID
        let session = environmentStore?.sessionIdentity
        isProcessingPhoto = true
        state = .processing
        pendingManualMatchRequest = nil
        defer { if finalCaptureID == requestID { isProcessingPhoto = false; geometryTask = nil } }

        await awaitRecognitionPreparation()
        guard captureIsCurrent(requestID, session: session) else { return }

        // The capture-quality pass (its own Vision detection + stats render)
        // only feeds the guide hint and the dev-mode record, so it runs
        // concurrently with recognition instead of serially ahead of it.
        async let captureQualityTask = Self.captureQuality(
            image: image,
            intrinsics: cameraIntrinsics
        )

        var scanContext = context
        if isDemo { scanContext.enginePreference = .localOnly; scanContext.saveDebugCapture = false }
        scanContext.hasExternalGeometry = manualCropQuad != nil
        let diagnostics = ScannerDevModeStore.isEnabled ? ScanDiagnostics() : nil
        scanContext.diagnostics = diagnostics
        scanContext.cameraIntrinsics = cameraIntrinsics
        let started = Date()
        var recognitionImage = image
        do {
            if let geometry = try await captureGeometry(image: image, context: scanContext, source: source,
                                                        isDemo: isDemo, enabled: manualCropQuad == nil),
               let observation = CardCropper.preferredObservation(from: geometry.detections.map(\.observation)),
               let crop = CardCropper(detector: nil).makeNormalizedCrop(from: image, observation: observation) {
                recognitionImage = crop
                scanContext.hasExternalGeometry = true
                scanContext.cameraIntrinsics = nil
            }
        } catch { return }
        guard captureIsCurrent(requestID, session: session) else { return }
        let isShutterPhoto = source == .photoCapture && !isDemo && expectedAutomaticIdentity == nil
            && captureMode == .card && triggerMode == .manual && manualCropQuad == nil
            && !scanContext.enginePreference.requiresServerOnlyFlow
        if isShutterPhoto, !scanContext.hasExternalGeometry, let originalImage, let inputCropRect,
           inputCropRect.size == CGSize(width: image.width, height: image.height) {
            scanContext.guidePhoto = ScannerGuidePhoto(original: originalImage, guide: inputCropRect)
        }
        let result = await coordinator.scan(image: recognitionImage, context: scanContext, source: source)
        let captureQuality = await captureQualityTask
        guard captureIsCurrent(requestID, session: session) else { return }
        latestCaptureQuality = captureQuality
        if let diagnostics, let manualCropQuad {
            let imageIndex = diagnostics.registerAttemptImage(image)
            let candidates: [ScanDiagnostics.Candidate]
            let outcome: ScanDiagnostics.AttemptOutcome
            switch result {
            case .success(let result):
                candidates = ([result.primary] + result.alternatives).prefix(5).map {
                    ScanDiagnostics.Candidate(
                        cardID: $0.details.identity.id,
                        name: $0.details.identity.name,
                        similarity: $0.confidence.score
                    )
                }
                outcome = .accepted
            case .failure(.rejectedInput):
                candidates = []
                outcome = .rejectedInput
            case .failure:
                candidates = []
                outcome = .noCandidates
            }
            diagnostics.record(ScanDiagnostics.Attempt(
                kind: .manualCrop,
                quad: manualCropQuad.visionObservationCorners,
                gateScore: nil,
                gateThreshold: nil,
                topCandidates: candidates,
                titleMatchedName: nil,
                titlePrintingCount: nil,
                footerPairNumbers: [],
                ocrVerifiedCollectorNumber: nil,
                outcome: outcome,
                imageIndex: imageIndex
            ))
        }
        if diagnostics != nil {
            let elapsedMs = Date().timeIntervalSince(started) * 1_000
            let mode = scanContext.mode
            Task.detached(priority: .utility) {
                await ScannerDevModeStore.shared.record(
                    image: image,
                    source: source,
                    mode: mode,
                    elapsedMs: elapsedMs,
                    result: result,
                    diagnostics: diagnostics,
                    originalImage: originalImage,
                    inputCropRect: inputCropRect,
                    captureQuality: captureQuality
                )
            }
        }
        let rescueInput = allowsCropRescue && source != .livePreview && ScannerDevModeStore.isCropRescueEnabled
            ? await Self.makeCropRescueRequest(image: image, sourceResultID: nil, isDemo: isDemo) : nil
        guard captureIsCurrent(requestID, session: session) else { return }
        if source == .photoCapture, !isDemo {
            switch result {
            case .success(let scan):
                let match = scan.primary.details.identity
                let changed = expectedAutomaticIdentity.map { $0 != "\(match.game.rawValue):\(match.id)" } ?? false
                (changed ? ScannerSound.review : ScannerSound.forResult(scan)).play()
            case .failure:
                ScannerSound.review.play()
            }
        }
        if expectedAutomaticIdentity != nil, case .failure = result {
            // The server could not verify the preview. Allow the same card to retry.
            rearmAutomaticCapture()
        }
        if let expectedAutomaticIdentity, case .success(let finalResult) = result {
            let identity = finalResult.primary.details.identity
            let finalIdentity = "\(identity.game.rawValue):\(identity.id)"
            if finalIdentity != expectedAutomaticIdentity {
                latestResult = finalResult
                state = .result(finalResult)
                outlineStatus = "The final match changed after correcting the outline. Review it before adding."
                return
            }
        }
        // Keep one failed shutter photo only until this recovery sheet closes.
        // No demo, batch, scoped, server-only or continuous scan can switch games.
        if isShutterPhoto, scanScope == nil, selectedDeckScope == nil, rescueInput == nil,
           case .failure(.noMatch) = result, let session {
            missedPhoto = ScannerMissedPhoto(
                id: requestID, session: session, mode: scanContext.mode, image: image,
                original: originalImage, guide: inputCropRect, intrinsics: cameraIntrinsics,
                issue: captureQuality.primaryIssue
            )
            state = .ready
            if !isSimulator { HapticManager.notification(.warning) }
            return
        }
        apply(
            result,
            automaticCapture: expectedAutomaticIdentity != nil,
            manualMatchImage: source == .livePreview ? nil : image,
            rescueInput: rescueInput
        )
    }

    func scan(
        imageData: Data,
        source: ScanInvocationKind = .importedPhoto,
        presentsBinderReview: Bool = true
    ) async {
        guard let image = Self.makeCGImage(from: imageData) else {
            state = .error("Unable to decode the selected scanner image.")
            return
        }
        if captureMode == .binder {
            await scanBinderPage(image: image, presentsReview: presentsBinderReview, source: source)
        } else {
            await scan(image: image, source: source)
        }
    }

    func scanCurrentCaptureMode(image: CGImage, isDemo: Bool = false) async {
        if captureMode == .binder {
            await scanBinderPage(image: image, isDemo: isDemo)
        } else {
            await scan(image: image, isDemo: isDemo)
        }
    }

    func scanBinderPage(
        image: CGImage,
        presentsReview: Bool = true,
        source: ScanInvocationKind = .importedPhoto,
        originalImage: CGImage? = nil,
        inputCropRect: CGRect? = nil,
        protectedRect: CGRect? = nil,
        cameraIntrinsics: ScannerCameraIntrinsics? = nil,
        isDemo: Bool = false
    ) async {
        guard let context else {
            state = .error("Scanner context unavailable.")
            return
        }
        if !isDemo, context.enginePreference != .localOnly, !context.serverConfiguration.isOnDevice, context.authToken == nil {
            state = .error(CardScannerError.missingAuthToken.errorDescription ?? "Not authenticated")
            return
        }

        cancelFinalCapture()
        let requestID = finalCaptureID
        let session = environmentStore?.sessionIdentity
        isProcessingPhoto = true
        state = .processing
        defer { if finalCaptureID == requestID { isProcessingPhoto = false; geometryTask = nil } }

        await awaitRecognitionPreparation()
        guard captureIsCurrent(requestID, session: session) else { return }

        var scanContext = context
        if isDemo { scanContext.enginePreference = .localOnly; scanContext.saveDebugCapture = false }
        let diagnostics = ScannerDevModeStore.isEnabled ? ScanDiagnostics() : nil
        scanContext.diagnostics = diagnostics
        scanContext.cameraIntrinsics = cameraIntrinsics
        let captureQuality = diagnostics.map { _ in
            ScannerCaptureQualityAnalyzer.analyze(image: image, intrinsics: cameraIntrinsics)
        }
        do {
            let geometry = try await captureGeometry(image: image, context: scanContext, source: source, isDemo: isDemo)
            guard captureIsCurrent(requestID, session: session) else { return }
            scanContext.hasExternalGeometry = geometry != nil
            let result = try await binderPageScanner.scan(
                image: image,
                context: scanContext,
                protectedRect: protectedRect,
                externalObservations: geometry?.detections.map(\.observation)
            )
            guard captureIsCurrent(requestID, session: session) else { return }
            recordBinderPageForDevMode(
                page: image,
                original: originalImage,
                inputCropRect: inputCropRect,
                result: result,
                error: nil,
                source: source,
                mode: scanContext.mode,
                diagnostics: diagnostics,
                captureQuality: captureQuality
            )
            let scannedPageNumber = nextBinderPageNumber
            let record = BinderPageRecord(result: result, pageNumber: scannedPageNumber)
            if let existingIndex = binderPages.firstIndex(where: { $0.pageNumber == scannedPageNumber }) {
                binderPages[existingIndex] = record
            } else {
                binderPages.append(record)
                binderPages.sort { $0.pageNumber < $1.pageNumber }
            }
            hasCompletedScanInCurrentSession = true
            nextBinderPageNumber = max(
                scannedPageNumber + 1,
                (binderPages.map(\.pageNumber).max() ?? 0) + 1
            )
            if binderPages.count > 30 {
                // Full-resolution captures are session-only; bound retained memory by
                // dropping the oldest page after 30 scans.
                binderPages.removeFirst(binderPages.count - 30)
            }
            if presentsReview {
                binderReviewPresentation = BinderReviewPresentation(
                    initialPageIndex: binderPages.firstIndex(where: { $0.pageNumber == scannedPageNumber }) ?? 0
                )
            }
            state = .ready
            if !isSimulator { HapticManager.notification(.success) }
        } catch {
            guard captureIsCurrent(requestID, session: session), !(error is CancellationError) else { return }
            recordBinderPageForDevMode(
                page: image,
                original: originalImage,
                inputCropRect: inputCropRect,
                result: nil,
                error: error,
                source: source,
                mode: context.mode,
                diagnostics: diagnostics,
                captureQuality: captureQuality
            )
            errorMessage = error.localizedDescription
            state = .ready
            if !isSimulator { HapticManager.notification(.error) }
        }
    }

    /// Dev-mode capture of a binder page. `BinderPageScanner` has already
    /// merged each pocket's isolated coordinator collector into `diagnostics`,
    /// retaining the real gate, retrieval, OCR, and final inclusion evidence.
    private func recordBinderPageForDevMode(
        page: CGImage,
        original: CGImage?,
        inputCropRect: CGRect?,
        result: BinderPageScanResult?,
        error: Error?,
        source: ScanInvocationKind,
        mode: ScanMode,
        diagnostics: ScanDiagnostics?,
        captureQuality: ScannerCaptureQualityReport?
    ) {
        guard ScannerDevModeStore.isEnabled else { return }
        let label: String
        if let result {
            let matched = result.detections.filter { $0.status == .matched }.count
            let uncertain = result.detections.filter { $0.status == .uncertain }.count
            let unresolved = result.detections.filter { $0.status == .printingUnresolved }.count
            label = "binderPage: \(result.detections.count) detections, \(matched) matched, "
                + "\(uncertain) uncertain, \(unresolved) printing unresolved"
        } else {
            label = "binderPage error: \(error.map(String.init(describing:)) ?? "unknown")"
        }
        let elapsedMs = (result?.elapsed ?? 0) * 1_000
        let binderDetections = result?.detections.enumerated().map { index, detection in
            RecordedBinderDetection(
                pocketIndex: index,
                status: detection.status.rawValue,
                includedByDefault: detection.isIncluded,
                quad: [
                    detection.quad.topLeft,
                    detection.quad.topRight,
                    detection.quad.bottomRight,
                    detection.quad.bottomLeft,
                ].map { [Double($0.x), Double($0.y)] },
                selectedCardID: detection.selectedCandidate?.details.identity.id,
                selectedCardName: detection.selectedCandidate?.details.identity.name,
                selectedSetCode: detection.selectedCandidate?.details.identity.setCode,
                confidence: detection.selectedCandidate?.confidence.score,
                alternativeCardIDs: detection.candidateOptions.dropFirst().prefix(5).map {
                    $0.details.identity.id
                }
            )
        }
        Task.detached(priority: .utility) {
            await ScannerDevModeStore.shared.record(
                image: page,
                source: source,
                mode: mode,
                elapsedMs: elapsedMs,
                result: nil,
                diagnostics: diagnostics,
                originalImage: original,
                inputCropRect: inputCropRect,
                outcomeLabel: label,
                captureQuality: captureQuality,
                captureMode: .binder,
                binderDetections: binderDetections
            )
        }
    }

    func clearResult() {
        latestResult = nil
        errorMessage = nil
        pendingManualMatchRequest = nil
        if isSimulator {
            state = .error("Card scanning is not supported in the iOS Simulator.")
        } else if AVCaptureDevice.authorizationStatus(for: .video) == .authorized {
            state = .ready
        } else {
            state = .idle
        }
        lastAnalysisDate = .distantPast
    }

    func finishBinderPageReview() {
        binderReviewPresentation = nil
        errorMessage = nil
        if isSimulator {
            state = .error("Card scanning is not supported in the iOS Simulator.")
        } else if AVCaptureDevice.authorizationStatus(for: .video) == .authorized {
            state = .ready
        } else {
            state = .idle
        }
    }

    func reopenBinderReview() {
        guard !binderPages.isEmpty else { return }
        binderReviewPresentation = BinderReviewPresentation(
            initialPageIndex: binderPages.count - 1
        )
    }

    func prepareToRescanBinderPage(_ pageNumber: Int) {
        nextBinderPageNumber = max(1, pageNumber)
        binderReviewPresentation = nil
    }

    func setNextBinderPageNumber(_ pageNumber: Int) {
        nextBinderPageNumber = max(1, min(10_000, pageNumber))
    }

    func binderDestinationID(forPageNumber pageNumber: Int) -> String? {
        switch binderDestinationMode {
        case .oneBinder:
            return selectedBinderID
        case .pageByPage:
            return binderPageDestinationIDs[pageNumber] ?? selectedBinderID
        }
    }

    func setBinderDestinationID(_ binderID: String, forPageNumber pageNumber: Int) {
        binderPageDestinationIDs[pageNumber] = binderID
    }

    func clearBinderSession() {
        cancelFinalCapture()
        binderReviewPresentation = nil
        binderPages.removeAll()
        hasCompletedScanInCurrentSession = false
        selectedBinderID = nil
        binderDestinationMode = .oneBinder
        binderPageDestinationIDs.removeAll()
        nextBinderPageNumber = 1
    }

    func presentSessionResult(_ result: CardScanResult) {
        latestResult = result
        state = .result(result)
    }

    func removeSessionResult(id: CardScanResult.ID) {
        sessionResults.removeAll { $0.id == id }
        addedSessionResultIDs.remove(id)
        rescueSources.removeValue(forKey: id)
        if latestResult?.id == id {
            clearResult()
        }
        Task.detached(priority: .utility) {
            await ScannerStagingStore.shared.remove(id: id)
        }
    }

    func clearSession() {
        cancelFinalCapture()
        sessionResults.removeAll()
        hasCompletedScanInCurrentSession = false
        addedSessionResultIDs.removeAll()
        rescueSources.removeAll()
        rearmAutomaticCapture()
        Task.detached(priority: .utility) {
            await ScannerStagingStore.shared.clear()
        }
    }

    func rearmAutomaticCapture() {
        liveAnalysisLifecycle.invalidate()
        liveGuidance = ScannerLiveGuidance()
        liveConsensus.reset()
        liveMissFeedback = ScannerMissFeedback()
        resetLiveConfirmation()
        lastAnalysisDate = .distantPast
    }

    func selectCandidate(_ candidate: CardScanCandidate, for resultID: CardScanResult.ID) {
        guard !addedSessionResultIDs.contains(resultID) else { return }
        guard let index = sessionResults.firstIndex(where: { $0.id == resultID }) else {
            // A changed final match awaits explicit confirmation before staging.
            if let result = latestResult, result.id == resultID {
                let edited = reviewedResult(result, choosing: candidate)
                latestResult = edited
                state = .result(edited)
            }
            return
        }
        let result = sessionResults[index]
        guard result.primary.id != candidate.id || result.resolution == .nameOnly ||
              result.printingResolutionProvenance == .latestFallback else { return }

        let updatedResult = reviewedResult(result, choosing: candidate)
        sessionResults[index] = updatedResult

        if latestResult?.id == resultID {
            latestResult = updatedResult
            state = .result(updatedResult)
        }
        Task.detached(priority: .utility) {
            await ScannerStagingStore.shared.update(updatedResult)
        }
    }

    // A changed final identity is deliberately left out of the session
    // until the person reviewing it explicitly accepts a candidate.
    func keepReviewedResult(id: CardScanResult.ID, choosing candidate: CardScanCandidate) {
        guard let result = latestResult, result.id == id,
              !sessionResults.contains(where: { $0.id == id }) else { return }
        appendToSession(candidate.id == result.primary.id ? result : reviewedResult(result, choosing: candidate))
    }

    private func reviewedResult(_ result: CardScanResult, choosing candidate: CardScanCandidate) -> CardScanResult {
        let alternatives = ([result.primary] + result.alternatives).filter { $0.id != candidate.id }
        return CardScanResult(
            id: result.id,
            mode: result.mode,
            capturedImage: result.capturedImage,
            primary: candidate,
            alternatives: alternatives,
            resolution: .exactPrinting,
            printingResolutionProvenance: .userSelected,
            elapsed: result.elapsed,
            debugCapture: result.debugCapture,
            debugCaptureError: result.debugCaptureError
        )
    }

    func supportsLocalRetry(_ mode: ScanMode) -> Bool {
        mode != .automatic && mode != selectedMode && coordinator.canScan(mode: mode, preferredEngine: .localOnly)
    }

    func recoverPhoto(_ photo: ScannerMissedPhoto, action: ScannerPhotoRecoveryAction) async {
        guard captureIsCurrent(photo.id, session: photo.session), photo.mode == selectedMode,
              scanScope == nil, selectedDeckScope == nil, captureMode == .card, triggerMode == .manual,
              !isProcessingPhoto else { return }
        missedPhoto = nil
        switch action {
        case .search:
            manualMatchRequest = ScannerManualMatchRequest(image: photo.image, mode: photo.mode)
        case .adjust:
            cropRescueRequest = photo.adjustment
        case .retry(let mode):
            guard supportsLocalRetry(mode) else { return }
            selectedMode = mode
            await scan(
                image: photo.image, source: .photoCapture, originalImage: photo.original,
                inputCropRect: photo.guide, cameraIntrinsics: photo.intrinsics, localRetry: true
            )
        }
    }

    var canSearchForManualMatch: Bool {
        pendingManualMatchRequest != nil
    }

    func presentManualMatchSearch() {
        guard let request = pendingManualMatchRequest else { return }
        errorMessage = nil
        manualMatchRequest = request
    }

    func cancelManualMatchSearch() {
        manualMatchRequest = nil
    }

    func applyManualMatch(_ card: Card, request: ScannerManualMatchRequest) {
        let candidate = CardScanCandidate(
            details: CardDetails(card: card),
            confidence: CardScanConfidence(score: 1, reason: "Selected manually"),
            originatingStrategy: .manual
        )
        let result = CardScanResult(
            mode: request.mode,
            capturedImage: request.image,
            primary: candidate,
            alternatives: [],
            printingResolutionProvenance: .userSelected,
            elapsed: 0
        )
        pendingManualMatchRequest = nil
        manualMatchRequest = nil
        appendToSession(result)
        latestResult = result
        state = .result(result)
        if !isSimulator { HapticManager.notification(.success) }
    }

    func markSessionResultsAdded(_ resultIDs: Set<CardScanResult.ID>) {
        addedSessionResultIDs.formUnion(resultIDs)
        Task.detached(priority: .utility) {
            await ScannerStagingStore.shared.markAdded(resultIDs)
        }
    }

    private func rebuildContext() {
        cancelFinalCapture()
        liveAnalysisLifecycle.invalidate()
        guard let environmentStore else { return }
        context = CardScannerContext(
            mode: selectedMode,
            enginePreference: selectedEngine,
            serverConfiguration: environmentStore.serverConfiguration,
            authToken: environmentStore.authToken,
            showPricing: environmentStore.showPricing,
            saveDebugCapture: saveDebugCapture,
            captureNotes: captureNotes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                ? nil
                : captureNotes.trimmingCharacters(in: .whitespacesAndNewlines),
            setCode: scanScope?.setCode,
            deckScope: selectedDeckScope,
            printingMode: printingMode
        )
        lastAnalysisDate = .distantPast
        // Refreshing options or returning from review must preserve the
        // duplicate lock on the card still sitting under the camera.
        liveMissFeedback.interrupt()
        _ = liveConsensus.observeNoMatch(cardPresent: true)
        resetLiveConfirmation()
    }

    private func handleCapturedPhoto(_ photo: AVCapturePhoto) async {
        defer { isProcessingPhoto = false }
        guard let cgImage = await Self.decodeCapturedPhoto(ScannerCapturedPhoto(photo: photo)) else {
            state = .error("Unable to process captured photo.")
            return
        }
        let fullIntrinsics = Self.cameraIntrinsics(
            from: photo,
            imageSize: CGSize(width: cgImage.width, height: cgImage.height)
        )
        if captureMode == .binder {
            // Crop to what the user could actually see, not just the guide:
            // pocket cards routinely peek past the guide edges and a hard
            // guide crop cut them off. BinderPageScanner re-fits the retained
            // page image to the detected cards afterward, so the extra
            // viewport context doesn't survive into review. Off-screen sensor
            // pixels stay excluded — the raw frame previously fed the
            // detector surroundings the user never framed. The uncropped
            // photo is still preserved for dev mode.
            let cropped = croppedImageAndIntrinsics(
                from: cgImage,
                geometry: previewFrame.map {
                    ScannerGuideGeometry(previewFrame: $0, guideFrame: $0)
                },
                intrinsics: fullIntrinsics
            )
            await scanBinderPage(
                image: cropped.image,
                source: .photoCapture,
                originalImage: cgImage,
                inputCropRect: cropped.cropRect,
                protectedRect: guideRectInViewportNormalized,
                cameraIntrinsics: cropped.intrinsics
            )
        } else {
            let cropped = croppedImageAndIntrinsics(
                from: cgImage,
                geometry: scannerGuideGeometry,
                intrinsics: fullIntrinsics
            )
            await scan(
                image: cropped.image,
                source: .photoCapture,
                originalImage: cgImage,
                inputCropRect: cropped.cropRect,
                cameraIntrinsics: cropped.intrinsics
            )
        }
    }

    private func apply(
        _ result: Result<CardScanResult, CardScannerError>,
        automaticCapture: Bool,
        manualMatchImage: CGImage? = nil,
        rescueInput: ScannerCropRescueRequest? = nil
    ) {
        switch result {
        case .success(let scanResult):
            if let rescueInput {
                rescueSources[scanResult.id] = ScannerCropRescueRequest(
                    image: rescueInput.image,
                    initialQuad: rescueInput.initialQuad,
                    sourceResultID: scanResult.id,
                    isDemo: rescueInput.isDemo
                )
            }
            appendToSession(scanResult)
            if automaticallyPresentsResults && !automaticCapture {
                latestResult = scanResult
                state = .result(scanResult)
            } else if isSimulator {
                state = .error("Card scanning is not supported in the iOS Simulator.")
            } else {
                state = .ready
            }
            if !isSimulator { HapticManager.notification(.success) }
        case .failure(let error):
            switch error {
            case .noMatch, .rejectedInput, .degenerateInput:
                pendingManualMatchRequest = manualMatchImage.map {
                    ScannerManualMatchRequest(image: $0, mode: selectedMode)
                }
            default:
                pendingManualMatchRequest = nil
            }
            let canRescue: Bool
            switch error {
            case .noMatch, .rejectedInput: canRescue = true
            default: canRescue = false
            }
            if let rescueInput,
               canRescue,
               ScannerDevModeStore.isCropRescueEnabled {
                errorMessage = nil
                cropRescueRequest = rescueInput
                state = .ready
                if !isSimulator { HapticManager.notification(.warning) }
                return
            }
            errorMessage = error.errorDescription ?? error.localizedDescription
            state = .ready
            if !isSimulator { HapticManager.notification(.error) }
        }
    }

    func prepareCropRescue(for resultID: CardScanResult.ID) {
        guard ScannerDevModeStore.isCropRescueEnabled,
              let request = rescueSources[resultID] else { return }
        latestResult = nil
        state = .ready
        cropRescueRequest = request
    }

    func canRescueCrop(for resultID: CardScanResult.ID) -> Bool {
        ScannerDevModeStore.isCropRescueEnabled && rescueSources[resultID] != nil
    }

    func cancelCropRescue() {
        cropRescueRequest = nil
    }

    func retryCropRescue(_ request: ScannerCropRescueRequest, quad: ScannerCropQuad) async {
        guard quad.isValid,
              let crop = CardCropper(detector: nil).makeNormalizedCrop(
                from: request.image,
                observation: quad.visionObservation
              )
        else {
            errorMessage = "The adjusted corners overlap or do not enclose enough of the card."
            return
        }

        cropRescueRequest = nil
        if let sourceResultID = request.sourceResultID {
            removeSessionResult(id: sourceResultID)
        }
        await scan(
            image: crop,
            source: .importedPhoto,
            originalImage: request.image,
            allowsCropRescue: false,
            manualCropQuad: quad,
            isDemo: request.isDemo,
            localRetry: request.localRetry
        )
    }

    private func handleCaptureFailure(_ error: Error) async {
        isProcessingPhoto = false
        errorMessage = error.localizedDescription
        if !isSimulator, AVCaptureDevice.authorizationStatus(for: .video) == .authorized {
            state = .ready
        } else {
            state = .idle
        }
    }

    private func consumeLiveFrame(_ frame: ScannerCameraFrame) async {
        guard !isSimulator, liveAnalysisLifecycle.isActive else { return }
        let generation = liveAnalysisLifecycle.generation

        // A presented result or binder review covers the preview — idle
        // analysis delivery for its duration. The overlay properties' didSet
        // also syncs this event-driven; the per-frame call here is the
        // belt-and-braces path.
        let overlayCovered = isOverlayCoveringPreview
        cameraController.setIdle(cameraThrottle.noteOverlay(overlayCovered))
        if overlayCovered { return }

        guard !isPhotoImportActive else { return }
        guard captureMode == .card else { return }
        guard case .ready = state else { return }
        guard !isAnalyzingFrame else { return }
        guard !isProcessingPhoto else { return }

        let liveContext: CardScannerContext?
        if triggerMode == .automatic, !isSessionFull,
           let context,
           context.serverConfiguration.isOnDevice || context.authToken != nil,
           (!ScannerPerfOptions.isWarmStartEnabled || preparedRecognitionKeys.contains(
               RecognitionPreparationKey(mode: context.mode, engine: context.enginePreference)
           )),
           coordinator.supportsLiveScanning(
               for: context.mode,
               preferredEngine: context.enginePreference
           ) {
            liveContext = context
        } else {
            liveContext = nil
        }

        let now = Date()
        let schedule = ScannerFrameAnalysisSchedule.decide(
            automaticRecognitionAvailable: liveContext != nil,
            secondsSinceQuality: now.timeIntervalSince(lastQualityAnalysisDate),
            secondsSinceRecognition: now.timeIntervalSince(lastAnalysisDate),
            qualityInterval: qualityAnalysisInterval,
            recognitionInterval: liveContext == nil ? 1.0 : analysisInterval
        )
        if schedule.analyzesQualityOnly {
            lastQualityAnalysisDate = now
            if let quality = await Self.analyzeLiveQuality(
                frame,
                guideGeometry: scannerGuideGeometry
            ), !Task.isCancelled, liveAnalysisLifecycle.accepts(generation) {
                latestCaptureQuality = quality
                liveGuidance.observe(quality.liveIssue)
            }
        }

        guard !Task.isCancelled, liveAnalysisLifecycle.accepts(generation),
              schedule.runsRecognition, let context = liveContext else { return }

        isAnalyzingFrame = true
        lastAnalysisDate = now
        // The full recognition path also returns capture quality, so it
        // satisfies both clocks without a redundant quality-only pass.
        lastQualityAnalysisDate = now
        defer { isAnalyzingFrame = false }

        var scanContext = context
        let diagnostics = ScannerDevModeStore.isEnabled ? ScanDiagnostics() : nil
        scanContext.diagnostics = diagnostics

        // Awaited, not detached-and-forgotten: the consumer loop stays
        // suspended here, which is what lets the camera stream shed frames.
        let analysis = await Self.analyzeLiveFrame(
            frame,
            context: scanContext,
            guideGeometry: scannerGuideGeometry,
            coordinator: coordinator,
            recordsDevMode: diagnostics != nil
        )
        guard let analysis, !Task.isCancelled, liveAnalysisLifecycle.accepts(generation) else { return }
        latestCaptureQuality = analysis.captureQuality
        liveGuidance.observe(analysis.captureQuality.liveIssue)
        guard captureMode == .card, triggerMode == .automatic, !isSessionFull else { return }

        switch analysis.result {
        case .success(let scanResult):
            liveMissFeedback.interrupt()
            cameraController.setIdle(cameraThrottle.noteAnalysis(cardVisible: true))
            await handleLiveSuccess(scanResult, image: analysis.image, quality: analysis.captureQuality)
        case .failure:
            cameraController.setIdle(cameraThrottle.noteAnalysis(cardVisible: analysis.cardPresent))
            _ = liveConsensus.observeNoMatch(cardPresent: analysis.cardPresent)
            if case .failure(.noMatch) = analysis.result {
                liveMissFeedback.observeMiss(
                    cardPresent: analysis.cardPresent, wellFramed: analysis.captureQuality.allPass
                )?.play()
            } else {
                liveMissFeedback.interrupt()
            }
            resetLiveConfirmation()
        }
    }

    // The result is an immutable value snapshot (including immutable CGImage
    // storage). It is published only after the visibility generation check.
    nonisolated private struct LiveFrameAnalysis: @unchecked Sendable {
        let image: CGImage
        let result: Result<CardScanResult, CardScannerError>
        let captureQuality: ScannerCaptureQualityReport
        /// Whether anything card-shaped was in the frame — a no-match on an
        /// unrecognized card must not idle the camera under the user's hands.
        let cardPresent: Bool
    }

    /// Explicitly leave the caller's actor under Approachable Concurrency.
    /// The retained pixel buffer is read only; the serial consumer owns its lifetime.
    @concurrent
    nonisolated private static func analyzeLiveFrame(
        _ frame: ScannerCameraFrame,
        context: CardScannerContext,
        guideGeometry: ScannerGuideGeometry?,
        coordinator: CardScannerCoordinator,
        recordsDevMode: Bool
    ) async -> LiveFrameAnalysis? {
        guard !Task.isCancelled, let cgImage = makeCGImage(from: frame.pixelBuffer) else { return nil }
        let framedImage = Self.liveAnalysisImage(guideGeometry.flatMap {
            ScannerGuideCropper().crop(cgImage, using: $0)
        } ?? cgImage)
        let captureQuality = ScannerCaptureQualityAnalyzer.analyze(image: framedImage)
        let scanStarted = Date()
        let result = await coordinator.scan(image: framedImage, context: context, source: .livePreview)
        if recordsDevMode {
            let elapsedMs = Date().timeIntervalSince(scanStarted) * 1_000
            await ScannerDevModeStore.shared.record(
                image: framedImage,
                source: .livePreview,
                mode: context.mode,
                elapsedMs: elapsedMs,
                result: result,
                diagnostics: context.diagnostics,
                captureQuality: captureQuality
            )
        }
        let cardPresent: Bool
        switch result {
        case .success:
            cardPresent = true
        case .failure(.noMatch):
            // Reuse the rectangle already found by capture-quality analysis.
            // Only pay for the presence-only Vision request when that pass
            // could not find a plausible card boundary.
            cardPresent = captureQuality.fillRatio != nil || cardLikelyPresent(in: framedImage)
        case .failure:
            // Transient errors say nothing about the viewfinder; don't let
            // them accumulate toward idling the camera.
            cardPresent = true
        }
        return LiveFrameAnalysis(
            image: framedImage,
            result: result,
            captureQuality: captureQuality,
            cardPresent: cardPresent
        )
    }

    @concurrent
    nonisolated private static func analyzeLiveQuality(
        _ frame: ScannerCameraFrame,
        guideGeometry: ScannerGuideGeometry?
    ) async -> ScannerCaptureQualityReport? {
        guard !Task.isCancelled, let image = makeCGImage(from: frame.pixelBuffer) else { return nil }
        let framed = Self.liveAnalysisImage(guideGeometry.flatMap { ScannerGuideCropper().crop(image, using: $0) } ?? image)
        return ScannerCaptureQualityAnalyzer.analyze(image: framed)
    }

    /// Cheap presence-only check (~5ms document segmentation): is anything
    /// card-shaped in the frame at all? Feeds the idle throttle, never the
    /// recognition pipeline.
    nonisolated private static func cardLikelyPresent(in image: CGImage) -> Bool {
        let request = VNDetectDocumentSegmentationRequest()
        try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        return (request.results ?? []).contains { $0.confidence >= 0.3 }
    }

    func isModeSupported(_ mode: ScanMode) -> Bool {
        coordinator.canScan(mode: mode, preferredEngine: selectedEngine)
    }

    func supportsLivePreview(_ mode: ScanMode) -> Bool {
        guard captureMode == .card else { return false }
        guard triggerMode == .automatic else { return false }
        return coordinator.supportsLiveScanning(for: mode, preferredEngine: selectedEngine)
    }

    private func normalizeSelectedEngine() {
        guard !selectedEngine.supports(selectedMode) else { return }
        if selectedEngine != .automatic {
            selectedEngine = .automatic
        }
    }

    /// The HEIF container encode plus full decode + 2048 px downsample of a
    /// sensor still is 100–500 ms of CPU. `@concurrent` runs it on the
    /// concurrent executor so the shutter press never freezes the preview — a
    /// nonisolated *synchronous* method would still execute on the caller's
    /// main actor.
    @concurrent
    private nonisolated static func decodeCapturedPhoto(_ capture: ScannerCapturedPhoto) async -> CGImage? {
        guard let data = capture.photo.fileDataRepresentation() else { return nil }
        return makeCGImage(from: data)
    }

    private var scannerGuideGeometry: ScannerGuideGeometry? {
        guard let previewFrame, let guideFrame else { return nil }
        return ScannerGuideGeometry(previewFrame: previewFrame, guideFrame: guideFrame)
    }

    private func guideCroppedImage(from image: CGImage) -> CGImage {
        guard let scannerGuideGeometry else { return image }
        return ScannerGuideCropper().crop(image, using: scannerGuideGeometry) ?? image
    }

    private func croppedImageAndIntrinsics(
        from image: CGImage,
        geometry: ScannerGuideGeometry?,
        intrinsics: ScannerCameraIntrinsics?
    ) -> (image: CGImage, intrinsics: ScannerCameraIntrinsics?, cropRect: CGRect) {
        guard let geometry,
              let rect = ScannerGuideCropper().imageCropRect(
                imageSize: CGSize(width: image.width, height: image.height),
                geometry: geometry
              ),
              let cropped = image.cropping(to: rect)
        else { return (image, intrinsics, CGRect(x: 0, y: 0, width: image.width, height: image.height)) }
        let adjusted = intrinsics.map {
            ScannerCameraIntrinsics(
                fx: $0.fx,
                fy: $0.fy,
                cx: $0.cx - rect.minX,
                cy: $0.cy - rect.minY
            )
        }
        return (cropped, adjusted, rect)
    }

    /// Crops the sensor image to the full visible preview instead of the
    /// guide, by treating the viewport itself as the guide rect.
    private func viewportCroppedImage(from image: CGImage) -> CGImage {
        guard let previewFrame else { return image }
        let geometry = ScannerGuideGeometry(previewFrame: previewFrame, guideFrame: previewFrame)
        return ScannerGuideCropper().crop(image, using: geometry) ?? image
    }

    /// The framing guide expressed in the viewport-cropped image's
    /// Vision-normalized space (bottom-left origin). The viewport crop is
    /// exactly the preview's visible content, so view-space fractions map
    /// linearly onto it. Nil when either frame is unknown.
    private var guideRectInViewportNormalized: CGRect? {
        guard let previewFrame, let guideFrame,
              previewFrame.width > 0, previewFrame.height > 0
        else { return nil }
        let visible = guideFrame.intersection(previewFrame)
        guard !visible.isNull, visible.width > 1, visible.height > 1 else { return nil }
        let x = (visible.minX - previewFrame.minX) / previewFrame.width
        let topY = (visible.minY - previewFrame.minY) / previewFrame.height
        let width = visible.width / previewFrame.width
        let height = visible.height / previewFrame.height
        return CGRect(x: x, y: 1 - topY - height, width: width, height: height)
    }

    private func handleLiveSuccess(
        _ result: CardScanResult, image: CGImage, quality: ScannerCaptureQualityReport
    ) async {
        let identity = result.primary.details.identity
        let key = "\(identity.game.rawValue):\(identity.id)"

        let frame = LiveScanFrame(
            key: key, payload: (result: result, image: image),
            resolved: result.resolution == .exactPrinting && result.printingResolutionProvenance != .latestFallback,
            quality: quality, confidence: result.primary.confidence.score
        )
        switch liveConsensus.observe(
            key: key, title: identity.name, family: identity.recognitionFamilyID
        ) {
        case .pending(let count, let required):
            pendingFrame = count == 1 ? frame : frame.best(including: pendingFrame)
            liveCandidateName = identity.name
            liveConfirmationCount = count
            liveConfirmationRequired = required
            state = .ready
        case .accepted:
            let confirmed = frame.best(including: pendingFrame).payload
            liveMissFeedback = ScannerMissFeedback()
            resetLiveConfirmation()
            if let context, outlineMode.permitsUpload(isOnDevice: context.serverConfiguration.isOnDevice,
                hasToken: context.authToken?.isEmpty == false, engine: context.enginePreference, source: .photoCapture) {
                // Freeze just the confirmed frame. Periodic preview analysis
                // never uploads; its final card passes through the same
                // validated geometry/crop/recognition path as a shutter photo.
                await scan(image: confirmed.image, source: .photoCapture, expectedAutomaticIdentity: key)
                return
            }
            appendToSession(confirmed.result)
            ScannerSound.forResult(confirmed.result).play()
            state = .ready
            if !isSimulator { HapticManager.notification(.success) }
        case .duplicateSuppressed, .cleared:
            resetLiveConfirmation()
            state = .ready
        }
    }

    private func appendToSession(_ result: CardScanResult) {
        sessionResults.append(result)
        hasCompletedScanInCurrentSession = true
        let excess = sessionResults.count - ScannerStagingStore.maxStagedScans
        if excess > 0 {
            let removedIDs = Set(sessionResults.prefix(excess).map(\.id))
            sessionResults.removeFirst(excess)
            addedSessionResultIDs.subtract(removedIDs)
        }
        // The store applies the same 100-scan cap on its side.
        Task.detached(priority: .utility) {
            await ScannerStagingStore.shared.stage(result)
        }
    }

    private func resetLiveConfirmation() {
        pendingFrame = nil
        liveCandidateName = nil
        liveConfirmationCount = 0
        liveConfirmationRequired = 2
    }

    nonisolated private static func liveAnalysisImage(_ image: CGImage) -> CGImage {
        let scale = min(1, 1_280 / CGFloat(max(image.width, image.height)))
        guard scale < 1,
              let context = CGContext(
                data: nil, width: max(1, Int(CGFloat(image.width) * scale)),
                height: max(1, Int(CGFloat(image.height) * scale)),
                bitsPerComponent: 8, bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
              ) else { return image }
        context.interpolationQuality = .high
        context.draw(image, in: CGRect(x: 0, y: 0, width: context.width, height: context.height))
        return context.makeImage() ?? image
    }

    nonisolated private static func makeCGImage(from data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2_048
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    @concurrent
    nonisolated private static func captureQuality(
        image: CGImage,
        intrinsics: ScannerCameraIntrinsics?
    ) async -> ScannerCaptureQualityReport {
        ScannerCaptureQualityAnalyzer.analyze(image: image, intrinsics: intrinsics)
    }

    @concurrent
    nonisolated private static func makeCropRescueRequest(
        image: CGImage,
        sourceResultID: CardScanResult.ID?,
        isDemo: Bool = false
    ) async -> ScannerCropRescueRequest {
        let observations = try? CardCropper(detector: nil).detectRectangles(in: image)
        let observation = observations.flatMap {
            CardCropper.preferredObservation(from: $0)
        }
        let quad = observation.map(ScannerCropQuad.init(observation:))
            ?? ScannerCropQuad.centered(
                in: CGSize(width: image.width, height: image.height)
            )
        return ScannerCropRescueRequest(
            image: image,
            initialQuad: quad,
            sourceResultID: sourceResultID,
            isDemo: isDemo
        )
    }

    nonisolated private static func cameraIntrinsics(
        from photo: AVCapturePhoto,
        imageSize: CGSize
    ) -> ScannerCameraIntrinsics? {
        guard let calibration = photo.cameraCalibrationData else { return nil }
        let reference = calibration.intrinsicMatrixReferenceDimensions
        guard reference.width > 0, reference.height > 0 else { return nil }
        let matrix = calibration.intrinsicMatrix
        let raw = ScannerCameraIntrinsics(
            fx: CGFloat(matrix.columns.0.x),
            fy: CGFloat(matrix.columns.1.y),
            cx: CGFloat(matrix.columns.2.x),
            cy: CGFloat(matrix.columns.2.y)
        )
        let orientationRaw = (photo.metadata[String(kCGImagePropertyOrientation)] as? NSNumber)?.uint32Value
        let orientation = orientationRaw.flatMap(CGImagePropertyOrientation.init(rawValue:)) ?? .up
        let oriented: (intrinsics: ScannerCameraIntrinsics, size: CGSize)
        switch orientation {
        case .up:
            oriented = (raw, reference)
        case .down:
            oriented = (
                ScannerCameraIntrinsics(
                    fx: raw.fx,
                    fy: raw.fy,
                    cx: reference.width - raw.cx,
                    cy: reference.height - raw.cy
                ),
                reference
            )
        case .right:
            oriented = (
                ScannerCameraIntrinsics(
                    fx: raw.fy,
                    fy: raw.fx,
                    cx: reference.height - raw.cy,
                    cy: raw.cx
                ),
                CGSize(width: reference.height, height: reference.width)
            )
        case .left:
            oriented = (
                ScannerCameraIntrinsics(
                    fx: raw.fy,
                    fy: raw.fx,
                    cx: raw.cy,
                    cy: reference.width - raw.cx
                ),
                CGSize(width: reference.height, height: reference.width)
            )
        default:
            // Back-camera stills are not mirrored. Avoid applying an
            // unverified mirrored calibration if a future capture route is.
            return nil
        }
        let scaleX = imageSize.width / oriented.size.width
        let scaleY = imageSize.height / oriented.size.height
        let intrinsics = ScannerCameraIntrinsics(
            fx: oriented.intrinsics.fx * scaleX,
            fy: oriented.intrinsics.fy * scaleY,
            cx: oriented.intrinsics.cx * scaleX,
            cy: oriented.intrinsics.cy * scaleY
        )
        return intrinsics.isUsable ? intrinsics : nil
    }

    nonisolated private static func makeCGImage(from sampleBuffer: CMSampleBuffer) -> CGImage? {
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return nil }
        return makeCGImage(from: pixelBuffer)
    }

    nonisolated private static func makeCGImage(from pixelBuffer: CVPixelBuffer) -> CGImage? {
        var cgImage: CGImage?
        let status = VTCreateCGImageFromCVPixelBuffer(pixelBuffer, options: nil, imageOut: &cgImage)
        if status == kCVReturnSuccess, let cgImage {
            return cgImage
        }
        return nil
    }
}
