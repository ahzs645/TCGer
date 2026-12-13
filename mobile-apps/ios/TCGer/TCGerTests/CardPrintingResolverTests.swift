import CoreGraphics
import XCTest
@testable import TCGer

final class CardPrintingResolverTests: XCTestCase {
    func testQuickScanUsesNewestPrintingInMatchedFamily() {
        let older = candidate(id: "old", family: "art:pikachu-1", releaseDate: "2020-01-01")
        let newer = candidate(id: "new", family: "art:pikachu-1", releaseDate: "2024-02-02")

        let decision = CardPrintingResolver.resolve(
            primary: older,
            candidates: [newer],
            mode: .quickLatest
        )

        XCTAssertEqual(decision.selected?.details.identity.id, "new")
        XCTAssertEqual(decision.provenance, .latestFallback)
        XCTAssertFalse(decision.requiresSelection)
    }

    func testExactModeRequiresChoiceForIdenticalArtworkPrintings() {
        let first = candidate(id: "a", family: "art:pikachu-1", releaseDate: "2020-01-01")
        let second = candidate(id: "b", family: "art:pikachu-1", releaseDate: "2024-02-02")

        let decision = CardPrintingResolver.resolve(
            primary: first,
            candidates: [second],
            mode: .exactPrinting
        )

        XCTAssertNil(decision.selected)
        XCTAssertTrue(decision.requiresSelection)
        XCTAssertEqual(decision.provenance, .unresolved)
    }

    func testVerifiedPrintingOverridesQuickFallback() {
        let older = candidate(id: "old", family: "art:pikachu-1", releaseDate: "2020-01-01")
        let newer = candidate(id: "new", family: "art:pikachu-1", releaseDate: "2024-02-02")

        let decision = CardPrintingResolver.resolve(
            primary: newer,
            candidates: [older],
            mode: .quickLatest,
            verifiedExactPrintingID: "old"
        )

        XCTAssertEqual(decision.selected?.details.identity.id, "old")
        XCTAssertEqual(decision.provenance, .verified)
    }

    func testCompactFamilyCandidateExpandsExactPrintingsAfterRetrieval() {
        let newest = candidate(id: "new", family: "art:pikachu-1", releaseDate: "2025-01-01")
        let older = candidate(id: "old", family: "art:pikachu-1", releaseDate: "2020-01-01")
        let family = CardScanCandidate(
            details: newest.details,
            confidence: newest.confidence,
            originatingStrategy: newest.originatingStrategy,
            printingAlternatives: [newest.details, older.details]
        )

        let quick = CardPrintingResolver.resolve(
            primary: family, candidates: [], mode: .quickLatest
        )
        XCTAssertEqual(quick.selected?.details.identity.id, "new")

        let exact = CardPrintingResolver.resolve(
            primary: family, candidates: [], mode: .exactPrinting
        )
        XCTAssertEqual(exact.candidates.map(\.details.identity.id), ["new", "old"])
        XCTAssertTrue(exact.requiresSelection)
    }

    private func candidate(id: String, family: String, releaseDate: String) -> CardScanCandidate {
        CardScanCandidate(
            details: CardDetails(
                identity: CardIdentity(
                    id: id,
                    name: "Pikachu",
                    game: .pokemon,
                    setCode: id.uppercased(),
                    setName: id,
                    recognitionFamilyID: family,
                    exactPrintingID: id,
                    releaseDate: releaseDate
                ),
                rarity: nil,
                imageURL: nil,
                price: nil
            ),
            confidence: CardScanConfidence(score: 0.9, reason: nil),
            originatingStrategy: .mlDetector
        )
    }
}

extension CardPrintingResolverTests {
    private func edition(
        _ id: String, set: String = "FDN", number: String = "114",
        date: String? = "2024-11-15", family: String = "art:one", game: TCGGame = .magic,
        alternatives: [CardDetails] = []
    ) -> CardScanCandidate {
        CardScanCandidate(
            details: CardDetails(
                identity: CardIdentity(
                    id: id, name: "Sample", game: game, setCode: set, setName: "Foundations",
                    collectorNumber: number, recognitionFamilyID: family, exactPrintingID: id, releaseDate: date
                ),
                rarity: nil, imageURL: nil, price: nil
            ),
            confidence: CardScanConfidence(score: 0.9, reason: nil),
            originatingStrategy: .mlDetector, printingAlternatives: alternatives
        )
    }

