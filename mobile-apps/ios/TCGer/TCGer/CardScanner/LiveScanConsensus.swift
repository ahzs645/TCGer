// @tcger-feature {"id":"scanner.capture.automatic","platform":"ios","status":"implemented"}

import Foundation

/// Turns per-frame scanner proposals into stable live results.
///
/// Live camera frames are intentionally treated as evidence rather than final
/// answers. A card must win on consecutive observations before it is committed,
/// and an occupied frame never counts as a gap between identical copies.
struct LiveScanConsensus {
    struct Configuration: Equatable, Sendable {
        let requiredMatches: Int
        let matchWindow: TimeInterval
        let clearObservationsRequired: Int

        static let standard = Configuration(
            requiredMatches: 2,
            matchWindow: 3,
            clearObservationsRequired: 2
        )
    }

    enum Decision: Equatable, Sendable {
        case pending(count: Int, required: Int)
        case accepted
        case duplicateSuppressed
        case cleared
    }

    private let configuration: Configuration
    private var pendingKey: String?
    private var pendingCount = 0
    private var pendingStartedAt: Date?
    private var gate = AutomaticCaptureRearmGate()
    var hasAcceptedCard: Bool { !gate.isArmed }
    private var clearObservationCount = 0

    init(configuration: Configuration = .standard) {
        precondition(configuration.requiredMatches > 0)
        precondition(configuration.matchWindow > 0)
        precondition(configuration.clearObservationsRequired > 0)
        self.configuration = configuration
    }

    mutating func observe(
        key: String, title: String? = nil, family: String? = nil, at date: Date = Date()
    ) -> Decision {
        clearObservationCount = 0

        // Keep the old lock throughout confirmation. A single noisy proposal
        // followed by the original card must not stage a second copy.
        guard gate.allowsConfirmation(key: key, title: title, family: family) else {
            resetPending()
            return .duplicateSuppressed
        }

        let isSamePendingCandidate = pendingKey == key
        let isInsideWindow = pendingStartedAt.map {
            date.timeIntervalSince($0) <= configuration.matchWindow
        } ?? false

        if isSamePendingCandidate, isInsideWindow {
            pendingCount += 1
        } else {
            pendingKey = key
            pendingCount = 1
            pendingStartedAt = date
        }

        guard pendingCount >= configuration.requiredMatches else {
            return .pending(
                count: pendingCount,
                required: configuration.requiredMatches
            )
        }

        gate.acceptedCapture(key: key, title: title, family: family)
        resetPending()
        return .accepted
    }

    mutating func observeNoMatch(cardPresent: Bool = false) -> Decision {
        resetPending()
        guard !cardPresent else {
            clearObservationCount = 0
            return .cleared
        }
        clearObservationCount += 1
        guard clearObservationCount >= configuration.clearObservationsRequired else {
            return .cleared
        }
        gate.nextCard()
        clearObservationCount = configuration.clearObservationsRequired
        return .cleared
    }

    mutating func reset() {
        resetPending()
        gate.nextCard()
        clearObservationCount = 0
    }

    private mutating func resetPending() {
        pendingKey = nil
        pendingCount = 0
        pendingStartedAt = nil
    }
}

/// Carries the result together with its source frame. Only compare accepted
/// proposals for one identity in the same confirmation window.
struct LiveScanFrame<Payload> {
    let key: String
    let payload: Payload
    let resolved: Bool
    let quality: ScannerCaptureQualityReport
    let confidence: Double

    func best(including previous: Self?) -> Self {
        guard let previous, key == previous.key else { return self }
        if previous.resolved != resolved { return resolved ? self : previous }
        // A hand may already be lifting the card by the confirming frame.
        if previous.isClear != isClear { return isClear ? self : previous }
        if previous.confidence != confidence { return confidence > previous.confidence ? self : previous }
        return quality.sharpness >= previous.quality.sharpness ? self : previous
    }

    private var isClear: Bool {
        quality.focusPass && quality.lightingPass && quality.glarePass
    }
}
