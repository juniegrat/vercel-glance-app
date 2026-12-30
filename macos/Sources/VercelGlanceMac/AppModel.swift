import Foundation
import Observation
import VercelCore

@Observable
@MainActor
final class AppModel {
    private(set) var deployments: [Deployment] = []
    private(set) var lastError: String?
    private(set) var lastFetchedAt: Date?
    private(set) var isRefreshing = false
    /// Cached, not computed from the Keychain on demand. This is read from a view
    /// body: a computed property backed by a synchronous Keychain query would run
    /// one per render pass on the main thread, and — being outside @Observable's
    /// tracking — would leave the menu on the connect screen after a successful
    /// connect until some *other* observed property happened to change.
    private(set) var isConnected: Bool
    var username: String?

    private let store = KeychainCredentialStore()
    private var pollTask: Task<Void, Never>?

    init() {
        isConnected = store.loadToken() != nil
    }

    /// Worst state across latest deployments drives the menu-bar icon.
    ///
    /// `hasData` is the fix for a green all-clear rendered from nothing: the old
    /// default fell through to `checkmark.circle.fill` before the first fetch had
    /// even been attempted, so a monitor whose whole job is "tell me when a
    /// deploy breaks" opened by asserting that nothing was broken.
    var menuBarSymbol: String {
        if !isConnected { return "circle.dashed" }
        if lastError != nil { return "exclamationmark.triangle" }
        guard hasData else { return "circle.dotted" }
        if deployments.contains(where: \.isLive) { return "circle.hexagongrid.fill" }
        if deployments.first?.state == .error { return "xmark.circle.fill" }
        return "checkmark.circle.fill"
    }

    var menuBarTintRed: Bool {
        lastError != nil || deployments.first?.state == .error
    }

    var hasData: Bool { lastFetchedAt != nil }

    /// The menu-bar item is a single glyph, and a glyph has no text. Without this
    /// VoiceOver announces "Vercel Glance" whether everything is green or the
    /// production deploy just failed.
    var menuBarAccessibilityLabel: String {
        guard isConnected else { return "Vercel Glance, not connected" }
        if lastError != nil { return "Vercel Glance, cannot reach Vercel" }
        guard hasData else { return "Vercel Glance, loading" }
        let failing = deployments.filter { $0.state == .error }.count
        let live = deployments.filter(\.isLive).count
        if failing > 0 { return "Vercel Glance, \(failing) failing" }
        if live > 0 { return "Vercel Glance, \(live) in progress" }
        return "Vercel Glance, all deployments ready"
    }

    func boot() {
        guard pollTask == nil else { return }
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    func refresh() async {
        guard let token = store.loadToken() else {
            isConnected = false
            deployments = []
            lastFetchedAt = nil
            lastError = nil
            return
        }
        isConnected = true
        isRefreshing = true
        defer { isRefreshing = false }
        let client = VercelClient(token: token, teamId: store.loadTeamId())
        do {
            deployments = try await client.listDeployments()
            lastError = nil
            lastFetchedAt = Date()
        } catch {
            lastError = Self.message(for: error)
        }
    }

    /// `String(describing:)` put `http(429, "{\"error\":…")` in red inside the
    /// menu. That is a debugger string, not a sentence, and the one it most often
    /// printed — a rejected token — never said the thing the user has to do.
    private static func message(for error: Error) -> String {
        if let api = error as? VercelAPIError {
            switch api {
            case .http(401, _), .http(403, _):
                return "Token rejected — reconnect in Settings."
            case .http(429, _):
                return "Rate limited by Vercel."
            case .http(let status, _):
                return "Vercel returned HTTP \(status)."
            case .decoding:
                return "Unexpected response from Vercel."
            }
        }
        if let urlError = error as? URLError, urlError.code == .notConnectedToInternet {
            return "No network connection."
        }
        return "Could not reach Vercel."
    }

    func connect(token: String, teamId: String?) async throws {
        let client = VercelClient(token: token, teamId: teamId)
        let name = try await client.validateToken()
        try store.save(token: token, teamId: teamId)
        username = name
        isConnected = true
        await refresh()
    }

    func signOut() {
        store.clear()
        deployments = []
        username = nil
        lastError = nil
        lastFetchedAt = nil
        isConnected = false
    }
}
