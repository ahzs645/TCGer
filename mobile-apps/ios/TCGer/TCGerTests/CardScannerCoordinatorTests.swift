import XCTest
@testable import TCGer

@MainActor
final class CardScannerCoordinatorTests: XCTestCase {
    /// The staging tray persists in the app container across view models —
    /// and therefore across tests and test *runs* on a reused simulator.
    /// Without this purge, a previous test's staged scan is asynchronously
    /// restored into a later test's fresh view model whenever the scheduler
    /// interleaves that way, and session assertions flake.
    override func setUp() async throws {
        try await super.setUp()
        await ScannerStagingStore.shared.clear()
    }

    func testPrimaryWarmUpOnlyPreparesFirstEligibleRecognitionStrategy() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .noMatch,
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .mlDetector,
                    behavior: .noMatch,
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .serverHash,
                    behavior: .noMatch,
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        await coordinator.warmUpPrimary(for: .pokemon, preferredEngine: .automatic)

        XCTAssertEqual(recorder.warmUpKinds, [.mlDetector])
        XCTAssertTrue(recorder.kinds.isEmpty)
    }

    func testManualCropRescueOnlyAppearsWhenDeveloperOptionEnabled() async {
        let defaults = UserDefaults.standard
        defaults.removeObject(forKey: ScannerDevModeStore.cropRescueEnabledDefaultsKey)
        defer {
            defaults.removeObject(forKey: ScannerDevModeStore.cropRescueEnabledDefaultsKey)
        }

        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .noMatch,
                    recorder: ScanInvocationRecorder()
                )
            ],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment)

        await viewModel.scan(image: ScannerTestImage.solid())

        XCTAssertNil(viewModel.cropRescueRequest)
        XCTAssertNotNil(viewModel.errorMessage)
        XCTAssertFalse(viewModel.hasCompletedScanInCurrentSession)

        defaults.set(true, forKey: ScannerDevModeStore.cropRescueEnabledDefaultsKey)
        await viewModel.scan(image: ScannerTestImage.solid())

        XCTAssertNotNil(viewModel.cropRescueRequest)
        XCTAssertNil(viewModel.errorMessage)
        XCTAssertFalse(viewModel.hasCompletedScanInCurrentSession)
    }

    func testEnvironmentChoosesRecognitionEngineForRegularScans() {
        let viewModel = CardScannerViewModel(
            coordinator: CardScannerCoordinator(strategies: [], apiService: APIService())
        )
        let environment = EnvironmentStore()

        environment.serverConfiguration = .onDevice
        viewModel.selectedEngine = .serverEmbedding
        viewModel.updateEnvironment(environment)

        XCTAssertEqual(viewModel.selectedEngine, .localOnly)

        environment.serverConfiguration = ServerConfiguration(baseURL: "https://example.com")
        viewModel.updateEnvironment(environment)

        XCTAssertEqual(viewModel.selectedEngine, .automatic)
    }

    func testPhotoImportCanRecognizeWithoutPreparingTheCamera() async {
        let coordinator = CardScannerCoordinator(
            strategies: [StubScanStrategy(
                kind: .artworkFingerprint,
                behavior: .match(cardID: "photo-card"),
                recorder: ScanInvocationRecorder()
            )],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment, prepareCamera: false)
        viewModel.setAutomaticallyPresentsResults(true)

        guard case .idle = viewModel.state else {
            return XCTFail("Photo entry must not initialize the camera or require camera access")
        }
        await viewModel.scan(image: ScannerTestImage.solid())

        XCTAssertEqual(viewModel.latestResult?.primary.details.identity.id, "photo-card")
        XCTAssertEqual(viewModel.sessionResults.count, 1)
        XCTAssertFalse(viewModel.cameraController.isPhotoCaptureReady)
    }

    func testSuccessfulManualScanStaysInSessionByDefault() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .match(cardID: "session-card"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment)

        await viewModel.scan(image: ScannerTestImage.solid())

        XCTAssertEqual(viewModel.sessionResults.map(\.primary.details.identity.id), ["session-card"])
        XCTAssertTrue(viewModel.hasCompletedScanInCurrentSession)
        XCTAssertNil(viewModel.latestResult)

        viewModel.clearSession()

        XCTAssertFalse(viewModel.hasCompletedScanInCurrentSession)
    }

    func testSuccessfulManualScanCanAutomaticallyPresentResult() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .match(cardID: "presented-card"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.setAutomaticallyPresentsResults(true)
        viewModel.updateEnvironment(environment)

        await viewModel.scan(image: ScannerTestImage.solid())

        XCTAssertEqual(viewModel.sessionResults.map(\.primary.details.identity.id), ["presented-card"])
        XCTAssertEqual(viewModel.latestResult?.primary.details.identity.id, "presented-card")
    }

    func testContinuousFinalCaptureKeepsCameraOpenEvenWithAutoOpenEnabled() async {
        let strategy = StubScanStrategy(
            kind: .artworkFingerprint, supportsLiveScanning: true,
            behavior: .match(cardID: "stand"), recorder: ScanInvocationRecorder()
        )
        let model = CardScannerViewModel(
            coordinator: CardScannerCoordinator(strategies: [strategy], apiService: APIService()),
            restoresStagedSession: false
        )
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        model.updateEnvironment(environment, prepareCamera: false)
        model.triggerMode = .automatic
        model.setAutomaticallyPresentsResults(true)
        await model.scan(image: ScannerTestImage.solid(), expectedAutomaticIdentity: "pokemon:stand")
        XCTAssertEqual(model.sessionResults.map(\.primary.details.identity.id), ["stand"])
        XCTAssertNil(model.latestResult)
    }

    func testMatchingNameNeedsExplicitPrintingChoiceBeforeBulkAdd() {
        let model = CardScannerViewModel(restoresStagedSession: false)
        let primary = CardScanCandidate(
            details: CardDetails(
                identity: CardIdentity(id: "sv01-114", name: "Lucario", game: .pokemon,
                                       setCode: "sv01", setName: nil, collectorNumber: "114"),
                rarity: nil, imageURL: nil, price: nil
            ),
            confidence: .low, originatingStrategy: .mlDetector
        )
        let scan = CardScanResult(
            mode: .pokemon, capturedImage: ScannerTestImage.solid(), primary: primary,
            alternatives: [], resolution: .nameOnly, printingResolutionProvenance: .unresolved, elapsed: 0
        )
        model.presentSessionResult(scan)
        XCTAssertTrue(model.sessionResults.isEmpty)
        model.keepReviewedResult(id: scan.id, choosing: primary)
        model.keepReviewedResult(id: scan.id, choosing: primary)
        XCTAssertEqual(model.sessionResults.count, 1)
        XCTAssertTrue(model.addableSessionResultIDs.isEmpty)
        model.selectCandidate(primary, for: scan.id)
        XCTAssertEqual(model.addableSessionResultIDs, [scan.id])
        XCTAssertEqual(model.latestResult?.printingResolutionProvenance, .userSelected)
        XCTAssertEqual(model.sessionResults.first?.alternatives.count, 0)
        model.markSessionResultsAdded([scan.id])
        XCTAssertTrue(model.addableSessionResultIDs.isEmpty)
    }

    func testSessionCandidateCorrectionPersistsAndKeepsOriginalAsAlternative() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .match(cardID: "original-card"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment)

        await viewModel.scan(image: ScannerTestImage.solid())
        guard let originalResult = viewModel.sessionResults.first else {
            return XCTFail("Expected a scan result in the session")
        }
        viewModel.presentSessionResult(originalResult)

        let correctedCandidate = CardScanCandidate(
            details: CardDetails(
                identity: CardIdentity(
                    id: "corrected-card",
                    name: "Corrected Card",
                    game: .pokemon,
                    setCode: "ME05",
                    setName: "Mega Evolution"
                ),
                rarity: nil,
                imageURL: nil,
                price: nil
            ),
            confidence: CardScanConfidence(score: 0.88, reason: "alternative"),
            originatingStrategy: .artworkFingerprint
        )

        viewModel.selectCandidate(correctedCandidate, for: originalResult.id)

        XCTAssertEqual(viewModel.sessionResults.first?.primary.details.identity.id, "corrected-card")
        XCTAssertEqual(viewModel.latestResult?.primary.details.identity.id, "corrected-card")
        XCTAssertEqual(
            viewModel.sessionResults.first?.alternatives.map(\.details.identity.id),
            ["original-card"]
        )
    }

    func testRemovingSessionResultAlsoClearsAddedState() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .match(cardID: "added-card"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment)

        await viewModel.scan(image: ScannerTestImage.solid())
        guard let resultID = viewModel.sessionResults.first?.id else {
            return XCTFail("Expected a scan result in the session")
        }

        viewModel.markSessionResultsAdded([resultID])
        viewModel.removeSessionResult(id: resultID)

        XCTAssertTrue(viewModel.sessionResults.isEmpty)
        XCTAssertTrue(viewModel.addedSessionResultIDs.isEmpty)
    }

    func testManualTriggerModeDisablesLivePreviewWithoutDisablingPhotoScan() {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .mlDetector,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "live-card"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)

        XCTAssertEqual(viewModel.triggerMode, .manual)
        XCTAssertFalse(viewModel.supportsLivePreview(.pokemon))

        viewModel.triggerMode = .automatic

        XCTAssertTrue(viewModel.supportsLivePreview(.pokemon))

        viewModel.triggerMode = .manual

        XCTAssertFalse(viewModel.supportsLivePreview(.pokemon))
        XCTAssertTrue(viewModel.isModeSupported(.pokemon))
    }

    func testBinderScanCanDeferReviewUntilBulkImportFinishes() async {
        let coordinator = CardScannerCoordinator(
            strategies: [],
            apiService: APIService()
        )
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment)
        viewModel.captureMode = .binder

        await viewModel.scanBinderPage(
            image: ScannerTestImage.solid(),
            presentsReview: false
        )

        XCTAssertEqual(viewModel.binderPagesScanned, 1)
        XCTAssertNil(viewModel.binderReviewPresentation)

        viewModel.reopenBinderReview()

        XCTAssertNotNil(viewModel.binderReviewPresentation)
    }

    func testBinderRescanReplacesPhysicalPageAndContinuesPagination() async {
        let coordinator = CardScannerCoordinator(strategies: [], apiService: APIService())
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        viewModel.updateEnvironment(environment)
        viewModel.captureMode = .binder

        await viewModel.scanBinderPage(image: ScannerTestImage.solid(), presentsReview: false)
        viewModel.prepareToRescanBinderPage(1)
        await viewModel.scanBinderPage(image: ScannerTestImage.solid(), presentsReview: false)

        XCTAssertEqual(viewModel.binderPages.map(\.pageNumber), [1])
        XCTAssertEqual(viewModel.nextBinderPageNumber, 2)

        viewModel.setNextBinderPageNumber(7)
        await viewModel.scanBinderPage(image: ScannerTestImage.solid(), presentsReview: false)

        XCTAssertEqual(viewModel.binderPages.map(\.pageNumber), [1, 7])
        XCTAssertEqual(viewModel.nextBinderPageNumber, 8)
    }

    func testBinderDestinationCanBeSharedOrChosenPerPageForTheSession() {
        let coordinator = CardScannerCoordinator(strategies: [], apiService: APIService())
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        viewModel.selectedBinderID = "session-binder"

        XCTAssertEqual(viewModel.binderDestinationMode, .oneBinder)
        XCTAssertEqual(viewModel.binderDestinationID(forPageNumber: 1), "session-binder")
        XCTAssertEqual(viewModel.binderDestinationID(forPageNumber: 2), "session-binder")

        viewModel.binderDestinationMode = .pageByPage
        viewModel.setBinderDestinationID("first-page-binder", forPageNumber: 1)
        viewModel.setBinderDestinationID("second-page-binder", forPageNumber: 2)

        XCTAssertEqual(viewModel.binderDestinationID(forPageNumber: 1), "first-page-binder")
        XCTAssertEqual(viewModel.binderDestinationID(forPageNumber: 2), "second-page-binder")
        XCTAssertEqual(viewModel.binderDestinationID(forPageNumber: 3), "session-binder")
    }

    func testClearingBinderSessionResetsDestinationChoices() {
        let coordinator = CardScannerCoordinator(strategies: [], apiService: APIService())
        let viewModel = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        viewModel.selectedBinderID = "session-binder"
        viewModel.binderDestinationMode = .pageByPage
        viewModel.setBinderDestinationID("page-binder", forPageNumber: 1)

        viewModel.clearBinderSession()

        XCTAssertEqual(viewModel.binderDestinationMode, .oneBinder)
        XCTAssertNil(viewModel.selectedBinderID)
        XCTAssertTrue(viewModel.binderPageDestinationIDs.isEmpty)
    }

    func testStrategiesRunInModePriorityOrderAndContinueAfterFailures() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .serverHash,
                    behavior: .failure(.missingAuthToken),
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .mlDetector,
                    supportsLiveScanning: true,
                    behavior: .noMatch,
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "winner"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(),
            source: .photoCapture
        )

        guard case .success(let scan) = result else {
            return XCTFail("Expected the local fallback strategy to match")
        }
        XCTAssertEqual(scan.primary.details.identity.id, "winner")
        XCTAssertEqual(recorder.kinds, [.mlDetector, .artworkFingerprint])
    }

    func testCleanNoMatchWinsOverEarlierStrategyError() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .failure(.missingAuthToken),
                    recorder: recorder
                ),
                StubScanStrategy(kind: .mlDetector, behavior: .noMatch, recorder: recorder)
            ],
            apiService: APIService()
        )

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(),
            source: .photoCapture
        )

        guard case .failure(.noMatch) = result else {
            return XCTFail("A clean no-match should suppress an earlier recoverable error")
        }
    }

    func testOpenSetRejectionStopsLooserFallbacks() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .mlDetector,
                    behavior: .failure(.rejectedInput),
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .match(cardID: "false-positive"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(),
            source: .photoCapture
        )

        guard case .failure(.noMatch) = result else {
            return XCTFail("An open-set rejection should end the local matching chain")
        }
        XCTAssertEqual(recorder.kinds, [.mlDetector])
    }

    func testLocalOnlyFiltersServerAndOCRStrategies() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .serverHash,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "server"),
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .textOCR,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "ocr"),
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "local"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(engine: .localOnly),
            source: .livePreview
        )

        guard case .success(let scan) = result else {
            return XCTFail("Expected a local strategy result")
        }
        XCTAssertEqual(scan.primary.details.identity.id, "local")
        XCTAssertEqual(recorder.kinds, [.artworkFingerprint])
    }

    func testDisabledOCRRemovesTextRecognitionFallback() async {
        UserDefaults.standard.set(false, forKey: ScannerPerfOptions.ocrEnabledDefaultsKey)
        defer {
            UserDefaults.standard.removeObject(forKey: ScannerPerfOptions.ocrEnabledDefaultsKey)
        }
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .textOCR,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "ocr"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        XCTAssertFalse(coordinator.canScan(mode: .pokemon))
        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(),
            source: .photoCapture
        )

        guard case .failure(.ineligibleMode) = result else {
            return XCTFail("Disabled OCR must remove the text-recognition strategy")
        }
        XCTAssertTrue(recorder.kinds.isEmpty)
    }

    func testServerOnlyFlowIsPhotoOnly() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .serverHash,
                    supportsLiveScanning: true,
                    behavior: .match(cardID: "server"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        XCTAssertTrue(coordinator.canScan(mode: .pokemon, preferredEngine: .serverHash))
        XCTAssertFalse(coordinator.supportsLiveScanning(for: .pokemon, preferredEngine: .serverHash))

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(engine: .serverHash),
            source: .livePreview
        )
        guard case .failure(.ineligibleMode) = result else {
            return XCTFail("Server-only live preview must be rejected")
        }
        XCTAssertTrue(recorder.kinds.isEmpty)
    }

    func testSetScopeDropsOutOfScopeResultAndContinuesFallback() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .mlDetector,
                    behavior: .match(cardID: "wrong-set", setCode: "sv01"),
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .artworkFingerprint,
                    behavior: .match(cardID: "right-set", setCode: "sv02"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(setCode: "SV02"),
            source: .photoCapture
        )
        guard case .success(let scan) = result else {
            return XCTFail("Expected the in-scope fallback result")
        }
        XCTAssertEqual(scan.primary.details.identity.id, "right-set")
        XCTAssertEqual(recorder.kinds, [.mlDetector, .artworkFingerprint])
    }

    func testDeckScopeUsesOnlyRestrictedVectorStrategyAndAbstains() async {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(
            strategies: [
                StubScanStrategy(
                    kind: .mlDetector,
                    supportedModes: [.yugioh],
                    behavior: .match(cardID: "not-in-deck"),
                    recorder: recorder
                ),
                StubScanStrategy(
                    kind: .serverHash,
                    supportedModes: [.yugioh],
                    behavior: .match(cardID: "89631139"),
                    recorder: recorder
                )
            ],
            apiService: APIService()
        )
        let scope = CardScanDeckScope(
            deckID: "deck-1",
            deckName: "Test Deck",
            game: .yugioh,
            externalCardIDs: ["89631139"]
        )

        let result = await coordinator.scan(
            image: ScannerTestImage.solid(),
            context: .test(mode: .yugioh, deckScope: scope),
            source: .photoCapture
        )

        guard case .failure(.noMatch) = result else {
            return XCTFail("Expected Deck Scan to abstain instead of using a full-catalog fallback")
        }
        XCTAssertEqual(recorder.kinds, [.mlDetector])
    }
}
