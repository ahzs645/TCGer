import Combine
import Foundation
import React
import SwiftUI
import UIKit
import WidgetKit

// The existing app and the Expo target compile the same LocalStore, scanner,
// catalog, pack and widget code. Never copy the library through backup on edits.
private enum LibraryIssue: LocalizedError {
    case closed, invalid, unavailable, busy
    var errorDescription: String? {
        switch self {
        case .closed: return "This library has closed. Open it again."
        case .invalid: return "Invalid library request."
        case .unavailable: return "This operation is unavailable in the current library."
        case .busy: return "Finish the open iOS screen first."
        }
    }
}

private struct Input: Decodable {
    var session: String?
    var server: String?
    var token: String?
    var route: String?
    var url: String?
    var query: String?
    var game: String?
    var backup: String?
    var change: Mutation?
    var locked: Bool?
}
private struct Mutation: Decodable {
    struct Display: Decodable { var showPricing: Bool?; var showCardNumbers: Bool? }
    let type: String
    var id: String?
    var kind: String?
    var name: String?
    var colorHex: String?
    var quantity: Int?
    var condition: String?
    var language: String?
    var notes: String?
    var copyId: String?
    var targetId: String?
    var itemId: String?
    var card: Card?
    var values: Display?
}
private struct LocalSnapshot: Encodable {
    let binders: [Collection]
    let wishlists: [Wishlist]
    let preferences: APIService.UserPreferences
}

// Bearer sign-ins in Expo intentionally end on disconnect or process exit.
private final class SessionToken: AuthTokenStore {
    private var token: String?
    func loadToken() throws -> String? { token }
    func saveToken(_ token: String) throws { self.token = token }
    func deleteToken() throws { token = nil }
}

@MainActor
private final class LibraryOwner {
    let id = UUID().uuidString
    let environment: EnvironmentStore
    let service = APIService()
    let local = LocalStore.shared
    let dependencies: AppFeatureDependencies
    let wishlists: WishlistStore
    let identity: EnvironmentStore.SessionIdentity
    let defaults: UserDefaults
    let suite: String
    var presenting = false
    var closed = false
    weak var host: UIViewController?

    init(input: Input) throws {
        let config: ServerConfiguration
        if let server = input.server {
            config = ServerConfiguration(baseURL: server)
            guard !config.isOnDevice, config.authenticationOrigin != nil, config.baseURL == server,
                  let token = input.token, !token.isEmpty else { throw LibraryIssue.invalid }
        } else {
            config = .onDevice
        }
        let scope = config.isOnDevice ? "TCGerPreview.Device" : "TCGerPreview.Server." + id
        guard let storage = UserDefaults(suiteName: scope) else { throw LibraryIssue.unavailable }
        suite = scope
        defaults = storage
        let env = EnvironmentStore(storage: storage, tokenStore: SessionToken())
        environment = env
        env.biometricLockEnabled = input.locked ?? false
        env.serverConfiguration = config
        env.isServerVerified = true
        if config.isOnDevice {
            env.enableLocalSession(force: true)
            env.applyUserPreferences(LocalStore.shared.getUserPreferences())
        } else if let token = input.token {
            env.authToken = token
            env.isAuthenticated = true
        }
        identity = env.sessionIdentity
        let collections = APICollectionRepository(apiService: service)
        let lists = APIWishlistRepository(apiService: service)
        dependencies = AppFeatureDependencies(collections: collections, wishlists: lists)
        wishlists = WishlistStore(repository: lists)
    }
    var current: Bool { !closed && environment.isAuthenticated && environment.matches(identity) }
    func check() throws {
        guard current else { throw LibraryIssue.closed }
    }
    func finish() {
        guard !closed else { return }
        closed = true
        host?.dismiss(animated: false)
        wishlists.reset()
        environment.signOut()
        if !identity.configuration.isOnDevice {
            defaults.removePersistentDomain(forName: suite)
        }
    }

