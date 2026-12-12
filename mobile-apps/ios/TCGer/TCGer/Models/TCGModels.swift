import Foundation

nonisolated enum JSONValue: Codable, Hashable, Sendable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: JSONValue])
    case array([JSONValue])
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let value = try? container.decode(Bool.self) { self = .bool(value) }
        else if let value = try? container.decode(Double.self) { self = .number(value) }
        else if let value = try? container.decode(String.self) { self = .string(value) }
        else if let value = try? container.decode([String: JSONValue].self) { self = .object(value) }
        else { self = .array(try container.decode([JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }
}

// MARK: - Pokemon TCG Enums

/// Pokemon TCG tournament format legality
nonisolated enum PokemonCardFormat: String, Codable, CaseIterable, Sendable {
    case standard = "Standard"
    case expanded = "Expanded"
    case unlimited = "Unlimited"
}

/// Pokemon TCG card supertype
enum PokemonCardSupertype: String, Codable, CaseIterable, Sendable {
    case pokemon = "Pokémon"
    case trainer = "Trainer"
    case energy = "Energy"

    var displayName: String { rawValue }
}

/// Pokemon TCG energy types
enum PokemonEnergyType: String, Codable, CaseIterable, Sendable {
    case grass = "Grass"
    case fire = "Fire"
    case water = "Water"
    case lightning = "Lightning"
    case psychic = "Psychic"
    case fighting = "Fighting"
    case darkness = "Darkness"
    case metal = "Metal"
    case fairy = "Fairy"
    case dragon = "Dragon"
    case colorless = "Colorless"

    /// Single-letter energy symbol code
    var code: Character {
        switch self {
        case .grass: return "G"
        case .fire: return "R"
        case .water: return "W"
        case .lightning: return "L"
        case .psychic: return "P"
        case .fighting: return "F"
        case .darkness: return "D"
        case .metal: return "M"
        case .fairy: return "Y"
        case .dragon: return "N"
        case .colorless: return "C"
        }
    }

    static func fromCode(_ code: Character) -> PokemonEnergyType? {
        allCases.first { $0.code == code }
    }
}

/// Pokemon TCG regulation marks (A–K)
enum PokemonRegulationMark: String, Codable, CaseIterable, Sendable {
    case a = "A", b = "B", c = "C", d = "D", e = "E"
    case f = "F", g = "G", h = "H", i = "I", j = "J", k = "K"
}

/// Pokemon TCG card language
enum PokemonCardLanguage: String, Codable, CaseIterable, Sendable {
    case english = "English"
    case japanese = "Japanese"
    case french = "French"
    case german = "German"
    case italian = "Italian"
    case spanish = "Spanish"
    case portuguese = "Portuguese"
    case korean = "Korean"
    case chineseSimplified = "Chinese (S)"
    case chineseTraditional = "Chinese (T)"
    case dutch = "Dutch"
    case polish = "Polish"
    case russian = "Russian"
    case indonesian = "Indonesian"
    case thai = "Thai"
    case spanishMexican = "Spanish (MX)"

    var code: String {
        switch self {
        case .english: return "EN"
        case .japanese: return "JP"
        case .french: return "FR"
        case .german: return "DE"
        case .italian: return "IT"
        case .spanish: return "ES"
        case .portuguese: return "PT"
        case .korean: return "KO"
        case .chineseSimplified: return "ZH-S"
        case .chineseTraditional: return "ZH-T"
        case .dutch: return "NL"
        case .polish: return "PL"
        case .russian: return "RU"
        case .indonesian: return "ID"
        case .thai: return "TH"
        case .spanishMexican: return "ES-MX"
        }
    }

    static func fromCode(_ code: String) -> PokemonCardLanguage? {
        allCases.first { $0.code.uppercased() == code.uppercased() }
    }
}

/// Pokemon TCG regional market
enum PokemonTcgRegion: String, Codable, CaseIterable, Sendable {
    case international = "International"
    case japan = "Japan"
    case china = "China"
    case taiwanAndHongKong = "Taiwan & Hong Kong"
    case korea = "Korea"
    case thailand = "Thailand"
    case indonesia = "Indonesia"
}

// MARK: - Pokemon Format Legality
nonisolated struct PokemonFormatLegality: Codable, Hashable, Sendable {
    var values: [String: Bool]
    var standard: Bool? { values["standard"] }
    var expanded: Bool? { values["expanded"] }
    subscript(format: String) -> Bool? { values[format] }
    init(standard: Bool? = nil, expanded: Bool? = nil) {
        values = [:]; values["standard"] = standard; values["expanded"] = expanded
    }
    init(values: [String: Bool]) { self.values = values }
    init(from decoder: Decoder) throws { values = try decoder.singleValueContainer().decode([String: Bool].self) }
    func encode(to encoder: Encoder) throws { var container = encoder.singleValueContainer(); try container.encode(values) }

    var legalFormats: [PokemonCardFormat] {
        var formats: [PokemonCardFormat] = []
        if standard == true { formats.append(.standard) }
        if expanded == true { formats.append(.expanded) }
        return formats
    }
}

// MARK: - Pokedex Entry
nonisolated struct PokedexEntry: Codable, Hashable, Sendable, Comparable {
    let number: Int
    let name: String

    static func < (lhs: PokedexEntry, rhs: PokedexEntry) -> Bool {
        lhs.number < rhs.number
    }
}

nonisolated struct PokemonVariantFlags: Codable, Hashable, Sendable {
    let normal: Bool?
    let reverse: Bool?
    let holo: Bool?
    let firstEdition: Bool?
}

/// Distinguishes the physical Pokémon TCG catalog from Pokémon TCG Pocket
/// without introducing a new top-level game identifier that the server would
/// also need to understand.
nonisolated enum PokemonCatalogFormat: String, Codable, Hashable, Sendable {
    case tabletop
    case pocket
}

nonisolated struct PokemonBooster: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let name: String
}

nonisolated struct PokemonAbility: Codable, Hashable, Sendable {
    let type: String?
    let name: String
    let effect: String
}

nonisolated struct PokemonAttack: Codable, Hashable, Sendable {
    let cost: [String]
    let name: String
    let effect: String?
    /// TCGdex represents damage as either a number or decorated text such as
    /// `20+`; storing the normalized display value preserves both forms.
    let damage: String?
}

nonisolated struct PokemonWeakness: Codable, Hashable, Sendable {
    let type: String
    let value: String
}

nonisolated struct PokemonPocketMetadata: Codable, Hashable, Sendable {
    let hp: Int?
    let effect: String?
    let cardDescription: String?
    let abilities: [PokemonAbility]?
    let attacks: [PokemonAttack]?
    let weaknesses: [PokemonWeakness]?
    let retreatCost: Int?
    let boosters: [PokemonBooster]?
}

nonisolated struct PokemonWorldChampionshipPrint: Codable, Hashable, Sendable {
    let year: Int
    let playerName: String
    let deckName: String?
    let originalCollectorNumber: String?
    let printedSignature: Bool?
    let cardBack: String?
    let borderStyle: String?
    let stamp: String?
    let sourceProductId: String?
    let sourceUrl: String?
}

nonisolated struct PokemonPrintMetadata: Codable, Hashable, Sendable {
    let tcgdexId: String?
    let tcgdexImage: String?
    let variants: PokemonVariantFlags?
    let finishes: [String]?
    let category: String?
    let regulationMark: String?
    let language: String?
    let formatLegality: PokemonFormatLegality?
    let dexEntries: [PokedexEntry]?
    let region: String?
    var worldChampionship: PokemonWorldChampionshipPrint? = nil
    var format: PokemonCatalogFormat? = nil
    var pocket: PokemonPocketMetadata? = nil
}

struct PokemonFinishOption: Identifiable, Hashable, Sendable {
    let code: String
    let label: String
    var foil: Bool? = nil
    var id: String { code }

    static let catalog: [PokemonFinishOption] = [
        .init(code: "normal", label: "Non-Holo"),
        .init(code: "holo", label: "Holofoil"),
        .init(code: "reverse", label: "Reverse Holofoil"),
        .init(code: "cosmos", label: "Cosmos Holofoil"),
        .init(code: "crackedIce", label: "Cracked Ice Holofoil"),
        .init(code: "confetti", label: "Confetti Holofoil"),
        .init(code: "crosshatch", label: "Crosshatch Holofoil"),
        .init(code: "mirror", label: "Mirror Holofoil"),
        .init(code: "waterWeb", label: "Water Web Holofoil"),
        .init(code: "galaxy", label: "Galaxy Holofoil"),
        .init(code: "star", label: "Star Holofoil"),
        .init(code: "stardust", label: "Stardust Holofoil"),
        .init(code: "rainbow", label: "Rainbow Holofoil"),
        .init(code: "shattered", label: "Shattered Holofoil"),
        .init(code: "sunPillar", label: "Sun Pillar Holofoil"),
        .init(code: "line", label: "Line Holofoil"),
        .init(code: "vertical", label: "Vertical Holofoil"),
        .init(code: "dot", label: "Dot Holofoil"),
        .init(code: "pixel", label: "Pixel Holofoil"),
        .init(code: "parallel", label: "Parallel Holofoil"),
        .init(code: "pokeball", label: "Poké Ball Holofoil"),
        .init(code: "masterball", label: "Master Ball Holofoil"),
        .init(code: "etched", label: "Etched Foil"),
        .init(code: "textured", label: "Textured Holofoil"),
        .init(code: "glitter", label: "Glitter Holofoil")
    ]

    static func label(for code: String) -> String {
        if let known = catalog.first(where: {
            $0.code.caseInsensitiveCompare(code) == .orderedSame
        }) {
            return known.label
        }
        switch code.lowercased() {
        case "nonholo": return "Non-Holo"
        case "firstedition": return "1st Edition"
        case "foil": return "Foil"
        default:
            return code
                .replacingOccurrences(of: "_", with: " ")
                .replacingOccurrences(of: "-", with: " ")
                .capitalized
        }
    }

    static func options(for card: Card, includeCatalog: Bool = false) -> [PokemonFinishOption] {
        if let printings = card.gamePresentation?.printings { return printings.finishes.map { .init(code: $0.code, label: $0.label, foil: $0.foil) } }
        var options: [PokemonFinishOption] = []
        func append(_ code: String) {
            guard !options.contains(where: { $0.code.caseInsensitiveCompare(code) == .orderedSame }) else { return }
            options.append(.init(code: code, label: label(for: code)))
        }
        card.pokemonPrint?.finishes?.forEach(append)
        if card.pokemonPrint?.variants?.normal == true { append("normal") }
        if card.pokemonPrint?.variants?.reverse == true { append("reverse") }
        if card.pokemonPrint?.variants?.holo == true { append("holo") }
        if includeCatalog && card.tcg == "pokemon" {
            catalog.forEach { append($0.code) }
        }
        return options
    }

    static func isFoil(_ code: String?) -> Bool {
        guard let normalized = code?.lowercased(), !normalized.isEmpty else { return false }
        return !["normal", "nonholo", "nonfoil", "firstedition"].contains(normalized)
    }
}

struct CardCopyVariant: Codable, Hashable, Sendable {
    var finishCode: String?
    var finishLabel: String?
    var edition: String?
    var stamp: String?
    var isSealedPromo: Bool
    var isOversized: Bool
    var isPeelOff: Bool

    nonisolated static let empty = CardCopyVariant(
        finishCode: nil,
        finishLabel: nil,
        edition: nil,
        stamp: nil,
        isSealedPromo: false,
        isOversized: false,
        isPeelOff: false
    )

    var isFoil: Bool { PokemonFinishOption.isFoil(finishCode) }

    var labels: [String] {
        var values: [String] = []
        if let finishCode {
            values.append(finishLabel ?? PokemonFinishOption.label(for: finishCode))
        }
        if let edition, !edition.isEmpty { values.append(edition) }
        if let stamp, !stamp.isEmpty { values.append("\(stamp) stamp") }
        if isSealedPromo { values.append("Sealed promo") }
        if isOversized { values.append("Oversized") }
        if isPeelOff { values.append("Peel-off") }
        return values
    }
}

// MARK: - Card Number Parsing
nonisolated struct CardNumberInfo: Sendable {
    let cardNumber: String
    let prefix: String?
    let number: Int?
    let suffix: String?
    let totalNumber: Int?
    let isSecretRare: Bool

    init(_ cardNumber: String) {
        self.cardNumber = cardNumber.trimmingCharacters(in: .whitespaces)

        let parts = self.cardNumber.split(separator: "/", maxSplits: 1)
        let leftStr = String(parts.first ?? "")

        let pattern = /^([A-Za-z]*)(\d+)([A-Za-z]*)$/
        if let match = leftStr.firstMatch(of: pattern) {
            self.prefix = match.output.1.isEmpty ? nil : String(match.output.1)
            self.number = Int(match.output.2)
            self.suffix = match.output.3.isEmpty ? nil : String(match.output.3)
        } else {
            self.prefix = leftStr
            self.number = nil
            self.suffix = nil
        }

        if parts.count > 1 {
            let rightStr = String(parts[1])
            let rightPattern = /^[A-Za-z]*(\d+)[A-Za-z]*$/
            if let rightMatch = rightStr.firstMatch(of: rightPattern) {
                self.totalNumber = Int(rightMatch.output.1)
            } else {
                self.totalNumber = nil
            }
        } else {
            self.totalNumber = nil
        }

        self.isSecretRare = (self.number ?? 0) > (self.totalNumber ?? Int.max)
    }

    /// Compare two card numbers for proper numeric sorting
    static func compare(_ a: String?, _ b: String?) -> ComparisonResult {
        guard let a = a, let b = b else {
            if a == nil && b == nil { return .orderedSame }
            return a == nil ? .orderedDescending : .orderedAscending
        }

        let infoA = CardNumberInfo(a)
        let infoB = CardNumberInfo(b)

        // Compare prefixes
        let prefA = infoA.prefix ?? ""
        let prefB = infoB.prefix ?? ""
        if prefA != prefB {
            return prefA < prefB ? .orderedAscending : .orderedDescending
        }

        // Compare numbers
        let numA = infoA.number ?? 0
        let numB = infoB.number ?? 0
        if numA != numB {
            return numA < numB ? .orderedAscending : .orderedDescending
        }

        // Compare suffixes
        let sufA = infoA.suffix ?? ""
        let sufB = infoB.suffix ?? ""
        if sufA != sufB {
            return sufA < sufB ? .orderedAscending : .orderedDescending
        }

        return .orderedSame
    }
}

// MARK: - Card Models
nonisolated struct Card: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let name: String
    let tcg: String // "yugioh", "magic", "pokemon"
    let setCode: String?
    let setName: String?
    let rarity: String?
    let artist: String?
    let imageUrl: String?
    let imageUrlSmall: String?
    let price: Double?
    let collectorNumber: String?
    let releasedAt: Date?
    let supertype: String? // "Pokémon", "Trainer", "Energy" (Pokemon TCG)
    let subtypes: [String]? // ["Basic"], ["Supporter"], ["VMAX"], etc. (Pokemon TCG)
    let types: [String]? // ["Lightning"], ["Dragon"], etc. (Pokemon TCG)
    let formatLegality: PokemonFormatLegality?
    let dexEntries: [PokedexEntry]?
    let region: String?
    let setSymbolUrl: String?
    let setLogoUrl: String?
    let regulationMark: String?
    let language: String?
    let pokemonPrint: PokemonPrintMetadata?
    let attributes: [String: JSONValue]?
    let provenance: JSONValue?
    let legalityPeriods: [JSONValue]?
    let evolution: JSONValue?
    let functionalIdentity: JSONValue?
    let baseExternalId: String?
    let printingKey: String?
    let artworkId: String?
    let printingKind: String?
    let sanctionedPlayLegal: Bool?
    let originalPrintingKey: String?

    // Custom initializer with default values for Pokemon-specific fields
    init(
        id: String,
        name: String,
        tcg: String,
        setCode: String?,
        setName: String?,
        rarity: String?,
        artist: String? = nil,
        imageUrl: String?,
        imageUrlSmall: String?,
        price: Double?,
        collectorNumber: String?,
        releasedAt: Date?,
        supertype: String? = nil,
        subtypes: [String]? = nil,
        types: [String]? = nil,
        formatLegality: PokemonFormatLegality? = nil,
        dexEntries: [PokedexEntry]? = nil,
        region: String? = nil,
        setSymbolUrl: String? = nil,
        setLogoUrl: String? = nil,
        regulationMark: String? = nil,
        language: String? = nil,
        pokemonPrint: PokemonPrintMetadata? = nil,
        attributes: [String: JSONValue]? = nil,
        provenance: JSONValue? = nil,
        legalityPeriods: [JSONValue]? = nil,
        evolution: JSONValue? = nil,
        functionalIdentity: JSONValue? = nil,
        baseExternalId: String? = nil,
        printingKey: String? = nil,
        artworkId: String? = nil,
        printingKind: String? = nil,
        sanctionedPlayLegal: Bool? = nil,
        originalPrintingKey: String? = nil
    ) {
        self.id = id
        self.name = name
        self.tcg = tcg
        self.setCode = setCode
        self.setName = setName
        self.rarity = rarity
        self.artist = artist
        self.imageUrl = imageUrl
        self.imageUrlSmall = imageUrlSmall
        self.price = price
        self.collectorNumber = collectorNumber
        self.releasedAt = releasedAt
        self.supertype = supertype
        self.subtypes = subtypes
        self.types = types
        self.formatLegality = formatLegality
        self.dexEntries = dexEntries
        self.region = region
        self.setSymbolUrl = setSymbolUrl
        self.setLogoUrl = setLogoUrl
        self.regulationMark = regulationMark
        self.language = language
        self.pokemonPrint = pokemonPrint
        self.attributes = attributes
        self.provenance = provenance
        self.legalityPeriods = legalityPeriods
        self.evolution = evolution
        self.functionalIdentity = functionalIdentity
        self.baseExternalId = baseExternalId
        self.printingKey = printingKey
        self.artworkId = artworkId
        self.printingKind = printingKind
        self.sanctionedPlayLegal = sanctionedPlayLegal
        self.originalPrintingKey = originalPrintingKey
    }

    var displayName: String {
        if let setCode = setCode {
            return "\(name) (\(setCode))"
        }
        return name
    }

    var tcgDisplayName: String {
        TCGGame(rawValue: tcg)?.displayName ?? tcg.capitalized
    }

    var supportsPrintSelection: Bool {
        if case .object(let metadata)? = attributes?["tcger"], metadata["printings"] != nil { return true }
        switch tcg.lowercased() {
        case "magic", "pokemon": return true
        default: return false
        }
    }

    /// Whether this card is legal in Standard format
    var isStandardLegal: Bool {
        formatLegality?.standard == true
    }

    /// Whether this card is legal in Expanded format
    var isExpandedLegal: Bool {
        formatLegality?.expanded == true
    }

    /// First Pokedex number, if available
    var pokedexNumber: Int? {
        dexEntries?.first?.number
    }

    /// Parsed card number info for numeric sorting
    var cardNumberInfo: CardNumberInfo? {
        guard let collectorNumber else { return nil }
        return CardNumberInfo(collectorNumber)
    }
}

