// @tcger-feature {"id":"scanner.options.language","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.options.torch","platform":"ios","status":"implemented","requires":["camera-torch"]}
// @tcger-feature {"id":"scanner.results.autoOpen","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.results.sessionTray","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.sharedWebSession","platform":"ios","status":"implemented","modes":["server"],"requires":["authenticated-server"]}
// @tcger-feature {"id":"scanner.binder.savePagePhotos","platform":"ios","status":"implemented"}

import SwiftUI
import UIKit

struct ScannerCameraToolbar<LeadingContent: View>: View {
    @ObservedObject var cameraController: CardScannerCameraController
    let scopeTitle: String?
    let onDismiss: (() -> Void)?
    var dismissIcon: String = "xmark"
    @ObservedObject var scanner: CardScannerViewModel
    @Binding var automaticallyShowResults: Bool
    @Binding var priceModeEnabled: Bool
    @Binding var savesBinderPageImages: Bool
    @Binding var replacesBinderPageImages: Bool
    @Binding var assumedLanguage: String
    @Binding var printingMode: ScannerPrintingMode
    @Binding var sharedSessionCode: String
    let availableScanEngines: [ScanEnginePreference]
    let sharedSessionUnavailableMessage: String?
    let priceModeAvailable: Bool
    let priceModeAvailabilityMessage: String?
    let showsBinderOptions: Bool
    let showsTestInputs: Bool
    let isProcessing: Bool
    let onLoadPhoto: () -> Void
    let onLoadPhotos: () -> Void
    let demoTitle: String
    let onRunDemo: () -> Void
    @ViewBuilder let leadingContent: () -> LeadingContent

    var body: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 12) {
                toolbarContent
            }
        } else {
            toolbarContent
        }
    }

    private var toolbarContent: some View {
        HStack(spacing: 10) {
            if let onDismiss {
                Button(action: onDismiss) {
                    dismissButtonLabel
                }
                .accessibilityLabel("Close scanner")
            }

            leadingContent()

            if let scopeTitle {
                Text(scopeTitle)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(.ultraThinMaterial, in: Capsule())
            }

            Spacer()

            Button {
                scanner.showingScannerOptions = true
            } label: {
                scannerOptionsLabel
            }
            .popover(isPresented: $scanner.showingScannerOptions, arrowEdge: .top) {
                ScannerOptionsPopover(
                    cameraController: cameraController,
                    scanner: scanner,
                    automaticallyShowResults: $automaticallyShowResults,
                    priceModeEnabled: $priceModeEnabled,
                    savesBinderPageImages: $savesBinderPageImages,
                    replacesBinderPageImages: $replacesBinderPageImages,
                    assumedLanguage: $assumedLanguage,
                    printingMode: $printingMode,
                    sharedSessionCode: $sharedSessionCode,
                    availableScanEngines: availableScanEngines,
                    sharedSessionUnavailableMessage: sharedSessionUnavailableMessage,
                    priceModeAvailable: priceModeAvailable,
                    priceModeAvailabilityMessage: priceModeAvailabilityMessage,
                    showsBinderOptions: showsBinderOptions,
                    showsTestInputs: showsTestInputs,
                    isProcessing: isProcessing,
                    onLoadPhoto: onLoadPhoto,
                    onLoadPhotos: onLoadPhotos,
                    demoTitle: demoTitle,
                    onRunDemo: onRunDemo
                )
                .presentationCompactAdaptation(.popover)
            }
            .foregroundStyle(.primary)
            .accessibilityLabel("Scanner options")
            .accessibilityIdentifier(ParityControlID.actionScannerOptions)
            .accessibilityValue(
                (showsBinderOptions
                    ? "Binder scan, automatic results "
                    : "\(scanner.triggerMode.displayName), automatic results ")
                    + (automaticallyShowResults && scanner.triggerMode == .manual ? "on" : "off")
                    + ", price mode \(priceModeEnabled ? "on" : "off")"
                    + (showsBinderOptions
                        ? ", save binder page photos \(savesBinderPageImages ? "on" : "off")"
                        : "")
            )

            if cameraController.isTorchAvailable {
                Button(action: cameraController.toggleTorch) {
                    torchButtonLabel
                }
                .accessibilityLabel(cameraController.isTorchEnabled ? "Turn off flashlight" : "Turn on flashlight")
                .accessibilityValue(cameraController.isTorchEnabled ? "On" : "Off")
            }
        }
    }

    @ViewBuilder
    private var dismissButtonLabel: some View {
        if #available(iOS 26.0, *) {
            Image(systemName: dismissIcon)
                .font(.headline)
                .foregroundStyle(.primary)
                .frame(width: 44, height: 44)
                .contentShape(Circle())
                .glassEffect(.regular.interactive(), in: .circle)
        } else {
            Image(systemName: dismissIcon)
                .font(.headline)
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .background(.ultraThinMaterial, in: Circle())
        }
    }

    @ViewBuilder
    private var scannerOptionsLabel: some View {
        if #available(iOS 26.0, *) {
            Image(systemName: "ellipsis")
                .font(.headline)
                .frame(width: 44, height: 44)
                .contentShape(Circle())
                .glassEffect(.regular.interactive(), in: .circle)
        } else {
            Image(systemName: "ellipsis")
                .font(.headline)
                .frame(width: 44, height: 44)
                .background(.ultraThinMaterial, in: Circle())
        }
    }

    @ViewBuilder
    private var torchButtonLabel: some View {
        if #available(iOS 26.0, *) {
            Image(systemName: cameraController.isTorchEnabled ? "flashlight.on.fill" : "flashlight.off.fill")
                .font(.headline)
                .foregroundStyle(cameraController.isTorchEnabled ? Color.yellow : Color.primary)
                .frame(width: 44, height: 44)
                .contentShape(Circle())
                .glassEffect(.regular.interactive(), in: .circle)
        } else {
            Image(systemName: cameraController.isTorchEnabled ? "flashlight.on.fill" : "flashlight.off.fill")
                .font(.headline)
                .foregroundStyle(cameraController.isTorchEnabled ? Color.yellow : Color.white)
                .frame(width: 44, height: 44)
                .background(.ultraThinMaterial, in: Circle())
        }
    }
}

