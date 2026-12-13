import Foundation

/// Chooses the work performed for one delivered preview frame.
///
/// A recognition pass already computes and returns capture quality. Keeping
/// this decision explicit prevents the periodic guide-quality refresh from
/// immediately decoding, cropping, and running Vision on the same frame a
/// second time just before recognition.
struct ScannerFrameAnalysisSchedule: Equatable {
    let analyzesQualityOnly: Bool
    let runsRecognition: Bool

    /// Run the second look promptly while the card is stationary. The serial
    /// frame consumer drops older frames if a device cannot keep up.
    static func recognitionInterval(confirming: Bool, idle: Bool, conservingPower: Bool) -> TimeInterval {
        if idle || conservingPower { return 1.0 }
        return confirming ? 0.20 : 0.45
    }

    static func decide(
        automaticRecognitionAvailable: Bool,
        secondsSinceQuality: TimeInterval,
        secondsSinceRecognition: TimeInterval,
        qualityInterval: TimeInterval,
        recognitionInterval: TimeInterval
    ) -> ScannerFrameAnalysisSchedule {
        let recognitionDue = automaticRecognitionAvailable
            && secondsSinceRecognition >= recognitionInterval
        let qualityDue = secondsSinceQuality >= qualityInterval
        return ScannerFrameAnalysisSchedule(
            analyzesQualityOnly: qualityDue && !recognitionDue,
            runsRecognition: recognitionDue
        )
    }
}

/// Decides when the capture device should drop to its low idle frame rate.
///
/// Pure policy, no camera dependency: the view model feeds it delivered-frame
/// overlay state and live-analysis outcomes, and pushes the returned `isIdle`
/// into `CardScannerCameraController.setIdle(_:)`, which ignores repeats.
struct ScannerCameraThrottle {
    /// At normal speed this is about four seconds without a card. A
    /// candidate mid-confirmation always resets the empty count.
    static let emptyAnalysesBeforeIdle = 8

    private var emptyAnalyses = 0
    private var overlayPresented = false
    private(set) var isIdle = false

    /// Note a delivered frame's overlay state. A presented result sheet or
    /// binder review covers the preview, so it idles the camera immediately
    /// AND holds the empty count at zero — dismissing it returns to the
    /// scanning rate on the very next frame instead of after a fresh streak.
    @discardableResult
    mutating func noteOverlay(_ presented: Bool) -> Bool {
        overlayPresented = presented
        if presented { emptyAnalyses = 0 }
        return recompute()
    }

    /// Note a completed live analysis. `cardVisible` covers a successful
    /// match, a pending consensus candidate, or mere card-shaped presence —
    /// an unrecognized card held by an actively trying user must keep the
    /// full scanning rate.
    @discardableResult
    mutating func noteAnalysis(cardVisible: Bool) -> Bool {
        emptyAnalyses = cardVisible ? 0 : emptyAnalyses + 1
        return recompute()
    }

    private mutating func recompute() -> Bool {
        isIdle = overlayPresented || emptyAnalyses >= Self.emptyAnalysesBeforeIdle
        return isIdle
    }
}

/// Visibility generations reject work that finishes after exit or re-entry.
nonisolated struct ScannerLiveAnalysisLifecycle: Sendable {
    private(set) var isActive = false
    private(set) var generation: UInt64 = 0

    mutating func setActive(_ active: Bool) {
        guard active != isActive else { return }
        isActive = active
        generation &+= 1
    }

    mutating func invalidate() { generation &+= 1 }

    func accepts(_ capturedGeneration: UInt64) -> Bool {
        isActive && capturedGeneration == generation
    }
}
