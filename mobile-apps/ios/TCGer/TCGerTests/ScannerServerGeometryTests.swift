import CoreGraphics
import Foundation
import XCTest
@testable import TCGer

@MainActor
final class ScannerServerGeometryTests: XCTestCase {
    private func fixture() -> [String: Any] {
        ["schemaVersion": 1, "pipeline": ScannerServerGeometry.pipelineID,
         "image": ["width": 100, "height": 200],
         "detections": [["id": "card-1", "confidence": 0.9,
                         "quad": [["x": -0.1, "y": 0.0], ["x": 0.9, "y": 0.0],
                                  ["x": 0.9, "y": 1.0], ["x": -0.1, "y": 1.0]]]],
         "timings": ["proposalMs": 1, "refinementMs": 2, "totalMs": 3],
         "models": ["proposalSha256": ScannerServerGeometry.proposalSHA,
                    "refinerSha256": ScannerServerGeometry.refinerSHA],
         "printedOrientationKnown": false]
    }

    private func decode(_ fields: [String: Any]) throws -> ScannerServerGeometry {
        try JSONDecoder().decode(ScannerServerGeometry.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    func testPrecisionIsDefaultEligibleOnlyForAuthenticatedFinalServerCaptures() {
        let mode = ScannerOutlineMode.serverPrecision
        XCTAssertTrue(mode.permitsUpload(isOnDevice: false, hasToken: true, engine: .automatic, source: .photoCapture))
        XCTAssertTrue(mode.permitsUpload(isOnDevice: false, hasToken: true, engine: .automatic, source: .importedPhoto))
        XCTAssertFalse(mode.permitsUpload(isOnDevice: true, hasToken: true, engine: .automatic, source: .photoCapture))
        XCTAssertFalse(mode.permitsUpload(isOnDevice: false, hasToken: false, engine: .automatic, source: .photoCapture))
        XCTAssertFalse(mode.permitsUpload(isOnDevice: false, hasToken: true, engine: .localOnly, source: .photoCapture))
        XCTAssertFalse(mode.permitsUpload(isOnDevice: false, hasToken: true, engine: .automatic, source: .livePreview))
        XCTAssertFalse(mode.permitsUpload(isOnDevice: false, hasToken: true, engine: .automatic, source: .importedPhoto, isDemo: true))
        XCTAssertFalse(ScannerOutlineMode.local.permitsUpload(isOnDevice: false, hasToken: true, engine: .automatic, source: .photoCapture))
    }

    func testDecodeKeepsExteriorCornersAndConvertsTopLeftOriginOnce() throws {
        var fields = fixture()
        fields["futureServerField"] = true
        let geometry = try decode(fields)
        try geometry.validate(width: 100, height: 200)
        let detection = try XCTUnwrap(geometry.detections.first)
        XCTAssertEqual(detection.quad[0].x, -0.1)
        XCTAssertEqual(detection.observation.topLeft.x, -0.1, accuracy: 1e-8)
        XCTAssertEqual(detection.observation.topLeft.y, 1, accuracy: 1e-8)
        XCTAssertEqual(detection.observation.bottomRight.y, 0, accuracy: 1e-8)
        XCTAssertFalse(geometry.printedOrientationKnown)
    }

    func testResponseMustMatchRenderedCanvasDimensions() throws {
        let geometry = try decode(fixture())
        XCTAssertThrowsError(try geometry.validate(width: 200, height: 100))
    }

    func testWrongPipelineModelAndSemanticOrientationAreRejected() throws {
        var wrongPipeline = fixture(); wrongPipeline["pipeline"] = "other"
        XCTAssertThrowsError(try decode(wrongPipeline).validate(width: 100, height: 200))
        var wrongModel = fixture(); wrongModel["models"] = ["proposalSha256": String(repeating: "0", count: 64), "refinerSha256": ScannerServerGeometry.refinerSHA]
        XCTAssertThrowsError(try decode(wrongModel).validate(width: 100, height: 200))
        var oriented = fixture(); oriented["printedOrientationKnown"] = true
        XCTAssertThrowsError(try decode(oriented).validate(width: 100, height: 200))
    }

    func testDuplicateIDsAndTooManyDetectionsAreRejected() throws {
        let detection = try XCTUnwrap((fixture()["detections"] as? [[String: Any]])?.first)
        var duplicated = fixture(); duplicated["detections"] = [detection, detection]
        XCTAssertThrowsError(try decode(duplicated).validate(width: 100, height: 200))
        var excessive = fixture()
        excessive["detections"] = (0..<101).map { index -> [String: Any] in
            var copy = detection; copy["id"] = "card-\(index)"; return copy
        }
        XCTAssertThrowsError(try decode(excessive).validate(width: 100, height: 200))
    }

    func testCrossedReversedTinyAndUnboundedQuadsAreRejected() {
        typealias P = ScannerServerGeometry.Point
        let invalid: [[P]] = [
            [P(x: 0, y: 0), P(x: 1, y: 1), P(x: 1, y: 0), P(x: 0, y: 1)],
            [P(x: 0, y: 0), P(x: 0, y: 1), P(x: 1, y: 1), P(x: 1, y: 0)],
            [P(x: 0, y: 0), P(x: 0.01, y: 0), P(x: 0.01, y: 0.01), P(x: 0, y: 0.01)],
            [P(x: -0.3, y: 0), P(x: 1, y: 0), P(x: 1, y: 1), P(x: -0.3, y: 1)],
            [P(x: .nan, y: 0), P(x: 1, y: 0), P(x: 1, y: 1), P(x: 0, y: 1)]
        ]
        for quad in invalid { XCTAssertFalse(ScannerServerGeometry.Detection(id: "card", confidence: 0.8, quad: quad).isValid) }
    }

    func testValidatedExteriorQuadCanBePerspectiveCropped() throws {
        let bitmap = try XCTUnwrap(CGContext(data: nil, width: 100, height: 200, bitsPerComponent: 8,
            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        bitmap.setFillColor(CGColor(red: 1, green: 0, blue: 0, alpha: 1))
        bitmap.fill(CGRect(x: 0, y: 0, width: 100, height: 200))
        let image = try XCTUnwrap(bitmap.makeImage())
        let geometry = try decode(fixture())
        try geometry.validate(width: image.width, height: image.height)
        let crop = try XCTUnwrap(CardCropper(detector: nil).makeNormalizedCrop(from: image, observation: geometry.detections[0].observation))
        XCTAssertEqual(crop.width, 720)
        XCTAssertEqual(crop.height, 1000)
        var pixels = [UInt8](repeating: 0, count: crop.width * crop.height * 4)
        try pixels.withUnsafeMutableBytes { buffer in
            let rendered = try XCTUnwrap(CGContext(data: buffer.baseAddress, width: crop.width, height: crop.height,
                bitsPerComponent: 8, bytesPerRow: crop.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue))
            rendered.draw(crop, in: CGRect(x: 0, y: 0, width: crop.width, height: crop.height))
        }
        let missingPixel = (500 * crop.width + 10) * 4
        XCTAssertEqual(Array(pixels[missingPixel..<(missingPixel + 4)]), [0, 0, 0, 255], "Missing exterior pixels must be opaque black")
    }

    func testChangingModeCancelsPendingCapturePresentation() {
        let previous = UserDefaults.standard.string(forKey: ScannerOutlineMode.defaultsKey)
        defer {
            if let previous { UserDefaults.standard.set(previous, forKey: ScannerOutlineMode.defaultsKey) }
            else { UserDefaults.standard.removeObject(forKey: ScannerOutlineMode.defaultsKey) }
        }
        let model = CardScannerViewModel(restoresStagedSession: false)
        model.isProcessingPhoto = true
        model.outlineMode = .local
        XCTAssertFalse(model.isProcessingPhoto)
        XCTAssertNil(model.outlineStatus)
        XCTAssertEqual(UserDefaults.standard.string(forKey: ScannerOutlineMode.defaultsKey), ScannerOutlineMode.local.rawValue)
    }

    func testUnavailableRuntimeIsProbedWithoutImageUpload() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [GeometryURLProtocol.self]
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel(); GeometryURLProtocol.handler = nil }
        var methods: [String] = []
        GeometryURLProtocol.handler = { request in
            methods.append(request.httpMethod ?? "")
            XCTAssertNil(request.httpBody)
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer test-token")
            return (try XCTUnwrap(HTTPURLResponse(url: try XCTUnwrap(request.url), statusCode: 200, httpVersion: nil, headerFields: nil)),
                    Data("{\"available\":false,\"pipeline\":\"yolo11s-cardstream-v1\",\"reason\":\"starting\"}".utf8))
        }
        let coordinator = CardScannerCoordinator(strategies: [], apiService: APIService(session: session))
        let image = try makeImage()
        let response = try await coordinator.serverGeometry(image: image, context: context())
        XCTAssertNil(response)
        XCTAssertEqual(methods, ["GET"])
    }

    func testAvailableRuntimeUploadsOnceAfterTheProbe() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [GeometryURLProtocol.self]
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel(); GeometryURLProtocol.handler = nil }
        var methods: [String] = []
        let payload = try JSONSerialization.data(withJSONObject: fixture())
        GeometryURLProtocol.handler = { request in
            methods.append(request.httpMethod ?? "")
            XCTAssertLessThanOrEqual(request.timeoutInterval, 45)
            let data = request.httpMethod == "GET"
                ? Data("{\"available\":true,\"pipeline\":\"yolo11s-cardstream-v1\"}".utf8) : payload
            return (try XCTUnwrap(HTTPURLResponse(url: try XCTUnwrap(request.url), statusCode: 200, httpVersion: nil, headerFields: nil)), data)
        }
        let coordinator = CardScannerCoordinator(strategies: [], apiService: APIService(session: session))
        let response = try await coordinator.serverGeometry(image: makeImage(), context: context())
        XCTAssertNotNil(response)
        XCTAssertEqual(methods, ["GET", "POST"])
    }

