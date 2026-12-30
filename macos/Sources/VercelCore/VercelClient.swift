import Foundation

public struct Deployment: Codable, Sendable, Identifiable {
    public let uid: String
    public let name: String
    public let url: String
    public let state: State
    public let target: String?
    public let createdAt: TimeInterval // ms
    public let meta: Meta?

    public var id: String { uid }

    public enum State: String, Codable, Sendable {
        case ready = "READY"
        case error = "ERROR"
        case building = "BUILDING"
        case queued = "QUEUED"
        case initializing = "INITIALIZING"
        case canceled = "CANCELED"
        case blocked = "BLOCKED"
        case uploading = "UPLOADING"
    }

    public struct Meta: Codable, Sendable {
        public let githubCommitMessage: String?
        public let githubCommitRef: String?
    }

    public var isLive: Bool {
        [.building, .queued, .initializing, .uploading].contains(state)
    }
}

struct DeploymentsResponse: Codable {
    let deployments: [Deployment]
}

public enum VercelAPIError: Error, Sendable {
    case http(Int, String)
    case decoding
}

public struct VercelClient: Sendable {
    public let token: String
    public let teamId: String?
    private let base = URL(string: "https://api.vercel.com")!

    public init(token: String, teamId: String?) {
        self.token = token
        self.teamId = teamId
    }

    public func listDeployments(limit: Int = 20) async throws -> [Deployment] {
        var comps = URLComponents(url: base.appending(path: "/v6/deployments"), resolvingAgainstBaseURL: false)!
        var items = [URLQueryItem(name: "limit", value: String(limit))]
        if let teamId { items.append(URLQueryItem(name: "teamId", value: teamId)) }
        comps.queryItems = items

        var req = URLRequest(url: comps.url!)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.timeoutInterval = 15

        let (data, resp) = try await URLSession.shared.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? -1
        guard (200..<300).contains(status) else {
            throw VercelAPIError.http(status, String(data: data, encoding: .utf8)?.prefix(200).description ?? "")
        }
        return try JSONDecoder().decode(DeploymentsResponse.self, from: data).deployments
    }

    /// Validates the token, returns the username.
    public func validateToken() async throws -> String {
        var req = URLRequest(url: base.appending(path: "/v2/user"))
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, resp) = try await URLSession.shared.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? -1
        guard (200..<300).contains(status) else { throw VercelAPIError.http(status, "") }
        struct UserResponse: Codable { struct User: Codable { let username: String }; let user: User }
        return try JSONDecoder().decode(UserResponse.self, from: data).user.username
    }
}
