import AuthenticationServices
import CryptoKit
import Foundation
import Security

struct StudioConfiguration {
    private func value(_ name: String) -> String? {
        Bundle.main.object(forInfoDictionaryKey: name) as? String
    }
    var allowsManualEndpoint: Bool { (value("WatadAPIBaseURL") ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    var endpoint: StudioEndpoint? {
        if allowsManualEndpoint {
            return StudioEndpoint(configuration: UserDefaults.standard.string(forKey: "Watad.manualOrigin"))
        }
        #if DEBUG
        return StudioEndpoint(configuration: value("WatadAPIBaseURL"), allowLocalHTTP: true)
        #else
        return StudioEndpoint(configuration: value("WatadAPIBaseURL"))
        #endif
    }
    var usesAppleAccount: Bool { value("WatadAppleAuthentication") == "YES" && endpoint != nil }
    var privacyURL: URL? { secureLink("WatadPrivacyURL") }
    var termsURL: URL? { secureLink("WatadTermsURL") }
    var purchasesEnabled: Bool {
        value("WatadSubscriptionsEnabled") == "YES" && privacyURL != nil && termsURL != nil
    }
    private func secureLink(_ name: String) -> URL? {
        guard let string = value(name), let url = URL(string: string),
              url.scheme == "https", url.host != nil, url.user == nil, url.password == nil else { return nil }
        return url
    }
    var productIDs: Set<String> {
        Set(["WatadMonthlyProductID", "WatadYearlyProductID"].compactMap(value).filter { !$0.isEmpty })
    }
    var sessionKey: String { endpoint?.baseURL.absoluteString ?? "unconfigured" }
}

struct AppleChallenge {
    let nonce: String
    let digest: String
    init() throws {
        var bytes = [UInt8](repeating: 0, count: 32)
        let status = bytes.withUnsafeMutableBytes { raw -> OSStatus in
            guard let base = raw.baseAddress else { return errSecParam }
            return SecRandomCopyBytes(kSecRandomDefault, raw.count, base)
        }
        guard status == errSecSuccess else { throw StudioFailure.appleCredential }
        nonce = bytes.map { String(format: "%02x", $0) }.joined()
        digest = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    func exchange(_ authorization: ASAuthorization) throws -> AppleExchange {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let identity = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }),
              let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }),
              !identity.isEmpty, !code.isEmpty
        else { throw StudioFailure.appleCredential }
        return AppleExchange(identityToken: identity, authorizationCode: code, nonce: nonce)
    }
}

enum StudioKeychain {
    private static func key(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "WatadStudio.ServerSession",
            kSecAttrAccount as String: account
        ]
    }
    static func retrieve(_ account: String) -> StudioSession? {
        var query = key(account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let bytes = result as? Data else { return nil }
        return try? JSONDecoder().decode(StudioSession.self, from: bytes)
    }
    static func save(_ session: StudioSession, for account: String) throws {
        let query = key(account)
        let data = try JSONEncoder().encode(session)
        let attrs: [String: Any] = [kSecValueData as String: data]
        let updated = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
        if updated == errSecSuccess { return }
        guard updated == errSecItemNotFound else { throw StudioFailure.sessionStorage }
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(add as CFDictionary, nil) == errSecSuccess else { throw StudioFailure.sessionStorage }
    }
    static func remove(_ account: String) {
        SecItemDelete(key(account) as CFDictionary)
    }
}
