import Foundation

/// The extension's own Vercel client. Deliberately one function: the app's
/// client is TypeScript and cannot be shared, and a second abstraction layer
/// here would be scaffolding for a caller that does not exist.
enum WidgetAPI {
    enum Failure: Error {
        case unauthorized
        case rateLimited(retryAfter: TimeInterval)
        case transport
        case decode
    }

    private struct ListResponse: Decodable {
        let deployments: [Item]

        struct Item: Decodable {
            let uid: String?
            let name: String
            let url: String
            /// v7 list items carry `state`; `readyState` is the v13 detail
            /// spelling. Both are optional so a payload shift degrades to
            /// QUEUED rather than failing the whole decode and blanking the
            /// widget.
            let state: String?
            let readyState: String?
            let target: String?
            let createdAt: TimeInterval
            let meta: Meta?

            struct Meta: Decodable {
                let githubCommitMessage: String?
            }
        }
    }

    static func fetchLatest(token: String, teamId: String?) async throws -> [DeploymentSnapshot] {
        var components = URLComponents(string: "https://api.vercel.com/v7/deployments")!
        var items = [URLQueryItem(name: "limit", value: "3")]
        if let teamId, !teamId.isEmpty {
            items.append(URLQueryItem(name: "teamId", value: teamId))
        }
        components.queryItems = items

        var request = URLRequest(url: components.url!)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 10

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            // Not logged, here or anywhere below. Error descriptions can carry
            // the request, and the request carries a credential.
            throw Failure.transport
        }

        guard let http = response as? HTTPURLResponse else { throw Failure.transport }
        switch http.statusCode {
        case 200..<300:
            break
        case 401, 403:
            throw Failure.unauthorized
        case 429:
            let header = http.value(forHTTPHeaderField: "Retry-After")
            throw Failure.rateLimited(retryAfter: TimeInterval(header ?? "") ?? 300)
        default:
            throw Failure.transport
        }

        guard let decoded = try? JSONDecoder().decode(ListResponse.self, from: data) else {
            throw Failure.decode
        }

        let fetchedAt = Date().timeIntervalSince1970
        return decoded.deployments.map { item in
            DeploymentSnapshot(
                uid: item.uid,
                projectName: item.name,
                state: item.state ?? item.readyState ?? "QUEUED",
                target: item.target,
                url: item.url,
                // First line only, matching widget-sync.ts. A commit body would
                // push the state row out of a small widget.
                commitMessage: item.meta?.githubCommitMessage?
                    .split(separator: "\n", maxSplits: 1).first.map(String.init),
                createdAt: item.createdAt,
                fetchedAt: fetchedAt
            )
        }
    }
}
