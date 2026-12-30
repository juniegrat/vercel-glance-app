import Foundation
import Security

/// Keychain-backed credential store — same threat model as QuotaGlance:
/// token lives only in the login keychain, never in UserDefaults or files.
public struct KeychainCredentialStore: Sendable {
    private let service = "com.example.vercelglance.mac"

    public init() {}

    public func save(token: String, teamId: String?) throws {
        try set(key: "vercel_token", value: token)
        if let teamId {
            try set(key: "vercel_team_id", value: teamId)
        } else {
            delete(key: "vercel_team_id")
        }
    }

    public func loadToken() -> String? { get(key: "vercel_token") }
    public func loadTeamId() -> String? { get(key: "vercel_team_id") }

    public func clear() {
        delete(key: "vercel_token")
        delete(key: "vercel_team_id")
    }

    private func set(key: String, value: String) throws {
        let data = Data(value.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
        ]
        SecItemDelete(query as CFDictionary)
        var attrs = query
        attrs[kSecValueData as String] = data
        let status = SecItemAdd(attrs as CFDictionary, nil)
        guard status == errSecSuccess else { throw VercelAPIError.http(Int(status), "keychain write failed") }
    }

    private func get(key: String) -> String? {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        query.removeAll()
        return String(data: data, encoding: .utf8)
    }

    private func delete(key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
        ]
        SecItemDelete(query as CFDictionary)
    }
}
