import Foundation

/// Shared model in the App Group container, with two writers: the RN app on a
/// foreground fetch (instant while the user is in the app) and the extension on
/// a timeline refresh (freshness while the app is closed). Last write wins;
/// neither needs to know about the other.
///
/// This is a cache, not a credential store. The token never goes in here — an
/// App Group container is a plist, not the Keychain.
struct DeploymentSnapshot: Codable {
    /// Optional on purpose: blobs written before deep links existed have no
    /// `uid`, and a required field would fail the decode of the whole array and
    /// blank the widget until the next successful fetch.
    let uid: String?
    let projectName: String
    let state: String // READY | ERROR | BUILDING | QUEUED | CANCELED | BLOCKED
    let target: String? // "production" | "preview"
    let url: String
    let commitMessage: String?
    let createdAt: TimeInterval // ms since epoch
    let fetchedAt: TimeInterval
}

enum SnapshotStore {
    static let appGroup = "group.com.example.vercelglance"
    static let key = "latest_deployments"

    static func load(maxCount: Int = 3) -> [DeploymentSnapshot] {
        guard let defaults = UserDefaults(suiteName: appGroup),
              let data = defaults.data(forKey: key),
              let snapshots = try? JSONDecoder().decode([DeploymentSnapshot].self, from: data)
        else { return [] }
        return Array(snapshots.prefix(maxCount))
    }

    static func save(_ snapshots: [DeploymentSnapshot]) {
        guard let defaults = UserDefaults(suiteName: appGroup),
              let data = try? JSONEncoder().encode(snapshots)
        else { return }
        defaults.set(data, forKey: key)
    }
}