/// A stable, independently scrollable presentation for scanner settings.
/// The system `Menu` rebuilt its tall menu whenever live scanner state changed,
/// which reset an in-progress scroll to the first item.
private struct ScannerOptionsPopover: View {
    @Environment(\.dismiss) private var dismiss

    @ObservedObject var cameraController: CardScannerCameraController
    @ObservedObject var scanner: CardScannerViewModel
    @State private var showingRecentCaptures = false
    @Binding var automaticallyShowResults: Bool
    @Binding var priceModeEnabled: Bool
    @Binding var savesBinderPageImages: Bool
    @Binding var replacesBinderPageImages: Bool
    @Binding var assumedLanguage: String
    @Binding var printingMode: ScannerPrintingMode
    @Binding var sharedSessionCode: String
    let availableScanEngines: [ScanEnginePreference]
    let sharedSessionUnavailableMessage: String?
    let priceModeAvailable: Bool
    let priceModeAvailabilityMessage: String?
    let showsBinderOptions: Bool
    let showsTestInputs: Bool
    let isProcessing: Bool
    let onLoadPhoto: () -> Void
    let onLoadPhotos: () -> Void
    let demoTitle: String
    let onRunDemo: () -> Void

    @AppStorage(ScannerPerfOptions.ocrEnabledDefaultsKey)
    private var ocrEnabled = true
    @AppStorage(ScannerTrayLayout.defaultsKey) private var trayLayout: ScannerTrayLayout = .recent

