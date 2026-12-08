import Foundation
import XCTest

/// Small shared repository fixtures travel with the XCTest bundle. The build
/// machine's checkout path is not available on Xcode Cloud's test worker (or
/// on a physical device). The generated archive preserves canonical bytes so
/// package size and SHA-256 assertions exercise the same cross-platform data.
nonisolated enum RepositoryTestFixtures {
    private struct Archive: Decodable {
        let schemaVersion: Int
        let files: [String: String]
    }

    private final class BundleMarker: NSObject {}

    static func data(_ repositoryPath: String, file: StaticString = #filePath, line: UInt = #line) throws -> Data {
        let url = try XCTUnwrap(
            Bundle(for: BundleMarker.self).url(forResource: "RepositoryFixtures.generated", withExtension: "json"),
            "Missing bundled repository fixtures. Regenerate RepositoryFixtures.generated.json before building TCGerTests.",
            file: file, line: line
        )
        let archive = try JSONDecoder().decode(Archive.self, from: Data(contentsOf: url))
        let supported = try XCTUnwrap(archive.schemaVersion == 1 ? archive : nil,
            "Unsupported repository fixture schema: \(archive.schemaVersion)", file: file, line: line)
        let encoded = try XCTUnwrap(supported.files[repositoryPath],
            "Missing canonical fixture in test bundle: \(repositoryPath)", file: file, line: line)
        return try XCTUnwrap(Data(base64Encoded: encoded),
            "Invalid fixture encoding: \(repositoryPath)", file: file, line: line)
    }
}
