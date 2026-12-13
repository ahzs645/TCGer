// @tcger-feature {"id":"scanner.debug.replay","platform":"ios","status":"implemented"}

import CoreGraphics
import Foundation
import ImageIO

/// A virtual recognition input backed by one saved source image. Rectangles
/// use upright pixels with a top-left origin, independently of Vision quads.
/// Version 1 performs an integer crop only: no resize, warp, or reorientation.
nonisolated struct ScannerInputImageTransform: Codable, Equatable, Sendable {
    let version: Int
    let sourceImageFile: String
    let coordinateSpace: String
    let sourcePixelWidth: Int
    let sourcePixelHeight: Int
    let cropRectPixels: [Int]

    init?(sourceImageFile: String, source: CGImage, input: CGImage, cropRect: CGRect) {
        guard cropRect == cropRect.integral,
              cropRect.minX >= 0, cropRect.minY >= 0,
              cropRect.maxX <= CGFloat(source.width), cropRect.maxY <= CGFloat(source.height),
              cropRect.width == CGFloat(input.width), cropRect.height == CGFloat(input.height)
        else { return nil }
        version = 1
        self.sourceImageFile = sourceImageFile
        coordinateSpace = "uprightPixelsTopLeft"
        sourcePixelWidth = source.width
        sourcePixelHeight = source.height
        cropRectPixels = [Int(cropRect.minX), Int(cropRect.minY), input.width, input.height]
    }

    func apply(to source: CGImage) -> CGImage? {
        guard let rect = validatedRect(in: source) else { return nil }
        return source.cropping(to: rect)
    }

    func guidePhoto(original: CGImage, input: CGImage) -> ScannerGuidePhoto? {
        guard let rect = validatedRect(in: original),
              rect.size == CGSize(width: input.width, height: input.height) else { return nil }
        return ScannerGuidePhoto(original: original, guide: rect)
    }

    private func validatedRect(in source: CGImage) -> CGRect? {
        guard version == 1, coordinateSpace == "uprightPixelsTopLeft",
              source.width == sourcePixelWidth, source.height == sourcePixelHeight,
              cropRectPixels.count == 4
        else { return nil }
        let values = cropRectPixels.map { CGFloat($0) }
        let rect = CGRect(x: values[0], y: values[1], width: values[2], height: values[3])
        guard rect.minX >= 0, rect.minY >= 0, rect.width > 0, rect.height > 0,
              rect.maxX <= CGFloat(source.width), rect.maxY <= CGFloat(source.height)
        else { return nil }
        return rect
    }
}

nonisolated enum ScannerRecordedImageLoader {
    static func load(imageFile: String, transform: ScannerInputImageTransform?, directory: URL) -> CGImage? {
        func read(_ file: String) -> CGImage? {
            let url = directory.appendingPathComponent(file).standardizedFileURL
            guard url.path.hasPrefix(directory.standardizedFileURL.path + "/"),
                  FileManager.default.fileExists(atPath: url.path),
                  let source = CGImageSourceCreateWithURL(url as CFURL, nil)
            else { return nil }
            return CGImageSourceCreateImageAtIndex(source, 0, nil)
        }
        if let image = read(imageFile) { return image }
        guard let transform, let source = read(transform.sourceImageFile) else { return nil }
        return transform.apply(to: source)
    }
}

nonisolated struct RecordedBinderDetection: Codable, Equatable {
    let pocketIndex: Int
    let status: String
    let includedByDefault: Bool
    let quad: [[Double]]
    let selectedCardID: String?
    let selectedCardName: String?
    let selectedSetCode: String?
    let confidence: Double?
    let alternativeCardIDs: [String]
}

