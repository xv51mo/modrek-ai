import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

private final class NoRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct StudioAPI {
    let endpoint: StudioEndpoint
    var accessToken: String?

    private static let network: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 35
        config.timeoutIntervalForResource = 600
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    func serviceSession() async throws -> ServiceSession {
        try await decode(request(endpoint.path("api", "session")))
    }
    func start(_ idea: SubmitIdea) async throws -> StudioJob {
        try await decode(request(endpoint.path("api", "jobs"), method: "POST", body: JSONEncoder().encode(idea)))
    }
    func status(id: String) async throws -> StudioJob {
        try await decode(request(endpoint.path("api", "jobs", id)))
    }
    func operatorLogin(code: String) async throws -> StudioSession {
        let body = try JSONEncoder().encode(["code":code])
        return try await decode(request(endpoint.path("api", "session", "native"), method: "POST", body: body))
    }
    func exchange(with credential: AppleExchange) async throws -> StudioSession {
        try await decode(request(endpoint.path("api", "auth", "apple"), method: "POST", body: JSONEncoder().encode(credential)))
    }
    func confirmEntitlement(signedTransaction: String) async throws -> EntitlementResponse {
        guard let accessToken, !accessToken.isEmpty else { throw StudioFailure.http(401, nil) }
        let body = try JSONEncoder().encode(EntitlementClaim(signedTransaction: signedTransaction))
        let req = request(endpoint.path("api", "auth", "entitlement"), method: "POST", body: body)
        return try await decode(req)
    }
    func deleteAccount() async throws {
        let (data, response) = try await Self.network.data(for: request(endpoint.path("api", "auth", "account"), method: "DELETE"))
        try Self.validate(response, data: data)
    }
    func download(video raw: String) async throws -> URL {
        let url = try endpoint.asset(raw)
        let (temp, response) = try await Self.network.download(for: request(url, accept: "video/mp4"))
        defer { try? FileManager.default.removeItem(at: temp) }
        try Self.validate(response, data: nil)
        let bytes = (try temp.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0)
        guard response.mimeType?.lowercased() == "video/mp4",
              (1...128 * 1024 * 1024).contains(bytes)
        else { throw StudioFailure.invalidAsset }
        let destination = FileManager.default.temporaryDirectory
            .appendingPathComponent("Watad-\(UUID().uuidString.lowercased()).mp4")
        try FileManager.default.moveItem(at: temp, to: destination)
        #if os(iOS)
        do {
            try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
                                                  ofItemAtPath: destination.path)
        } catch {
            try? FileManager.default.removeItem(at: destination)
            throw error
        }
        #endif
        return destination
    }
    private func request(_ url: URL, method: String = "GET", body: Data? = nil, accept: String = "application/json") -> URLRequest {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.httpMethod = method
        request.setValue(accept, forHTTPHeaderField: "Accept")
        if let accessToken, !accessToken.isEmpty { request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization") }
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return request
    }
    private func decode<T: Decodable>(_ request: URLRequest) async throws -> T {
        let (data, response) = try await Self.network.data(for: request)
        try Self.validate(response, data: data)
        guard let value = try? JSONDecoder().decode(T.self, from: data) else { throw StudioFailure.invalidResponse }
        return value
    }
    private static func validate(_ response: URLResponse, data: Data?) throws {
        guard let http = response as? HTTPURLResponse else { throw StudioFailure.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            let detail = data.flatMap { try? JSONDecoder().decode(ErrorPayload.self, from: $0) }?.error
            throw StudioFailure.http(http.statusCode, detail)
        }
    }
    private struct ErrorPayload: Decodable { let error: String }
}