// MARK: - Search Response
struct CardSearchResponse: Codable, Sendable {
    let cards: [Card]
    let total: Int
    var failedProviders: [String]? = nil

    func completeCards() throws -> [Card] {
        if let failedProviders, !failedProviders.isEmpty {
            throw APIService.APIError.serverError(status: 503, message: "Card search is incomplete (\(failedProviders.joined(separator: ", "))). Try again or select a single game.")
        }
        return cards
    }
}

struct CardDiscoveryResponse: Codable, Sendable {
    struct SampledFrom: Codable, Sendable {
        let tcg: String
        let setCode: String
        let setName: String?
    }

    let cards: [Card]
    let total: Int
    let sampledFrom: SampledFrom?
}

// MARK: - Collection Models
struct BinderShareLink: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let label: String
    let token: String
    let expiresAt: String?
    let createdAt: String
    let lastUsedAt: String?
}

struct Collection: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let name: String
    let description: String?
    let cards: [CollectionCard]
    let createdAt: String
    let updatedAt: String
    let colorHex: String?
    // Declared with a default so existing memberwise-init call sites keep
    // compiling; nil means copies added to this binder start "Unspecified".
    var defaultCondition: String? = nil
    var containerType: String? = nil
    var imageUrl: String? = nil
    var associatedTcg: String? = nil
    var associatedSetCode: String? = nil
    var associatedSetName: String? = nil
    var shareToken: String? = nil
    var isPublic: Bool? = nil
    var shareLinks: [BinderShareLink]? = nil

    static let unsortedBinderId = "__library__"

    var isUnsortedBinder: Bool {
        id == Collection.unsortedBinderId
    }

    var uniqueCards: Int {
        cards.count
    }

    var totalCopies: Int {
        cards.reduce(0) { $0 + $1.quantity }
    }

    var totalValue: Double {
        cards.reduce(0) { $0 + ($1.price ?? 0) * Double($1.quantity) }
    }

    var uniqueGames: Set<String> {
        Set(cards.map { $0.tcg })
    }
}