    func testSharedNumberRequiresUniquePrintingAndConsistentSetMark() throws {
        let first = edition("first", set: "M20")
        let second = edition("second")
        let hits = [first.details, second.details]
        let mark = try XCTUnwrap(ScannerPrintingEvidence.read("114/270 FDN • EN"))
        XCTAssertNil(ScannerPrintingEvidence.uniqueHit(hits, mark: nil))
        XCTAssertEqual(ScannerPrintingEvidence.uniqueHit(hits, mark: mark), 1)
        XCTAssertNil(ScannerPrintingEvidence.uniqueHit(hits + [edition("variant").details], mark: mark))
        XCTAssertEqual(ScannerPrintingEvidence.uniqueHit([first.details, first.details], mark: nil), 0)
        XCTAssertNil(ScannerPrintingEvidence.uniqueHit([first.details], mark: mark))
        XCTAssertNil(ScannerPrintingEvidence.uniqueHit([first.details, edition("other", family: "art:two").details], mark: mark))
        XCTAssertNil(mark.verifiedPrinting(in: [first, second]))
    }

    func testModernMagicFooterOnlyRefinesAnAcceptedArtworkFamily() throws {
        let older = edition("old", set: "M20", number: "0114", date: "2019-07-12")
        let newer = edition("new")
        let mark = try XCTUnwrap(ScannerPrintingEvidence.read("C 0114 M20 • EN"))
        XCTAssertEqual(mark.verifiedPrinting(in: [newer, older]), "old")
        XCTAssertEqual(ScannerPrintingEvidence.read("C 0114 M20★EN"), mark)
        XCTAssertEqual(ScannerPrintingEvidence.read("M20 • EN C 0114"), mark)
        XCTAssertNil(mark.verifiedPrinting(in: [older]))
        XCTAssertNil(mark.verifiedPrinting(in: [older, edition("other", family: "art:two")]))
        XCTAssertNil(mark.verifiedPrinting(in: [older, edition("variant", set: "M20")]))
        let legacy = ["a", "b"].map { edition($0, set: $0 == "a" ? "M20" : "FDN", family: "magic:legacy-name:sample") }
        XCTAssertNil(mark.verifiedPrinting(in: legacy))
        XCTAssertNil(ScannerPrintingEvidence.read("M20 • EN FDN • EN"))
        XCTAssertNil(ScannerPrintingEvidence.read("C 0114 M20 EN R 0231 M20 EN"))
        XCTAssertNil(ScannerPrintingEvidence.read("C 0114 © 2024"))
    }

    func testHinterlandSanctifierStatsCannotHideFoundationsCollectorMark() throws {
        // A 1/2 creature with two same-day printings. The visual winner
        // was J25. The physical card reads C 0730 FDN • EN.
        let footer = CollectorNumberOCR.parseFooter([
            ("1/2", 0.83), ("C 0730", 0.05), ("© 2024", 0.65), ("FDN • EN", 0.05)
        ], game: .magic)
        XCTAssertTrue(footer.pairNumbers.isEmpty)
        let jumpstart = edition("j25", set: "J25", number: "other")
        let foundations = edition("fdn", number: "730")
        let family = CardPrintingResolver.family(primary: jumpstart, candidates: [foundations])
        let verified = try XCTUnwrap(footer.setMark?.verifiedPrinting(in: family))
        for mode in ScannerPrintingMode.allCases {
            let choice = CardPrintingResolver.resolve(
                primary: jumpstart, orderedFamily: family, mode: mode, verifiedExactPrintingID: verified
            )
            XCTAssertEqual(choice.selected?.details.identity.id, "fdn")
            XCTAssertEqual(choice.provenance, .verified)
        }
    }

