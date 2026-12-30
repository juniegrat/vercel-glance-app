import AppIntents
import Foundation

/// "Hey Siri, is anything broken?" — answered from the App Group snapshot the
/// widget already maintains, with no network call and no app launch.
///
/// Reading the cache rather than the API is the point: Siri answers in the time
/// it takes to speak, works with no signal, and cannot hang on a slow request.
/// The trade is staleness, which the answer states outright rather than hiding.
@available(iOS 16.0, *)
struct VercelStatusIntent: AppIntent {
    static var title: LocalizedStringResource = "Check Vercel status"
    static var description = IntentDescription("Says whether anything is failing or still building.")
    /// Answers in place; opening the app would defeat the purpose.
    static var openAppWhenRun: Bool = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let snapshots = SnapshotBridge.load()
        guard !snapshots.isEmpty else {
            return .result(dialog: "No Vercel data yet. Open Vercel Glance once to sync.")
        }

        let failing = snapshots.filter { $0.state == "ERROR" }
        let building = snapshots.filter { $0.state == "BUILDING" || $0.state == "QUEUED" }
        let age = SnapshotBridge.ageDescription(snapshots)

        if let first = failing.first {
            let others = failing.count > 1 ? " and \(failing.count - 1) more" : ""
            return .result(dialog: "\(first.projectName) is failing\(others). \(age)")
        }
        if let first = building.first {
            let others = building.count > 1 ? " and \(building.count - 1) more" : ""
            return .result(dialog: "\(first.projectName) is still building\(others). \(age)")
        }
        return .result(dialog: "All clear — nothing failing, nothing building. \(age)")
    }
}

/// Puts the intent in the Shortcuts app and Spotlight without the user having
/// to build a shortcut first.
@available(iOS 16.0, *)
struct VercelShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: VercelStatusIntent(),
            phrases: [
                "Check \(.applicationName)",
                "Is anything broken in \(.applicationName)",
                "\(.applicationName) status"
            ],
            shortTitle: "Vercel status",
            systemImageName: "triangle.fill"
        )
    }
}

/// Minimal reader for the App Group blob the widget extension writes.
///
/// Deliberately its own tiny decode rather than sharing the extension's
/// `SnapshotStore`: that type lives in the widget target, and duplicating a
/// four-field struct is cheaper than wiring cross-target file membership for a
/// read this small. The field names must match the JS writer.
enum SnapshotBridge {
    struct Snapshot: Decodable {
        let projectName: String
        let state: String
        let fetchedAt: TimeInterval
    }

    static func load() -> [Snapshot] {
        guard let defaults = UserDefaults(suiteName: "group.com.example.vercelglance"),
              let data = defaults.data(forKey: "latest_deployments"),
              let decoded = try? JSONDecoder().decode([Snapshot].self, from: data)
        else { return [] }
        return decoded
    }

    /// Staleness is stated, never implied: a confident "all clear" from a
    /// three-hour-old cache is the one answer this intent must not give.
    static func ageDescription(_ snapshots: [Snapshot]) -> String {
        guard let newest = snapshots.map(\.fetchedAt).max() else { return "" }
        let seconds = Date().timeIntervalSince1970 - newest / 1000
        if seconds < 120 { return "As of just now." }
        if seconds < 3600 { return "As of \(Int(seconds / 60)) minutes ago." }
        return "As of \(Int(seconds / 3600)) hours ago."
    }
}
