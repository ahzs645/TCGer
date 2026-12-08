// @tcger-feature {"id":"scanner.geometry.yoloCardstream","platform":"ios","status":"implemented","modes":["server"],"requires":["authenticated-server"],"limitation":"Final captures use the configured server's pinned YOLO11s and Cardstream runtime; previews, demos and Local Only remain local. Requires a running geometry service."}
import CoreGraphics
import Foundation
import Vision

nonisolated enum ScannerOutlineMode: String, CaseIterable, Identifiable, Sendable {
    case serverPrecision
    case local
    static let defaultsKey = "scanner.outlineMode"
    var id: Self { self }
    var displayName: String { self == .serverPrecision ? "Precision (Server)" : "Local Outlines" }

    func permitsUpload(isOnDevice: Bool, hasToken: Bool, engine: ScanEnginePreference,
                       source: ScanInvocationKind, isDemo: Bool = false) -> Bool {
        self == .serverPrecision && !isOnDevice && hasToken && engine != .localOnly
            && source != .livePreview && !isDemo
    }
}

/// Server coordinates use a top-left origin. This is deliberately separate
/// from the manual editor's clamped quad: partially visible cards may extend
/// beyond the image, and clipping those corners changes the perspective.
nonisolated struct ScannerServerGeometry: Decodable, Sendable {
    static let pipelineID = "yolo11s-cardstream-v1"
    static let proposalSHA = "0f5bc3e2509c98837b4c57745af55b75f5acac5739a76d68122c46f0b9995327"
    static let refinerSHA = "49ed13661765c7a09118000e5f2f6fa3e59071d1e4676ed0b2523b60e052ba2d"
    struct Point: Decodable, Sendable, Equatable { let x: Double; let y: Double }
    struct ImageSize: Decodable, Sendable { let width: Int; let height: Int }
    struct Timings: Decodable, Sendable { let proposalMs: Double; let refinementMs: Double; let totalMs: Double }
    struct Models: Decodable, Sendable { let proposalSha256: String; let refinerSha256: String }
    struct Detection: Decodable, Sendable {
        let id: String
        let confidence: Double
        let quad: [Point]

        var isValid: Bool {
            guard !id.isEmpty, id.count <= 100, confidence.isFinite, (0...1).contains(confidence),
                  quad.count == 4,
                  quad.allSatisfy({ $0.x.isFinite && $0.y.isFinite && (-0.25...1.25).contains($0.x) && (-0.25...1.25).contains($0.y) }) else { return false }
            var area = 0.0
            for i in 0..<4 {
                let a = quad[i], b = quad[(i + 1) % 4], c = quad[(i + 2) % 4]
                area += a.x * b.y - b.x * a.y
                guard (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 1e-10 else { return false }
            }
            return area / 2 >= 0.001 - 1e-10
        }

        var observation: VNRectangleObservation {
            // Choose only the cyclic start, never reorder or clamp corners.
            let first = quad.indices.min { quad[$0].x + quad[$0].y < quad[$1].x + quad[$1].y } ?? 0
            let points = (0..<4).map { index -> CGPoint in
                let p = quad[(first + index) % 4]
                return CGPoint(x: p.x, y: 1 - p.y)
            }
            return VNRectangleObservation(requestRevision: VNDetectRectanglesRequestRevision1,
                topLeft: points[0], topRight: points[1], bottomRight: points[2], bottomLeft: points[3])
        }
    }
    let schemaVersion: Int
    let pipeline: String
    let image: ImageSize
    let detections: [Detection]
    let timings: Timings
    let models: Models
    let printedOrientationKnown: Bool

    func validate(width: Int, height: Int) throws {
        guard schemaVersion == 1, pipeline == Self.pipelineID, !printedOrientationKnown,
              image.width == width, image.height == height, width > 0, height > 0,
              width <= 24_000, height <= 24_000, Int64(width) * Int64(height) <= 24_000_000,
              models.proposalSha256 == Self.proposalSHA, models.refinerSha256 == Self.refinerSHA,
              [timings.proposalMs, timings.refinementMs, timings.totalMs].allSatisfy({ $0.isFinite && $0 >= 0 }),
              detections.count <= 100, Set(detections.map(\.id)).count == detections.count,
              detections.allSatisfy(\.isValid) else { throw APIService.APIError.decodingError }
    }
}

nonisolated struct ScannerServerGeometryAvailability: Decodable, Sendable {
    let available: Bool
    let pipeline: String
    let reason: String?
    func validate() throws {
        guard pipeline == ScannerServerGeometry.pipelineID,
              reason == nil || ["not_configured", "starting", "unavailable"].contains(reason!)
        else { throw APIService.APIError.decodingError }
    }
}