/// One analyzed frame from a device scanner recording. The original decision
/// is retained as a baseline so future model/index builds can be compared.
nonisolated struct RecordedScanFrame: Codable {
    let index: Int
    let timestampSeconds: Double
    let mode: String
    let pipeline: String
    var replaySource: ScanInvocationKind {
        switch pipeline {
        case "dev-mode photoCapture": return .photoCapture
        case "dev-mode importedPhoto": return .importedPhoto
        default: return .livePreview
        }
    }
    let elapsedMs: Double
    let detectedCount: Int
    let segmentationConfidence: Double?
    let quad: [[Double]]?
    let identified: Bool
    let bestMatchName: String?
    let bestMatchCardId: String?
    let bestMatchSetCode: String?
    let bestMatchSetName: String?
    let confidence: Double?
    let strategy: String?
    let alternatives: [String]
    /// Stable IDs were added after the original recorder format. Older bundles
    /// only contain alternative display names and continue to decode normally.
    let alternativeCardIds: [String]?
    /// Optional human labels. When absent, the recorded prediction remains the
    /// regression baseline so existing exported bundles stay useful.
    let expectedCardId: String?
    let expectedNoMatch: Bool?
    let imageFile: String
    /// When the input JPEG is omitted, reconstruct it from this source recipe.
    let inputImageTransform: ScannerInputImageTransform?
    /// Added after the original schema. Nil means a legacy single-card frame.
    let captureMode: String?
    /// Final per-pocket binder decisions. Older binder recordings keep their
    /// lower-level attempts in evidence.json and decode this as nil.
    let binderDetections: [RecordedBinderDetection]?

    init(
        index: Int,
        timestampSeconds: Double,
        mode: String,
        pipeline: String,
        elapsedMs: Double,
        detectedCount: Int,
        segmentationConfidence: Double?,
        quad: [[Double]]?,
        identified: Bool,
        bestMatchName: String?,
        bestMatchCardId: String?,
        bestMatchSetCode: String?,
        bestMatchSetName: String?,
        confidence: Double?,
        strategy: String?,
        alternatives: [String],
        alternativeCardIds: [String]?,
        expectedCardId: String?,
        expectedNoMatch: Bool?,
        imageFile: String,
        captureMode: String? = nil,
        binderDetections: [RecordedBinderDetection]? = nil,
        inputImageTransform: ScannerInputImageTransform? = nil
    ) {
        self.index = index
        self.timestampSeconds = timestampSeconds
        self.mode = mode
        self.pipeline = pipeline
        self.elapsedMs = elapsedMs
        self.detectedCount = detectedCount
        self.segmentationConfidence = segmentationConfidence
        self.quad = quad
        self.identified = identified
        self.bestMatchName = bestMatchName
        self.bestMatchCardId = bestMatchCardId
        self.bestMatchSetCode = bestMatchSetCode
        self.bestMatchSetName = bestMatchSetName
        self.confidence = confidence
        self.strategy = strategy
        self.alternatives = alternatives
        self.alternativeCardIds = alternativeCardIds
        self.expectedCardId = expectedCardId
        self.expectedNoMatch = expectedNoMatch
        self.imageFile = imageFile
        self.inputImageTransform = inputImageTransform
        self.captureMode = captureMode
        self.binderDetections = binderDetections
    }
}

nonisolated struct RecordedScanBundle: Codable {
    struct Summary: Codable {
        let capturedAt: String
        let frameCount: Int
        let mode: String
        let pipeline: String
        let app: String
        /// Ordered distinct values represented by the frames. Optional keeps
        /// every pre-mixed-session recording backward compatible.
        let modes: [String]?
        let captureModes: [String]?

        init(
            capturedAt: String,
            frameCount: Int,
            mode: String,
            pipeline: String,
            app: String,
            modes: [String]? = nil,
            captureModes: [String]? = nil
        ) {
            self.capturedAt = capturedAt
            self.frameCount = frameCount
            self.mode = mode
            self.pipeline = pipeline
            self.app = app
            self.modes = modes
            self.captureModes = captureModes
        }
    }

    let summary: Summary
    let frames: [RecordedScanFrame]
}

struct ScannerReplayImport {
    let recording: RecordedScanBundle
    let images: [String: CGImage]
}

struct ScannerReplayFrameComparison: Identifiable {
    let id: Int
    let imageFile: String
    let baselineCardID: String?
    let expectedCardID: String?
    let expectsNoMatch: Bool
    let currentCardID: String?
    let currentTopFiveCardIDs: [String]
    let currentName: String?
    let currentConfidence: Double?
    let baselineStrategy: String?
    let currentStrategy: String?
    let elapsedMs: Double

    var isStable: Bool { baselineCardID == currentCardID }
    var isTopOneCorrect: Bool {
        expectsNoMatch ? currentCardID == nil : expectedCardID == currentCardID
    }
    var isTopFiveCorrect: Bool {
        expectsNoMatch ? currentCardID == nil : expectedCardID.map(currentTopFiveCardIDs.contains) ?? false
    }
    // An unlabeled abstention is a baseline, not proof that the image was a negative.
    var needsReview: Bool { expectedCardID == nil && !expectsNoMatch && currentCardID != nil }
    var isFalsePositiveRegression: Bool { expectsNoMatch && currentCardID != nil }
    var isMissRegression: Bool { expectedCardID != nil && currentCardID == nil }
    var didStrategyChange: Bool {
        guard let baselineStrategy, let currentStrategy else { return false }
        return baselineStrategy != currentStrategy
    }
}

