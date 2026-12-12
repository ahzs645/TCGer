import Foundation

final class APIService {
    enum APIError: Error, LocalizedError {
        case invalidURL
        case unauthorized
        case serverError(status: Int, message: String? = nil)
        case decodingError
        case networkError(Error)

        var errorDescription: String? {
            switch self {
            case .invalidURL:
                return "The server address appears to be invalid."
            case .unauthorized:
                return "The server rejected your credentials."
            case .serverError(let status, let message):
                if let message, !message.isEmpty {
                    return "Server error (\(status)): \(message)"
                }
                return "Server responded with status code \(status)."
            case .decodingError:
                return "Unexpected response from the server."
            case .networkError(let error):
                return "Network error: \(error.localizedDescription)"
            }
        }
    }

    private let session: URLSession
    let tcgcsvPrices: TCGCSVPriceClient
    let collectionCache: CacheManager
    private let injectedLocalStore: LocalStore?
    var localStore: LocalStore { injectedLocalStore ?? .shared }

    init(session: URLSession = .shared, collectionCache: CacheManager = .shared, localStore: LocalStore? = nil, tcgcsvPrices: TCGCSVPriceClient = .shared) {
        self.tcgcsvPrices = tcgcsvPrices
        self.injectedLocalStore = localStore
        self.session = session
        self.collectionCache = collectionCache
    }

    static func pathSegment(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")) ?? value
    }

    func makeRequest(
        config: ServerConfiguration,
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String = "GET",
        token: String? = nil,
        body: Encodable? = nil
    ) async throws -> (Data, HTTPURLResponse) {
        guard let url = config.endpoint(path: path, queryItems: queryItems) else {
            throw APIError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.addValue("application/json", forHTTPHeaderField: "Content-Type")
        let normalizedPath = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let normalizedMethod = method.uppercased()
        let requiresAuthOrigin = (normalizedPath.hasPrefix("auth/") && !["GET", "HEAD", "OPTIONS"].contains(normalizedMethod)) ||
            (normalizedMethod == "POST" && normalizedPath == "users/me/change-password") ||
            (normalizedMethod == "DELETE" && normalizedPath == "users/me")
        if requiresAuthOrigin {
            guard let origin = config.authenticationOrigin else { throw APIError.invalidURL }
            request.setValue(origin, forHTTPHeaderField: "Origin")
        }

        if let token {
            request.addValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        if let body {
            let encoder = JSONEncoder()
            request.httpBody = try encoder.encode(AnyEncodable(erasing: body))
        }

        return try await execute(request)
    }

    func execute(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            #if TCGER_SHARED_PREVIEW
            // React Native owns the bearer session. A cookie from another
            // account on this host must never override that identity.
            var request = request
            request.httpShouldHandleCookies = false
            #endif
            let (data, response) = try await session.data(for: request)
            try Task.checkCancellation()
            guard let httpResponse = response as? HTTPURLResponse else {
                throw APIError.serverError(status: -1, message: nil)
            }
            return (data, httpResponse)
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw APIError.networkError(error)
        }
    }

    func parseServerMessage(from data: Data) -> String? {
        guard !data.isEmpty else { return nil }

        if let json = try? JSONSerialization.jsonObject(with: data, options: []),
           let dict = json as? [String: Any] {
            if let message = dict["message"] as? String, !message.isEmpty {
                return message
            }
            if let error = dict["error"] as? String, !error.isEmpty {
                return error
            }
        }

        let fallback = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return fallback?.isEmpty == false ? fallback : nil
    }
}

private struct AnyEncodable: Encodable {
    private let encodeClosure: (Encoder) throws -> Void

    init(erasing value: Encodable) {
        self.encodeClosure = { encoder in
            try value.encode(to: encoder)
        }
    }

    func encode(to encoder: Encoder) throws {
        try encodeClosure(encoder)
    }
}
