// @tcger-feature {"id":"release.readiness","platform":"ios","status":"partial","limitation":"Release archive/export settings and artifact/physical-device readiness tooling are configured; no distribution signing identity, exported IPA or physical-device evidence is verified here."}
// @tcger-feature {"id":"settings.browse","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"scanner.debug.developerAccess","platform":"ios","status":"implemented"}

//
//  SettingsView.swift
//  TCGer
//

import SwiftUI

struct SettingsView: View {
    let parentProvidesNavigation: Bool

    @EnvironmentObject private var environmentStore: EnvironmentStore
    @AppStorage("cardScannerShowTestingTools") private var showScannerTestingTools = false
    @AppStorage("developerToolsUnlocked") private var developerToolsUnlocked = false
    @AppStorage(ScannerSound.defaultsKey) private var scannerSounds = false
    @AppStorage(ScannerDevModeStore.enabledDefaultsKey) private var scannerDevModeRecordingEnabled = false
    @AppStorage(ScannerDevModeStore.cropRescueEnabledDefaultsKey) private var scannerCropRescueEnabled = false
    @StateObject private var networkMonitor = NetworkMonitor.shared
    @StateObject private var catalogStore = CatalogStore.shared
    @StateObject private var scannerAssets = ScannerAssetStore.shared
    @StateObject private var offlinePackDownloads = PackOfflineDownloadManager.shared
    @State private var serverStatus: ServerStatusState = .checking
    @State private var showingResetAlert = false
    @State private var isApplyingRemotePreferences = false
    @State private var showingProfile = false
    @State private var showingDeleteServerAccount = false
    @State private var showingClearCacheAlert = false
    @State private var cacheSize: String = "Calculating..."
    @State private var lastSyncDate: Date?
    @State private var isSyncing = false
    @State private var isLoadingAppSettings = false
    @State private var isUpdatingAppSettings = false
    @State private var appSettingsError: String?
    @State private var isExporting = false
    @State private var showingExportSheet = false
    @State private var exportData: Data?
    @State private var exportFilename: String?
    @State private var gameDisableBlock: GameDisableBlock?
    @State private var failure: SettingsFailure?
    @State private var gamesBeingUpdated: Set<TCGGame> = []
    @State private var sampleDataLoaded = false
    @State private var localBackupURLs: [URL] = []
    @State private var localDataMessage: String?
    @State private var showingRemoveSampleAlert = false
    @State private var showingEraseLocalDataAlert = false
    @State private var showingHideDeveloperToolsAlert = false
    @State private var versionTapCount = 0
    @State private var offlineDownloadsGame: TCGGame?

    init(parentProvidesNavigation: Bool = false) {
        self.parentProvidesNavigation = parentProvidesNavigation
    }

    /// True when running fully on-device with no backend server.
    private var isLocalMode: Bool {
        environmentStore.serverConfiguration.isOnDevice
    }

    /// Developer tools stay hidden in every build until the About → Version
    /// row is tapped `versionTapsToUnlock` times. Keeping debug builds on the
    /// same path makes it possible to verify the customer-facing Settings UI.
    private var showDeveloperTools: Bool {
        developerToolsUnlocked
    }

    private static let versionTapsToUnlock = 7
    private static let privacyPolicyURL = URL(string: "https://tcger.ahmadjalil.com/privacy/")!
    private static let supportURL = URL(string: "https://tcger.ahmadjalil.com/support/")!