struct ScannerReplayReport: Identifiable {
    let id = UUID()
    let totalFrames: Int
    let processedFrames: Int
    let stableFrames: Int
    let changedFrames: Int
    let topOneCorrectFrames: Int
    let positiveReferenceFrames: Int
    let topFiveHits: Int
    let falsePositiveRegressions: Int
    let missRegressions: Int
    let strategyChangedFrames: Int
    let meanLatencyMs: Double
    let p95LatencyMs: Double
    let comparisons: [ScannerReplayFrameComparison]

    var newMatches: [ScannerReplayFrameComparison] { comparisons.filter(\.needsReview) }

    var stabilityRate: Double {
        guard processedFrames > 0 else { return 0 }
        return Double(stableFrames) / Double(processedFrames)
    }

    var accuracyRate: Double {
        guard processedFrames > 0 else { return 0 }
        return Double(topOneCorrectFrames) / Double(processedFrames)
    }

    var topFiveRecall: Double {
        guard positiveReferenceFrames > 0 else { return 0 }
        return Double(topFiveHits) / Double(positiveReferenceFrames)
    }
}

struct CardScannerReplayRunner {
    let coordinator: CardScannerCoordinator

    func run(
        replay: ScannerReplayImport,
        context: CardScannerContext
    ) async -> ScannerReplayReport {
        var comparisons: [ScannerReplayFrameComparison] = []
        comparisons.reserveCapacity(replay.recording.frames.count)

        for frame in replay.recording.frames where frame.captureMode != ScannerCaptureMode.binder.rawValue {
            guard let image = replay.images[frame.imageFile]
                ?? replay.images[URL(fileURLWithPath: frame.imageFile).lastPathComponent]
            else { continue }

            let started = ContinuousClock.now
            var frameContext = context
            frameContext.mode = ScanMode(rawValue: frame.mode) ?? context.mode
            // Replay the actual capture path, including still-only hypotheses,
            // without making any replayed image eligible for server fallback.
            frameContext.enginePreference = .localOnly
            frameContext.saveDebugCapture = false
            frameContext.guidePhoto = nil
            if frame.replaySource == .photoCapture, let recipe = frame.inputImageTransform,
               let original = replay.images[recipe.sourceImageFile]
                ?? replay.images[URL(fileURLWithPath: recipe.sourceImageFile).lastPathComponent] {
                frameContext.guidePhoto = recipe.guidePhoto(original: original, input: image)
            }
            let result = await coordinator.scan(
                image: image,
                context: frameContext,
                source: frame.replaySource
            )
            let elapsed = started.duration(to: .now)
            let elapsedMs = Double(elapsed.components.seconds) * 1_000
                + Double(elapsed.components.attoseconds) / 1_000_000_000_000_000

            let candidates: [CardScanCandidate]
            switch result {
            case .success(let scan): candidates = [scan.primary] + scan.alternatives
            case .failure: candidates = []
            }
            let candidate = candidates.first
            let baselineCardID = frame.identified ? frame.bestMatchCardId : nil
            let explicitlyNegative = frame.expectedNoMatch == true
            let expectedCardID = explicitlyNegative ? nil : (frame.expectedCardId ?? baselineCardID)

            comparisons.append(ScannerReplayFrameComparison(
                id: frame.index,
                imageFile: frame.imageFile,
                baselineCardID: baselineCardID,
                expectedCardID: expectedCardID,
                expectsNoMatch: explicitlyNegative,
                currentCardID: candidate?.details.identity.id,
                currentTopFiveCardIDs: candidates.prefix(5).map { $0.details.identity.id },
                currentName: candidate?.details.identity.name,
                currentConfidence: candidate?.confidence.score,
                baselineStrategy: frame.strategy,
                currentStrategy: candidate?.originatingStrategy.displayName,
                elapsedMs: elapsedMs
            ))
        }

        let latencies = comparisons.map(\.elapsedMs).sorted()
        let mean = latencies.isEmpty ? 0 : latencies.reduce(0, +) / Double(latencies.count)
        let p95Index = latencies.isEmpty
            ? 0
            : min(latencies.count - 1, Int((Double(latencies.count) * 0.95).rounded(.up)) - 1)
        let p95 = latencies.isEmpty ? 0 : latencies[p95Index]
        let stable = comparisons.filter(\.isStable).count
        let positiveReferences = comparisons.filter { $0.expectedCardID != nil }

        return ScannerReplayReport(
            totalFrames: replay.recording.frames.count,
            processedFrames: comparisons.count,
            stableFrames: stable,
            changedFrames: comparisons.count - stable,
            topOneCorrectFrames: comparisons.filter(\.isTopOneCorrect).count,
            positiveReferenceFrames: positiveReferences.count,
            topFiveHits: positiveReferences.filter(\.isTopFiveCorrect).count,
            falsePositiveRegressions: comparisons.filter(\.isFalsePositiveRegression).count,
            missRegressions: comparisons.filter(\.isMissRegression).count,
            strategyChangedFrames: comparisons.filter(\.didStrategyChange).count,
            meanLatencyMs: mean,
            p95LatencyMs: p95,
            comparisons: comparisons
        )
    }
}