extension Array where Element == Collection {
    /// Canonical binder ordering for every screen that lists binders: the
    /// Unsorted Library first, then binders by most recent update. Pass
    /// `hidingEmptyUnsortedLibrary: true` on screens that only surface the
    /// library once it contains cards.
    func sortedForDisplay(hidingEmptyUnsortedLibrary: Bool = false) -> [Collection] {
        let ordered = sorted { lhs, rhs in
            if lhs.isUnsortedBinder != rhs.isUnsortedBinder {
                return lhs.isUnsortedBinder
            }
            return lhs.updatedAt > rhs.updatedAt
        }
        guard hidingEmptyUnsortedLibrary else { return ordered }
        return ordered.filter { !$0.isUnsortedBinder || !$0.cards.isEmpty }
    }

    /// Re-sorts binders by the given comparator while keeping the Unsorted
    /// Library pinned to the top, matching sortedForDisplay's convention.
    func sortedKeepingUnsortedFirst(by areInIncreasingOrder: (Collection, Collection) -> Bool) -> [Collection] {
        sorted { lhs, rhs in
            if lhs.isUnsortedBinder != rhs.isUnsortedBinder {
                return lhs.isUnsortedBinder
            }
            return areInIncreasingOrder(lhs, rhs)
        }
    }
}

