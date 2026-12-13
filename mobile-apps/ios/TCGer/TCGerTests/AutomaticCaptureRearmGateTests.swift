import XCTest
@testable import TCGer

final class AutomaticCaptureRearmGateTests: XCTestCase {
    func testRepeatedPrintingAndTitleVariantsRemainBlocked() {
        var gate = AutomaticCaptureRearmGate()
        gate.acceptedCapture(key: "sv01-114", title: "Lucario", family: "same-art")
        XCTAssertFalse(gate.isArmed)
        XCTAssertFalse(gate.allowsConfirmation(key: "sv01-114", title: "Other", family: nil))
        XCTAssertFalse(gate.allowsConfirmation(key: "promo", title: " LUCÁRIO ", family: nil))
        XCTAssertFalse(gate.allowsConfirmation(key: "other", title: "Localized", family: "same-art"))
        XCTAssertFalse(gate.allowsConfirmation(key: "unknown", title: nil, family: nil))
        XCTAssertTrue(gate.allowsConfirmation(key: "sv06-050", title: "Eevee", family: nil))
    }

    func testNextCardAllowsAnotherIdenticalCopy() {
        var gate = AutomaticCaptureRearmGate()
        gate.acceptedCapture(key: "1", title: "Eevee", family: nil)
        gate.nextCard()
        XCTAssertTrue(gate.isArmed)
        XCTAssertTrue(gate.allowsConfirmation(key: "1", title: "Eevee", family: nil))
    }
}