enum ScannerReplayImportError: LocalizedError {
    case manifestMissing
    case manifestInvalid(Error)
    case framesMissing(expected: Int, loaded: Int)

    var errorDescription: String? {
        switch self {
        case .manifestMissing:
            return "Select an extracted scanner recording folder, or select results.json together with its frame images."
        case .manifestInvalid(let error):
            return "The scanner recording manifest is invalid: \(error.localizedDescription)"
        case .framesMissing(let expected, let loaded):
            return "The recording contains \(expected) frame references, but only \(loaded) images could be loaded."
        }
    }
}

enum ScannerReplayDocumentLoader {
    static func load(urls: [URL]) throws -> ScannerReplayImport {
        let securityScopedURLs = urls.filter { $0.startAccessingSecurityScopedResource() }
        defer { securityScopedURLs.forEach { $0.stopAccessingSecurityScopedResource() } }

        var files: [URL] = []
        for url in urls {
            files.append(contentsOf: expandedFiles(at: url))
        }
        guard let manifestURL = files.first(where: { $0.lastPathComponent == "results.json" })
            ?? files.first(where: { $0.pathExtension.lowercased() == "json" })
        else {
            throw ScannerReplayImportError.manifestMissing
        }

        let recording: RecordedScanBundle
        do {
            recording = try JSONDecoder().decode(
                RecordedScanBundle.self,
                from: try coordinatedData(from: manifestURL)
            )
        } catch {
            throw ScannerReplayImportError.manifestInvalid(error)
        }

        var images: [String: CGImage] = [:]
        let imageURLs = files.filter { ["jpg", "jpeg", "png", "heic"].contains($0.pathExtension.lowercased()) }
        for url in imageURLs {
            guard let source = CGImageSourceCreateWithData(try coordinatedData(from: url) as CFData, nil),
                  let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
            else { continue }
            images[url.lastPathComponent] = image
            if let frame = recording.frames.first(where: {
                URL(fileURLWithPath: $0.imageFile).lastPathComponent == url.lastPathComponent
            }) {
                images[frame.imageFile] = image
            }
        }

        for frame in recording.frames where images[frame.imageFile] == nil {
            if let transform = frame.inputImageTransform,
               let source = images[transform.sourceImageFile]
                ?? images[URL(fileURLWithPath: transform.sourceImageFile).lastPathComponent],
               let input = transform.apply(to: source) {
                images[frame.imageFile] = input
            }
        }
        let loadedFrames = recording.frames.filter { images[$0.imageFile] != nil }.count
        guard loadedFrames == recording.frames.count else {
            throw ScannerReplayImportError.framesMissing(
                expected: recording.frames.count,
                loaded: loadedFrames
            )
        }
        return ScannerReplayImport(recording: recording, images: images)
    }

    private static func expandedFiles(at url: URL) -> [URL] {
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else {
            return []
        }
        guard isDirectory.boolValue else { return [url] }
        let keys: [URLResourceKey] = [.isRegularFileKey]
        let enumerator = FileManager.default.enumerator(
            at: url,
            includingPropertiesForKeys: keys,
            options: [.skipsHiddenFiles]
        )
        return (enumerator?.allObjects as? [URL] ?? []).filter { candidate in
            (try? candidate.resourceValues(forKeys: Set(keys)).isRegularFile) == true
        }
    }

    private static func coordinatedData(from url: URL) throws -> Data {
        return try Data(contentsOf: url)
    }
}