/// Device-local record of when each binder was last opened; the server has no
/// notion of "opened", so this only reflects activity on this device.
enum BinderAccessLog {
    private static let key = "binderLastOpenedDates"

    static func recordOpen(_ collectionId: String) {
        var dates = UserDefaults.standard.dictionary(forKey: key) as? [String: Double] ?? [:]
        dates[collectionId] = Date().timeIntervalSince1970
        UserDefaults.standard.set(dates, forKey: key)
    }

    static func lastOpened(_ collectionId: String) -> Date? {
        let dates = UserDefaults.standard.dictionary(forKey: key) as? [String: Double]
        return (dates?[collectionId]).map { Date(timeIntervalSince1970: $0) }
    }
}

struct CollectionCard: Identifiable, Codable, Hashable, Sendable {
    var id: String
    let cardId: String
    let externalId: String?
    let name: String
    let tcg: String
    let setCode: String?
    let setName: String?
    let rarity: String?
    var artist: String? = nil
    let imageUrl: String?
    let imageUrlSmall: String?
    var quantity: Int
    var price: Double?
    var condition: String?
    var language: String?
    var notes: String?
    let collectorNumber: String?
    var copies: [CollectionCardCopy]
    var releasedAt: String? = nil
    var setSymbolUrl: String? = nil
    var setLogoUrl: String? = nil
    var regulationMark: String? = nil
    var languageCode: String? = nil
    var supertype: String? = nil
    var formatLegality: PokemonFormatLegality? = nil
    var dexEntries: [PokedexEntry]? = nil
    var region: String? = nil
    var pokemonPrint: PokemonPrintMetadata? = nil
    var attributes: [String: JSONValue]? = nil
    var provenance: JSONValue? = nil
    var legalityPeriods: [JSONValue]? = nil
    var evolution: JSONValue? = nil
    var functionalIdentity: JSONValue? = nil
    var baseExternalId: String? = nil
    var printingKey: String? = nil
    var artworkId: String? = nil
    var printingKind: String? = nil
    var sanctionedPlayLegal: Bool? = nil
    var originalPrintingKey: String? = nil