    func localChange(_ input: Mutation) throws {
        if input.type == "preferences", let values = input.values {
            let preferences = local.updateUserPreferences(
                showCardNumbers: values.showCardNumbers, showPricing: values.showPricing,
                enabledYugioh: nil, enabledMagic: nil, enabledPokemon: nil, enabledOnepiece: nil,
                enabledLorcana: nil, enabledDragonball: nil, defaultGame: nil, focusedSetOrder: nil, setCompletionMode: nil)
            try local.requireLatestMutationPersisted()
            environment.applyUserPreferences(preferences)
            return
        }
        guard input.kind == "binders" || input.kind == "wishlists" else { throw LibraryIssue.invalid }
        let binder = input.kind == "binders"
        if input.type == "create", let name = input.name, !name.isEmpty {
            if binder {
                _ = local.createCollection(name: name, description: nil, colorHex: input.colorHex)
            } else {
                _ = local.createWishlist(name: name, description: nil, colorHex: input.colorHex)
            }
            try local.requireLatestMutationPersisted()
            return
        }
        guard let id = input.id else { throw LibraryIssue.invalid }
        switch input.type {
        case "rename":
            guard let name = input.name, !name.isEmpty else { throw LibraryIssue.invalid }
            if binder {
                _ = try local.updateCollection(id: id, name: name, description: nil, colorHex: nil, replacePresentation: false)
            } else {
                _ = try local.updateWishlist(id: id, name: name, description: nil, colorHex: nil)
            }
        case "add":
            guard let card = input.card, let quantity = input.quantity, (1...99).contains(quantity) else { throw LibraryIssue.invalid }
            if binder {
                try local.addCardToBinder(binderId: id, cardId: card.id, quantity: quantity,
                    condition: nil, language: card.language, notes: input.notes, price: nil,
                    acquisitionPrice: nil, isSigned: nil, isAltered: nil, tagIds: nil, newTags: nil, card: card)
            } else {
                _ = try local.addCardToWishlist(wishlistId: id, card: card, requestedCopies: quantity, notes: input.notes)
            }
        case "editCopy" where binder:
            guard let copy = input.copyId else { throw LibraryIssue.invalid }
            func text(_ value: String?) -> String? { value == "" ? nil : value }
            _ = try local.updateCardInBinder(binderId: id, collectionCardOrCopyId: copy,
                quantity: nil, condition: text(input.condition), language: text(input.language), notes: text(input.notes),
                acquisitionPrice: nil, acquiredAt: nil, variant: nil, isSigned: nil, isAltered: nil,
                gradingCompany: nil, gradingScore: nil, certNumber: nil, storageLocation: nil,
                includeOwnedCopyDetails: false, includeAcquisitionDetails: false, tagIds: nil, newTags: nil,
                newPrint: nil, targetBinderId: input.targetId, replaceCopyFields: true)
        case "removeCopy" where binder:
            guard let copy = input.copyId else { throw LibraryIssue.invalid }
            try local.deletePhysicalCopy(binderId: id, copyId: copy)
        case "removeWish" where !binder:
            guard let item = input.itemId else { throw LibraryIssue.invalid }
            local.removeCardFromWishlist(wishlistId: id, cardId: item)
            try local.requireLatestMutationPersisted()
        default: throw LibraryIssue.invalid
        }
    }

    func widgets(_ binders: [Collection], _ lists: [Wishlist]) {
        guard current else { return }
        if environment.biometricLockEnabled { return }
        environment.updateWidgetData(collections: binders, sessionID: identity.generation)
        environment.updateWishlistWidgetData(wishlists: lists, sessionID: identity.generation)
    }

