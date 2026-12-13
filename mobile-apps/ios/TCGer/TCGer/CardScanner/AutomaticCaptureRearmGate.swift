import Foundation

/// A stand can stay occupied throughout a session. A new title may start
/// confirmation in place, but a change of printing alone is not a new card.
struct AutomaticCaptureRearmGate: Equatable, Sendable {
    private var acceptedKey: String?
    private var acceptedTitle: String?
    private var acceptedFamily: String?

    var isArmed: Bool { acceptedKey == nil }

    mutating func acceptedCapture(key: String, title: String?, family: String?) {
        acceptedKey = key
        acceptedTitle = Self.normalized(title)
        acceptedFamily = Self.normalized(family)
    }

    func allowsConfirmation(key: String, title: String?, family: String?) -> Bool {
        guard let acceptedKey else { return true }
        guard key != acceptedKey, let acceptedTitle, let title = Self.normalized(title),
              title != acceptedTitle else { return false }
        if let acceptedFamily, acceptedFamily == Self.normalized(family) { return false }
        return true
    }

    private static func normalized(_ value: String?) -> String? {
        guard let value, !value.isEmpty else { return nil }
        let normalized = value.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            .filter { $0.isLetter || $0.isNumber }
        return normalized.isEmpty ? nil : normalized
    }

    mutating func nextCard() {
        self = Self()
    }
}
