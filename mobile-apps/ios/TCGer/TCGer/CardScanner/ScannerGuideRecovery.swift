import CoreGraphics
import Foundation

/// A still photo can contain the missing border of a card clipped by the guide.
/// Pixel rects use a top-left origin. Detector points use Vision's bottom-left origin.
nonisolated struct ScannerGuideRecovery {
    let guide: CGRect
    let search: CGRect
    private let clipped: CGRect

    init?(imageSize: CGSize, guide: CGRect, detectedQuad: [[Double]]?) {
        let image = CGRect(origin: .zero, size: imageSize)
        guard guide.width > 1, guide.height > 1, image.contains(guide),
              let detectedQuad, detectedQuad.count == 4,
              detectedQuad.allSatisfy({ $0.count == 2 && $0.allSatisfy(\.isFinite) })
        else { return nil }

        let bounds = Self.bounds(of: detectedQuad.map { CGPoint(x: $0[0], y: $0[1]) })
        guard bounds.width * bounds.height >= 0.25,
              bounds.minX <= 0.02 || bounds.minY <= 0.02 || bounds.maxX >= 0.98 || bounds.maxY >= 0.98
        else { return nil }

        // Only examine a narrow band around the guide, never search the scene
        // for another card. Keep the original principal point in pixel space.
        let search = guide.insetBy(dx: -guide.width * 0.22, dy: -guide.height * 0.22)
            .integral.intersection(image)
        guard search != guide else { return nil }
        self.guide = guide
        self.search = search
        clipped = bounds
    }

    func adjustedIntrinsics(_ intrinsics: ScannerCameraIntrinsics?) -> ScannerCameraIntrinsics? {
        intrinsics.map {
            ScannerCameraIntrinsics(
                fx: $0.fx, fy: $0.fy,
                cx: $0.cx + guide.minX - search.minX,
                cy: $0.cy + guide.minY - search.minY
            )
        }
    }

    /// Return the recovered corners in the original guide coordinate system.
    /// A complete border must cross the same edge as the failed detection,
    /// cover the guide center and account for most of the original detection.
    func recoveredQuad(_ points: [CGPoint]) -> [[Double]]? {
        guard points.count == 4, points.allSatisfy({
            (0.005 ... 0.995).contains($0.x) && (0.005 ... 0.995).contains($0.y)
        }) else { return nil }
        let mapped = points.map {
            CGPoint(
                x: (search.minX + $0.x * search.width - guide.minX) / guide.width,
                y: (guide.maxY - search.maxY + $0.y * search.height) / guide.height
            )
        }
        let bounds = Self.bounds(of: mapped)
        guard (clipped.minX <= 0.02 && bounds.minX < -0.01)
                || (clipped.minY <= 0.02 && bounds.minY < -0.01)
                || (clipped.maxX >= 0.98 && bounds.maxX > 1.01)
                || (clipped.maxY >= 0.98 && bounds.maxY > 1.01)
        else { return nil }

        let overlap = clipped.intersection(bounds)
        guard !overlap.isNull, overlap.width * overlap.height >= 0.75 * clipped.width * clipped.height
        else { return nil }
        // Vision returns TL, TR, BR, BL clockwise. Require the center
        // inside every edge with 1% tolerance for corner jitter. A tilted
        // border in the handheld captures varied by a few pixels at center.
        for i in mapped.indices {
            let a = mapped[i], b = mapped[(i + 1) % 4]
            let dx = b.x - a.x, dy = b.y - a.y
            let outside = dx * (0.5 - a.y) - dy * (0.5 - a.x)
            guard outside <= 0.01 * hypot(dx, dy) else { return nil }
        }
        return mapped.map { [Double($0.x), Double($0.y)] }
    }

    private static func bounds(of points: [CGPoint]) -> CGRect {
        points.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
    }
}
