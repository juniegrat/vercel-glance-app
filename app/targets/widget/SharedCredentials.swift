import Foundation
import Security

struct SharedCredentials {
    let token: String
    let teamId: String?
}

/// Three outcomes, not two.
///
/// `.locked` is a signed-in user whose phone is in a pocket — routine under
/// WHEN_UNLOCKED_THIS_DEVICE_ONLY, and emphatically not a reason to show a
/// sign-in prompt. Collapsing it into `.absent` tells a signed-in user their
/// session is gone every time the widget refreshes on a locked screen.
enum CredentialLoad {
    case ok(SharedCredentials)
    case absent
    case locked
}

enum CredentialStore {
    /// `$(AppIdentifierPrefix)` is expanded into Info.plist at build time, so
    /// this matches the app's group without hardcoding a team ID. See
    /// KeychainGroup in the app target's WidgetSync.swift.
    private static let accessGroup: String? = {
        guard let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
              !prefix.isEmpty
        else { return nil }
        return prefix + "com.example.vercelglance.shared"
    }()

    /// expo-secure-store appends ":no-auth" to the service name whenever
    /// `requireAuthentication` is supplied (SecureStoreModule.swift, `query`).
    /// The app supplies it, so the stored service is "vercelglance:no-auth".
    /// Querying plain "vercelglance" finds nothing and returns errSecItemNotFound,
    /// which reads as a signed-out user rather than as the bug it is.
    private static let service = "vercelglance:no-auth"

    private static let tokenKey = "vercel_token"
    private static let teamKey = "vercel_team_id"

    static func load() -> CredentialLoad {
        switch read(tokenKey) {
        case .success(let token):
            var teamId: String?
            if case .success(let value) = read(teamKey) { teamId = value }
            return .ok(SharedCredentials(token: token, teamId: teamId))
        case .locked:
            return .locked
        case .missing:
            return .absent
        }
    }

    private enum Read {
        case success(String)
        case missing
        case locked
    }

    private static func read(_ key: String) -> Read {
        // SecureStore stores the key as raw UTF-8 bytes in both attributes, not
        // as a string. A String query silently matches nothing.
        let encodedKey = Data(key.utf8)

        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrGeneric as String: encodedKey,
            kSecAttrAccount as String: encodedKey,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        if let accessGroup {
            query[kSecAttrAccessGroup as String] = accessGroup
        }

        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)

        switch status {
        case errSecSuccess:
            guard let data = item as? Data, let value = String(data: data, encoding: .utf8) else {
                return .missing
            }
            return .success(value)
        case errSecInteractionNotAllowed:
            return .locked
        default:
            return .missing
        }
    }
}