    var supportsPrintSelection: Bool {
        if case .object(let metadata)? = attributes?["tcger"], metadata["printings"] != nil { return true }
        switch tcg.lowercased() {
        case "magic", "pokemon": return true
        default: return false
        }
    }
}

struct CollectionCardCopy: Identifiable, Codable, Hashable, Sendable {
    let id: String
    var condition: String?
    var language: String?
    var notes: String?
    let price: Double?
    var acquisitionPrice: Double?
    var acquisitionCurrency: String? = nil
    let serialNumber: String?
    var acquiredAt: String?
    let isFoil: Bool?
    var finishCode: String? = nil
    var finishLabel: String? = nil
    var edition: String? = nil
    var stamp: String? = nil
    var isSealedPromo: Bool? = nil
    var isOversized: Bool? = nil
    var isPeelOff: Bool? = nil
    let isSigned: Bool?
    let isAltered: Bool?
    let imageUrls: [String]?
    let gradingCompany: String?
    let gradingScore: String?
    let certNumber: String?
    let storageLocation: String?
    let tags: [CollectionCardTag]

    var collectibleVariant: CardCopyVariant {
        CardCopyVariant(
            finishCode: finishCode ?? (isFoil == true ? "foil" : nil),
            finishLabel: finishLabel,
            edition: edition,
            stamp: stamp,
            isSealedPromo: isSealedPromo ?? false,
            isOversized: isOversized ?? false,
            isPeelOff: isPeelOff ?? false
        )
    }
}