    func invoke(_ action: String, _ input: Input) async throws -> String {
        try check()
        guard !presenting else { throw LibraryIssue.busy }
        if action == "present" {
            guard let route = input.route, FeatureView.routes.contains(route) else { throw LibraryIssue.invalid }
            presenting = true
            defer { presenting = false }
            if !identity.configuration.isOnDevice, let token = identity.token {
                let profile = try await service.getUserProfile(config: identity.configuration, token: token)
                let features = try await service.getServerFeatures(config: identity.configuration)
                let prefs = try await service.getUserPreferences(config: identity.configuration, token: token)
                try check()
                environment.serverFeatures = features
                environment.currentUser = User(id: profile.id, email: profile.email, name: nil,
                    username: profile.username, isAdmin: profile.isAdmin, showCardNumbers: profile.showCardNumbers,
                    showPricing: profile.showPricing, enabledYugioh: nil, enabledMagic: nil, enabledPokemon: nil,
                    enabledOnepiece: nil, enabledLorcana: nil, enabledDragonball: nil, defaultGame: nil)
                environment.applyUserPreferences(prefs)
            }
            try check()
            if route == "link" {
                guard let raw = input.url, let url = URL(string: raw),
                      EnvironmentStore.deepLinkDestination(for: url) != nil else { throw LibraryIssue.invalid }
                environment.handleDeepLink(url)
            }
            guard let presenter = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                .first(where: { $0.activationState == .foregroundActive })?.keyWindow?.rootViewController,
                presenter.presentedViewController == nil else { throw LibraryIssue.busy }
            wishlists.reset()
            await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
                let screen = FeatureView(route: route, owner: self)
                    .environmentObject(environment).environmentObject(dependencies)
                    .environmentObject(wishlists).defaultAppStorage(defaults)
                    .preferredColorScheme(environment.appColorScheme.colorScheme)
                    .tint(environment.accentColorChoice.color)
                let controller = NativeHost(rootView: screen)
                if environment.biometricLockEnabled { controller.protectWhenInactive() }
                controller.modalPresentationStyle = .fullScreen
                controller.finished = { continuation.resume() }
                host = controller
                presenter.present(controller, animated: true)
            }
            return current ? "done" : "closed"
        }
        if action == "lock", let locked = input.locked {
            environment.biometricLockEnabled = locked
            return "done"
        }
        if action == "widgets", identity.configuration.isOnDevice {
            widgets(local.getCollections(), local.getWishlists())
            return "done"
        }
        if action == "widgets", !identity.configuration.isOnDevice, let token = identity.token {
            let collections = try await service.getCollections(config: identity.configuration, token: token)
            let lists = try await service.getWishlists(config: identity.configuration, token: token)
            try check()
            widgets(collections, lists)
            return "done"
        }
        guard identity.configuration.isOnDevice else { throw LibraryIssue.unavailable }
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        switch action {
        case "load":
            let snapshot = LocalSnapshot(binders: local.getCollections(), wishlists: local.getWishlists(),
                preferences: local.getUserPreferences())
            widgets(snapshot.binders, snapshot.wishlists)
            return String(decoding: try encoder.encode(snapshot), as: UTF8.self)
        case "change":
            guard let change = input.change else { throw LibraryIssue.invalid }
            try localChange(change)
        case "search":
            guard let game = TCGGame(rawValue: input.game ?? "all") else { throw LibraryIssue.invalid }
            let response = await local.searchCardsAsync(query: input.query ?? "", game: game)
            try check()
            return String(decoding: try encoder.encode(response.cards), as: UTF8.self)
        case "export":
            return String(decoding: try local.exportPortableBackup(appPreferences: environment.localDataBackupPreferences()), as: UTF8.self)
        case "merge":
            guard let backup = input.backup else { throw LibraryIssue.invalid }
            if let preferences = try local.importPortableBackup(Data(backup.utf8), mode: .merge) {
                environment.applyLocalDataBackupPreferences(preferences)
            }
            environment.applyUserPreferences(local.getUserPreferences())
        case "simulations":
            return String(decoding: try encoder.encode(PackSimulationStore.shared.history()), as: UTF8.self)
        default: throw LibraryIssue.invalid
        }
        return "done"
    }
}

// Cover the window itself, including SwiftUI sheets and full-screen camera
// presentations. A child presentation must not complete the parent promise.
private final class NativeHost<Content: View>: UIHostingController<Content> {
    var finished: (() -> Void)?
    private let lock = DeviceAppLockStore()
    private var shield: UIView?
    private var dismissing = false
    private var observers = Set<AnyCancellable>()

    func protectWhenInactive() {
        let center = NotificationCenter.default
        center.publisher(for: UIApplication.willResignActiveNotification)
            .sink { [weak self] _ in self?.cover() }.store(in: &observers)
        center.publisher(for: UIApplication.didEnterBackgroundNotification)
            .sink { [weak self] _ in
                self?.cover()
                self?.lock.background()
            }.store(in: &observers)
        center.publisher(for: UIApplication.didBecomeActiveNotification)
            .sink { [weak self] _ in
                self?.lock.becomeActive()
                self?.requestUnlock()
            }.store(in: &observers)
    }