    /// Marketing version + build from the bundle, so the About row reflects the
    /// installed binary instead of a hardcoded string.
    private var appVersionString: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? "1.0.0"
        guard let build = info?["CFBundleVersion"] as? String, build != short else {
            return short
        }
        return "\(short) (\(build))"
    }

    private func registerVersionTap() {
        guard !developerToolsUnlocked else { return }
        versionTapCount += 1

        if versionTapCount >= Self.versionTapsToUnlock {
            versionTapCount = 0
            developerToolsUnlocked = true
            HapticManager.notification(.success)
        } else if versionTapCount >= Self.versionTapsToUnlock - 3 {
            HapticManager.selection()
        }
    }

    private func hideDeveloperTools() {
        developerToolsUnlocked = false
        showScannerTestingTools = false
        scannerSounds = false
        scannerDevModeRecordingEnabled = false
        scannerCropRescueEnabled = false
        versionTapCount = 0
        HapticManager.notification(.success)
    }

    /// Phone-only mode has no account, so preferences are always editable;
    /// against a server they need a session.
    private var canEditPreferences: Bool {
        isLocalMode || environmentStore.isAuthenticated
    }

    var body: some View {
        Group {
            if parentProvidesNavigation {
                settingsContent
            } else {
                NavigationStack {
                    settingsContent
                }
            }
        }
    }

    @ViewBuilder
    private var sampleDataAction: some View {
        if sampleDataLoaded {
            Button("Remove Sample Data", role: .destructive) {
                showingRemoveSampleAlert = true
            }
        } else {
            Button {
                LocalStore.shared.loadSampleData()
                environmentStore.loadSampleSmartFolders()
                sampleDataLoaded = LocalStore.shared.isSampleDataLoaded
            } label: {
                Label("Load Sample Data", systemImage: "sparkles")
            }
        }
    }

    private var settingsContent: some View {
        List {
                // Account Section — a server concept; phone-only mode has no
                // account, profile, or sign-in state to show.
                if !isLocalMode {
                    Section {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(displayEmail)
                                    .font(.headline)
                                if environmentStore.isAuthenticated {
                                    Text("Signed in")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                } else {
                                    Text("Guest access")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                            }
                            Spacer()
                            Image(systemName: "person.circle.fill")
                                .font(.title)
                                .foregroundColor(.accentColor)
                        }
                        .padding(.vertical, 4)

                        if environmentStore.isAuthenticated {
                            Button(action: { showingProfile = true }) {
                                HStack {
                                    Image(systemName: "person.text.rectangle")
                                        .foregroundColor(.accentColor)
                                    Text("View Profile")
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                            }

                            if environmentStore.isCurrentUserAdmin {
                                Label("Administrator", systemImage: "checkmark.shield.fill")
                                    .font(.caption)
                                    .foregroundColor(.blue)
                            }

                            if !environmentStore.isUsingSingleUserMode {
                                Button("Delete Server Account", role: .destructive) {
                                    showingDeleteServerAccount = true
                                }
                            }
                        }
                    } header: {
                        Text("Account")
                    }
                }

                // Appearance Section
                Section {
                    Picker("Theme", selection: $environmentStore.appColorScheme) {
                        ForEach(AppColorScheme.allCases) { scheme in
                            Text(scheme.displayName).tag(scheme)
                        }
                    }
                    .pickerStyle(.segmented)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Accent Color")
                            .font(.subheadline)
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 12) {
                            ForEach(AccentColorChoice.allCases) { accent in
                                Button {
                                    environmentStore.accentColorChoice = accent
                                } label: {
                                    Circle()
                                        .fill(accent.color)
                                        .frame(width: 36, height: 36)
                                        .overlay(
                                            Circle()
                                                .strokeBorder(Color.primary, lineWidth: environmentStore.accentColorChoice == accent ? 2.5 : 0)
                                        )
                                        .overlay(
                                            Group {
                                                if environmentStore.accentColorChoice == accent {
                                                    Image(systemName: "checkmark")
                                                        .font(.caption.bold())
                                                        .foregroundColor(.white)
                                                }
                                            }
                                        )
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(accent.displayName)
                                .accessibilityAddTraits(
                                    environmentStore.accentColorChoice == accent ? .isSelected : []
                                )
                            }
                        }
                    }
                    .padding(.vertical, 4)

                    NavigationLink {
                        TabBarCustomizationView()
                            .environmentObject(environmentStore)
                    } label: {
                        HStack {
                            Image(systemName: "square.grid.2x2")
                                .foregroundColor(.accentColor)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Customize Tab Bar")
                                Text(tabBarSummary)
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                    }
                } header: {
                    Text("Appearance & Layout")
                }

                // Connection Section
                Section {
                    HStack {
                        Text("Mode")
                        Spacer()
                        Text(isLocalMode ? "On this phone" : "Server")
                            .foregroundColor(.secondary)
                    }
                    if !isLocalMode {
                        HStack {
                            Text("Base URL")
                            Spacer()
                            Text(environmentStore.serverConfiguration.baseURL.isEmpty ? "Not set" : environmentStore.serverConfiguration.baseURL)
                                .foregroundColor(.secondary)
                                .multilineTextAlignment(.trailing)
                                .lineLimit(1)
                        }
                    }
                    Button(isLocalMode ? "Connect to a Server" : "Reconfigure Connection") {
                        environmentStore.serverConfiguration = .empty
                        environmentStore.signOut()
                    }
                } header: {
                    Text("Connection")
                } footer: {
                    Text(isLocalMode
                        ? "Your collection lives entirely on this phone. Connect to a TCG Manager server if you want to sync across devices."
                        : "Change your TCG Manager server connection, or switch to keeping everything on this phone.")
                }

                if isLocalMode {
                    Section("Collection Workflow") {
                        NavigationLink("Grading planner") { GradingWorkspaceView() }
                    }
                }
                if !isLocalMode, environmentStore.isAuthenticated {
                    Section("Collection Workflow") {
                        NavigationLink {
                            LibraryOperationsView()
                                .environmentObject(environmentStore)
                        } label: {
                            HStack {
                                Image(systemName: "square.grid.3x3.square")
                                    .foregroundStyle(.tint)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Library Operations")
                                    Text("Storage, rapid entry, PSA intake, costs, aliases, and quote provenance")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }

                // TCG Modules Section
                Section {
                    ForEach(settingsGames) { game in
                        TCGModuleToggleRow(
                            game: game,
                            isOn: environmentStore.isGameEnabled(game),
                            isEnabled: canEditPreferences,
                            isUpdating: gamesBeingUpdated.contains(game),
                            catalogStore: catalogStore,
                            scannerAssets: scannerAssets,
                            packDownloads: offlinePackDownloads,
                            onOpenDownloads: {
                                offlineDownloadsGame = game
                            }
                        ) { isOn in
                            guard !gamesBeingUpdated.contains(game) else { return }
                            gamesBeingUpdated.insert(game)
                            Task {
                                await handleGameToggle(
                                    game: game,
                                    isOn: isOn
                                )
                                gamesBeingUpdated.remove(game)
                            }
                        }

                    }
                } header: {
                    Text("Games")
                } footer: {
                    Text(isLocalMode
                        ? "Only installed games appear here. Enable or disable each game, and use the cloud button to manage optional scanner models and pack artwork."
                        : "Enable or disable each game. The cloud button manages optional scanner models and pack artwork. A game can't be turned off while you still have its cards in a collection or wishlist.")
                }

                Section("Game Libraries") {
                    NavigationLink {
                        GameStoreView(catalogStore: catalogStore)
                            .environmentObject(environmentStore)
                    } label: {
                        Label("Game Store", systemImage: "storefront")
                    }
                }

                // Display Preferences Section
                Section {
                    Toggle(isOn: $environmentStore.showCardNumbers) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Show Card Numbers")
                            Text("Display set codes with card names")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                    .disabled(!canEditPreferences)
                    .onChange(of: environmentStore.showCardNumbers) {
                        Task { await updatePreferences(showCardNumbers: environmentStore.showCardNumbers) }
                    }

                    Toggle(isOn: $environmentStore.showPricing) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Show Pricing")
                            Text("Display estimated card values")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                    .accessibilityIdentifier(ParityControlID.optionSettingsShowPricing)
                    .disabled(!canEditPreferences)
                    .onChange(of: environmentStore.showPricing) {
                        Task { await updatePreferences(showPricing: environmentStore.showPricing) }
                    }

                    NavigationLink {
                        CurrencySettingsView()
                            .environmentObject(environmentStore)
                    } label: {
                        LabeledContent("Display Currency", value: environmentStore.displayCurrencyCode)
                    }
                    .accessibilityIdentifier(ParityControlID.optionSettingsDisplayCurrency)

                    if environmentStore.shouldShowGamePicker {
                        Picker("Default Game", selection: Binding(
                            get: { environmentStore.defaultGame ?? "" },
                            set: { value in
                                environmentStore.defaultGame = value.isEmpty ? nil : value
                                Task {
                                    await updatePreferences(
                                        defaultGame: .some(value.isEmpty ? nil : value)
                                    )
                                }
                            }
                        )) {
                            Text("None").tag("")
                            ForEach(TCGGame.allCases.filter { $0 != .all }) { game in
                                Text(game.displayName).tag(game.rawValue)
                            }
                        }
                        .disabled(!canEditPreferences)
                    }
                } header: {
                    Text("Card Display")
                }

                if isLocalMode || (environmentStore.isAuthenticated && environmentStore.isCurrentUserAdmin) {
                    Section {
                        NavigationLink {
                            PricingSourceSettingsView()
                                .environmentObject(environmentStore)
                        } label: {
                            HStack {
                                Image(systemName: "chart.line.uptrend.xyaxis")
                                    .foregroundColor(.green)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text("Pricing Source")
                                    Text(environmentStore.gamePricingSources.isEmpty
                                        ? environmentStore.pricingSource.displayName
                                        : "Custom priorities for \(environmentStore.gamePricingSources.count) game\(environmentStore.gamePricingSources.count == 1 ? "" : "s")")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                            }
                        }
                    } header: {
                        Text("Pricing")
                    } footer: {
                        Text(isLocalMode
                            ? "Phone-only mode shows only providers that can run safely on this iPhone."
                            : "Only pricing providers configured and advertised by this server appear here.")
                    }
                }

                #if !TCGER_SHARED_PREVIEW
                // Security Section
                if BiometricAuthManager.isAvailable {
                    Section {
                        Toggle(isOn: $environmentStore.biometricLockEnabled) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Require \(BiometricAuthManager.displayName)")
                                Text("Lock the app when backgrounded")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                    } header: {
                        Text("Security")
                    }
                }

                #endif

                // Admin Access Policy governs who may reach a shared server, so
                // it is meaningless when everything lives on this phone.
                if !isLocalMode && environmentStore.isAuthenticated && environmentStore.isCurrentUserAdmin {
                    Section {
                        if isLoadingAppSettings {
                            HStack {
                                Spacer()
                                ProgressView()
                                Spacer()
                            }
                        } else if environmentStore.appSettings != nil {
                            Toggle(isOn: Binding(
                                get: { environmentStore.appSettings?.publicDashboard ?? false },
                                set: { value in
                                    Task { await updateAppSettings(publicDashboard: value) }
                                }
                            )) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("Public Dashboard")
                                    Text("Allow dashboard access without signing in")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                            }
                            .disabled(isUpdatingAppSettings)

                            Toggle(isOn: Binding(
                                get: { environmentStore.appSettings?.publicCollections ?? false },
                                set: { value in
                                    Task { await updateAppSettings(publicCollections: value) }
                                }
                            )) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("Public Collections")
                                    Text("Allow collection browsing without signing in")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                            }
                            .disabled(isUpdatingAppSettings)

                            Toggle(isOn: Binding(
                                get: { environmentStore.appSettings?.requireAuth ?? false },
                                set: { value in
                                    Task { await updateAppSettings(requireAuth: value) }
                                }
                            )) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("Require Authentication")
                                    Text("Force sign-in before using app features")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                            }
                            .disabled(isUpdatingAppSettings)
                        } else {
                            Text("Unable to load admin settings.")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }

                        if let appSettingsError {
                            Text(appSettingsError)
                                .font(.caption)
                                .foregroundColor(.red)
                        }
                    } header: {
                        Text("Server Access")
                    } footer: {
                        Text("These settings mirror web access policy options.")
                    }
                }

                // Finance Section
                if canEditPreferences && environmentStore.serverFeatures.finance {
                    Section {
                        NavigationLink {
                            TransactionsView()
                                .environmentObject(environmentStore)
                        } label: {
                            HStack {
                                Image(systemName: "dollarsign.circle")
                                    .foregroundColor(.green)
                                Text("Transaction History")
                            }
                        }
                    } header: {
                        Text("Finance")
                    }
                }

                Section("Saved work") {
                    NavigationLink("Pending saves") { InventoryRecoveryView() }
                    NavigationLink("Simulation history") { PackSimulationHistoryView() }
                }

                // Data & Sync Section
                Section {
                    if !isLocalMode {
                        Button(action: { Task { await refreshServerStatus() } }) {
                            HStack {
                                Text("Connection Status")
                                Spacer()
                                if serverStatus == .checking {
                                    ProgressView()
                                        .progressViewStyle(.circular)
                                        .scaleEffect(0.8)
                                } else {
                                    HStack(spacing: 6) {
                                        Circle()
                                            .fill(serverStatus.color)
                                            .frame(width: 8, height: 8)
                                        Text(serverStatus.label)
                                            .foregroundColor(.secondary)
                                            .font(.caption)
                                    }
                                }
                            }
                        }
                        .buttonStyle(.plain)

                        Toggle(isOn: $environmentStore.offlineModeEnabled) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Offline Mode")
                                Text("Cache data for offline viewing")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                        .disabled(!canEditPreferences)

                        if let lastSync = lastSyncDate {
                            HStack {
                                Text("Last Synced")
                                Spacer()
                                Text(lastSync, style: .relative)
                                    .foregroundColor(.secondary)
                            }
                        }

                        // Sync Now Button
                        Button(action: { Task { await syncNow() } }) {
                            HStack {
                                Text(isSyncing ? "Syncing..." : "Sync Now")
                                Spacer()
                                if isSyncing {
                                    ProgressView()
                                        .scaleEffect(0.8)
                                } else {
                                    Image(systemName: "arrow.clockwise")
                                        .foregroundColor(.accentColor)
                                }
                            }
                        }
                        .disabled(!environmentStore.isAuthenticated || serverStatus != .online || isSyncing)
                    } else {
                        HStack {
                            Text("Storage")
                            Spacer()
                            Text("On this phone")
                                .foregroundColor(.secondary)
                                .font(.caption)
                        }
                    }

                    // Cache Info
                    HStack {
                        Text("Offline Cache")
                        Spacer()
                        Text(cacheSize)
                            .foregroundColor(.secondary)
                    }

                    // Clear Cache Button
                    Button("Clear Offline Cache", role: .destructive) {
                        showingClearCacheAlert = true
                    }
                } header: {
                    Text("Data & Storage")
                } footer: {
                    Text(isLocalMode
                        ? "Your collection is stored locally on this phone. Clearing this cache removes downloaded artwork and offline pack sets, but not your collection."
                        : "Offline mode downloads your collections for viewing without internet. Clear cache to remove downloaded artwork and offline pack sets.")
                }

                // Export Section
                if canEditPreferences {
                    Section {
                        Button(action: { Task { await exportCollection(format: "json") } }) {
                            HStack {
                                Image(systemName: "square.and.arrow.up")
                                    .foregroundColor(.accentColor)
                                Text("Export as JSON")
                                Spacer()
                                if isExporting {
                                    ProgressView()
                                        .scaleEffect(0.8)
                                }
                            }
                        }
                        .disabled(isExporting)

                        Button(action: { Task { await exportCollection(format: "csv") } }) {
                            HStack {
                                Image(systemName: "tablecells")
                                    .foregroundColor(.accentColor)
                                Text("Export as CSV")
                                Spacer()
                                if isExporting {
                                    ProgressView()
                                        .scaleEffect(0.8)
                                }
                            }
                        }
                        .disabled(isExporting)

                        if environmentStore.serverFeatures.onlineCodes {
                            Button(action: { Task { await exportCodeVault() } }) {
                                HStack {
                                    Image(systemName: "key.viewfinder")
                                        .foregroundColor(.accentColor)
                                    Text("Export Code Vault")
                                    Spacer()
                                    if isExporting {
                                        ProgressView()
                                            .scaleEffect(0.8)
                                    }
                                }
                            }
                            .disabled(isExporting)
                        }
                    } header: {
                        Text("Export")
                    } footer: {
                        Text("Share collection files or a plain-text copy of your Code Vault.")
                    }
                }

                if isLocalMode {
                    Section {
                        NavigationLink {
                            LocalDataBackupView {
                                sampleDataLoaded = LocalStore.shared.isSampleDataLoaded
                                refreshLocalBackups()
                            }
                        } label: {
                            HStack {
                                Label("Backup & Restore", systemImage: "externaldrive")
                                Spacer()
                                Text("\(localBackupURLs.count) local")
                                    .foregroundStyle(.secondary)
                            }
                        }
                    } header: {
                        Text("All Local Data")
                    } footer: {
                        Text("Export or import a complete portable backup, including your collection, binders, wishlists, Code Vault, sealed items, and transactions.")
                    }
                }

                // Actions Section
                Section {
                    if !isLocalMode {
                        Button("Sign Out", role: .destructive) {
                            environmentStore.signOut()
                        }
                        .disabled(!environmentStore.isAuthenticated)
                    }

                    Button("Reset All Settings", role: .destructive) {
                        showingResetAlert = true
                    }

                    if isLocalMode {
                        Button("Erase All Cards & Binders", role: .destructive) {
                            showingEraseLocalDataAlert = true
                        }
                    }
                } header: {
                    Text("Reset & Erase")
                } footer: {
                    if isLocalMode {
                        Text("Reset All Settings only clears preferences. Erasing removes every card, binder, wishlist, and transaction stored on this phone.")
                    }
                }

                // About stays immediately before Developer Tools so unlocking
                // adds content below the Version row instead of moving it.
                Section {
                    Link(destination: Self.privacyPolicyURL) {
                        Label("Privacy Policy", systemImage: "hand.raised")
                    }

                    Link(destination: Self.supportURL) {
                        Label("Support", systemImage: "questionmark.circle")
                    }

                    Button(action: registerVersionTap) {
                        HStack {
                            Text("Version")
                            Spacer()
                            Text(appVersionString)
                                .foregroundColor(.secondary)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier(ParityControlID.actionScannerDebugUnlockDeveloperTools)
                    .accessibilityLabel("Version")
                    .accessibilityValue(appVersionString)
                    .accessibilityHint("Reveals developer tools after seven activations")
                } header: {
                    Text("About")
                }

                // Hidden in every build until the About → Version row is
                // tapped seven times.
                if showDeveloperTools {
                    Section {
                        NavigationLink {
                            ScannerDebugView()
                                .environmentObject(environmentStore)
                        } label: {
                            HStack {
                                Image(systemName: "ladybug")
                                    .foregroundColor(.purple)
                                Text("Live Scanner Debug")
                            }
                        }

                        if isLocalMode {
                            sampleDataAction
                        }

                        Toggle(isOn: $showScannerTestingTools) {
                            Label("Scanner Testing Tools", systemImage: "wrench.and.screwdriver")
                        }
                        .accessibilityIdentifier(ParityControlID.optionScannerDebugTestingTools)

                        Toggle(isOn: $scannerSounds) {
                            Label("Scan Sounds", systemImage: "speaker.wave.2")
                        }
                        .accessibilityIdentifier(ParityControlID.optionScannerDebugScanSounds)

                        if scannerSounds {
                            Button { ScannerSound.match.play() } label: {
                                Label("Preview Match", systemImage: "play.circle")
                            }
                            Button { ScannerSound.review.play() } label: {
                                Label("Preview Needs Review", systemImage: "play.circle")
                            }
                            Text("A rising tone means a card was staged, including a suggested printing in Quick Scan. A falling tone means the scan needs review or another try. Silent mode mutes both.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }

                        // Tester-facing recording of every scan for model
                        // retraining. Same section as the debug screen's copy,
                        // surfaced here so a tester never has to enter Live
                        // Scanner Debug to enable, review, or export.
                        ScannerDevModeSection(presentation: .settingsRows)

                        NavigationLink {
                            ScannerPerformanceSettings()
                        } label: {
                            Label("Scanner Performance", systemImage: "speedometer")
                        }

                        Button(role: .destructive) {
                            showingHideDeveloperToolsAlert = true
                        } label: {
                            Label("Hide Developer Tools", systemImage: "eye.slash")
                        }
                    } header: {
                        Text("Developer Tools")
                    } footer: {
                        if isLocalMode {
                            Text("Sample data adds example collections and transactions. You can remove it here without affecting your own items.")
                        }
                    }
                }
        }
            .navigationTitle("Settings")
            .scrollEdgeEffectStyle(.soft, for: .top)
            .task {
                sampleDataLoaded = LocalStore.shared.isSampleDataLoaded
                refreshLocalBackups()
                await refreshProfileIfNeeded()
                await refreshPreferencesIfNeeded()
                await refreshAppSettingsIfNeeded()
                updateCacheInfo()
                await refreshServerStatus()
            }
            .alert("Reset Configuration?", isPresented: $showingResetAlert) {
                Button("Cancel", role: .cancel) {}
                Button("Reset", role: .destructive) {
                    environmentStore.resetEverything()
                }
            } message: {
                Text(isLocalMode
                    ? "This clears your app preferences and returns you to setup. Cards and binders stored on this phone are kept."
                    : "This will remove your server address, login credentials, and authentication token.")
            }
            .alert("Remove Sample Data?", isPresented: $showingRemoveSampleAlert) {
                Button("Cancel", role: .cancel) {}
                Button("Remove", role: .destructive) {
                    LocalStore.shared.removeSampleData()
                    environmentStore.removeSampleSmartFolders()
                    sampleDataLoaded = LocalStore.shared.isSampleDataLoaded
                }
            } message: {
                Text("Removes the example binders, wishlists, sealed items, and transactions. Cards you added yourself stay where they are.")
            }
            .alert("Erase Everything on This Phone?", isPresented: $showingEraseLocalDataAlert) {
                Button("Cancel", role: .cancel) {}
                Button("Erase", role: .destructive) {
                    LocalStore.shared.resetLocalData()
                    sampleDataLoaded = LocalStore.shared.isSampleDataLoaded
                    refreshLocalBackups()
                }
            } message: {
                Text("Every card, binder, wishlist, sealed item, and transaction stored on this phone is deleted. TCGer keeps a bounded local recovery point so you can restore the previous state from Settings.")
            }
            .alert(
                "Local Data",
                isPresented: Binding(
                    get: { localDataMessage != nil },
                    set: { if !$0 { localDataMessage = nil } }
                )
            ) {
                Button("OK", role: .cancel) { localDataMessage = nil }
            } message: {
                Text(localDataMessage ?? "")
            }
            .alert("Clear Cache?", isPresented: $showingClearCacheAlert) {
                Button("Cancel", role: .cancel) {}
                Button("Clear", role: .destructive) {
                    clearCache()
                }
            } message: {
                Text("This removes cached artwork and downloaded offline pack sets. Your collection is not deleted.")
            }
            .alert("Hide Developer Tools?", isPresented: $showingHideDeveloperToolsAlert) {
                Button("Cancel", role: .cancel) {}
                Button("Hide Tools", role: .destructive) {
                    hideDeveloperTools()
                }
            } message: {
                Text("Scanner testing tools, scan sounds, automatic corner editing and dev-mode recording will be turned off. Recorded sessions will remain saved.")
            }
            .alert(
                "Remove \(gameDisableBlock?.displayName ?? "") cards first",
                isPresented: Binding(
                    get: { gameDisableBlock != nil },
                    set: { if !$0 { gameDisableBlock = nil } }
                ),
                presenting: gameDisableBlock
            ) { _ in
                Button("OK", role: .cancel) { gameDisableBlock = nil }
            } message: { block in
                Text(block.message)
            }
            .alert(
                failure?.title ?? "Something Went Wrong",
                isPresented: Binding(
                    get: { failure != nil },
                    set: { if !$0 { failure = nil } }
                )
            ) {
                Button("OK", role: .cancel) { failure = nil }
            } message: {
                Text(failure?.message ?? "Please try again.")
            }
            .sheet(isPresented: $showingProfile) {
                ProfileView()
                    .environmentObject(environmentStore)
            }
            .sheet(isPresented: $showingDeleteServerAccount) {
                DeleteServerAccountView()
                    .environmentObject(environmentStore)
            }
            .sheet(item: $offlineDownloadsGame) { game in
                GameOfflineDownloadsSheet(
                    game: game,
                    catalogStore: catalogStore,
                    scannerAssets: scannerAssets,
                    packDownloads: offlinePackDownloads
                )
                .environmentObject(environmentStore)
                .presentationDetents([.medium, .large])
            }
            .sheet(isPresented: $showingExportSheet) {
                if let data = exportData, let filename = exportFilename {
                    ExportShareSheet(data: data, filename: filename)
                }
            }
            .task(id: networkMonitor.isConnected) {
                let isConnected = networkMonitor.isConnected
                if isConnected {
                    await refreshServerStatus()
                } else {
                    await MainActor.run {
                        serverStatus = .offline
                    }
                }
            }
        .task(id: environmentStore.serverConfiguration.baseURL) {
            await refreshServerStatus()
            await refreshAppSettingsIfNeeded()
        }
    }

    private var tabBarSummary: String {
        environmentStore.visibleTabs.map(\.title).joined(separator: " · ")
    }

    private var settingsGames: [TCGGame] {
        guard isLocalMode else { return TCGGame.catalogGames }
        return TCGGame.catalogGames.filter(catalogStore.isInstalled)
    }

    private var displayEmail: String {
        if let email = environmentStore.currentUser?.email, !email.isEmpty {
            return email
        }
        if !environmentStore.credentials.username.isEmpty {
            return environmentStore.credentials.username
        }
        return "Not signed in"
    }

    private func updateCacheInfo() {
        cacheSize = CacheManager.shared.getFormattedCacheSize()
        lastSyncDate = CacheManager.shared.getLastSyncDate()
    }

    private func refreshLocalBackups() {
        guard isLocalMode else {
            localBackupURLs = []
            return
        }
        do {
            localBackupURLs = try LocalStore.shared.availableLocalBackups()
        } catch {
            localBackupURLs = []
            localDataMessage = "TCGer couldn’t read local recovery points: \(error.localizedDescription)"
        }
    }

    private func clearCache() {
        do {
            try CacheManager.shared.clearAll()
            offlinePackDownloads.refresh()
            updateCacheInfo()
        } catch {
            // Some files may already be gone, so refresh what is shown.
            offlinePackDownloads.refresh()
            updateCacheInfo()
            failure = SettingsFailure(title: "Couldn’t Clear Cache", message: error.localizedDescription)
        }
    }

    private func syncNow() async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.isAuthenticated,
              let token = environmentStore.authToken else {
            return
        }

        isSyncing = true

        let api = APIService()

        do {
            // Fetch and cache collections
            _ = try await api.getCollections(
                config: session.configuration,
                token: token,
                useCache: false  // Force fresh fetch
            )

            guard environmentStore.matches(session), !Task.isCancelled else { return }
            updateCacheInfo()
            isSyncing = false
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            isSyncing = false
            failure = SettingsFailure(title: "Couldn’t Sync", message: error.localizedDescription)
        }
    }
}

extension SettingsView {
    /// A settings action that did not finish, worded for the person who tapped it.
    struct SettingsFailure {
        let title: String
        let message: String
    }

    struct GameCardUsage {
        let collectionCount: Int
        let wishlistCount: Int
        let loadedCollections: Bool
        let loadedWishlists: Bool

        var isVerified: Bool {
            loadedCollections && loadedWishlists
        }
    }

    struct GameDisableBlock: Identifiable {
        let id = UUID()
        let game: String
        let displayName: String
        let collectionCount: Int
        let wishlistCount: Int

        var message: String {
            var parts: [String] = []
            if collectionCount > 0 {
                parts.append("\(collectionCount) in your collections")
            }
            if wishlistCount > 0 {
                parts.append("\(wishlistCount) in your wishlists")
            }
            let where_ = parts.joined(separator: " and ")
            return "You still have \(where_) for \(displayName). Remove those cards before turning this module off."
        }
    }
}

private extension SettingsView {
    /// Persist an enable, or block a disable that would orphan owned/wishlisted
    /// cards of that game.
    func handleGameToggle(game: TCGGame, isOn: Bool) async {
        let session = environmentStore.sessionIdentity
        guard !isApplyingRemotePreferences else { return }

        // Enabling never needs a guard.
        if isOn {
            if isLocalMode {
                setGameEnabled(game, enabled: true)
            } else {
                await updatePreferences(
                    enabledYugioh: game == .yugioh ? true : nil,
                    enabledMagic: game == .magic ? true : nil,
                    enabledPokemon: game == .pokemon ? true : nil,
                    enabledOnepiece: game == .onepiece ? true : nil,
                    enabledLorcana: game == .lorcana ? true : nil,
                    enabledDragonball: game == .dragonball ? true : nil
                )
            }
            return
        }

        let usage = await gameCardUsage(for: game)
        guard environmentStore.matches(session), !Task.isCancelled else { return }
        if usage.collectionCount + usage.wishlistCount > 0 {
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                gameDisableBlock = GameDisableBlock(
                    game: game.rawValue,
                    displayName: game.displayName,
                    collectionCount: usage.collectionCount,
                    wishlistCount: usage.wishlistCount
                )
            }
            return
        }

        guard usage.isVerified else {
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                failure = SettingsFailure(
                    title: "Couldn’t Check Saved Cards",
                    message: "TCGer couldn’t verify your collections and wishlists, so \(game.displayName) stayed enabled. Check your connection and try again."
                )
            }
            return
        }

        let disableSucceeded: Bool
        if isLocalMode {
            setGameEnabled(game, enabled: false)
            disableSucceeded = true
        } else {
            disableSucceeded = await updatePreferences(
                enabledYugioh: game == .yugioh ? false : nil,
                enabledMagic: game == .magic ? false : nil,
                enabledPokemon: game == .pokemon ? false : nil,
                enabledOnepiece: game == .onepiece ? false : nil,
                enabledLorcana: game == .lorcana ? false : nil,
                enabledDragonball: game == .dragonball ? false : nil
            )
        }

        guard environmentStore.matches(session), !Task.isCancelled else { return }
        if disableSucceeded && environmentStore.defaultGame == game.rawValue {
            await clearDefaultGameAfterDisabling()
        }
    }

    func clearDefaultGameAfterDisabling() async {
        let session = environmentStore.sessionIdentity
        await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
            environmentStore.defaultGame = nil
        }

        guard environmentStore.isAuthenticated,
              let token = environmentStore.authToken else { return }

        do {
            let preferences = try await APIService().updateUserPreferences(
                config: session.configuration,
                token: token,
                defaultGame: .some(nil)
            )
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isApplyingRemotePreferences = true
                environmentStore.applyUserPreferences(preferences)
                DispatchQueue.main.async {
                    guard environmentStore.matches(session) else { return }
                    isApplyingRemotePreferences = false
                }
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            failure = SettingsFailure(
                title: "Default Game Not Updated",
                message: "The game was turned off, but it is still your default game. \(error.localizedDescription)"
            )
            await refreshPreferencesIfNeeded()
        }
    }

    func setGameEnabled(_ game: TCGGame, enabled: Bool) {
        environmentStore.setGameEnabled(game, enabled: enabled)
    }

    /// Count cards of a game across collections and wishlists.
    func gameCardUsage(for game: TCGGame) async -> GameCardUsage {
        let session = environmentStore.sessionIdentity
        let api = APIService()
        let target = game.rawValue
        var collectionCount = 0
        var wishlistCount = 0
        var loadedCollections = false
        var loadedWishlists = false

        do {
            let collections = try await api.getCollections(
                config: session.configuration,
                token: session.token,
                useCache: environmentStore.offlineModeEnabled && environmentStore.isAuthenticated
            )
            collectionCount = collections.reduce(0) { total, collection in
                total + collection.cards
                    .filter { $0.tcg.lowercased() == target }
                    .reduce(0) { $0 + $1.quantity }
            }
            loadedCollections = true
        } catch {
            print("Game usage: failed to load collections: \(error)")
        }

        do {
            let wishlists = try await api.getWishlists(
                config: session.configuration,
                token: session.token ?? ""
            )
            wishlistCount = wishlists.reduce(0) { total, wishlist in
                total + wishlist.cards.filter { $0.tcg.lowercased() == target }.count
            }
            loadedWishlists = true
        } catch {
            print("Game usage: failed to load wishlists: \(error)")
        }

        return GameCardUsage(
            collectionCount: collectionCount,
            wishlistCount: wishlistCount,
            loadedCollections: loadedCollections,
            loadedWishlists: loadedWishlists
        )
    }

    enum ServerStatusState: Equatable {
        case checking
        case online
        case offline

        var label: String {
            switch self {
            case .checking: return "Checking..."
            case .online: return "Online"
            case .offline: return "Offline"
            }
        }

        var color: Color {
            switch self {
            case .checking: return .orange
            case .online: return .green
            case .offline: return .red
            }
        }
    }

    func refreshPreferencesIfNeeded() async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.isAuthenticated,
              let token = environmentStore.authToken else {
            return
        }

        let api = APIService()

        do {
            let prefs = try await api.getUserPreferences(
                config: session.configuration,
                token: token
            )
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isApplyingRemotePreferences = true
                environmentStore.applyUserPreferences(prefs)
                DispatchQueue.main.async {
                    guard environmentStore.matches(session) else { return }
                    isApplyingRemotePreferences = false
                }
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            print("Failed to refresh preferences: \(error)")
        }
    }

    func refreshProfileIfNeeded() async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.isAuthenticated,
              let token = environmentStore.authToken else {
            return
        }

        let api = APIService()

        do {
            let profile = try await api.getUserProfile(
                config: session.configuration,
                token: token
            )
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                environmentStore.applyUserProfile(profile)
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            print("Failed to refresh user profile: \(error)")
        }
    }

    func refreshAppSettingsIfNeeded() async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.serverConfiguration.isValid else {
            return
        }

        await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
            isLoadingAppSettings = true
            appSettingsError = nil
        }

        let api = APIService()

        do {
            let settings = try await api.getSettings(config: session.configuration)
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                environmentStore.applyAppSettings(settings)
                isLoadingAppSettings = false
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isLoadingAppSettings = false
                appSettingsError = error.localizedDescription
            }
        }
    }

    func updateAppSettings(
        publicDashboard: Bool? = nil,
        publicCollections: Bool? = nil,
        requireAuth: Bool? = nil
    ) async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.isCurrentUserAdmin,
              let token = environmentStore.authToken else {
            return
        }

        await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
            isUpdatingAppSettings = true
            appSettingsError = nil
        }

        let api = APIService()

        do {
            let settings = try await api.updateSettings(
                config: session.configuration,
                token: token,
                publicDashboard: publicDashboard,
                publicCollections: publicCollections,
                requireAuth: requireAuth
            )
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                environmentStore.applyAppSettings(settings)
                isUpdatingAppSettings = false
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isUpdatingAppSettings = false
                appSettingsError = error.localizedDescription
            }
            await refreshAppSettingsIfNeeded()
        }
    }

    @discardableResult
    func updatePreferences(
        showCardNumbers: Bool? = nil,
        showPricing: Bool? = nil,
        enabledYugioh: Bool? = nil,
        enabledMagic: Bool? = nil,
        enabledPokemon: Bool? = nil,
        enabledOnepiece: Bool? = nil,
        enabledLorcana: Bool? = nil,
        enabledDragonball: Bool? = nil,
        defaultGame: String?? = nil
    ) async -> Bool {
        let session = environmentStore.sessionIdentity
        guard !isApplyingRemotePreferences,
              environmentStore.isAuthenticated,
              let token = environmentStore.authToken else {
            return false
        }

        let api = APIService()

        do {
            let prefs = try await api.updateUserPreferences(
                config: session.configuration,
                token: token,
                showCardNumbers: showCardNumbers,
                showPricing: showPricing,
                enabledYugioh: enabledYugioh,
                enabledMagic: enabledMagic,
                enabledPokemon: enabledPokemon,
                enabledOnepiece: enabledOnepiece,
                enabledLorcana: enabledLorcana,
                enabledDragonball: enabledDragonball,
                defaultGame: defaultGame
            )

            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isApplyingRemotePreferences = true
                environmentStore.applyUserPreferences(prefs)
                DispatchQueue.main.async {
                    guard environmentStore.matches(session) else { return }
                    isApplyingRemotePreferences = false
                }
            }
            return environmentStore.matches(session) && !Task.isCancelled
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return false }
            failure = SettingsFailure(title: "Couldn’t Save Setting", message: error.localizedDescription)
            await refreshPreferencesIfNeeded()
            return false
        }
    }

    func refreshServerStatus() async {
        let session = environmentStore.sessionIdentity
        guard networkMonitor.isConnected,
              environmentStore.serverConfiguration.isValid else {
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                serverStatus = .offline
            }
            return
        }

        await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
            serverStatus = .checking
        }

        let api = APIService()

        let reachable = await api.verifyServer(config: session.configuration)

        await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
            serverStatus = reachable ? .online : .offline
        }
    }

    func exportCollection(format: String) async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.isAuthenticated,
              let token = environmentStore.authToken else {
            return
        }

        await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
            isExporting = true
        }

        let api = APIService()

        do {
            let data = try await api.exportCollection(
                config: session.configuration,
                token: token,
                format: format
            )
            let ext = format == "csv" ? "csv" : "json"
            let filename = "collection-export.\(ext)"

            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                exportData = data
                exportFilename = filename
                isExporting = false
                showingExportSheet = true
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isExporting = false
                failure = SettingsFailure(title: "Couldn’t Export Collection", message: error.localizedDescription)
            }
        }
    }

    func exportCodeVault() async {
        let session = environmentStore.sessionIdentity
        guard environmentStore.isAuthenticated,
              let token = environmentStore.authToken else {
            return
        }

        await MainActor.run {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            isExporting = true
        }

        do {
            let codes = try await APIService().getOnlineCodes(
                config: session.configuration,
                token: token
            )
            let groups = Dictionary(grouping: codes) { code in
                code.game?.displayName ?? code.tcg.capitalized
            }
            let text = groups.keys.sorted().flatMap { game in
                let values = groups[game, default: []].map { code in
                    "\(code.code)\t\(code.status.title)"
                }
                return ["# \(game)"] + values + [""]
            }
            .joined(separator: "\n")

            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                exportData = Data(text.utf8)
                exportFilename = "tcger-code-vault.txt"
                isExporting = false
                showingExportSheet = true
            }
        } catch {
            guard environmentStore.matches(session), !Task.isCancelled else { return }
            await MainActor.run {
                guard environmentStore.matches(session), !Task.isCancelled else { return }
                isExporting = false
                failure = SettingsFailure(title: "Couldn’t Export Code Vault", message: error.localizedDescription)
            }
        }
    }
}

