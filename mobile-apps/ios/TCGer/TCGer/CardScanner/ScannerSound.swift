// @tcger-feature {"id":"scanner.debug.scanSounds","platform":"ios","status":"implemented"}
import Foundation
#if canImport(AudioToolbox)
import AudioToolbox
#endif

/// Only completed captures make a sound. A newest-printing suggestion is
/// ready to save in Quick Scan. An unresolved Exact Printing needs review.
nonisolated enum ScannerSound: String, CaseIterable {
    case match
    case review

    static let defaultsKey = "scanner.developer.scanSounds"

    static func forResult(_ result: CardScanResult) -> Self {
        result.resolution == .nameOnly ? .review : .match
    }

    static func isEnabled(in defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: "developerToolsUnlocked") && defaults.bool(forKey: defaultsKey)
    }

    /// Two quiet, short mono cues. Fade at note boundaries to avoid clicks.
    /// Generate a standard 16-bit PCM WAV without relying on private system IDs.
    func wave() -> Data {
        let rate = 22_050
        let duration = self == .match ? 0.065 : 0.09
        let frequencies: [Double] = self == .match ? [784, 1_175] : [587, 440]
        let count = Int(Double(rate) * duration)
        let bytes = count * frequencies.count * 2
        var data = Data(capacity: 44 + bytes)
        func write<T: FixedWidthInteger>(_ value: T) {
            var encoded = value.littleEndian
            withUnsafeBytes(of: &encoded) { data.append(contentsOf: $0) }
        }
        data.append(contentsOf: "RIFF".utf8)
        write(UInt32(36 + bytes))
        data.append(contentsOf: "WAVEfmt ".utf8)
        write(UInt32(16))
        write(UInt16(1))
        write(UInt16(1))
        write(UInt32(rate))
        write(UInt32(rate * 2))
        write(UInt16(2))
        write(UInt16(16))
        data.append(contentsOf: "data".utf8)
        write(UInt32(bytes))
        for frequency in frequencies {
            for index in 0 ..< count {
                let t = Double(index) / Double(rate)
                let fade = min(1, t / 0.005, Double(count - 1 - index) / (0.02 * Double(rate)))
                write(Int16(7_000 * fade * sin(2 * .pi * frequency * t)))
            }
        }
        return data
    }

    func play() {
        #if canImport(AudioToolbox)
        guard Self.isEnabled() else { return }
        Task { await ScannerSoundPlayer.shared.play(self) }
        #endif
    }
}

/// A stationary, unreadable card warrants one prompt. A single blurry
/// preview, a duplicate or an empty table must stay quiet.
nonisolated struct ScannerMissFeedback {
    private var misses = 0
    private var empty = 0
    private var notified = false

    mutating func observeMiss(cardPresent: Bool, wellFramed: Bool) -> ScannerSound? {
        if !cardPresent {
            misses = 0
            empty += 1
            if empty >= 2 { notified = false }
            return nil
        }
        empty = 0
        guard wellFramed, !notified else {
            misses = 0
            return nil
        }
        misses += 1
        guard misses >= 3 else { return nil }
        notified = true
        return .review
    }

    mutating func interrupt() {
        misses = 0
        empty = 0
    }
}

#if canImport(AudioToolbox)
/// System Sound Services respects the silent switch and leaves the app's
/// audio session alone. Cache at most the two short sounds for this process.
private actor ScannerSoundPlayer {
    static let shared = ScannerSoundPlayer()
    private var identifiers: [ScannerSound: SystemSoundID] = [:]

    func play(_ cue: ScannerSound) {
        guard ScannerSound.isEnabled() else { return }
        if let identifier = identifiers[cue] {
            AudioServicesPlaySystemSound(identifier)
            return
        }
        let file = FileManager.default.temporaryDirectory
            .appendingPathComponent("tcger-scan-\(cue.rawValue).wav")
        var identifier: SystemSoundID = 0
        do { try cue.wave().write(to: file, options: .atomic) }
        catch { return }
        guard AudioServicesCreateSystemSoundID(file as CFURL, &identifier) == kAudioServicesNoError else { return }
        identifiers[cue] = identifier
        AudioServicesPlaySystemSound(identifier)
    }
}
#endif