    var body: some View {
        NavigationStack {
            Form {
                Section("Session") {
                    NavigationLink {
                        ScannerDefaultsView(
                            assumedLanguage: $assumedLanguage,
                            printingMode: $printingMode,
                            selectedEngine: $scanner.selectedEngine,
                            availableScanEngines: availableScanEngines,
                            showsRecognitionEngine: showsTestInputs,
                            isProcessing: isProcessing
                        )
                    } label: {
                        LabeledContent {
                            Text(printingMode.displayName)
                        } label: {
                            Label("Defaults", systemImage: "character.book.closed")
                        }
                    }

                    NavigationLink {
                        SharedWebSessionSettingsView(
                            sessionCode: $sharedSessionCode,
                            unavailableMessage: sharedSessionUnavailableMessage
                        )
                    } label: {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Shared Web Session")
                                if !sharedSessionCode.isEmpty {
                                    Text(sharedSessionCode)
                                        .font(.caption.monospaced())
                                        .foregroundStyle(.secondary)
                                }
                            }
                        } icon: {
                            Image(systemName: "iphone.and.arrow.forward")
                        }
                    }
                }

                if cameraController.availableCameras.count > 1 {
                    Section("Camera") {
                        ForEach(cameraController.availableCameras) { camera in
                            Button {
                                cameraController.selectCamera(id: camera.id)
                            } label: {
                                HStack {
                                    Label(camera.displayName, systemImage: camera.systemImage)
                                    Spacer()
                                    if cameraController.selectedCameraID == camera.id {
                                        Image(systemName: "checkmark")
                                    }
                                }
                            }
                            .disabled(isProcessing)
                            .accessibilityAddTraits(
                                cameraController.selectedCameraID == camera.id ? .isSelected : []
                            )
                        }
                    }
                }

                if !showsBinderOptions {
                    Section {
                        Picker("Capture", selection: $scanner.triggerMode) {
                            ForEach(ScannerTriggerMode.allCases) { mode in
                                Text(mode.displayName).tag(mode)
                            }
                        }
                        .pickerStyle(.inline)
                        .labelsHidden()
                        .disabled(isProcessing)
                    } header: {
                        Text("Single-card scan")
                    } footer: {
                        Text("Continuous keeps the camera open. Swap in a different card after each match. For another copy of the same card, clear the frame briefly or tap Next.")
                    }
                }

                Section("Photo library") {
                    Button {
                        dismiss()
                        onLoadPhoto()
                    } label: {
                        Label("Load Photo", systemImage: "photo")
                    }
                    .disabled(isProcessing)

                    Button {
                        dismiss()
                        onLoadPhotos()
                    } label: {
                        Label("Load Photos in Bulk", systemImage: "photo.stack")
                    }
                    .disabled(isProcessing)
                }

                if !showsBinderOptions {
                    Section {
                        if scanner.triggerMode == .manual {
                            Toggle(isOn: $automaticallyShowResults) {
                                Label(
                                    "Open Results Automatically",
                                    systemImage: "rectangle.portrait.and.arrow.forward"
                                )
                            }
                            .disabled(isProcessing)
                        }

                        Picker(selection: $trayLayout) {
                            Text("Recent Cards").tag(ScannerTrayLayout.recent)
                            Text("Latest Card").tag(ScannerTrayLayout.latest)
                        } label: {
                            Label("Scan Tray", systemImage: "rectangle.stack")
                        }
                        .pickerStyle(.menu)
                        .accessibilityIdentifier(ParityControlID.optionScannerTrayLayout)

                        Toggle(isOn: $priceModeEnabled) {
                            Label("Price Mode", systemImage: "dollarsign.circle")
                        }
                        .disabled(isProcessing || !priceModeAvailable)
                        .accessibilityHint(
                            priceModeAvailabilityMessage
                                ?? "Shows a market price for each scan and a running session total"
                        )
                    } header: {
                        Text("Results")
                    } footer: {
                        if let priceModeAvailabilityMessage, !priceModeAvailable {
                            Text(priceModeAvailabilityMessage)
                        }
                    }
                }

                if scanner.serverOutlinesAvailableForSession {
                    Section {
                        Picker("Card outlines", selection: $scanner.outlineMode) {
                            ForEach(ScannerOutlineMode.allCases) { mode in
                                Text(mode.displayName).tag(mode)
                            }
                        }
                        .disabled(isProcessing)
                    } footer: {
                        Text(scanner.outlineMode == .serverPrecision
                            ? "Captured photos go to your server for precise outlines. Live preview stays on this device."
                            : "Card outlines stay on this device.")
                        if let status = scanner.outlineStatus {
                            Text(status)
                        }
                    }
                }

                Section {
                    Toggle(isOn: $ocrEnabled) {
                        Label("Use OCR for Difficult Scans", systemImage: "text.viewfinder")
                    }
                    .disabled(isProcessing)
                } header: {
                    Text("Recognition")
                } footer: {
                    Text("Uses titles and collector numbers only when visual matching is uncertain. This setting is saved for future scans.")
                }

                if showsBinderOptions {
                    Section("Binder scans") {
                        Toggle(isOn: $savesBinderPageImages) {
                            Label("Save Page Photos", systemImage: "photo.on.rectangle.angled")
                        }
                        .disabled(isProcessing)

                        if savesBinderPageImages {
                            Toggle(isOn: $replacesBinderPageImages) {
                                Label(
                                    "Replace Photos on Retake",
                                    systemImage: "arrow.triangle.2.circlepath"
                                )
                            }
                            .disabled(isProcessing)
                        }
                    }
                }

                if showsTestInputs {
                    Section("Developer Tools") {
                        Button {
                            dismiss()
                            onRunDemo()
                        } label: {
                            Label(demoTitle, systemImage: "testtube.2")
                        }
                        .disabled(isProcessing)

                        if sharedSessionUnavailableMessage == nil {
                            Toggle("Save Debug Capture", isOn: $scanner.saveDebugCapture)
                                .accessibilityIdentifier(ParityControlID.optionScannerSaveServerDebugCapture)
                                .disabled(isProcessing)
                            if scanner.saveDebugCapture {
                                Text("Uploads the photo, crops and diagnostic details to your server.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                TextField("Optional capture notes", text: $scanner.captureNotes, axis: .vertical)
                                    .disabled(isProcessing)
                            }
                            Button("Recent Debug Captures") { showingRecentCaptures = true }
                                .accessibilityIdentifier(ParityControlID.actionScannerDebugRecentCaptures)
                        }
                    }
                }
            }
            .navigationTitle("Scanner Options")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .frame(idealWidth: 360, idealHeight: 560)
        .sheet(isPresented: $showingRecentCaptures) {
            RecentDebugCapturesSheet(color: .accentColor)
        }
    }
}