private struct TCGModuleToggleRow: View {
    @EnvironmentObject private var environmentStore: EnvironmentStore

    let game: TCGGame
    let isOn: Bool
    let isEnabled: Bool
    let isUpdating: Bool
    @ObservedObject var catalogStore: CatalogStore
    @ObservedObject var scannerAssets: ScannerAssetStore
    @ObservedObject var packDownloads: PackOfflineDownloadManager
    let onOpenDownloads: () -> Void
    let onChange: (Bool) -> Void

    var body: some View {
        HStack(spacing: 12) {
            TCGGameIcon(game: game, size: 20)
                .foregroundStyle(game.brandColor)
            Text(game.displayName)
            if isUpdating {
                ProgressView()
                    .controlSize(.small)
            }

            Spacer(minLength: 8)

            Button(action: onOpenDownloads) {
                HStack(spacing: 4) {
                    Image(systemName: downloadStatus.systemImage)
                    if downloadStatus.availableCount > 0 {
                        Text("\(downloadStatus.installedCount)/\(downloadStatus.availableCount)")
                            .font(.caption2.monospacedDigit().weight(.semibold))
                    }
                }
                .foregroundStyle(downloadStatus.tint)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(downloadStatus.accessibilityLabel(for: game))

            Toggle(isOn: Binding(
                get: { isOn },
                set: onChange
            )) {
                Text(game.displayName)
            }
            .labelsHidden()
            .disabled(!isEnabled || isUpdating)
            .accessibilityLabel("Enable \(game.displayName)")
        }
    }

    private var downloadStatus: GameOfflineDownloadStatus {
        GameOfflineDownloadStatus(
            game: game,
            isLocalMode: environmentStore.serverConfiguration.isOnDevice,
            includeSealedProducts: environmentStore.sealedProductsEnabled,
            catalogStore: catalogStore,
            scannerAssets: scannerAssets,
            packDownloads: packDownloads
        )
    }
}

// MARK: - Export Share Sheet
private struct ExportShareSheet: UIViewControllerRepresentable {
    let data: Data
    let filename: String

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
        try? data.write(to: tempURL)
        return UIActivityViewController(activityItems: [tempURL], applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
