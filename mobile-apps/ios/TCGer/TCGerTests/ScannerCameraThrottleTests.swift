import XCTest
@testable import TCGer

final class ScannerCameraThrottleTests: XCTestCase {
    func testRecognitionDueReplacesQualityOnlyAnalysis() {
        let schedule = ScannerFrameAnalysisSchedule.decide(
            automaticRecognitionAvailable: true,
            secondsSinceQuality: 0.5,
            secondsSinceRecognition: 1.0,
            qualityInterval: 0.45,
            recognitionInterval: 1.0
        )

        XCTAssertTrue(schedule.runsRecognition)
        XCTAssertFalse(schedule.analyzesQualityOnly)
    }

    func testQualityRefreshRunsBetweenRecognitionPasses() {
        let schedule = ScannerFrameAnalysisSchedule.decide(
            automaticRecognitionAvailable: true,
            secondsSinceQuality: 0.5,
            secondsSinceRecognition: 0.6,
            qualityInterval: 0.45,
            recognitionInterval: 1.0
        )

        XCTAssertFalse(schedule.runsRecognition)
        XCTAssertTrue(schedule.analyzesQualityOnly)
    }

    func testManualModeStillRefreshesCaptureQuality() {
        let schedule = ScannerFrameAnalysisSchedule.decide(
            automaticRecognitionAvailable: false,
            secondsSinceQuality: 0.5,
            secondsSinceRecognition: 10,
            qualityInterval: 0.45,
            recognitionInterval: 1.0
        )

        XCTAssertFalse(schedule.runsRecognition)
        XCTAssertTrue(schedule.analyzesQualityOnly)
    }

    func testFrameDoesNoWorkBeforeEitherIntervalIsDue() {
        let schedule = ScannerFrameAnalysisSchedule.decide(
            automaticRecognitionAvailable: true,
            secondsSinceQuality: 0.2,
            secondsSinceRecognition: 0.2,
            qualityInterval: 0.45,
            recognitionInterval: 1.0
        )

        XCTAssertFalse(schedule.runsRecognition)
        XCTAssertFalse(schedule.analyzesQualityOnly)
    }

    func testIdlesAfterEmptyAnalysisStreakAndWakesOnCard() {
        var throttle = ScannerCameraThrottle()
        for _ in 0..<(ScannerCameraThrottle.emptyAnalysesBeforeIdle - 1) {
            XCTAssertFalse(throttle.noteAnalysis(cardVisible: false))
        }
        XCTAssertTrue(throttle.noteAnalysis(cardVisible: false))
        XCTAssertFalse(throttle.noteAnalysis(cardVisible: true))
    }

    func testCardMidStreakResetsTheEmptyCount() {
        var throttle = ScannerCameraThrottle()
        for _ in 0..<(ScannerCameraThrottle.emptyAnalysesBeforeIdle - 1) {
            XCTAssertFalse(throttle.noteAnalysis(cardVisible: false))
        }
        XCTAssertFalse(throttle.noteAnalysis(cardVisible: true))
        for _ in 0..<(ScannerCameraThrottle.emptyAnalysesBeforeIdle - 1) {
            XCTAssertFalse(throttle.noteAnalysis(cardVisible: false))
        }
        XCTAssertTrue(throttle.noteAnalysis(cardVisible: false))
    }

    func testOverlayIdlesImmediatelyAndReleasesOnTheNextFrame() {
        var throttle = ScannerCameraThrottle()
        for _ in 0..<35 {
            XCTAssertTrue(throttle.noteOverlay(true))
        }
        // The overlay pinned the empty count at zero, so dismissal returns to
        // the scanning rate on the very next frame — empty viewfinder or not.
        XCTAssertFalse(throttle.noteOverlay(false))
    }

    func testOverlayClearsAnAccumulatedEmptyStreak() {
        var throttle = ScannerCameraThrottle()
        for _ in 0..<(ScannerCameraThrottle.emptyAnalysesBeforeIdle - 1) {
            _ = throttle.noteAnalysis(cardVisible: false)
        }
        XCTAssertTrue(throttle.noteOverlay(true))
        XCTAssertFalse(throttle.noteOverlay(false))
        XCTAssertFalse(throttle.noteAnalysis(cardVisible: false))
    }

    /// Two constants in two files that must not drift: analyses run at most
    /// once a second, so the idle threshold expressed in seconds must stay
    /// above the consensus match window — otherwise a candidate that is mid-
    /// confirmation could idle the camera while the user holds the card.
    func testIdleThresholdClearsTheConsensusMatchWindow() {
        XCTAssertGreaterThan(
            Double(ScannerCameraThrottle.emptyAnalysesBeforeIdle),
            LiveScanConsensus.Configuration.standard.matchWindow
        )
    }
}

extension ScannerCameraThrottleTests {
    func testSecondLookAcceleratesUnlessIdleOrConservingPower() {
        func interval(_ confirming: Bool, idle: Bool = false, saving: Bool = false) -> TimeInterval {
            ScannerFrameAnalysisSchedule.recognitionInterval(
                confirming: confirming, idle: idle, conservingPower: saving
            )
        }
        XCTAssertEqual(interval(false), 0.45)
        XCTAssertEqual(interval(true), 0.20)
        XCTAssertEqual(interval(true, idle: true), 1)
        XCTAssertEqual(interval(true, saving: true), 1)
        XCTAssertEqual(interval(false, saving: true), 1)
    }

    func testSoundsRequireDeveloperAccessAndOptIn() throws {
        let suite = UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        XCTAssertFalse(ScannerSound.isEnabled(in: defaults))
        defaults.set(true, forKey: "developerToolsUnlocked")
        XCTAssertFalse(ScannerSound.isEnabled(in: defaults))
        defaults.set(true, forKey: ScannerSound.defaultsKey)
        XCTAssertTrue(ScannerSound.isEnabled(in: defaults))
        defaults.set(false, forKey: "developerToolsUnlocked")
        XCTAssertFalse(ScannerSound.isEnabled(in: defaults))
        XCTAssertNotEqual(ScannerSound.match.wave(), ScannerSound.review.wave())
        for cue in ScannerSound.allCases {
            let bytes = cue.wave()
            XCTAssertEqual(String(decoding: bytes.prefix(4), as: UTF8.self), "RIFF")
            XCTAssertEqual(String(decoding: bytes[8..<12], as: UTF8.self), "WAVE")
            XCTAssertLessThan(bytes.count, 9_000)
        }
    }

    func testReviewCueWaitsForStableMissesAndDoesNotRepeatOnStationaryCard() {
        var feedback = ScannerMissFeedback()
        func miss(_ present: Bool = true, clear: Bool = true) -> ScannerSound? {
            feedback.observeMiss(cardPresent: present, wellFramed: clear)
        }
        XCTAssertNil(miss())
        XCTAssertNil(miss())
        XCTAssertNil(miss(clear: false))
        XCTAssertNil(miss())
        feedback.interrupt()
        XCTAssertNil(miss())
        XCTAssertNil(miss())
        XCTAssertEqual(miss(), .review)
        XCTAssertNil(miss(false))
        for _ in 0..<5 { XCTAssertNil(miss()) }
        XCTAssertNil(miss(false))
        XCTAssertNil(miss(false))
        XCTAssertNil(miss())
        XCTAssertNil(miss())
        XCTAssertEqual(miss(), .review)
    }
}