struct ScannerPerformanceSettings: View {
    @AppStorage(ScannerPerfOptions.vectorizedANNDefaultsKey)
    private var vectorizedANNEnabled = true
    @AppStorage(ScannerPerfOptions.allowedIndexCacheDefaultsKey)
    private var allowedIndexCacheEnabled = true
    @AppStorage(ScannerPerfOptions.stagedHypothesesDefaultsKey)
    private var stagedHypothesesEnabled = true
    @AppStorage(ScannerPerfOptions.batchedOrientationDefaultsKey)
    private var batchedOrientationEnabled = false
    @AppStorage(ScannerPerfOptions.warmStartDefaultsKey)
    private var warmStartEnabled = true
    @AppStorage(ScannerPerfOptions.concurrentOrientationsDefaultsKey)
    private var concurrentOrientationsEnabled = true
    @AppStorage(ScannerPerfOptions.fastCaptureDefaultsKey)
    private var fastCaptureEnabled = true
    @AppStorage(ScannerEncoderVariant.defaultsKey)
    private var encoderVariantRaw = ScannerEncoderVariant.arcface.rawValue
    @AppStorage(ScannerPerfOptions.fastFooterOCRDefaultsKey)
    private var fastFooterOCREnabled = true
    @AppStorage(ScannerPerfOptions.leanOCRStripsDefaultsKey)
    private var leanOCRStripsEnabled = true
    @AppStorage(ScannerPerfOptions.footerFirstOCRDefaultsKey)
    private var footerFirstOCREnabled = true

    var body: some View {
        Form {
            Section {
                Picker(selection: $encoderVariantRaw) {
                    ForEach(ScannerEncoderVariant.allCases) { variant in
                        Text(variant.displayName).tag(variant.rawValue)
                    }
                } label: {
                    Label("Recognition Model", systemImage: "brain")
                }
            } header: {
                Text("Encoder")
            } footer: {
                Text("Switches the embedding model, its index, and its calibrated thresholds together. Applies the next time the scanner opens.")
            }

            Section {
                Toggle(isOn: $vectorizedANNEnabled) {
                    Label("Fast Index Search", systemImage: "bolt")
                }
                Toggle(isOn: $stagedHypothesesEnabled) {
                    Label("Staged Crop Retries", systemImage: "square.stack.3d.up")
                }
                Toggle(isOn: $allowedIndexCacheEnabled) {
                    Label("Cache Search Scope", systemImage: "internaldrive")
                }
                Toggle(isOn: $concurrentOrientationsEnabled) {
                    Label("Parallel Orientation Check", systemImage: "arrow.triangle.branch")
                }
                Toggle(isOn: $batchedOrientationEnabled) {
                    Label("Batched Orientation Check", systemImage: "rotate.right")
                }
                Toggle(isOn: $warmStartEnabled) {
                    Label("Preload Scanner Models", systemImage: "bolt.badge.clock")
                }
                Toggle(isOn: $fastCaptureEnabled) {
                    Label("Fast Shutter Capture", systemImage: "camera.badge.clock")
                }
                Toggle(isOn: $fastFooterOCREnabled) {
                    Label("Fast Footer OCR", systemImage: "number.square")
                }
                Toggle(isOn: $leanOCRStripsEnabled) {
                    Label("Lean OCR Strips", systemImage: "textformat.size.smaller")
                }
                Toggle(isOn: $footerFirstOCREnabled) {
                    Label("Footer-First OCR", systemImage: "arrow.up.doc")
                }
            } header: {
                Text("Speed")
            } footer: {
                Text("Compare scanner performance with individual optimizations on or off. Changes apply to the next scan. Reopen the scanner to change preloading.")
            }
        }
        .navigationTitle("Scanner Performance")
        .navigationBarTitleDisplayMode(.inline)
        .scrollEdgeEffectStyle(.soft, for: .top)
    }
}

