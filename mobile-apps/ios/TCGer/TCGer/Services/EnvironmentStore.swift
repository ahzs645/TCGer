// @tcger-feature {"id":"widgets.sessionPrivacy","platform":"ios","status":"implemented"}
// @tcger-feature {"id":"server.capabilities","platform":"ios","status":"implemented","modes":["server"]}
import Combine
import Foundation
import SwiftUI
import WidgetKit

nonisolated enum GameAvailabilityState {
    static func isActive(
        preferenceEnabled: Bool,
        isOnDevice: Bool,
        isInstalled: Bool
    ) -> Bool {
        preferenceEnabled && (!isOnDevice || isInstalled)
    }
}

enum AppColorScheme: String, CaseIterable, Identifiable, Codable {
    case system, light, dark

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .system: return "System"
        case .light: return "Light"
        case .dark: return "Dark"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

enum AccentColorChoice: String, CaseIterable, Identifiable, Codable {
    case blue, green, orange, pink, purple, red, yellow, teal, indigo, mint

    var id: String { rawValue }

    var displayName: String { rawValue.capitalized }

    var color: Color {
        switch self {
        case .blue: return .blue
        case .green: return .green
        case .orange: return .orange
        case .pink: return .pink
        case .purple: return .purple
        case .red: return .red
        case .yellow: return .yellow
        case .teal: return .teal
        case .indigo: return .indigo
        case .mint: return .mint
        }
    }
}

/// Safe, user-chosen device preferences that travel with a portable local-data
/// backup. Server addresses, sessions, passwords, API keys, caches, and
/// developer diagnostics are deliberately excluded.
struct LocalDataAppPreferences: Codable {
    let pricingSource: PricingSource
    let gamePricingSources: [String: PricingSource]
    let justTCGConditionPreference: String
    let justTCGLanguagePreference: String
    let displayCurrencyCode: String
    let offlineModeEnabled: Bool
    let sealedProductsEnabled: Bool
    let autoSyncEnabled: Bool
    let appColorScheme: AppColorScheme
    let accentColorChoice: AccentColorChoice
    let biometricLockEnabled: Bool
    let smartFolders: [SmartFolder]
    let tabOrder: [AppTab]
    let hiddenTabs: Set<AppTab>
    let focusedSetOrder: [String]
    let setCompletionMode: SetCompletionMode
    let setBrowserSort: SetBrowserSort
}

final class EnvironmentStore: ObservableObject {
    private static let sampleSmartFolderIDs: Set<UUID> = [
        UUID(uuidString: "8E3347A1-C95F-4BBA-9B30-000000000001")!,
        UUID(uuidString: "8E3347A1-C95F-4BBA-9B30-000000000002")!
    ]

    /// Captured before asynchronous work. The generation rejects A → B → A
    /// transitions even when the original server and credential are reused.
    struct SessionIdentity: Equatable {
        let configuration: ServerConfiguration
        let token: String?
        let generation: UUID
    }

    var sessionIdentity: SessionIdentity {
        SessionIdentity(configuration: serverConfiguration, token: authToken, generation: widgetSessionID)
    }

    func matches(_ identity: SessionIdentity) -> Bool {
        sessionIdentity == identity
    }

    @discardableResult
    func completeAuthentication(_ response: AuthResponse, username: String?, for identity: SessionIdentity) -> Bool {
        guard matches(identity) else { return false }
        credentials = LoginCredentials(username: username ?? response.user.username ?? "", password: "")
        isUsingSingleUserMode = false
        applyAuthUser(response.user)
        storeToken(response.token)
        isAuthenticated = true
        return true
    }

    @Published private(set) var widgetSessionID = UUID()

    @Published var serverConfiguration: ServerConfiguration
    @Published var credentials: LoginCredentials
    @Published var isAuthenticated: Bool
    @Published var authToken: String?
    @Published private(set) var tokenPersistenceWarning: String?
    @Published var isUsingSingleUserMode: Bool
    @Published var currentUser: User?
    @Published var appSettings: AppSettings?
    @Published var serverFeatures: ServerFeatures
    @Published var isServerVerified: Bool
    @Published var enabledYugioh: Bool
    @Published var enabledMagic: Bool
    @Published var enabledPokemon: Bool
    @Published var enabledOnepiece: Bool
    @Published var enabledLorcana: Bool
    @Published var enabledDragonball: Bool
    @Published var showCardNumbers: Bool
    @Published var showPricing: Bool
    @Published var pricingSource: PricingSource
    @Published var gamePricingSources: [String: PricingSource]
    @Published var justTCGConditionPreference: String
    @Published var justTCGLanguagePreference: String
    @Published var displayCurrencyCode: String
    @Published private(set) var exchangeRate: CachedExchangeRate?
    @Published private(set) var isRefreshingExchangeRate: Bool
    @Published private(set) var exchangeRateError: String?
    @Published var defaultGame: String?
    @Published var offlineModeEnabled: Bool
    @Published var sealedProductsEnabled: Bool
    @Published var autoSyncEnabled: Bool
    @Published var appColorScheme: AppColorScheme
    @Published var accentColorChoice: AccentColorChoice
    @Published var biometricLockEnabled: Bool
    @Published var smartFolders: [SmartFolder]
    @Published var tabOrder: [AppTab]
    @Published var hiddenTabs: Set<AppTab>
    @Published private(set) var pendingDeepLinkTab: AppTab?
    @Published private(set) var pendingDeepLinkRequest: AppDeepLinkRequest?
    private var handledDeepLinkRequestIDs: [AppDeepLinkConsumer: UUID] = [:]
    @Published private(set) var focusedSetOrder: [String]
    @Published private(set) var setCompletionMode: SetCompletionMode
    @Published var setBrowserSort: SetBrowserSort

    private var cancellables = Set<AnyCancellable>()
    private var setPreferencesSyncTask: Task<Void, Never>?
    private let storage: UserDefaults
    private let tokenStore: any AuthTokenStore
    private let widgetDefaults: UserDefaults?