extension CollectionCardCopy {
    /// A stable identifier for a copy when the UI needs to distinguish it.
    ///
    /// Serial numbers remain useful even for a single copy. An ordinal is only
    /// useful when there are multiple otherwise indistinguishable copies.
    func displayTitle(index: Int, totalCount: Int) -> String? {
        if let serial = serialNumber?.trimmingCharacters(in: .whitespacesAndNewlines), !serial.isEmpty {
            return serial
        }
        guard totalCount > 1 else { return nil }
        return "Copy #\(index + 1)"
    }

    /// "Condition • Language" summary, nil when neither is set.
    var detailLine: String? {
        let parts = [condition, language].compactMap { value -> String? in
            guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
                return nil
            }
            return trimmed
        }
        return parts.isEmpty ? nil : parts.joined(separator: " • ")
    }

    /// Comma-separated tag labels, nil when there are none.
    var tagsLine: String? {
        let labels = tags.map(\.label).filter { !$0.isEmpty }
        return labels.isEmpty ? nil : labels.joined(separator: ", ")
    }

    /// Trimmed notes, nil when empty.
    var normalizedNotes: String? {
        guard let trimmed = notes?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return trimmed
    }
}

enum CollectionCopyText {
    nonisolated static func count(_ count: Int) -> String {
        "\(count) \(count == 1 ? "copy" : "copies")"
    }

    nonisolated static func total(_ count: Int) -> String {
        "\(count) total \(count == 1 ? "copy" : "copies")"
    }
}

struct CollectionCardTag: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let label: String
    let colorHex: String
}

// MARK: - App Settings
struct AppSettings: Codable, Sendable {
    let id: Int
    let publicDashboard: Bool
    let publicCollections: Bool
    let requireAuth: Bool
    let appName: String
    let updatedAt: String
}

// MARK: - User
struct User: Codable, Sendable {
    let id: String
    let email: String
    let name: String?
    let username: String?
    let isAdmin: Bool
    let showCardNumbers: Bool?
    let showPricing: Bool?
    let enabledYugioh: Bool?
    let enabledMagic: Bool?
    let enabledPokemon: Bool?
    let enabledOnepiece: Bool?
    let enabledLorcana: Bool?
    let enabledDragonball: Bool?
    let defaultGame: String?
}

struct AuthResponse: Codable, Sendable {
    let user: User
    let token: String
}

struct SetupCheckResponse: Codable, Sendable {
    let setupRequired: Bool
}

// MARK: - Dashboard Stats
struct DashboardStats: Codable, Sendable {
    let totalCards: Int
    let totalCollections: Int
    let totalValue: Double
    let recentCards: [Card]
    let topSets: [SetStats]
}

struct SetStats: Codable, Identifiable, Sendable {
    let id = UUID()
    let setName: String
    let cardCount: Int
    let tcg: String

    private enum CodingKeys: String, CodingKey {
        case setName, cardCount, tcg
    }
}

