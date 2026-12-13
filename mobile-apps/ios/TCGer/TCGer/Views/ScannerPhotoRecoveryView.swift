// @tcger-feature {"id":"scanner.capture.gameRetry","platform":"ios","status":"implemented"}
import SwiftUI
import UIKit

enum ScannerPhotoRecoveryAction {
    case search
    case adjust
    case retry(ScanMode)
}

struct ScannerMissedPhoto: Identifiable {
    let id: UUID
    let session: EnvironmentStore.SessionIdentity
    let mode: ScanMode
    let image: CGImage
    let original: CGImage?
    let guide: CGRect?
    let intrinsics: ScannerCameraIntrinsics?
    let issue: ScannerCaptureQualityIssue?

    /// Show the original border around the guide, with handles initially
    /// aligned to what the user saw. The adjusted image stays on the phone.
    var adjustment: ScannerCropRescueRequest {
        if let original, let guide {
            let width = CGFloat(original.width), height = CGFloat(original.height)
            let quad = ScannerCropQuad(
                topLeft: CGPoint(x: guide.minX / width, y: guide.minY / height),
                topRight: CGPoint(x: guide.maxX / width, y: guide.minY / height),
                bottomRight: CGPoint(x: guide.maxX / width, y: guide.maxY / height),
                bottomLeft: CGPoint(x: guide.minX / width, y: guide.maxY / height)
            )
            if quad.isValid {
                return ScannerCropRescueRequest(
                    image: original, initialQuad: quad, sourceResultID: nil, localRetry: true
                )
            }
        }
        return ScannerCropRescueRequest(
            image: image, initialQuad: .centered(in: CGSize(width: image.width, height: image.height)),
            sourceResultID: nil, localRetry: true
        )
    }
}

struct ScannerPhotoRecoveryView: View {
    @Environment(\.dismiss) private var dismiss
    let photo: ScannerMissedPhoto
    let retryModes: [ScanMode]
    let onChoose: (ScannerPhotoRecoveryAction) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(spacing: 16) {
                    Image(uiImage: UIImage(cgImage: photo.image))
                        .resizable()
                        .scaledToFit()
                        .frame(width: 76, height: 108)
                        .clipShape(.rect(cornerRadius: 8))
                        .accessibilityLabel("Captured card")
                    VStack(alignment: .leading, spacing: 6) {
                        Text(photo.mode == .automatic ? "No match" : "No \(photo.mode.displayName) match")
                            .font(.title3.bold())
                        Text(advice)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                VStack(spacing: 0) {
                    if let only = retryModes.first, retryModes.count == 1 {
                        Button { choose(.retry(only)) } label: {
                            row("Try \(only.displayName) on This Photo", icon: "rectangle.stack")
                        }
                        Divider()
                    } else if !retryModes.isEmpty {
                        Menu {
                            ForEach(retryModes) { mode in
                                Button(mode.displayName) { choose(.retry(mode)) }
                            }
                        } label: {
                            row("Try Another Game", icon: "rectangle.stack")
                        }
                        Divider()
                    }
                    Button { choose(.adjust) } label: {
                        row("Adjust Corners", icon: "crop")
                    }
                    Divider()
                    Button { choose(.search) } label: {
                        row("Find Match", icon: "magnifyingglass")
                    }
                }
                .padding(.horizontal)
                .background(.quaternary, in: .rect(cornerRadius: 20))
            }
            .padding(.horizontal, 22)
            .padding(.top, 30)
        }
        .safeAreaInset(edge: .bottom) {
            Button { dismiss() } label: {
                Label("Scan Again", systemImage: "camera.fill")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .padding(.horizontal, 22)
            .padding(.vertical, 10)
        }
        .presentationDetents([.height(440), .large])
        .presentationDragIndicator(.visible)
    }

    private var advice: String {
        if let issue = photo.issue { return issue.hint + "." }
        if !retryModes.isEmpty { return "Check the game. You can retry this photo on your phone." }
        return "Check the printed name or adjust the four corners to include the full border."
    }

    private func row(_ title: String, icon: String) -> some View {
        Label(title, systemImage: icon)
            .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
            .multilineTextAlignment(.leading)
            .contentShape(Rectangle())
    }

    private func choose(_ action: ScannerPhotoRecoveryAction) {
        onChoose(action)
        dismiss()
    }
}