    private enum Keys {
        static let server = "tcg.manager.server"
        static let credentials = "tcg.manager.credentials"
        static let authenticated = "tcg.manager.authenticated"
        static let token = "tcg.manager.auth.token"
        static let tokenDiscarded = "tcg.manager.auth.tokenDiscarded"
        static let singleUserMode = "tcg.manager.auth.singleUserMode"
        static let verified = "tcg.manager.server.verified"
        static let enabledYugioh = "enabledYugioh"
        static let enabledMagic = "enabledMagic"
        static let enabledPokemon = "enabledPokemon"
        static let enabledOnepiece = "enabledOnepiece"
        static let enabledLorcana = "enabledLorcana"
        static let enabledDragonball = "enabledDragonball"
        static let showCardNumbers = "showCardNumbers"
        static let showPricing = "showPricing"
        static let pricingSource = PricingSource.storageKey
        static let displayCurrency = CurrencyDisplayState.currencyDefaultsKey
        static let defaultGame = "defaultGame"
        static let offlineModeEnabled = "offlineModeEnabled"
        static let sealedProductsEnabled = "tcg.sealedProducts.enabled"
        static let autoSyncEnabled = "autoSyncEnabled"
        static let appColorScheme = "tcg.appearance.colorScheme"
        static let accentColor = "tcg.appearance.accentColor"
        static let biometricLockEnabled = "tcg.security.biometricLock"
        static let smartFolders = "tcg.smartFolders"
        static let tabOrder = "tcg.tabs.order"
        static let hiddenTabs = "tcg.tabs.hidden"
        static let focusedSetIDs = "tcg.sets.focused"
        static let setCompletionMode = "tcg.sets.completionMode"
        static let setBrowserSort = "tcg.sets.browserSort"
        static let scannerPendingMode = "scanner.pendingMode"
    }

    /// Phone-only mode has no account. These stand in for the session the rest
    /// of the app expects, so every screen works without a server or sign-in.
    private enum LocalDefaults {
        static let token = "local-device-token"
        static let userId = "local-user"
        static let email = ""
        static let username = "This Phone"
        static let legacyToken = "demo-token-static"
        static let legacyUserId = "demo-user-001"
    }

    private enum SingleUserDefaults {
        static let token = "single-user-token-static"
    }