    func testOnDeviceCoordinatorRejectsBeforeAnyRequest() async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [GeometryURLProtocol.self]
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel(); GeometryURLProtocol.handler = nil }
        var requests = 0
        GeometryURLProtocol.handler = { _ in requests += 1; throw URLError(.badURL) }
        let coordinator = CardScannerCoordinator(strategies: [], apiService: APIService(session: session))
        do {
            _ = try await coordinator.serverGeometry(image: makeImage(), context: context(configuration: .onDevice))
            XCTFail("On-device requests must not reach the server")
        } catch { XCTAssertEqual(requests, 0) }
    }

    func testChangedAutomaticFinalIdentityRequiresReviewWithoutSessionAdmission() async throws {
        let coordinator = CardScannerCoordinator(strategies: [StubScanStrategy(kind: .artworkFingerprint,
            behavior: .match(cardID: "different-final-card"), recorder: ScanInvocationRecorder())], apiService: APIService())
        let model = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = .onDevice
        model.updateEnvironment(environment, prepareCamera: false)
        await model.scan(image: try makeImage(), expectedAutomaticIdentity: "pokemon:preview-card")
        XCTAssertTrue(model.sessionResults.isEmpty)
        XCTAssertFalse(model.hasCompletedScanInCurrentSession)
        XCTAssertEqual(model.latestResult?.primary.details.identity.id, "different-final-card")
        guard case .result = model.state else { return XCTFail("A changed final identity must be presented for review") }
    }

    func testDemoCropRescueKeepsRecognitionAndDebugLocalOnConnectedServer() async throws {
        let key = ScannerDevModeStore.cropRescueEnabledDefaultsKey
        let previous = UserDefaults.standard.object(forKey: key)
        UserDefaults.standard.set(true, forKey: key)
        defer {
            if let previous { UserDefaults.standard.set(previous, forKey: key) }
            else { UserDefaults.standard.removeObject(forKey: key) }
        }
        let local = GeometryContextRecordingStrategy()
        let serverRecorder = ScanInvocationRecorder()
        let coordinator = CardScannerCoordinator(strategies: [local,
            StubScanStrategy(kind: .serverHash, behavior: .match(cardID: "server-result"), recorder: serverRecorder)],
            apiService: APIService())
        let model = CardScannerViewModel(coordinator: coordinator, restoresStagedSession: false)
        let environment = EnvironmentStore()
        environment.serverConfiguration = ServerConfiguration(baseURL: "https://contract.test")
        environment.authToken = "test-token"
        model.updateEnvironment(environment, prepareCamera: false)
        model.saveDebugCapture = true

        await model.scan(image: try makeImage(), isDemo: true)
        let rescue = try XCTUnwrap(model.cropRescueRequest)
        XCTAssertTrue(rescue.isDemo)
        await model.retryCropRescue(rescue, quad: rescue.initialQuad)

        XCTAssertEqual(local.contexts.count, 2)
        XCTAssertTrue(local.contexts.allSatisfy { $0.enginePreference == .localOnly && !$0.saveDebugCapture })
        XCTAssertTrue(local.contexts.last?.hasExternalGeometry == true)
        XCTAssertTrue(serverRecorder.kinds.isEmpty, "Demo corrections must not reach a server recognizer")
    }

    private func context(configuration: ServerConfiguration = ServerConfiguration(baseURL: "https://contract.test")) -> CardScannerContext {
        CardScannerContext(mode: .pokemon, enginePreference: .automatic, serverConfiguration: configuration,
            authToken: "test-token", showPricing: false, saveDebugCapture: false, captureNotes: nil, setCode: nil)
    }

    private func makeImage() throws -> CGImage {
        let bitmap = try XCTUnwrap(CGContext(data: nil, width: 100, height: 200, bitsPerComponent: 8,
            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        bitmap.setFillColor(CGColor(gray: 0.5, alpha: 1)); bitmap.fill(CGRect(x: 0, y: 0, width: 100, height: 200))
        return try XCTUnwrap(bitmap.makeImage())
    }
}

@MainActor
private final class GeometryContextRecordingStrategy: ScanStrategy {
    let kind: ScanStrategyKind = .artworkFingerprint
    var contexts: [CardScannerContext] = []
    func supports(_ mode: ScanMode) -> Bool { mode == .pokemon }
    func scan(image: CGImage, context: CardScannerContext, source: ScanInvocationKind,
              apiService: APIService) async throws -> CardScanResult? {
        contexts.append(context)
        return nil
    }
}

private final class GeometryURLProtocol: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var handler: ((URLRequest) throws -> (HTTPURLResponse, Data))?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        do {
            let (response, data) = try XCTUnwrap(Self.handler)(request)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() { }
}
