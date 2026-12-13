import Foundation

/// Printed set marks support a collector reading. A code on its own never
/// identifies a card. Ignore prose, language codes alone and conflicting codes.
nonisolated struct ScannerPrintingEvidence: Equatable, Sendable {
    let setCode: String
    let number: String?

    static func read(_ text: String) -> Self? {
        // Modern Magic footers carry e.g. "C 0114 FDN • EN". Older cards
        // often have a fraction and the set/language mark on separate lines.
        let marks = text.matches(of: #/\b([A-Z][A-Z0-9]{2,4})[\s·•★*-]+(?:EN|FR|DE|ES|IT|PT|JA|JP|KO|RU|ZHS|ZHT)\b/#)
        let codes = Set(marks.map { String($0.1) })
        guard codes.count == 1, let code = codes.first else { return nil }
        // Vision can return the two lines in either order. Keep the
        // rarity and number together and require the same adjacent set.
        let numbers = Set(text.matches(of: #/\b[CURMLSP]\s*(\d{3,4})\b/#).compactMap { match -> String? in
            let before = text[..<match.range.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
            let after = text[match.range.upperBound...].trimmingCharacters(in: .whitespacesAndNewlines)
            guard marks.contains(where: {
                after.hasPrefix($0.output.0) || before.hasSuffix($0.output.0)
            }) else { return nil }
            return Int(match.1).map { String($0) }
        })
        guard numbers.count <= 1 else { return nil }
        return Self(setCode: code, number: numbers.first)
    }

    /// Shared collector numbers must never verify the first row by accident.
    /// Also handle duplicate index rows that refer to the same printing.
    static func uniqueHit(_ hits: [CardDetails], mark: Self?) -> Int? {
        // A set mark can separate reprints. It cannot break a tie between
        // different artworks that happen to share a collector number.
        guard let reference = hits.first?.identity,
              hits.allSatisfy({ reference.sharesArtwork(with: $0.identity) }) else { return nil }
        let matching = hits.indices.filter { index in
            guard let mark else { return true }
            return hits[index].identity.setCode?.uppercased() == mark.setCode
        }
        guard let first = matching.first,
              matching.allSatisfy({
                  hits[$0].identity.game == hits[first].identity.game &&
                  hits[$0].identity.printingKey == hits[first].identity.printingKey
              }) else { return nil }
        return first
    }

    /// A modern number without a slash may refine an already accepted artwork
    /// family. It cannot rescue a rejected image or promote a different card.
    func verifiedPrinting(in family: [CardScanCandidate]) -> String? {
        guard let number, let first = family.first, family.count > 1,
              first.details.identity.game == .magic,
              first.details.identity.recognitionFamilyID?.contains(":legacy-name:") == false,
              family.allSatisfy({ first.details.identity.sharesArtwork(with: $0.details.identity) })
        else { return nil }
        let matches = family.map(\.details).filter {
            $0.identity.collectorNumber.flatMap(Int.init).map { String($0) } == number
        }
        guard let index = Self.uniqueHit(matches, mark: self) else { return nil }
        return matches[index].identity.printingKey
    }

    static func shouldReadFooter(
        primary: CardScanCandidate, ranked: [CardScanCandidate], mode: ScannerPrintingMode,
        source: ScanInvocationKind, margin: Double
    ) -> Bool {
        let identity = primary.details.identity
        let close = ranked.filter {
            $0.id != primary.id && primary.confidence.score - $0.confidence.score < margin
        }
        // Keep the usual tiebreaker for competing cards. Only quick live
        // scans can skip a read that would merely distinguish reprints.
        if source == .livePreview, mode == .quickLatest {
            return close.contains {
                !identity.sharesArtwork(with: $0.details.identity) ||
                identity.recognitionFamilyID?.contains(":legacy-name:") != false
            }
        }
        if !close.isEmpty { return true }
        // A single ANN row can represent dozens of different printings.
        return primary.printingAlternatives.contains {
            identity.sharesArtwork(with: $0.identity) && identity.printingKey != $0.identity.printingKey
        } || ranked.contains {
            identity.sharesArtwork(with: $0.details.identity) && identity.printingKey != $0.details.identity.printingKey
        }
    }
}