    init(
        storage: UserDefaults = .standard,
        widgetDefaults: UserDefaults? = UserDefaults(suiteName: EnvironmentStore.appGroupSuite),
        tokenStore: any AuthTokenStore = KeychainAuthTokenStore()
    ) {
        self.storage = storage
        self.tokenStore = tokenStore
        self.widgetDefaults = widgetDefaults
        pendingDeepLinkTab = nil
        pendingDeepLinkRequest = nil
        let initialConfiguration: ServerConfiguration
        if let data = storage.data(forKey: Keys.server),
           let decoded = try? JSONDecoder().decode(ServerConfiguration.self, from: data) {
            // A previously-saved empty config falls back to on-device mode so a
            // fresh launch lands in a working phone-only experience instead of a
            // failed connection to a server that was never set up.
            initialConfiguration = decoded.baseURL.isEmpty ? .onDevice : decoded
        } else {
            initialConfiguration = .onDevice
        }
        serverConfiguration = initialConfiguration

        if let data = storage.data(forKey: Keys.credentials),
           let decoded = try? JSONDecoder().decode(LoginCredentials.self, from: data) {
            credentials = decoded.withoutPassword
            // Migrate credentials written by older builds, which included the
            // password in UserDefaults. Passwords remain memory-only now.
            if !decoded.password.isEmpty,
               let sanitized = try? JSONEncoder().encode(decoded.withoutPassword) {
                storage.set(sanitized, forKey: Keys.credentials)
            }
        } else {
            credentials = .empty
        }

        let shouldRestoreToken = !initialConfiguration.isOnDevice && !storage.bool(forKey: Keys.tokenDiscarded)
        let legacyToken = shouldRestoreToken ? storage.string(forKey: Keys.token) : nil
        var keychainToken: String?
        var readFailed = false
        var initialWarning: String?
        if shouldRestoreToken {
            do {
                keychainToken = try tokenStore.loadToken()
            } catch {
                readFailed = true
                initialWarning = "Saved sign-in could not be read. It has been retained so a later launch can retry. \(error.localizedDescription)"
            }
        }
        let restoredToken = keychainToken ?? legacyToken
        authToken = restoredToken
        isAuthenticated = storage.bool(forKey: Keys.authenticated) && restoredToken != nil
        isUsingSingleUserMode =
            (storage.object(forKey: Keys.singleUserMode) as? Bool)
            ?? (restoredToken == SingleUserDefaults.token)
        currentUser = nil
        appSettings = nil
        serverFeatures = .allEnabled
        // Do not overwrite a credential that was unreadable, or remove the
        // only legacy copy before the Keychain has accepted its replacement.
        if shouldRestoreToken, !readFailed, keychainToken == nil, let legacyToken {
            do {
                try tokenStore.saveToken(legacyToken)
                storage.removeObject(forKey: Keys.token)
            } catch {
                initialWarning = "Your existing sign-in still works, but its storage upgrade could not finish. It will retry on a later launch. \(error.localizedDescription)"
            }
        } else if shouldRestoreToken, keychainToken != nil {
            storage.removeObject(forKey: Keys.token)
        }
        tokenPersistenceWarning = initialWarning
        isServerVerified = storage.bool(forKey: Keys.verified)

        // Load enabled games, defaulting to true if not set
        if storage.object(forKey: Keys.enabledYugioh) == nil {
            enabledYugioh = true
        } else {
            enabledYugioh = storage.bool(forKey: Keys.enabledYugioh)
        }

        if storage.object(forKey: Keys.enabledMagic) == nil {
            enabledMagic = true
        } else {
            enabledMagic = storage.bool(forKey: Keys.enabledMagic)
        }

        if storage.object(forKey: Keys.enabledPokemon) == nil {
            enabledPokemon = true
        } else {
            enabledPokemon = storage.bool(forKey: Keys.enabledPokemon)
        }

        enabledOnepiece = storage.bool(forKey: Keys.enabledOnepiece)
        enabledLorcana = storage.bool(forKey: Keys.enabledLorcana)
        enabledDragonball = storage.bool(forKey: Keys.enabledDragonball)

        if storage.object(forKey: Keys.showCardNumbers) == nil {
            showCardNumbers = true
        } else {
            showCardNumbers = storage.bool(forKey: Keys.showCardNumbers)
        }

        if storage.object(forKey: Keys.showPricing) == nil {
            showPricing = true
        } else {
            showPricing = storage.bool(forKey: Keys.showPricing)
        }
        pricingSource = PricingSource.selected(in: storage)
        gamePricingSources = PricingSourcePreferences.load(from: storage)
        justTCGConditionPreference = JustTCGPricingPreferences.condition(in: storage)
        justTCGLanguagePreference = JustTCGPricingPreferences.language(in: storage)
        let storedCurrency = storage.string(forKey: Keys.displayCurrency)?.uppercased() ?? "USD"
        let initialDisplayCurrency = storedCurrency.count == 3 ? storedCurrency : "USD"
        let initialExchangeRate = CurrencyConverter.loadCachedRate(
            from: "USD",
            to: initialDisplayCurrency,
            defaults: storage
        )
        displayCurrencyCode = initialDisplayCurrency
        exchangeRate = initialExchangeRate
        isRefreshingExchangeRate = false
        exchangeRateError = nil
        CurrencyDisplayState.shared.configure(
            currencyCode: initialDisplayCurrency,
            rate: initialExchangeRate
        )

        // Default game preference
        defaultGame = storage.string(forKey: Keys.defaultGame)

        // Offline mode defaults to false
        offlineModeEnabled = storage.bool(forKey: Keys.offlineModeEnabled)

        // Sealed products remain available for existing users, but the entire
        // optional catalog and tab can be disabled from Offline Catalogs.
        sealedProductsEnabled =
            (storage.object(forKey: Keys.sealedProductsEnabled) as? Bool) ?? true

        // Auto sync defaults to true
        if storage.object(forKey: Keys.autoSyncEnabled) == nil {
            autoSyncEnabled = true
        } else {
            autoSyncEnabled = storage.bool(forKey: Keys.autoSyncEnabled)
        }

        // Appearance preferences
        if let schemeRaw = storage.string(forKey: Keys.appColorScheme),
           let scheme = AppColorScheme(rawValue: schemeRaw) {
            appColorScheme = scheme
        } else {
            appColorScheme = .system
        }

        if let accentRaw = storage.string(forKey: Keys.accentColor),
           let accent = AccentColorChoice(rawValue: accentRaw) {
            accentColorChoice = accent
        } else {
            accentColorChoice = .blue
        }

        biometricLockEnabled = storage.bool(forKey: Keys.biometricLockEnabled)

        if let smartData = storage.data(forKey: Keys.smartFolders),
           let decoded = try? JSONDecoder().decode([SmartFolder].self, from: smartData) {
            smartFolders = decoded
        } else {
            smartFolders = []
        }

        if let storedOrder = storage.stringArray(forKey: Keys.tabOrder) {
            tabOrder = AppTab.normalizedOrder(from: storedOrder)
        } else {
            tabOrder = AppTab.defaultOrder
        }

        if let storedHidden = storage.stringArray(forKey: Keys.hiddenTabs) {
            hiddenTabs = Set(storedHidden.compactMap(AppTab.init(rawValue:)).filter { !$0.isPinned })
        } else {
            hiddenTabs = []
        }

        focusedSetOrder = FocusedSetOrder.normalized(
            storage.stringArray(forKey: Keys.focusedSetIDs) ?? []
        )
        setCompletionMode = SetCompletionMode(
            rawValue: storage.string(forKey: Keys.setCompletionMode) ?? ""
        ) ?? .standard
        setBrowserSort = SetBrowserSort(
            rawValue: storage.string(forKey: Keys.setBrowserSort) ?? ""
        ) ?? .newest

        if serverConfiguration.isOnDevice && !pricingSource.isAvailableOnDevice {
            pricingSource = .automatic
        }

        if serverConfiguration.isOnDevice {
            enableLocalSession(force: false)
        }

        // Clear legacy shared snapshots at launch and on every session change.
        resetWidgetSession()
        $authToken.dropFirst().removeDuplicates().sink { [weak self] _ in
            self?.cancelSetPreferencesSync()
            self?.resetWidgetSession()
        }.store(in: &cancellables)

        $serverConfiguration
            .dropFirst()
            .sink { [weak self] configuration in
                guard let self else { return }
                self.cancelSetPreferencesSync()
                self.resetWidgetSession()
                if let data = try? JSONEncoder().encode(configuration) {
                    storage.set(data, forKey: Keys.server)
                }
                storage.set(false, forKey: Keys.verified)
                self.isServerVerified = false
                self.serverFeatures = .allEnabled
                Task(priority: .utility) {
                    await CatalogStore.shared.configure(
                        enabledGames: configuration.isOnDevice ? self.enabledGames : []
                    )
                }
            }
            .store(in: &cancellables)

        $credentials
            .dropFirst()
            .sink { [weak self] creds in
                guard self != nil else { return }
                if let data = try? JSONEncoder().encode(creds.withoutPassword) {
                    storage.set(data, forKey: Keys.credentials)
                }
            }
            .store(in: &cancellables)

        $isAuthenticated
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.authenticated)
                if !flag {
                    self?.discardSavedToken()
                    self?.authToken = nil
                }
            }
            .store(in: &cancellables)