    private func cover() {
        guard shield == nil, let window = view.window ?? presentingViewController?.view.window else { return }
        lock.configure(enabled: true)
        lock.shield()
        let cover = UIView(frame: window.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.accessibilityViewIsModal = true
        cover.backgroundColor = .black
        let button = UIButton(type: .system, primaryAction: UIAction(title: "Unlock TCGer") { [weak self] _ in
            self?.requestUnlock()
        })
        button.sizeToFit()
        button.center = cover.center
        button.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin, .flexibleLeftMargin, .flexibleRightMargin]
        cover.addSubview(button)
        window.addSubview(cover)
        shield = cover
    }

    private func requestUnlock() {
        guard shield != nil else { return }
        Task { @MainActor in
            await lock.unlock()
            if !lock.isLocked {
                shield?.removeFromSuperview()
                shield = nil
            }
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        dismissing = isBeingDismissed
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if dismissing || isBeingDismissed || presentingViewController == nil {
            observers.removeAll()
            shield?.removeFromSuperview()
            let callback = finished
            finished = nil
            callback?()
        }
    }
}

private struct FeatureView: View {
    static let routes: Set<String> = ["scanner","packs","games","grading","operations","library","link","settings","prices","decks","pokedex","profile","collections"]
    let route: String
    let owner: LibraryOwner
    @Environment(\.dismiss) private var dismiss

    @ViewBuilder var content: some View {
        switch route {
        case "scanner": CardScannerView()
        case "packs": PackOpeningView()
        case "games": NavigationStack { GameStoreView(catalogStore: CatalogStore.shared) }
        case "grading": NavigationStack { GradingWorkspaceView() }
        case "operations": NavigationStack { LibraryOperationsView() }
        case "settings": SettingsView(parentProvidesNavigation: false)
        case "prices": PricesView(parentProvidesNavigation: false)
        case "decks": DecksView(parentProvidesNavigation: false)
        case "pokedex": PokedexView(parentProvidesNavigation: false)
        case "profile": NavigationStack { ProfileView() }
        case "collections": CollectionsView(parentProvidesNavigation: false, repository: owner.dependencies.collections)
        default: ContentView()
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button("Return to workspace") { dismiss() }
                Spacer()
            }.padding(.horizontal).padding(.vertical, 8)
            content
        }
        .onReceive(owner.environment.$authToken.dropFirst()) { token in
            if token != owner.identity.token { dismiss() }
        }
        .onReceive(owner.environment.$serverConfiguration.dropFirst()) { config in
            if config != owner.identity.configuration { dismiss() }
        }
    }
}

@objc(TCGerLibrary)
final class TCGerLibrary: NSObject {
    private var owner: LibraryOwner?
    @objc nonisolated static func requiresMainQueueSetup() -> Bool { true }

    @objc(invoke:payload:resolve:reject:)
    nonisolated func invoke(_ action: String, payload: String,
                            resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        Task { @MainActor in
            do {
                let decoder = JSONDecoder()
                decoder.dateDecodingStrategy = .custom { decoder in
                    let text = try decoder.singleValueContainer().decode(String.self)
                    let formatter = ISO8601DateFormatter()
                    if let date = formatter.date(from: text) { return date }
                    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
                    if let date = formatter.date(from: text) { return date }
                    formatter.formatOptions = [.withFullDate]
                    if let date = formatter.date(from: text) { return date }
                    throw LibraryIssue.invalid
                }
                let input = try decoder.decode(Input.self, from: Data(payload.utf8))
                if action == "reset" {
                    self.owner?.finish()
                    self.owner = nil
                    if let shared = UserDefaults(suiteName: EnvironmentStore.appGroupSuite) {
                        for key in shared.dictionaryRepresentation().keys where key.hasPrefix("widget.") {
                            shared.removeObject(forKey: key)
                        }
                    }
                    WidgetCenter.shared.reloadAllTimelines()
                    resolve("done")
                    return
                }
                if action == "open" {
                    self.owner?.finish()
                    let next = try LibraryOwner(input: input)
                    self.owner = next
                    resolve(next.id)
                    return
                }
                guard let current = self.owner, input.session == current.id else { throw LibraryIssue.closed }
                if action == "close" {
                    current.finish()
                    self.owner = nil
                    resolve("closed")
                    return
                }
                let result = try await current.invoke(action, input)
                guard current === self.owner else { throw LibraryIssue.closed }
                resolve(result)
            } catch {
                reject("TCGER_LIBRARY", error.localizedDescription, error)
            }
        }
    }
}