private struct ScannerDefaultsView: View {
    @Binding var assumedLanguage: String
    @Binding var printingMode: ScannerPrintingMode
    @Binding var selectedEngine: ScanEnginePreference
    let availableScanEngines: [ScanEnginePreference]
    let showsRecognitionEngine: Bool
    let isProcessing: Bool

    var body: some View {
        Form {
            Section("Card Recognition") {
                Picker("Language", selection: $assumedLanguage) {
                    ForEach(CardLanguage.supportedNames, id: \.self) { language in
                        Text(language).tag(language)
                    }
                }
                .pickerStyle(.navigationLink)

                Picker("Printing", selection: $printingMode) {
                    ForEach(ScannerPrintingMode.allCases) { mode in
                        Text(mode.displayName).tag(mode)
                    }
                }
                .pickerStyle(.navigationLink)

                Text(printingMode.explanation)
                    .font(.footnote)
                    .foregroundStyle(.secondary)

                if showsRecognitionEngine {
                    Picker("Recognition Engine", selection: $selectedEngine) {
                        ForEach(availableScanEngines) { engine in
                            Text(engine.displayName).tag(engine)
                        }
                    }
                    .pickerStyle(.navigationLink)
                    .disabled(isProcessing || availableScanEngines.count < 2)
                }
            }
        }
        .navigationTitle("Defaults")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct SharedWebSessionSettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @Binding private var sessionCode: String
    @State private var draftCode: String

    let unavailableMessage: String?

    init(sessionCode: Binding<String>, unavailableMessage: String?) {
        _sessionCode = sessionCode
        _draftCode = State(initialValue: sessionCode.wrappedValue)
        self.unavailableMessage = unavailableMessage
    }

    var body: some View {
        Form {
            Section {
                TextField("Session code", text: $draftCode)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .fontDesign(.monospaced)
                    .disabled(unavailableMessage != nil)

                Button {
                    sessionCode = normalizedCode
                    dismiss()
                } label: {
                    Label(
                        sessionCode.isEmpty ? "Connect Session" : "Update Session",
                        systemImage: "link"
                    )
                }
                .disabled(normalizedCode.isEmpty || unavailableMessage != nil)
            } footer: {
                Text(unavailableMessage ?? "Start an iPhone session from the web Scan page, then enter its code here. Scans already in this tray and new scans will appear on the web.")
            }

            if !sessionCode.isEmpty {
                Section {
                    Button("Disconnect Web Session", role: .destructive) {
                        sessionCode = ""
                        dismiss()
                    }
                }
            }
        }
        .navigationTitle("Shared Web Session")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var normalizedCode: String {
        draftCode
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .uppercased()
    }
}

extension CardScanCandidate {
    var printingLabel: String {
        let identity = details.identity
        let set = identity.setCode?.uppercased() ?? identity.setName ?? identity.game.displayName
        guard let number = identity.collectorNumber ?? details.sourceCard?.collectorNumber,
              !number.isEmpty else { return set }
        return "\(set) · #\(number)"
    }

    func matchesPrintingSearch(_ query: String) -> Bool {
        let identity = details.identity
        let searchable = [printingLabel, identity.setName, identity.releaseDate]
            .compactMap { $0 }.joined(separator: " ")
        return query.split(whereSeparator: \.isWhitespace).allSatisfy {
            searchable.localizedStandardContains(String($0))
        }
    }

    var scoreLabel: String {
        if originatingStrategy == .manual { return "Manual match" }
        return confidence.score.formatted(.percent.precision(.fractionLength(0))) + " match"
    }
}

nonisolated enum ScannerTrayLayout: String {
    case recent, latest

    static let defaultsKey = "scanner.sessionTray.layout"
    static let spacing: CGFloat = 6

    func showsList(count: Int) -> Bool {
        self == .recent && count > 1
    }

    // Fit whole cards between the leading edge and the pinned Review button.
    // Large text or a narrow phone can reduce the strip to one card per swipe.
    static func tileWidth(available: CGFloat, minimum: CGFloat, count: Int) -> CGFloat {
        let slots = floor((available + spacing) / (minimum + spacing))
        let visible = max(1, min(CGFloat(count), slots))
        return max(0, (available - (visible - 1) * spacing) / visible)
    }
}

struct ScannerSessionTray: View {
    let results: [CardScanResult]
    let pendingCardName: String?
    let pendingCount: Int
    let pendingRequired: Int
    let color: Color
    let showsPrices: Bool
    let priceQuotes: [CardScanResult.ID: ScannerPriceQuote]
    let totalPriceText: String?
    let isLoadingPrices: Bool
    let guidance: String?
    let onReview: () -> Void
    let onSelect: (CardScanResult) -> Void
    let onRemove: (CardScanResult.ID) -> Void

    @AppStorage(ScannerTrayLayout.defaultsKey) private var trayLayout: ScannerTrayLayout = .recent
    @ScaledMetric(relativeTo: .caption) private var minimumTileWidth: CGFloat = 106
    @ScaledMetric(relativeTo: .caption) private var rowHeight: CGFloat = 42
    @ScaledMetric(relativeTo: .caption) private var detailHeight: CGFloat = 17

    var body: some View {
        HStack(spacing: 12) {
            if trayLayout.showsList(count: results.count) {
                recentCards
            } else if let result = results.last {
                latestCard(result)
            } else if let pendingCardName, pendingCount > 0 {
                VStack(alignment: .leading, spacing: 5) {
                    HStack {
                        Text(pendingCardName)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(1)
                        Spacer(minLength: 0)
                        Text("Hold steady")
                            .font(.caption)
                    }
                    ProgressView(value: Double(pendingCount), total: Double(max(pendingRequired, 1)))
                        .tint(color)
                }
                .accessibilityElement(children: .combine)
            } else if let guidance {
                Label(guidance, systemImage: "viewfinder")
                    .font(.subheadline.weight(.medium))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
            }

            if !results.isEmpty {
                Divider().frame(height: 34)
                reviewButton
            }
        }
        // Reserve the same height for ready, confirming and captured states.
        // The camera crop follows this tray, so a height jump would move the guide.
        .frame(minHeight: cardHeight + (guidance == nil ? 0 : detailHeight))
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .glassEffect(.regular, in: .rect(cornerRadius: 24))
        .accessibilityElement(children: .contain)
    }

    private var reviewButton: some View {
        Button(action: onReview) {
            VStack(spacing: 2) {
                HStack(spacing: 5) {
                    Label("\(results.count)", systemImage: "rectangle.stack.fill")
                        .font(.subheadline.bold())
                    Image(systemName: "chevron.right").font(.caption2.bold())
                }
                Text(showsPrices ? totalPriceText ?? (isLoadingPrices ? "Pricing…" : "No prices") : "Review")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .monospacedDigit()
            .frame(minWidth: 50, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .layoutPriority(1)
        .accessibilityLabel("Review \(results.count) scanned cards")
        .accessibilityValue(showsPrices ? totalPriceText ?? "" : "")
        .accessibilityHint("Correct matches, add to a binder or clear this session")
        .accessibilityIdentifier(ParityControlID.actionScannerReviewSession)
    }

    private var cardHeight: CGFloat {
        max(44, rowHeight + (showsPrices ? detailHeight : 0))
    }

    private var recentCards: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: ScannerTrayLayout.spacing) {
                        ForEach(results.reversed()) { result in
                            recentCard(result)
                                .containerRelativeFrame(.horizontal) { available, _ in
                                    ScannerTrayLayout.tileWidth(
                                        available: available, minimum: minimumTileWidth, count: results.count
                                    )
                                }
                        }
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.viewAligned)
                .frame(height: cardHeight)
                .onChange(of: results.last?.id) { _, newest in
                    // Follow new captures, including another copy of the same
                    // printing. Price and recognition updates leave browsing alone.
                    if let newest { proxy.scrollTo(newest, anchor: .leading) }
                }
            }
            if guidance != nil {
                guidanceLine.frame(height: detailHeight)
            }
        }
    }

    private func recentCard(_ result: CardScanResult) -> some View {
        let candidate = result.primary
        let identity = candidate.details.identity
        let code = identity.setCode?.uppercased() ?? identity.game.displayName
        let score = candidate.confidence.score.formatted(.percent.precision(.fractionLength(0)))
        let subtitle = result.printingStatus ?? (candidate.originatingStrategy == .manual
            ? candidate.printingLabel : "\(code) · \(score)")
        return resultButton(result) {
            HStack(spacing: 6) {
                Image(uiImage: UIImage(cgImage: result.capturedImage))
                    .resizable()
                    .scaledToFit()
                    .frame(width: 26, height: 37)
                    .clipShape(RoundedRectangle(cornerRadius: 4))
                VStack(alignment: .leading, spacing: 2) {
                    Text(identity.name)
                        .font(.caption.weight(.semibold))
                    Text(subtitle)
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                        .minimumScaleFactor(0.8)
                    if showsPrices {
                        Text(priceText(for: result))
                            .font(.caption2.weight(.medium).monospacedDigit())
                    }
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 5)
            .frame(height: cardHeight)
            .background(.quaternary, in: .rect(cornerRadius: 10))
            .contentShape(Rectangle())
        }
        .accessibilityLabel("\(identity.name), \(candidate.printingLabel), \(result.printingStatus ?? candidate.scoreLabel)")
        .accessibilityValue(showsPrices ? priceText(for: result) : "")
        .accessibilityHint("Open scan details. Swipe horizontally to browse recent cards.")
        .accessibilityIdentifier(result.id == results.last?.id
            ? ParityControlID.actionScannerLatestResult : ParityControlID.actionScannerRecentResult)
    }

    @ViewBuilder
    private var guidanceLine: some View {
        if let pendingCardName, pendingCount > 0 {
            Text("Checking \(pendingCardName) · \(pendingCount)/\(pendingRequired)")
                .font(.caption2.weight(.medium))
                .lineLimit(1)
        } else if let guidance {
            Text(guidance)
                .font(.caption2.weight(.medium))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }

    private func priceText(for result: CardScanResult) -> String {
        priceQuotes[result.id].map { $0.price.priceText(currency: $0.currency) }
            ?? (isLoadingPrices ? "Pricing…" : "No price")
    }

    private func resultButton<Content: View>(
        _ result: CardScanResult, @ViewBuilder label: () -> Content
    ) -> some View {
        Button { onSelect(result) } label: { label() }
            .buttonStyle(.plain)
            .contextMenu {
                if results.count > 1 {
                    Button {
                        trayLayout = trayLayout == .recent ? .latest : .recent
                    } label: {
                        if trayLayout == .recent {
                            Label("Show Latest Card", systemImage: "rectangle")
                        } else {
                            Label("Show Recent Cards", systemImage: "rectangle.stack")
                        }
                    }
                }
                Button(role: .destructive) { onRemove(result.id) } label: {
                    Label("Remove from Session", systemImage: "trash")
                }
            }
    }

    private func latestCard(_ result: CardScanResult) -> some View {
        let candidate = result.primary
        let quote = priceQuotes[result.id]
        return resultButton(result) {
            HStack(spacing: 10) {
                Image(uiImage: UIImage(cgImage: result.capturedImage))
                    .resizable()
                    .scaledToFit()
                    .frame(width: 32, height: 44)
                    .clipShape(RoundedRectangle(cornerRadius: 5))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(candidate.details.identity.name)
                        .font(.subheadline.weight(.semibold))
                    HStack(spacing: 5) {
                        Text(candidate.printingLabel)
                        Text("·")
                        Text(result.printingStatus ?? candidate.scoreLabel)
                            .monospacedDigit()
                            .layoutPriority(1)
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    if showsPrices {
                        Text([priceText(for: result), quote?.source].compactMap { $0 }.joined(separator: " · "))
                            .monospacedDigit()
                            .font(.caption)
                    }
                    guidanceLine
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .contentShape(Rectangle())
        }
        .accessibilityHint("Review the latest scan")
        .accessibilityIdentifier(ParityControlID.actionScannerLatestResult)
    }
}
