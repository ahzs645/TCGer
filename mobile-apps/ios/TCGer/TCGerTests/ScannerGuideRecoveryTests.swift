import Foundation
import XCTest
@testable import TCGer

final class ScannerGuideRecoveryTests: XCTestCase {
    private let size = CGSize(width: 1536, height: 2048)
    private let guide = CGRect(x: 362, y: 313, width: 812, height: 1138)
    private let clipped = [[0.01, 0.86], [0.48, 0.96], [0.51, 0.14], [0.01, 0.15]]

    func testRecoversLeftEdgeAndPreservesCameraCalibration() throws {
        let recovery = try XCTUnwrap(ScannerGuideRecovery(imageSize: size, guide: guide, detectedQuad: clipped))
        XCTAssertEqual(recovery.search, CGRect(x: 183, y: 62, width: 1170, height: 1640))
        let intrinsics = ScannerCameraIntrinsics(fx: 1200, fy: 1234, cx: 406, cy: 711)
        XCTAssertEqual(recovery.adjustedIntrinsics(intrinsics),
                       ScannerCameraIntrinsics(fx: 1200, fy: 1234, cx: 585, cy: 962))
        XCTAssertNil(recovery.adjustedIntrinsics(nil))
        let mapped = try XCTUnwrap(recovery.recoveredQuad([
            CGPoint(x: 0.07, y: 0.75), CGPoint(x: 0.52, y: 0.82),
            CGPoint(x: 0.54, y: 0.22), CGPoint(x: 0.07, y: 0.22)
        ]))
        XCTAssertEqual(mapped[0][0], (183 + 0.07 * 1170 - 362) / 812, accuracy: 0.00001)
        XCTAssertEqual(mapped[0][1], (1451 - 1702 + 0.75 * 1640) / 1138, accuracy: 0.00001)
    }

    func testSkipsCompleteMissingTinyAndInvalidDetections() {
        for quad: [[Double]]? in [
            nil, [], [[1]], [[0.01, 0.2], [0.1, 0.2], [0.1, 0.1], [0.01, 0.1]],
            [[0.08, 0.86], [0.88, 0.88], [0.96, 0.06], [0.09, 0.04]],
            [[0, 0.9], [Double.nan, 1], [0.8, 0.1], [0, 0.1]]
        ] {
            XCTAssertNil(ScannerGuideRecovery(imageSize: size, guide: guide, detectedQuad: quad))
        }
        XCTAssertNil(ScannerGuideRecovery(imageSize: size, guide: CGRect(origin: .zero, size: size), detectedQuad: clipped))
    }

    func testIgnoresOffCenterUnrelatedOrStillClippedCard() throws {
        let recovery = try XCTUnwrap(ScannerGuideRecovery(imageSize: size, guide: guide, detectedQuad: clipped))
        func rectangle(_ left: CGFloat, _ right: CGFloat, top: CGFloat = 0.85) -> [[Double]]? {
            recovery.recoveredQuad([
                CGPoint(x: left, y: top), CGPoint(x: right, y: top),
                CGPoint(x: right, y: 0.18), CGPoint(x: left, y: 0.18)
            ])
        }
        XCTAssertNil(rectangle(0, 0.8))
        XCTAssertNil(rectangle(0.1, 0.46))
        XCTAssertNotNil(rectangle(0.1, 0.497)) // a few pixels of corner jitter
        XCTAssertNil(rectangle(0.1, 0.55, top: 0.56))
        XCTAssertNil(rectangle(0.17, 0.94))
        XCTAssertNotNil(rectangle(0.1, 0.55))
    }

    func testTopEdgeRecoveryUsesVisionYAxisAndClampsMarginToSensor() throws {
        let recovery = try XCTUnwrap(ScannerGuideRecovery(
            imageSize: size, guide: CGRect(x: 0, y: 100, width: 812, height: 1138),
            detectedQuad: [[0.04, 0.84], [0.63, 1], [0.76, 0.19], [0.04, 0.13]]
        ))
        XCTAssertEqual(recovery.search.origin, .zero)
        let recovered = try XCTUnwrap(recovery.recoveredQuad([
            CGPoint(x: 0.04, y: 0.80), CGPoint(x: 0.55, y: 0.97),
            CGPoint(x: 0.65, y: 0.3), CGPoint(x: 0.04, y: 0.26)
        ]))
        XCTAssertGreaterThan(recovered[1][1], 1)
    }

    func testLiveGuidanceWaitsForAStableIssueAndClearsImmediately() {
        var guide = ScannerLiveGuidance()
        guide.observe(.blur)
        XCTAssertNil(guide.issue)
        guide.observe(.angle)
        XCTAssertNil(guide.issue)
        guide.observe(.angle)
        XCTAssertEqual(guide.issue, .angle)
        guide.observe(nil)
        XCTAssertNil(guide.issue)
    }

    func testLiveSelectionKeepsClearerFrameAndItsResultTogether() {
        func sample(_ id: Int, _ sharpness: Double, _ confidence: Double,
                    key: String = "mtg:a", resolved: Bool = true) -> LiveScanFrame<Int> {
            let report = ScannerCaptureQualityReport(
                sharpness: sharpness, meanLuma: 0.5, clippedHighlightFraction: 0, glareFraction: 0,
                fillRatio: 0.55, angleDeviationDegrees: 4, detectorConfidence: 0.8
            )
            return LiveScanFrame(key: key, payload: id, resolved: resolved, quality: report, confidence: confidence)
        }
        let first = sample(1, 0.065, 0.81)
        XCTAssertEqual(sample(2, 0.0037, 0.85).best(including: first).payload, 1)
        XCTAssertEqual(sample(2, 0.08, 0.84).best(including: first).payload, 2)
        XCTAssertEqual(sample(2, 0.08, 0.85, resolved: false).best(including: first).payload, 1)
        XCTAssertEqual(sample(2, 0.03, 0.76, key: "mtg:b").best(including: first).payload, 2)
    }
}