        $isUsingSingleUserMode
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.singleUserMode)
            }
            .store(in: &cancellables)

        $isServerVerified
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.verified)
            }
            .store(in: &cancellables)

        $enabledYugioh
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.enabledYugioh)
                CatalogStore.shared.setEnabled(
                    (self?.serverConfiguration.isOnDevice == true) && flag,
                    for: .yugioh
                )
            }
            .store(in: &cancellables)

        $enabledMagic
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.enabledMagic)
                CatalogStore.shared.setEnabled(
                    (self?.serverConfiguration.isOnDevice == true) && flag,
                    for: .magic
                )
            }
            .store(in: &cancellables)

        $enabledPokemon
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.enabledPokemon)
                CatalogStore.shared.setEnabled(
                    (self?.serverConfiguration.isOnDevice == true) && flag,
                    for: .pokemon
                )
            }
            .store(in: &cancellables)

        $enabledOnepiece
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.enabledOnepiece)
                CatalogStore.shared.setEnabled(
                    (self?.serverConfiguration.isOnDevice == true) && flag,
                    for: .onepiece
                )
            }
            .store(in: &cancellables)

        $enabledLorcana
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.enabledLorcana)
                CatalogStore.shared.setEnabled(
                    (self?.serverConfiguration.isOnDevice == true) && flag,
                    for: .lorcana
                )
            }
            .store(in: &cancellables)

        $enabledDragonball
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.enabledDragonball)
                CatalogStore.shared.setEnabled(
                    (self?.serverConfiguration.isOnDevice == true) && flag,
                    for: .dragonball
                )
            }
            .store(in: &cancellables)

        $showCardNumbers
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.showCardNumbers)
            }
            .store(in: &cancellables)

        $showPricing
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.showPricing)
            }
            .store(in: &cancellables)

        $pricingSource
            .dropFirst()
            .sink { [weak self] source in
                self?.storage.set(source.rawValue, forKey: Keys.pricingSource)
            }
            .store(in: &cancellables)

        $gamePricingSources
            .dropFirst()
            .sink { [weak self] sources in
                guard let self else { return }
                PricingSourcePreferences.save(sources, to: self.storage)
            }
            .store(in: &cancellables)

        $justTCGConditionPreference
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value, forKey: JustTCGPricingPreferences.conditionStorageKey)
            }
            .store(in: &cancellables)

        $justTCGLanguagePreference
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value, forKey: JustTCGPricingPreferences.languageStorageKey)
            }
            .store(in: &cancellables)

        $displayCurrencyCode
            .dropFirst()
            .sink { [weak self] code in
                guard let self else { return }
                let normalized = code.uppercased()
                self.storage.set(normalized, forKey: Keys.displayCurrency)
                let cached = CurrencyConverter.loadCachedRate(
                    from: "USD",
                    to: normalized,
                    defaults: self.storage
                )
                self.exchangeRate = cached
                self.exchangeRateError = nil
                CurrencyDisplayState.shared.configure(currencyCode: normalized, rate: cached)
            }
            .store(in: &cancellables)

        $offlineModeEnabled
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.offlineModeEnabled)
            }
            .store(in: &cancellables)

        $autoSyncEnabled
            .dropFirst()
            .sink { [weak self] flag in
                self?.storage.set(flag, forKey: Keys.autoSyncEnabled)
            }
            .store(in: &cancellables)

        $defaultGame
            .dropFirst()
            .sink { [weak self] value in
                if let value {
                    self?.storage.set(value, forKey: Keys.defaultGame)
                } else {
                    self?.storage.removeObject(forKey: Keys.defaultGame)
                }
            }
            .store(in: &cancellables)

        $appColorScheme
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value.rawValue, forKey: Keys.appColorScheme)
            }
            .store(in: &cancellables)

        $accentColorChoice
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value.rawValue, forKey: Keys.accentColor)
            }
            .store(in: &cancellables)

        $biometricLockEnabled
            .dropFirst()
            .sink { [weak self] value in
                if value { self?.clearWidgetSnapshots() }
                self?.storage.set(value, forKey: Keys.biometricLockEnabled)
            }
            .store(in: &cancellables)

        $smartFolders
            .dropFirst()
            .sink { [weak self] value in
                if let data = try? JSONEncoder().encode(value) {
                    self?.storage.set(data, forKey: Keys.smartFolders)
                }
            }
            .store(in: &cancellables)

        $tabOrder
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value.map(\.rawValue), forKey: Keys.tabOrder)
            }
            .store(in: &cancellables)

        $hiddenTabs
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value.map(\.rawValue).sorted(), forKey: Keys.hiddenTabs)
            }
            .store(in: &cancellables)

        $sealedProductsEnabled
            .dropFirst()
            .sink { [weak self] enabled in
                self?.storage.set(enabled, forKey: Keys.sealedProductsEnabled)
                CatalogStore.shared.setSealedProductsEnabled(enabled)
            }
            .store(in: &cancellables)

        $focusedSetOrder
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value, forKey: Keys.focusedSetIDs)
            }
            .store(in: &cancellables)

        $setCompletionMode
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value.rawValue, forKey: Keys.setCompletionMode)
            }
            .store(in: &cancellables)

        $setBrowserSort
            .dropFirst()
            .sink { [weak self] value in
                self?.storage.set(value.rawValue, forKey: Keys.setBrowserSort)
            }
            .store(in: &cancellables)

        if ParityTestMode.isEnabled {
            serverConfiguration = .onDevice
            tabOrder = [.home, .collections, .wishlists, .scan, .settings]
            hiddenTabs = []
            biometricLockEnabled = false
            showPricing = false
            enableLocalSession(force: true)
        }

        CatalogStore.shared.setSealedProductsEnabled(sealedProductsEnabled)
        Task(priority: .utility) {
            await CatalogStore.shared.configure(
                enabledGames: serverConfiguration.isOnDevice ? enabledGames : []
            )
        }
    }

    var enabledGames: [TCGGame] {
        let packageGames = Array(Set(GamePackageStore.shared.installed.compactMap { TCGGame(rawValue: $0.manifest.game.id) })).sorted { $0.rawValue < $1.rawValue }
        return (TCGGame.catalogGames + packageGames.filter { !TCGGame.catalogGames.contains($0) }).filter(isGameEnabled)
    }

    func preferredPricingSource(for game: TCGGame) -> PricingSource? {
        gamePricingSources[game.rawValue]
    }

    func setPreferredPricingSource(_ source: PricingSource?, for game: TCGGame) {
        if let source {
            gamePricingSources[game.rawValue] = source
        } else {
            gamePricingSources.removeValue(forKey: game.rawValue)
        }
    }

    @MainActor
    func refreshExchangeRate(force: Bool = false) async {
        let destination = displayCurrencyCode.uppercased()
        if destination == "USD" {
            exchangeRate = nil
            exchangeRateError = nil
            CurrencyDisplayState.shared.configure(currencyCode: destination, rate: nil)
            return
        }

        isRefreshingExchangeRate = true
        exchangeRateError = nil
        defer { isRefreshingExchangeRate = false }
        do {
            let refreshed = try await CurrencyConverter.shared.rate(
                from: "USD",
                to: destination,
                force: force
            )
            guard displayCurrencyCode.uppercased() == destination else { return }
            exchangeRate = refreshed
            CurrencyDisplayState.shared.configure(currencyCode: destination, rate: refreshed)
        } catch is CancellationError {
            return
        } catch {
            guard displayCurrencyCode.uppercased() == destination else { return }
            exchangeRateError = error.localizedDescription
            CurrencyDisplayState.shared.configure(currencyCode: destination, rate: exchangeRate)
        }
    }

    // MARK: - Tab Bar

    var availableTabs: [AppTab] {
        tabOrder.filter(isTabAvailable)
    }

    /// Tabs the user wants in the bar, in their chosen order. Authentication
    /// and access-policy availability are applied separately by `ContentView`.
    var visibleTabs: [AppTab] {
        availableTabs.filter { !hiddenTabs.contains($0) }
    }

    func isTabVisible(_ tab: AppTab) -> Bool {
        !hiddenTabs.contains(tab)
    }

    func setTab(_ tab: AppTab, visible: Bool) {
        guard !tab.isPinned else { return }
        if visible {
            hiddenTabs.remove(tab)
        } else {
            hiddenTabs.insert(tab)
        }
    }

    func moveAvailableTabs(fromOffsets source: IndexSet, toOffset destination: Int) {
        var reordered = availableTabs
        reordered.move(fromOffsets: source, toOffset: destination)
        var iterator = reordered.makeIterator()
        tabOrder = tabOrder.map { tab in
            isTabAvailable(tab) ? (iterator.next() ?? tab) : tab
        }
    }

    private func isTabAvailable(_ tab: AppTab) -> Bool {
        tab.isSupported(by: serverFeatures)
            && (tab != .sealed || sealedProductsEnabled)
            && (!tab.requiresServerConnection || !serverConfiguration.isOnDevice)
    }

    func resetTabBar() {
        tabOrder = AppTab.defaultOrder
        hiddenTabs = []
    }

    // MARK: - Focused Sets

    var focusedSetIDs: Set<String> {
        Set(focusedSetOrder)
    }

    func isFocused(on set: TcgSet) -> Bool {
        focusedSetIDs.contains(set.focusID)
    }

    func setFocus(on set: TcgSet, focused: Bool) {
        if focused {
            if !focusedSetIDs.contains(set.focusID) {
                focusedSetOrder.append(set.focusID)
            }
        } else {
            focusedSetOrder.removeAll { $0 == set.focusID }
        }
        queueSetPreferencesSync()
    }

    func toggleFocus(on set: TcgSet) {
        setFocus(on: set, focused: !isFocused(on: set))
    }

    func replaceFocusedSetOrder(_ order: [String]) {
        focusedSetOrder = FocusedSetOrder.normalized(order)
        queueSetPreferencesSync()
    }

    func updateSetCompletionMode(_ mode: SetCompletionMode) {
        guard setCompletionMode != mode else { return }
        setCompletionMode = mode
        queueSetPreferencesSync()
    }

    private func queueSetPreferencesSync() {
        setPreferencesSyncTask?.cancel()
        let order = focusedSetOrder
        let completionMode = setCompletionMode
        let configuration = serverConfiguration
        guard let token = authToken else { return }

        setPreferencesSyncTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            _ = try? await APIService().updateUserPreferences(
                config: configuration,
                token: token,
                focusedSetOrder: order,
                setCompletionMode: completionMode.rawValue
            )
            if !Task.isCancelled { self?.setPreferencesSyncTask = nil }
        }
    }

    private func cancelSetPreferencesSync() {
        setPreferencesSyncTask?.cancel()
        setPreferencesSyncTask = nil
    }

    func isGameEnabled(_ game: TCGGame) -> Bool {
        guard game != .all else { return true }

        let preferenceEnabled = switch game {
        case .all: true
        case .yugioh: enabledYugioh
        case .magic: enabledMagic
        case .pokemon: enabledPokemon
        case .onepiece: enabledOnepiece
        case .lorcana: enabledLorcana
        case .dragonball: enabledDragonball
            default: UserDefaults.standard.object(forKey: "tcger.enabled-game.\(game.rawValue)") as? Bool ?? true
        }

        return GameAvailabilityState.isActive(
            preferenceEnabled: preferenceEnabled,
            isOnDevice: serverConfiguration.isOnDevice,
            isInstalled: CatalogStore.shared.isInstalled(game) || GamePackageStore.shared.installed.contains { $0.manifest.game.id == game.rawValue }
        )
    }

    func setGameEnabled(_ game: TCGGame, enabled: Bool) {
        switch game {
        case .yugioh: enabledYugioh = enabled
        case .magic: enabledMagic = enabled
        case .pokemon: enabledPokemon = enabled
        case .onepiece: enabledOnepiece = enabled
        case .lorcana: enabledLorcana = enabled
        case .dragonball: enabledDragonball = enabled
        case .all: break
            default: UserDefaults.standard.set(enabled, forKey: "tcger.enabled-game.\(game.rawValue)")
        }
    }

    /// A successful login remains usable in memory even if secure storage is
    /// temporarily unavailable. The warning explicitly distinguishes durability.
    @discardableResult
    func storeToken(_ token: String) -> Bool {
        authToken = token
        if serverConfiguration.isOnDevice {
            return true // Local mode needs no durable account credential.
        }
        do {
            try tokenStore.saveToken(token)
            storage.removeObject(forKey: Keys.token)
            storage.removeObject(forKey: Keys.tokenDiscarded)
            tokenPersistenceWarning = nil
            return true
        } catch {
            tokenPersistenceWarning = "You are signed in for this session, but TCGer could not save the sign-in. Any previously saved sign-in has been retained; you may need to sign in again after closing the app. \(error.localizedDescription)"
            return false
        }
    }

    func dismissTokenPersistenceWarning() {
        tokenPersistenceWarning = nil
    }

    private func discardSavedToken() {
        // A failed Keychain deletion must never silently sign the user back in.
        storage.set(true, forKey: Keys.tokenDiscarded)
        storage.removeObject(forKey: Keys.token)
        do {
            try tokenStore.deleteToken()
            tokenPersistenceWarning = nil
        } catch {
            tokenPersistenceWarning = "You are signed out. The saved credential could not be removed from secure storage, and TCGer will not restore it. \(error.localizedDescription)"
        }
    }

    var isCurrentUserAdmin: Bool {
        currentUser?.isAdmin ?? false
    }

    func applyAuthUser(_ user: User) {
        currentUser = user

        if let showCardNumbers = user.showCardNumbers {
            self.showCardNumbers = showCardNumbers
        }
        if let showPricing = user.showPricing {
            self.showPricing = showPricing
        }
        if let enabledYugioh = user.enabledYugioh {
            self.enabledYugioh = enabledYugioh
        }
        if let enabledMagic = user.enabledMagic {
            self.enabledMagic = enabledMagic
        }
        if let enabledPokemon = user.enabledPokemon {
            self.enabledPokemon = enabledPokemon
        }
        if let enabledOnepiece = user.enabledOnepiece {
            self.enabledOnepiece = enabledOnepiece
        }
        if let enabledLorcana = user.enabledLorcana {
            self.enabledLorcana = enabledLorcana
        }
        if let enabledDragonball = user.enabledDragonball {
            self.enabledDragonball = enabledDragonball
        }
        defaultGame = user.defaultGame
    }

    func applyUserProfile(_ profile: APIService.UserProfile) {
        currentUser = User(
            id: profile.id,
            email: profile.email,
            name: profile.username,
            username: profile.username,
            isAdmin: profile.isAdmin,
            showCardNumbers: profile.showCardNumbers,
            showPricing: profile.showPricing,
            enabledYugioh: nil,
            enabledMagic: nil,
            enabledPokemon: nil,
            enabledOnepiece: nil,
            enabledLorcana: nil,
            enabledDragonball: nil,
            defaultGame: nil
        )
    }

    func applyAppSettings(_ settings: AppSettings) {
        appSettings = settings
    }

    func signOut() {
        cancelSetPreferencesSync()
        resetWidgetSession()
        isUsingSingleUserMode = false
        isAuthenticated = false
        authToken = nil
        currentUser = nil
    }

    func finishServerAccountDeletion() {
        signOut()
        credentials = .empty
        serverConfiguration = .onDevice
        appSettings = nil
        isServerVerified = false
        enableLocalSession(force: true)
    }

    func resetEverything() {
        serverConfiguration = .empty
        credentials = .empty
        authToken = nil
        isAuthenticated = false
        currentUser = nil
        appSettings = nil
        serverFeatures = .allEnabled
        isServerVerified = false
        enabledYugioh = true
        enabledMagic = true
        enabledPokemon = true
        enabledOnepiece = false
        enabledLorcana = false
        enabledDragonball = false
        showCardNumbers = true
        showPricing = true
        pricingSource = .justTCG
        gamePricingSources = [:]
        justTCGConditionPreference = JustTCGPricingPreferences.matchCardValue
        justTCGLanguagePreference = JustTCGPricingPreferences.matchCardValue
        defaultGame = nil
        offlineModeEnabled = false
        sealedProductsEnabled = true
        autoSyncEnabled = true
        appColorScheme = .system
        accentColorChoice = .blue
        biometricLockEnabled = false
        smartFolders = []
        tabOrder = AppTab.defaultOrder
        hiddenTabs = []
        focusedSetOrder = []
        setCompletionMode = .standard
        setBrowserSort = .newest
        storage.removeObject(forKey: Keys.tabOrder)
        storage.removeObject(forKey: Keys.hiddenTabs)
        storage.removeObject(forKey: Keys.focusedSetIDs)
        storage.removeObject(forKey: Keys.setCompletionMode)
        storage.removeObject(forKey: Keys.setBrowserSort)
        storage.removeObject(forKey: Keys.server)
        storage.removeObject(forKey: Keys.credentials)
        storage.removeObject(forKey: Keys.token)
        storage.removeObject(forKey: Keys.singleUserMode)
        discardSavedToken()
        storage.set(false, forKey: Keys.authenticated)
        storage.set(false, forKey: Keys.verified)
        storage.removeObject(forKey: Keys.showCardNumbers)
        storage.removeObject(forKey: Keys.showPricing)
        storage.removeObject(forKey: Keys.pricingSource)
        storage.removeObject(forKey: PricingSourcePreferences.storageKey)
        storage.removeObject(forKey: JustTCGPricingPreferences.conditionStorageKey)
        storage.removeObject(forKey: JustTCGPricingPreferences.languageStorageKey)
        storage.removeObject(forKey: JustTCGIdentifierMappingStore.storageKey)
        storage.removeObject(forKey: Keys.sealedProductsEnabled)
        CollectrProductMappingStore().removeAll()
        try? CollectrPrivateCredentialStore.delete()
        storage.removeObject(forKey: Keys.defaultGame)
        storage.removeObject(forKey: Keys.offlineModeEnabled)
        storage.removeObject(forKey: Keys.autoSyncEnabled)
        storage.removeObject(forKey: Keys.appColorScheme)
        storage.removeObject(forKey: Keys.accentColor)
        storage.removeObject(forKey: Keys.biometricLockEnabled)
        storage.removeObject(forKey: Keys.smartFolders)
    }

    /// Representative automatic filters installed with the optional sample collection.
    func loadSampleSmartFolders() {
        let samples = [
            SmartFolder(
                id: UUID(uuidString: "8E3347A1-C95F-4BBA-9B30-000000000001")!,
                name: "Pokémon chase cards",
                colorHex: "ef4444",
                rules: [
                    SmartFolderRule(
                        id: UUID(uuidString: "A4800CCB-E478-4BF5-A358-000000000001")!,
                        type: .tcg,
                        value: "pokemon"
                    ),
                    SmartFolderRule(
                        id: UUID(uuidString: "A4800CCB-E478-4BF5-A358-000000000002")!,
                        type: .rarity,
                        value: "Ultra Rare"
                    )
                ],
                matchMode: .any
            ),
            SmartFolder(
                id: UUID(uuidString: "8E3347A1-C95F-4BBA-9B30-000000000002")!,
                name: "Foils",
                colorHex: "8b5cf6",
                rules: [
                    SmartFolderRule(
                        id: UUID(uuidString: "A4800CCB-E478-4BF5-A358-000000000003")!,
                        type: .isFoil,
                        value: "true"
                    )
                ],
                matchMode: .all
            )
        ]
        let existing = Set(smartFolders.map(\.id))
        smartFolders.append(contentsOf: samples.filter { !existing.contains($0.id) })
    }

    func removeSampleSmartFolders() {
        smartFolders.removeAll { Self.sampleSmartFolderIDs.contains($0.id) }
    }

    func applyUserPreferences(_ preferences: APIService.UserPreferences) {
        showCardNumbers = preferences.showCardNumbers
        showPricing = preferences.showPricing
        enabledYugioh = preferences.enabledYugioh
        enabledMagic = preferences.enabledMagic
        enabledPokemon = preferences.enabledPokemon
        enabledOnepiece = preferences.enabledOnepiece
        enabledLorcana = preferences.enabledLorcana
        enabledDragonball = preferences.enabledDragonball
        defaultGame = preferences.defaultGame
        focusedSetOrder = FocusedSetOrder.normalized(preferences.focusedSetOrder)
        setCompletionMode = SetCompletionMode(rawValue: preferences.setCompletionMode) ?? .standard
    }

    func localDataBackupPreferences() -> LocalDataAppPreferences {
        LocalDataAppPreferences(
            pricingSource: pricingSource,
            gamePricingSources: gamePricingSources,
            justTCGConditionPreference: justTCGConditionPreference,
            justTCGLanguagePreference: justTCGLanguagePreference,
            displayCurrencyCode: displayCurrencyCode,
            offlineModeEnabled: offlineModeEnabled,
            sealedProductsEnabled: sealedProductsEnabled,
            autoSyncEnabled: autoSyncEnabled,
            appColorScheme: appColorScheme,
            accentColorChoice: accentColorChoice,
            biometricLockEnabled: biometricLockEnabled,
            smartFolders: smartFolders,
            tabOrder: tabOrder,
            hiddenTabs: hiddenTabs,
            focusedSetOrder: focusedSetOrder,
            setCompletionMode: setCompletionMode,
            setBrowserSort: setBrowserSort
        )
    }

    func applyLocalDataBackupPreferences(_ preferences: LocalDataAppPreferences) {
        pricingSource = preferences.pricingSource.isAvailableOnDevice
            ? preferences.pricingSource
            : .automatic
        gamePricingSources = preferences.gamePricingSources.filter { $0.value.isAvailableOnDevice }
        justTCGConditionPreference = preferences.justTCGConditionPreference
        justTCGLanguagePreference = preferences.justTCGLanguagePreference
        displayCurrencyCode = preferences.displayCurrencyCode
        offlineModeEnabled = preferences.offlineModeEnabled
        sealedProductsEnabled = preferences.sealedProductsEnabled
        autoSyncEnabled = preferences.autoSyncEnabled
        appColorScheme = preferences.appColorScheme
        accentColorChoice = preferences.accentColorChoice
        #if !TCGER_SHARED_PREVIEW
        biometricLockEnabled = preferences.biometricLockEnabled
        #endif
        smartFolders = preferences.smartFolders
        tabOrder = AppTab.normalizedOrder(from: preferences.tabOrder.map(\.rawValue))
        hiddenTabs = Set(preferences.hiddenTabs.filter { !$0.isPinned })
        focusedSetOrder = FocusedSetOrder.normalized(preferences.focusedSetOrder)
        setCompletionMode = preferences.setCompletionMode
        setBrowserSort = preferences.setBrowserSort
    }

    // MARK: - Widget Data

    static let appGroupSuite = "group.firstform.TCGer.shared"

    static func deepLinkDestination(for url: URL) -> AppDeepLinkDestination? {
        guard url.user == nil, url.password == nil, url.port == nil || url.port == 443 else { return nil }
        let scheme = url.scheme?.lowercased()
        let urlHost = url.host?.lowercased()
        let pathComponents = url.pathComponents.dropFirst()
        let route: String
        let identifierComponent: String?

        if scheme == "tcger", let urlHost {
            route = urlHost
            identifierComponent = pathComponents.first
        } else if scheme == "https", urlHost == "tcger.ahmadjalil.com",
                  let firstPathComponent = pathComponents.first {
            route = firstPathComponent.lowercased()
            identifierComponent = pathComponents.dropFirst().first
        } else {
            return nil
        }

        let routeParts = (scheme == "tcger" ? [urlHost ?? ""] : []) + Array(pathComponents)
        guard routeParts.count <= 2 else { return nil }
        if let component = identifierComponent, component.range(of: "^[A-Za-z0-9_.:-]+$", options: .regularExpression) == nil { return nil }
        let identifier = identifierComponent?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let queryItems = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        let queryValue: (String) -> String? = { name in
            queryItems?
                .first(where: { $0.name.caseInsensitiveCompare(name) == .orderedSame })?
                .value?
                .trimmingCharacters(in: .whitespacesAndNewlines)
        }

        switch route {
        case "scan":
            let game = queryValue("game")?.lowercased()
            return .scan(game: game?.isEmpty == false ? game : nil)
        case "search":
            let query = queryValue("q")
            return .search(query: query?.isEmpty == false ? query : nil)
        case "wishlist":
            if let identifier, !identifier.isEmpty { return .wishlist(id: identifier) }
            return .tab(.wishlists)
        case "wishlists":
            return .tab(.wishlists)
        case "binder":
            if let identifier, !identifier.isEmpty { return .binder(id: identifier) }
            return .tab(.collections)
        case "collections":
            return .tab(.collections)
        case "packs":
            return .packOpening
        default:
            guard let tab = AppTab(rawValue: route) else { return nil }
            return .tab(tab)
        }
    }

    func handleDeepLink(_ url: URL) {
        guard let destination = Self.deepLinkDestination(for: url) else { return }

        if case .scan(let game) = destination {
            if let game, ["pokemon", "yugioh", "mtg"].contains(game) {
                storage.set(game, forKey: Keys.scannerPendingMode)
            } else {
                storage.removeObject(forKey: Keys.scannerPendingMode)
            }
        }

        pendingDeepLinkRequest = AppDeepLinkRequest(destination: destination)
        pendingDeepLinkTab = destination.tab
    }

    /// A deep link is an event, not durable navigation state. Each routing
    /// layer can claim the current request once without preventing the app
    /// shell and the destination screen from both handling it.
    func claimDeepLinkRequest(
        _ request: AppDeepLinkRequest,
        for consumer: AppDeepLinkConsumer
    ) -> Bool {
        guard pendingDeepLinkRequest?.id == request.id,
              handledDeepLinkRequestIDs[consumer] != request.id else {
            return false
        }
        handledDeepLinkRequestIDs[consumer] = request.id
        return true
    }

    /// Programmatic tab switches (e.g. tapping a dashboard overview tile) go
    /// through the deep-link pipeline so tab visibility rules still apply.
    func openTab(_ tab: AppTab) {
        pendingDeepLinkRequest = AppDeepLinkRequest(destination: .tab(tab))
        pendingDeepLinkTab = tab
    }

    func resetWidgetSession() {
        widgetSessionID = UUID()
        clearWidgetSnapshots()
    }

    func clearWidgetSnapshots() {
        if let shared = widgetDefaults {
            for key in shared.dictionaryRepresentation().keys where key.hasPrefix("widget.") {
                shared.removeObject(forKey: key)
            }
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    func updateWidgetData(collections: [Collection], sessionID: UUID) {
        guard sessionID == widgetSessionID, isAuthenticated, !biometricLockEnabled else { return }
        guard let shared = widgetDefaults else { return }

        let totalBinders = collections.filter { !$0.isUnsortedBinder }.count
        let uniqueCards = collections.reduce(0) { $0 + $1.cards.count }
        let totalCopies = collections.reduce(0) { sum, col in
            sum + col.cards.reduce(0) { $0 + $1.quantity }
        }
        let totalValue = collections.reduce(0) { $0 + $1.totalValue }
        let convertedValue = CurrencyDisplayState.shared.convertedAmount(totalValue)

        shared.set(totalBinders, forKey: "widget.totalBinders")
        shared.set(uniqueCards, forKey: "widget.uniqueCards")
        shared.set(totalCopies, forKey: "widget.totalCopies")
        shared.set(
            NSDecimalNumber(decimal: convertedValue.0).doubleValue,
            forKey: "widget.totalValue"
        )
        shared.set(convertedValue.1, forKey: "widget.currencyCode")
        shared.set(showPricing, forKey: "widget.showPricing")
        shared.set(Date().timeIntervalSince1970, forKey: "widget.lastUpdated")

        // Recent cards (last 5 from each collection)
        let recentCards: [[String: String]] = collections
            .flatMap(\.cards)
            .prefix(5)
            .map { card in
                var dict: [String: String] = ["name": card.name, "tcg": card.tcg]
                if let setName = card.setName { dict["setName"] = setName }
                if let img = card.imageUrlSmall ?? card.imageUrl { dict["imageUrl"] = img }
                return dict
            }
        if let encoded = try? JSONSerialization.data(withJSONObject: recentCards) {
            shared.set(encoded, forKey: "widget.recentCards")
        }

        let binders: [[String: Any]] = collections
            .filter { !$0.isUnsortedBinder }
            .map { collection in
                [
                    "id": collection.id,
                    "name": collection.name,
                    "uniqueCards": collection.uniqueCards,
                    "totalCopies": collection.totalCopies,
                    "totalValue": collection.totalValue,
                    "colorHex": collection.colorHex ?? "#007AFF",
                ]
            }
        if let encoded = try? JSONSerialization.data(withJSONObject: binders) {
            shared.set(encoded, forKey: "widget.binders")
        }

        WidgetCenter.shared.reloadAllTimelines()
    }

    func updateWishlistWidgetData(wishlists: [Wishlist], sessionID: UUID) {
        guard sessionID == widgetSessionID, isAuthenticated, !biometricLockEnabled else { return }
        guard let shared = widgetDefaults else { return }

        let widgetWishlists: [[String: Any]] = wishlists.map { wishlist in
            [
                "id": wishlist.id,
                "name": wishlist.name,
                "colorHex": wishlist.colorHex ?? "#FF2D55",
                "completionPercent": wishlist.completionPercent,
                "ownedCards": wishlist.ownedCards,
                "totalCards": wishlist.totalCards,
                "neededCardNames": Array(wishlist.cards.lazy.filter { !$0.owned }.prefix(4).map(\.name)),
            ]
        }
        if let encoded = try? JSONSerialization.data(withJSONObject: widgetWishlists) {
            shared.set(encoded, forKey: "widget.wishlists")
        }

        WidgetCenter.shared.reloadAllTimelines()
    }

    func enableLocalSession(force: Bool) {
        guard serverConfiguration.isOnDevice else { return }

        isUsingSingleUserMode = false
        serverFeatures = .allEnabled

        // Installs configured before phone-only mode was split from demo mode
        // still hold the old marker token; swap it for the local one.
        if force || authToken != LocalDefaults.token {
            storeToken(LocalDefaults.token)
        }

        if force || currentUser == nil || currentUser?.id == LocalDefaults.legacyUserId {
            currentUser = User(
                id: LocalDefaults.userId,
                email: LocalDefaults.email,
                name: LocalDefaults.username,
                username: LocalDefaults.username,
                isAdmin: false,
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
        }

        if force || appSettings == nil || appSettings?.appName == "TCGer Demo" {
            appSettings = AppSettings(
                id: 0,
                publicDashboard: true,
                publicCollections: true,
                requireAuth: false,
                appName: "TCGer",
                updatedAt: ISO8601DateFormatter().string(from: Date())
            )
        }

        if force || !isAuthenticated {
            isAuthenticated = true
            storage.set(true, forKey: Keys.authenticated)
        }

        isServerVerified = true
        storage.set(true, forKey: Keys.verified)
        updateWidgetData(collections: LocalStore.shared.getCollections(), sessionID: widgetSessionID)
        updateWishlistWidgetData(wishlists: LocalStore.shared.getWishlists(), sessionID: widgetSessionID)
    }

    func enableSingleUserSession(profile: APIService.UserProfile) {
        credentials = LoginCredentials(
            username: profile.username ?? credentials.username,
            password: ""
        )
        currentUser = User(
            id: profile.id,
            email: profile.email,
            name: profile.username,
            username: profile.username,
            isAdmin: profile.isAdmin,
            showCardNumbers: profile.showCardNumbers,
            showPricing: profile.showPricing,
            enabledYugioh: enabledYugioh,
            enabledMagic: enabledMagic,
            enabledPokemon: enabledPokemon,
            enabledOnepiece: enabledOnepiece,
            enabledLorcana: enabledLorcana,
            enabledDragonball: enabledDragonball,
            defaultGame: defaultGame
        )
        isUsingSingleUserMode = true
        storeToken(SingleUserDefaults.token)
        isAuthenticated = true
    }
}