// MARK: - TCG Set
nonisolated struct TcgSet: Identifiable, Codable, Hashable, Sendable {
    let code: String
    let name: String
    let tcg: String
    let releaseDate: String?
    let totalCards: Int?
    /// The numbered checklist total, excluding secret and alternate cards when known.
    let standardCards: Int?
    let iconUrl: String?
    var iconFallbackUrl: String? = nil
    let logoUrl: String?
    var setType: String? = nil
    var releaseYear: Int? = nil
    /// TCGdex series identifier. Pokémon TCG Pocket uses `tcgp`.
    var series: String? = nil
    var boosters: [PokemonBooster]? = nil

    var id: String { "\(tcg)-\(code)" }

    /// A normalized identifier used for device-local set preferences.
    var focusID: String { "\(tcg.lowercased())::\(code.lowercased())" }

    var pokemonFormat: PokemonCatalogFormat? {
        guard tcg == TCGGame.pokemon.rawValue else { return nil }
        return series?.lowercased() == "tcgp" ? .pocket : .tabletop
    }

    var tcgDisplayName: String {
        TCGGame(rawValue: tcg)?.displayName ?? tcg.capitalized
    }

    var formattedReleaseDate: String? {
        guard let releaseDate else {
            return releaseYear.map(String.init)
        }
        let parser = Date.ISO8601FormatStyle(timeZone: .gmt)
            .year()
            .month()
            .day()
            .dateSeparator(.dash)
        guard let date = try? parser.parse(releaseDate) else { return releaseDate }
        return date.formatted(Date.FormatStyle(timeZone: .gmt).month(.abbreviated).year())
    }
}

// MARK: - Game Filter
nonisolated struct TCGGame: RawRepresentable, CaseIterable, Identifiable, Hashable, Sendable {
    let rawValue: String
    init?(rawValue: String) {
        guard rawValue.range(of: "^[a-z0-9][a-z0-9-]{0,63}$", options: .regularExpression) != nil else { return nil }
        self.rawValue = rawValue
    }
    static let all = TCGGame(rawValue: "all")!
    static let yugioh = TCGGame(rawValue: "yugioh")!
    static let magic = TCGGame(rawValue: "magic")!
    static let pokemon = TCGGame(rawValue: "pokemon")!
    static let onepiece = TCGGame(rawValue: "onepiece")!
    static let lorcana = TCGGame(rawValue: "lorcana")!
    static let dragonball = TCGGame(rawValue: "dragonball")!
    static let allCases: [TCGGame] = [.all, .yugioh, .magic, .pokemon, .onepiece, .lorcana, .dragonball]

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .all: return "All Games"
        case .yugioh: return "Yu-Gi-Oh!"
        case .magic: return "Magic: The Gathering"
        case .pokemon: return "Pokémon"
        case .onepiece: return "One Piece"
        case .lorcana: return "Disney Lorcana"
        case .dragonball: return "Dragon Ball Super"
        default: return rawValue.replacingOccurrences(of: "-", with: " ").capitalized
        }
    }

    var shortName: String {
        switch self {
        case .all: return "All"
        case .yugioh: return "Yu-Gi-Oh!"
        case .magic: return "Magic"
        case .pokemon: return "Pokémon"
        case .onepiece: return "One Piece"
        case .lorcana: return "Lorcana"
        case .dragonball: return "Dragon Ball"
        default: return displayName
        }
    }

    var iconName: String? {
        switch self {
        case .all: return nil
        case .yugioh: return "YugiohIcon"
        case .magic: return "MTGIcon"
        case .pokemon: return "PokemonIcon"
        case .onepiece: return "OnePieceIcon"
        case .lorcana, .dragonball: return nil
        default: return nil
        }
    }

    var systemIconName: String {
        switch self {
        case .all: return "square.grid.2x2"
        case .yugioh: return "suit.club.fill"
        case .magic: return "sparkles"
        case .pokemon: return "bolt.fill"
        case .onepiece: return "sailboat.fill"
        case .lorcana: return "wand.and.stars"
        case .dragonball: return "flame.fill"
        default: return "rectangle.portrait"
        }
    }
}

// MARK: - Wishlist Models

struct Wishlist: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let name: String
    let description: String?
    let colorHex: String?
    let cards: [WishlistCard]
    let totalCards: Int
    let ownedCards: Int
    let completionPercent: Int
    let createdAt: String
    let updatedAt: String
    /// Optional so wishlists saved by older builds (and servers that predate
    /// smart wishlists) still decode.
    var rules: [WishlistRule]? = nil
    /// When true, owning any printing of a card counts it as owned; the
    /// default (nil/false) requires the exact printing. Optional so older
    /// stores and servers still decode.
    var matchAnyPrinting: Bool? = nil

    var excludedCardKeys: [String]? = nil

    var expansionRules: [WishlistRule] { rules ?? [] }
    var matchesAnyPrinting: Bool { matchAnyPrinting ?? false }
}

/// A saved expansion rule: "every Darkrai", "everything in Prismatic
/// Evolutions". Re-running a rule pulls in printings that did not exist when
/// the wishlist was created.
struct WishlistRule: Identifiable, Codable, Hashable, Sendable {
    enum RuleType: String, Codable, Sendable {
        case name
        case set
        case artist
        case tag
    }

    let id: String
    let type: RuleType
    let tcg: String?
    let query: String?
    let setCode: String?
    let setName: String?
    let includeAllPrintings: Bool
    let autoSync: Bool
    let lastSyncedAt: String?
    let lastMatchCount: Int?
    let createdAt: String
    let updatedAt: String

