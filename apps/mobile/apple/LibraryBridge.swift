import Combine
import CoreImage
import CryptoKit
import Foundation
import React
import SwiftUI
import UIKit
import WidgetKit
import Vision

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
    var parameters: String?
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
        if action == "tool" {
            guard let name = input.route, let json = input.parameters else { throw LibraryIssue.invalid }
            let response = try await performTool(name, data: Data(json.utf8))
            try check()
            return response
        }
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

// These operations return data to React Native. Only the compatibility routes
// above create a hosting controller.
private extension LibraryOwner {
    struct ToolInput: Decodable {
        var id, url, kind, query, game, setCode, uri, key, model: String?
        var refresh, value, record, attempts, corrected, binder: Bool?
        var quad: [BinderPagePoint]?
        var pageNumber, expectedRevision: Int?
        var placements: [BinderPagePlacement]?
    }
    struct Review: Decodable {
        struct Row: Decodable {
            let rowId: String
            let card: Card
            let quantity: Int
            var language, certNumber, grade: String?
        }
        let operationId, collectionId, source: String
        let rows: [Row]
    }
    struct ScanReport: Encodable {
        let cards: [Card]
        let confidence: Double
        let reviewRequired: Bool
        struct Evidence: Encodable {
            let debug: [String: String]
            let attempts: [ScanDiagnostics.Attempt]
            let timings: [String: Double]
            let images: [String]
        }
        let diagnostics: Evidence
        var backSample: [Int]? = nil
    }
    func encodeTool<T: Encodable>(_ result: T) throws -> String {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        return String(decoding: try encoder.encode(result), as: UTF8.self)
    }
    func capture(_ input: ToolInput) throws -> UIImage {
        guard let raw = input.uri, let url = URL(string: raw), url.isFileURL,
              let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
              url.resolvingSymlinksInPath().path.hasPrefix(cache.resolvingSymlinksInPath().path + "/"),
              let image = UIImage(contentsOfFile: url.path) else { throw LibraryIssue.invalid }
        return image
    }
    func rectify(_ input: ToolInput) throws -> String {
        guard let quad = input.quad, quad.count == 4,
              quad.allSatisfy({ (0...1).contains($0.x) && (0...1).contains($0.y) }),
              let cg = try capture(input).cgImage else { throw LibraryIssue.invalid }
        let source = CIImage(cgImage: cg)
        func corner(_ index: Int) -> CIVector {
            let p = quad[index]
            return CIVector(x: CGFloat(p.x) * source.extent.width, y: CGFloat(1 - p.y) * source.extent.height)
        }
        let output = source.applyingFilter("CIPerspectiveCorrection", parameters: [
            "inputTopLeft": corner(0), "inputTopRight": corner(1),
            "inputBottomRight": corner(2), "inputBottomLeft": corner(3)
        ])
        guard output.extent.width > 0, output.extent.height > 0,
              output.extent.width * output.extent.height <= 24000000,
              let result = CIContext().createCGImage(output, from: output.extent),
              let jpeg = UIImage(cgImage: result).jpegData(compressionQuality: 0.94) else { throw LibraryIssue.invalid }
        let url = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent(UUID().uuidString + ".jpg")
        try jpeg.write(to: url, options: [.atomic, .completeFileProtection])
        return try encodeTool(url.absoluteString)
    }
    private func scannerSample(_ image: CGImage) -> [Int]? {
        let side = 96
        guard let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8,
            bytesPerRow: side, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue),
            let data = context.data else { return nil }
        context.draw(image, in: CGRect(x: 0, y: 0, width: CGFloat(side), height: CGFloat(side)))
        let gray = UnsafeBufferPointer(start: data.assumingMemoryBound(to: UInt8.self), count: side * side)
        var histogram = Array(repeating: 0, count: 256)
        for value in gray { histogram[Int(value)] += 1 }
        var low = 0, high = 255, left = gray.count / 100, right = gray.count / 100
        while low < 255 && histogram[low] <= left { left -= histogram[low]; low += 1 }
        while high > 0 && histogram[high] <= right { right -= histogram[high]; high -= 1 }
        guard high - low >= 12 else { return nil }
        // Match the shared scanner's inner 10 x 10 cells. Keep this sample
        // separate from diagnostics so recorded results contain no thumbnail.
        var cells = Array(repeating: 0, count: 100)
        for y in 8..<88 {
            let row = (y / 8 - 1) * 10
            for x in 8..<88 {
                cells[row + x / 8 - 1] += Int(gray[y * side + x])
            }
        }
        return cells.map { ($0 + 32) / 64 }
    }

    func recognize(_ input: ToolInput) async throws -> String {
        guard let game = TCGGame(rawValue: input.game ?? ""),
              let image = try capture(input).cgImage else { throw LibraryIssue.invalid }
        guard let backSample = scannerSample(image) else {
            return try encodeTool(ScanReport(cards: [], confidence: 0, reviewRequired: true,
                diagnostics: .init(debug: ["reason": "blank"], attempts: [], timings: [:], images: [])))
        }
        var context = CardScannerContext(mode: .game(game), enginePreference: .localOnly,
            serverConfiguration: .onDevice, authToken: nil, showPricing: false,
            saveDebugCapture: false, captureNotes: nil, setCode: input.setCode)
        context.hasExternalGeometry = input.corrected == true
        if input.binder == true { context.purpose = .binderPage }
        let log = input.record == true ? ScanDiagnostics() : nil
        context.diagnostics = log
        let coordinator: CardScannerCoordinator
        if input.model == "dinov2" {
            // Development replay uses the bundled encoder with its own index and rejection gate.
            guard input.record == true else { throw LibraryIssue.invalid }
            let strategy = BoardCardEmbeddingScannerStrategy(variant: .dinov2)
            guard strategy.supports(.game(game)) else { throw LibraryIssue.unavailable }
            coordinator = CardScannerCoordinator(strategies: [strategy], apiService: service)
        } else {
            coordinator = CardScannerCoordinator.makeDefault(apiService: service)
        }
        if ScannerPerfOptions.isWarmStartEnabled {
            await coordinator.warmUpPrimary(for: context.mode, preferredEngine: .localOnly)
        }
        let response = await coordinator.scan(image: image, context: context, source: .importedPhoto)
        try check()
        let images = input.attempts == true ? (log?.attemptImages ?? []).compactMap {
            UIImage(cgImage: $0).jpegData(compressionQuality: 0.82)?.base64EncodedString()
        } : []
        var cards: [Card] = []
        var confidence = 0.0
        var reviewRequired = true
        var debug: [String: String] = [:]
        switch response {
        case .success(let match):
            confidence = match.primary.confidence.score
            reviewRequired = match.resolution != .exactPrinting
            debug = match.primary.debugInfo
            for candidate in [match.primary] + match.alternatives {
                for details in [candidate.details] + candidate.printingAlternatives {
                    let id = details.identity
                    let card = details.sourceCard ?? Card(id: id.id, name: id.name, tcg: id.game.rawValue,
                        setCode: id.setCode, setName: id.setName, rarity: details.rarity,
                        imageUrl: details.imageURL?.absoluteString, imageUrlSmall: nil,
                        price: nil, collectorNumber: id.collectorNumber, releasedAt: nil)
                    if !cards.contains(where: { $0.id == card.id && $0.tcg == card.tcg }) { cards.append(card) }
                }
            }
        case .failure(let error):
            debug["reason"] = error.localizedDescription
        }
        return try encodeTool(ScanReport(cards: cards, confidence: confidence, reviewRequired: reviewRequired, diagnostics: .init(
            debug: debug, attempts: log?.attempts ?? [], timings: log?.stageTimings ?? [:], images: images), backSample: backSample))
    }
    func settings(_ input: ToolInput) throws -> String {
        typealias Options = ScannerPerfOptions
        func values() -> [String: Bool] {
            [
                Options.ocrEnabledDefaultsKey: Options.isOCREnabled,
                Options.vectorizedANNDefaultsKey: Options.isVectorizedANNEnabled,
                Options.allowedIndexCacheDefaultsKey: Options.isAllowedIndexCacheEnabled,
                Options.stagedHypothesesDefaultsKey: Options.isStagedHypothesesEnabled,
                Options.batchedOrientationDefaultsKey: Options.isBatchedOrientationEnabled,
                Options.concurrentOrientationsDefaultsKey: Options.isConcurrentOrientationsEnabled,
                Options.warmStartDefaultsKey: Options.isWarmStartEnabled,
                Options.fastCaptureDefaultsKey: Options.isFastCaptureEnabled,
                Options.fastFooterOCRDefaultsKey: Options.isFastFooterOCREnabled,
                Options.leanOCRStripsDefaultsKey: Options.isLeanOCRStripsEnabled,
                Options.footerFirstOCRDefaultsKey: Options.isFooterFirstOCREnabled
            ]
        }
        if let key = input.key, let value = input.value {
            guard values()[key] != nil else { throw LibraryIssue.invalid }
            UserDefaults.standard.set(value, forKey: key)
        }
        return try encodeTool(values())
    }
    func gamePackages(_ name: String, _ input: ToolInput) async throws -> String {
        let store = GamePackageStore.shared
        if input.refresh == true { await store.checkForUpdates() }
        if name == "install" {
            guard let url = input.url else { throw LibraryIssue.invalid }
            await store.install(from: url)
        } else if name != "packages" {
            guard let package = store.installed.first(where: { $0.id == input.id }) else { throw LibraryIssue.invalid }
            if name == "offlineSearch" {
                return try encodeTool(store.search(packageId: package.id, query: input.query ?? "", limit: 250))
            }
            if name == "update" {
                guard store.availableUpdates[package.id] != nil else { throw LibraryIssue.unavailable }
                await store.update(package)
            } else if let kind = input.kind, ["scanner", "pricing", "packs"].contains(kind) {
                try await store.enableCapability(kind, for: package)
            } else { throw LibraryIssue.invalid }
        }
        if (name == "update" || name == "install"), let error = store.errorMessage {
            throw APIService.APIError.serverError(status: 400, message: error)
        }
        struct Download: Encodable {
            let id, name, version: String
            let update: String?
            let capabilities: [String]
            let error: String?
        }
        return try encodeTool(store.installed.map { package in
            let manifest = package.manifest
            var kinds: [String] = []
            if manifest.scanner?.ios != nil { kinds.append("scanner") }
            if manifest.pricing != nil { kinds.append("pricing") }
            if manifest.offlinePacks != nil { kinds.append("packs") }
            return Download(id: package.id, name: manifest.game.name, version: manifest.packageVersion,
                update: store.availableUpdates[package.id]?.packageVersion, capabilities: kinds,
                error: store.updateCheckErrors[package.id])
        })
    }
    nonisolated static func verifyScannerIndex(_ runtime: ScannerRuntimeAssets) throws -> [String: String] {
        let url = runtime.metadataURL.deletingLastPathComponent().appendingPathComponent("manifest.json")
        let manifest = try JSONDecoder().decode(ScannerAssetManifest.self, from: Data(contentsOf: url))
        guard manifest.game == runtime.game, manifest.version == runtime.version else { throw LibraryIssue.invalid }
        var status = ["encoder": manifest.encoder, "version": String(manifest.version),
                      "references": String(manifest.displayedCardCount)]
        for (label, location, reference) in [("vectors", runtime.vectorsURL, manifest.vectors),
                                             ("metadata", runtime.metadataURL, manifest.metadata)] {
            let content = try Data(contentsOf: location, options: .mappedIfSafe)
            let hash = SHA256.hash(data: content).map { String(format: "%02x", $0) }.joined()
            status[label] = content.count == reference.bytes && hash == reference.sha256.lowercased()
                ? "Verified " + hash : "Checksum mismatch. Reinstall this runtime."
        }
        return status
    }
    func performTool(_ name: String, data: Data) async throws -> String {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let input = try decoder.decode(ToolInput.self, from: data)
        switch name {
        case "packages", "install", "update", "capability", "offlineSearch":
            return try await gamePackages(name, input)
        case "scanFooter":
            guard let image = try capture(input).cgImage else { throw LibraryIssue.invalid }
            let text = try await Task.detached(priority: .userInitiated) {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = false
                request.regionOfInterest = CGRect(x: 0, y: 0, width: 1, height: 0.15)
                try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
                return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
            }.value
            try check()
            return try encodeTool(text)
        case "crop": return try rectify(input)
        case "recognize": return try await recognize(input)
        case "scannerSettings": return try settings(input)
        case "diagnostics":
            let assets = ScannerAssetStore.shared
            if input.refresh == true {
                guard let game = input.game, ScannerAssetStore.downloadableGames.contains(where: { $0.rawValue == game })
                    else { throw LibraryIssue.invalid }
                try await assets.install(game)
            }
            var result: [String: [String: String]] = [:]
            for game in ScannerAssetStore.downloadableGames {
                let runtime = assets.runtime(for: game)
                let policy = ScannerGameAcceptancePolicy.resolve(game: game, declared: runtime?.acceptancePolicy)
                var info = ["state": runtime == nil ? "Download required" : "Installed",
                    "normalization": policy.queryNormalization.rawValue,
                    "acceptance": String(describing: policy.strongAcceptanceScore),
                    "margin": String(describing: policy.ambiguityMargin),
                    "evidenceFloor": String(describing: policy.evidenceFloor)]
                if let manifest = assets.manifestsByID[game.rawValue] {
                    info["encoder"] = manifest.encoder
                    info["references"] = String(manifest.displayedCardCount)
                    info["version"] = String(manifest.version)
                }
                if input.kind == "verify", let runtime {
                    let checks = try await Task.detached(priority: .utility) {
                        try LibraryOwner.verifyScannerIndex(runtime)
                    }.value
                    info.merge(checks) { _, checked in checked }
                }
                result[game.rawValue] = info
            }
            return try encodeTool(result)
        default: break
        }
        guard identity.configuration.isOnDevice else { throw LibraryIssue.unavailable }
        switch name {
        case "market":
            struct Search: Decodable { let items: [APIService.TrackedPriceItem] }
            let items = try decoder.decode(Search.self, from: data).items
            let result = try await service.getTrackedPrices(config: .onDevice,
                token: identity.token ?? "", items: items)
            return try encodeTool(result.prices)
        case "saveSimulation":
            try PackSimulationStore.shared.save(decoder.decode(PackOpeningPullSession.self, from: data))
            return "true"
        case "favorite":
            try PackSimulationStore.shared.favorite(decoder.decode(Card.self, from: data))
            return "true"
        case "sale":
            let receipt = try local.recordInventorySale(decoder.decode(InventorySaleRequest.self, from: data))
            widgets(local.getCollections(), local.getWishlists())
            return try encodeTool(receipt)
        case "intake":
            let draft = try decoder.decode(Review.self, from: data)
            let rows = draft.rows.map { row in
                InventoryIntakeRow(rowId: row.rowId, card: row.card, details: BinderCardAddDetails(
                    quantity: row.quantity, language: row.language ?? row.card.language,
                    gradingCompany: row.certNumber == nil ? nil : "PSA", gradingScore: row.grade, certNumber: row.certNumber))
            }
            let receipt = try local.commitInventoryIntake(InventoryIntakeDraft(operationId: draft.operationId,
                collectionId: draft.collectionId, source: draft.source, rows: rows))
            widgets(local.getCollections(), local.getWishlists())
            return try encodeTool(receipt)
        case "pages":
            guard let id = input.id else { throw LibraryIssue.invalid }
            return try encodeTool(local.getBinderPages(binderId: id))
        case "savePage":
            guard let id = input.id, let number = input.pageNumber, let placements = input.placements,
                  let revision = input.expectedRevision,
                  let jpeg = try capture(input).jpegData(compressionQuality: 0.94) else { throw LibraryIssue.invalid }
            let page = try local.upsertBinderPageIfCurrent(binderId: id, pageNumber: number, capturedAt: Date(),
                placements: placements, expectedRevision: revision)
            return try encodeTool(local.replaceBinderPageImage(binderId: id, pageNumber: number,
                imageData: jpeg, expectedRevision: page.revision))
        default: throw LibraryIssue.invalid
        }
    }
}
