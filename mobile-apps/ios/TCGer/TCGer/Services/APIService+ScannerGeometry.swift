import Foundation

extension APIService {
    func scannerGeometryAvailability(config: ServerConfiguration, token: String) async throws -> ScannerServerGeometryAvailability {
        guard !config.isOnDevice, !token.isEmpty,
              let url = config.endpoint(path: "cards/scan/geometry") else { throw APIError.invalidURL }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 45
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await execute(request)
        guard response.statusCode == 200 else {
            if response.statusCode == 401 { throw APIError.unauthorized }
            throw APIError.serverError(status: response.statusCode, message: parseServerMessage(from: data))
        }
        let availability = try JSONDecoder().decode(ScannerServerGeometryAvailability.self, from: data)
        try availability.validate()
        return availability
    }

    /// Uses the injected URLSession, just like the other authenticated scan
    /// transports. The caller renders upright JPEG and binds the response to
    /// these exact dimensions before accepting any crop.
    func scannerGeometry(config: ServerConfiguration, token: String, jpeg: Data,
                         width: Int, height: Int, contentType: String = "image/jpeg",
                         timeout: TimeInterval = 45) async throws -> ScannerServerGeometry {
        guard !config.isOnDevice, !token.isEmpty, !jpeg.isEmpty, jpeg.count <= 10 * 1024 * 1024,
              width > 0, height > 0, width <= 24_000, height <= 24_000,
              Int64(width) * Int64(height) <= 24_000_000,
              ["image/jpeg", "image/png"].contains(contentType), timeout > 0, timeout.isFinite else { throw APIError.invalidURL }
        guard let url = config.endpoint(path: "cards/scan/geometry") else { throw APIError.invalidURL }
        let boundary = "TCGerGeometry-\(UUID().uuidString)"
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = min(timeout, 45)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"image\"; filename=\"capture.jpg\"\r\nContent-Type: \(contentType)\r\n\r\n".utf8)
        body.append(jpeg)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        request.httpBody = body
        let (data, response) = try await execute(request)
        try Task.checkCancellation()
        guard response.statusCode == 200 else {
            if response.statusCode == 401 { throw APIError.unauthorized }
            throw APIError.serverError(status: response.statusCode, message: parseServerMessage(from: data))
        }
        guard data.count <= 256 * 1024 else { throw APIError.decodingError }
        let geometry = try JSONDecoder().decode(ScannerServerGeometry.self, from: data)
        try geometry.validate(width: width, height: height)
        return geometry
    }
}