    /// Human-readable summary, mirroring `describeWishlistRule` on the web.
    var summary: String {
        switch type {
        case .set:
            return "Every card in \(setName ?? setCode ?? "set")"
        case .name:
            let scope = includeAllPrintings ? "printing" : "card"
            return "Every \(scope) named \"\(query ?? "")\""
        case .artist:
            return "Every card illustrated by \(query ?? "this artist")"
        case .tag:
            return "Every card in \(query ?? "this collection")"
        }
    }
}

struct WishlistCard: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let externalId: String
    let tcg: String
    let name: String
    let setCode: String?
    let setName: String?
    let rarity: String?
    var artist: String? = nil
    let imageUrl: String?
    let imageUrlSmall: String?
    let setSymbolUrl: String?
    let setLogoUrl: String?
    let collectorNumber: String?
    var notes: String?
    var desiredQuantity: Int? = nil
    // Mutable because ownership is derived from the collections at read time,
    // not a stored fact about the wishlist entry.
    var owned: Bool
    var ownedQuantity: Int
    let createdAt: String
    var releasedAt: String? = nil
    var regulationMark: String? = nil
    var language: String? = nil
    var supertype: String? = nil
    var formatLegality: PokemonFormatLegality? = nil
    var dexEntries: [PokedexEntry]? = nil
    var region: String? = nil
    var pokemonPrint: PokemonPrintMetadata? = nil
    var attributes: [String: JSONValue]? = nil
    var provenance: JSONValue? = nil
    var legalityPeriods: [JSONValue]? = nil
    var evolution: JSONValue? = nil
    var functionalIdentity: JSONValue? = nil
    var baseExternalId: String? = nil
    var printingKey: String? = nil
    var artworkId: String? = nil
    var printingKind: String? = nil
    var sanctionedPlayLegal: Bool? = nil
    var originalPrintingKey: String? = nil
}

// MARK: - Sealed Products

struct SealedProductContent: Codable, Hashable, Sendable {
    let externalId: String?
    let name: String
    let quantity: Int?
    let setCode: String?
    let rarity: String?
    let imageUrl: String?
}

struct SealedProduct: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let tcg: String
    let name: String
    let productType: String
    let setCode: String?
    let cardsPerPack: Int?
    let packsPerBox: Int?
    let releaseDate: String?
    let imageUrl: String?
    let msrp: Double?
    let upc: String?
    var marketPrice: Double? = nil
    var contentMode: String? = nil
    var contentCount: Int? = nil
    var contents: [SealedProductContent]? = nil
    var contentSource: String? = nil
    var contentUpdatedAt: String? = nil
}

struct SealedInventoryItem: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let product: SealedProduct
    let quantity: Int
    let purchasePrice: Double?
    let purchaseDate: String?
    let notes: String?
    let createdAt: String
}

struct SealedLedgerCard: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let collectionId: String?
    let externalId: String
    let tcg: String
    let cardName: String
    let quantity: Int
    let status: String
    let liveValue: Double
    let realizedProceeds: Double
    let soldAt: String?
}

struct SealedOpeningLedger: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let inventoryId: String
    let productName: String
    let openedQuantity: Int
    let openedAt: String
    let invested: Double
    let liveValue: Double
    let realizedProceeds: Double
    let profitLoss: Double
    let activeCopies: Int
    let soldCopies: Int
    let cards: [SealedLedgerCard]
}

// MARK: - Finance / Transactions

struct Transaction: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let type: String
    var collectionEntryId: String? = nil
    var cardId: String? = nil
    var externalId: String? = nil
    let cardName: String?
    let tcg: String?
    let quantity: Int
    let amount: Double
    let currency: String
    let platform: String?
    var sourceUrl: String? = nil
    var costBasis: Double? = nil
    var fees: Double? = nil
    var shippingCost: Double? = nil
    var acquiredAt: String? = nil
    var netProceeds: Double? = nil
    var realizedProfit: Double? = nil
    var holdingDays: Int? = nil
    let notes: String?
    let date: String
}

struct RealizedPerformanceCurrency: Codable, Sendable {
    let currency: String
    let revenue: Double
    let costBasis: Double
    let fees: Double
    let shippingCost: Double
    let netProceeds: Double
    let realizedProfit: Double
    let saleCount: Int
    let costedSaleCount: Int
    let averageHoldingDays: Int?
}

struct InventoryCostCurrency: Codable, Sendable {
    let currency: String
    let cost: Double
}

struct RealizedPerformance: Codable, Sendable {
    let byCurrency: [RealizedPerformanceCurrency]
    let inventoryCost: Double
    let inventoryMarketValue: Double
    let inventoryCurrency: String
    let truncated: Bool
    var inventoryCostsByCurrency: [InventoryCostCurrency]? = nil
}

struct FinanceSummary: Codable, Sendable {
    let totalSpent: Double
    let totalEarned: Double
    let profitLoss: Double
    let transactionCount: Int
}

struct FinanceCurrencySummary: Codable, Sendable {
    let currency: String
    let totalSpent: Double
    let totalEarned: Double
    let profitLoss: Double
}

struct FinanceSummaryByCurrency: Codable, Sendable {
    let byCurrency: [FinanceCurrencySummary]
    let transactionCount: Int
}