    func testMagicStatsAreIgnoredEvenWhenVisionCombinesTextRegions() {
        let magic = CollectorNumberOCR.parseFooter([("1/2 10/10 001/75 42/75", 0.1)], game: .magic)
        XCTAssertEqual(magic.pairNumbers, ["1", "42"])
        XCTAssertEqual(CollectorNumberOCR.parseFooter([("1/2", 0.85)], game: .pokemon).pairNumbers, ["1"])
        XCTAssertFalse(CollectorNumberOCR.parseFooter([("1/2", 0.1)], game: .magic).isConclusive)
    }

    func testFastPathSkipsOnlyLivePrintingTiebreaks() {
        let older = edition("old", set: "M20")
        let primary = edition("new", alternatives: [older.details])
        func read(_ mode: ScannerPrintingMode, _ source: ScanInvocationKind, _ rest: [CardScanCandidate]) -> Bool {
            ScannerPrintingEvidence.shouldReadFooter(
                primary: primary, ranked: [primary] + rest, mode: mode, source: source, margin: 0.05
            )
        }
        XCTAssertFalse(read(.quickLatest, .livePreview, [older]))
        XCTAssertTrue(read(.quickLatest, .photoCapture, []))
        XCTAssertTrue(read(.exactPrinting, .livePreview, []))
        XCTAssertTrue(read(.quickLatest, .livePreview, [older, edition("other", family: "art:two")]))
    }

    func testNewerUnrelatedPrintingsCannotReplaceTheVisualWinner() {
        let primary = edition("first", date: nil)
        let related = edition("second", date: nil)
        let sameName = edition("third", family: "art:two")
        let otherGame = edition("fourth", game: .pokemon)
        let choices = CardPrintingResolver.family(
            primary: primary, candidates: [otherGame, sameName, related, primary, related]
        )
        XCTAssertEqual(choices.map(\.id), [primary.id, related.id])
    }

    func testCompactIndexRespectsSetAndDeckBeforeChoosingNewestPrinting() {
        let newer = edition("new")
        let older = edition("old", set: "M20")
        let deck = CardScanDeckScope(deckID: "d", deckName: "Deck", game: .magic, externalCardIDs: ["OLD"])
        func eligible(_ set: String?, _ scope: CardScanDeckScope?) -> [String] {
            CardPrintingResolver.eligiblePrintings(
                representative: newer.details, nested: [newer.details, older.details, older.details],
                setCode: set, deckScope: scope
            ).map(\.identity.id)
        }
        XCTAssertEqual(eligible("m20", nil), ["old"])
        XCTAssertEqual(eligible(nil, deck), ["old"])
        XCTAssertTrue(eligible("fdn", deck).isEmpty)
    }

    func testSearchablePrintingChoicesSurviveRelaunchBeyondFiveVisualMatches() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let previous = (2016...2022).map { edition("old-\($0)", set: "M\($0)", date: "\($0)-01-01") }
        let newer = edition("new")
        let other = edition("other", family: "art:two")
        let result = CardScanResult(
            mode: .mtg, capturedImage: ScannerTestImage.solid(), primary: newer,
            alternatives: [other] + previous, printingResolutionProvenance: .latestFallback, elapsed: 0.1
        )
        await ScannerStagingStore(directory: directory).stage(result)
        let scans = await ScannerStagingStore(directory: directory).restore()
        let restored = try XCTUnwrap(scans.first?.result)
        XCTAssertEqual(restored.matchChoices.map(\.id), [newer.id, other.id])
        XCTAssertEqual(restored.printingChoices.count, 8)
        XCTAssertEqual(restored.printingChoices.last?.id, previous.first?.id)
        XCTAssertEqual(restored.printingStatus, "Latest suggested")
        XCTAssertTrue(restored.primary.matchesPrintingSearch("fdn #114 2024"))
        XCTAssertTrue(restored.primary.matchesPrintingSearch("Foundations"))
        XCTAssertFalse(restored.primary.matchesPrintingSearch("FDN 2019"))
        XCTAssertEqual(ScannerSound.forResult(restored), .match)
        let exact = CardScanResult(
            mode: .mtg, capturedImage: restored.capturedImage, primary: newer,
            alternatives: previous, resolution: .nameOnly, printingResolutionProvenance: .unresolved, elapsed: 0.1
        )
        XCTAssertEqual(exact.printingStatus, "Choose printing")
        XCTAssertEqual(ScannerSound.forResult(exact), .review)
    }
}
