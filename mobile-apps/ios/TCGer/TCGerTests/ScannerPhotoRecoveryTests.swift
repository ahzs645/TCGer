import CoreGraphics
import XCTest
@testable import TCGer

@MainActor
final class ScannerPhotoRecoveryTests: XCTestCase {
    private let cropKey = ScannerDevModeStore.cropRescueEnabledDefaultsKey
    private var previousCropSetting: Any?

    override func setUp() async throws {
        try await super.setUp()
        previousCropSetting = UserDefaults.standard.object(forKey: cropKey)
        UserDefaults.standard.set(false, forKey: cropKey)
    }

    override func tearDown() async throws {
        UserDefaults.standard.set(previousCropSetting, forKey: cropKey)
        try await super.tearDown()
    }

    private func scanner() -> (CardScannerViewModel, ScanInvocationRecorder) {
        let recorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(strategies: [
            StubScanStrategy(kind: .mlDetector, behavior: .noMatch, recorder: recorder),
            StubScanStrategy(kind: .mlDetector, supportedModes: [.mtg],
                             behavior: .match(cardID: "sanctifier"), recorder: recorder),
            StubScanStrategy(kind: .serverHash, supportedModes: [.yugioh, .mtg],
                             behavior: .match(cardID: "server"), recorder: recorder)
        ], apiService: APIService())
        let model = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        model.updateEnvironment(environment, prepareCamera: false)
        return (model, recorder)
    }

    func testShutterMissCanRetryOnlyWithAnotherLocalGame() async throws {
        let (model, recorder) = scanner()
        let image = ScannerTestImage.solid(width: 80, height: 112)
        await model.scan(image: image, source: .photoCapture)
        let photo = try XCTUnwrap(model.missedPhoto)
        XCTAssertNil(model.errorMessage)
        XCTAssertTrue(model.sessionResults.isEmpty)
        XCTAssertFalse(model.supportsLocalRetry(.pokemon))
        XCTAssertFalse(model.supportsLocalRetry(.yugioh))
        XCTAssertTrue(model.supportsLocalRetry(.mtg))

        await model.recoverPhoto(photo, action: .retry(.mtg))
        XCTAssertNil(model.missedPhoto)
        XCTAssertEqual(model.selectedMode, .mtg)
        XCTAssertEqual(model.sessionResults.map(\.primary.details.identity.id), ["sanctifier"])
        XCTAssertTrue(model.sessionResults.first?.capturedImage === image)
        XCTAssertEqual(recorder.kinds, [.mlDetector, .mlDetector])
        await model.recoverPhoto(photo, action: .retry(.mtg))
        XCTAssertEqual(model.sessionResults.count, 1)
        model.clearSession()
    }

    func testConnectedRetryDoesNotFallThroughToServer() async throws {
        let recorder = ScanInvocationRecorder()
        let local = StubScanStrategy(
            kind: .mlDetector, supportedModes: [.pokemon, .mtg], behavior: .noMatch, recorder: recorder
        )
        let server = StubScanStrategy(
            kind: .serverHash, supportedModes: [.mtg], behavior: .match(cardID: "server"), recorder: recorder
        )
        let model = CardScannerViewModel(
            coordinator: CardScannerCoordinator(strategies: [local, server], apiService: APIService()),
            restoresStagedSession: false
        )
        let environment = EnvironmentStore()
        environment.serverConfiguration = ServerConfiguration(baseURL: "https://contract.test")
        environment.authToken = "test-token"
        model.updateEnvironment(environment, prepareCamera: false)
        let originalMode = model.outlineMode
        defer { model.outlineMode = originalMode }
        model.outlineMode = .local
        model.saveDebugCapture = true
        await model.scan(image: ScannerTestImage.solid(), source: .photoCapture)
        let miss = try XCTUnwrap(model.missedPhoto)
        await model.recoverPhoto(miss, action: .retry(.mtg))
        XCTAssertEqual(recorder.kinds, [.mlDetector, .mlDetector])
        XCTAssertEqual(model.missedPhoto?.mode, .mtg)
        XCTAssertTrue(model.sessionResults.isEmpty)
        XCTAssertEqual(model.selectedEngine, .automatic)
        XCTAssertTrue(model.saveDebugCapture)
    }

    func testRecoveryStartsAtGuideAndCanReachOutsideItsEdges() async throws {
        let (model, _) = scanner()
        let original = ScannerTestImage.solid(width: 240, height: 320)
        let guide = CGRect(x: 60, y: 48, width: 120, height: 168)
        let image = try XCTUnwrap(original.cropping(to: guide))
        await model.scan(image: image, source: .photoCapture, originalImage: original, inputCropRect: guide)
        let photo = try XCTUnwrap(model.missedPhoto)
        await model.recoverPhoto(photo, action: .adjust)
        let correction = try XCTUnwrap(model.cropRescueRequest)
        XCTAssertTrue(correction.image === original)
        XCTAssertTrue(correction.localRetry)
        XCTAssertEqual(correction.initialQuad.topLeft.x, 0.25, accuracy: 0.0001)
        XCTAssertEqual(correction.initialQuad.bottomRight.y, 0.675, accuracy: 0.0001)
        XCTAssertTrue(correction.initialQuad.isValid)
        XCTAssertTrue(model.sessionResults.isEmpty)
    }

    func testMissFromOldSessionCannotBeRetriedOrSearched() async throws {
        let (model, recorder) = scanner()
        await model.scan(image: ScannerTestImage.solid(), source: .photoCapture)
        let photo = try XCTUnwrap(model.missedPhoto)
        model.setApplicationActive(false)
        await model.recoverPhoto(photo, action: .retry(.mtg))
        await model.recoverPhoto(photo, action: .search)
        XCTAssertNil(model.missedPhoto)
        XCTAssertNil(model.manualMatchRequest)
        XCTAssertEqual(recorder.kinds, [.mlDetector])
    }

    func testScopedAutomaticImportedAndDemoMissesDoNotOfferGameSwitch() async {
        let (model, _) = scanner()
        let image = ScannerTestImage.solid()
        await model.scan(image: image, source: .importedPhoto)
        XCTAssertNil(model.missedPhoto)
        await model.scan(image: image, source: .photoCapture, isDemo: true)
        XCTAssertNil(model.missedPhoto)
        await model.scan(image: image, source: .photoCapture, expectedAutomaticIdentity: "pokemon:test")
        XCTAssertNil(model.missedPhoto)
        model.updateScope(CardScanScope(game: .pokemon, setCode: "sv01", setName: "Scarlet & Violet"))
        await model.scan(image: image, source: .photoCapture)
        XCTAssertNil(model.missedPhoto)
    }
}
