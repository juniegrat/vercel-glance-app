import WidgetKit
import SwiftUI

enum SignedOutReason {
    case noToken
    case tokenRejected
}

enum EntryStatus {
    case fresh
    /// `since` is the `fetchedAt` of the cached data being shown, nil when the
    /// cache is empty.
    case stale(since: TimeInterval?)
    case signedOut(SignedOutReason)
}

struct DeploymentEntry: TimelineEntry {
    let date: Date
    let snapshots: [DeploymentSnapshot]
    let status: EntryStatus
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> DeploymentEntry {
        DeploymentEntry(date: Date(), snapshots: Self.sample, status: .fresh)
    }

    func getSnapshot(in context: Context, completion: @escaping (DeploymentEntry) -> Void) {
        completion(DeploymentEntry(date: Date(), snapshots: SnapshotStore.load(), status: .fresh))
    }

    /// The extension fetches for itself. The previous implementation only ever
    /// re-rendered the App Group blob, so `.after(15 min)` produced fresh pixels
    /// over arbitrarily old data whenever the app was closed.
    ///
    /// Requesting 15 minutes still does not produce 15-minute refreshes:
    /// WidgetKit budgets roughly 40-70 per day, so the real cadence lands nearer
    /// 20-30, and refreshes landing while the device is locked cannot read the
    /// token at all (WHEN_UNLOCKED_THIS_DEVICE_ONLY) and fall through to the
    /// cached path. Both are expected behaviour, not bugs to tune away.
    func getTimeline(in context: Context, completion: @escaping (Timeline<DeploymentEntry>) -> Void) {
        Task {
            completion(await buildTimeline())
        }
    }

    /// Never throws. An unhandled error in an extension is a blank widget with
    /// no recourse for the user, so every path ends in an entry.
    private func buildTimeline() async -> Timeline<DeploymentEntry> {
        switch CredentialStore.load() {
        case .absent:
            return Self.timeline(
                DeploymentEntry(date: Date(), snapshots: [], status: .signedOut(.noToken)),
                nextIn: 3600
            )

        case .locked:
            // Signed in, phone in a pocket. Not an error, and emphatically not
            // a sign-in prompt.
            return Self.timeline(Self.cachedEntry(), nextIn: 900)

        case .ok(let credentials):
            do {
                let snapshots = try await WidgetAPI.fetchLatest(
                    token: credentials.token,
                    teamId: credentials.teamId
                )
                SnapshotStore.save(snapshots)
                return Self.timeline(
                    DeploymentEntry(date: Date(), snapshots: snapshots, status: .fresh),
                    nextIn: 900
                )
            } catch WidgetAPI.Failure.unauthorized {
                // Retrying a rejected token only burns refresh budget.
                return Self.timeline(
                    DeploymentEntry(date: Date(), snapshots: [], status: .signedOut(.tokenRejected)),
                    nextIn: 3600
                )
            } catch WidgetAPI.Failure.rateLimited(let retryAfter) {
                return Self.timeline(Self.cachedEntry(), nextIn: retryAfter)
            } catch {
                return Self.timeline(Self.cachedEntry(), nextIn: 900)
            }
        }
    }

    private static func cachedEntry() -> DeploymentEntry {
        let cached = SnapshotStore.load()
        return DeploymentEntry(
            date: Date(),
            snapshots: cached,
            status: .stale(since: cached.first?.fetchedAt)
        )
    }

    /// One entry per timeline is a frozen clock. WidgetKit renders an entry once
    /// and leaves those pixels on screen until the next reload, so "2m" stays
    /// "2m" for the 20-30 minutes a refresh actually takes to come round, and the
    /// staleness footer — which only appears past 30 minutes — can never appear
    /// at all inside a 15-minute request. Re-emitting the same data at a few
    /// checkpoints costs no network and no refresh budget: the views read
    /// `entry.date`, not `Date()`, so each checkpoint prints its own age.
    private static func timeline(
        _ entry: DeploymentEntry,
        nextIn seconds: TimeInterval
    ) -> Timeline<DeploymentEntry> {
        // Nothing on a sign-in or empty screen ages, so it gets one entry.
        guard !entry.snapshots.isEmpty else {
            return Timeline(entries: [entry], policy: .after(entry.date.addingTimeInterval(seconds)))
        }
        let checkpoints: [TimeInterval] = [0, 60, 300, 900, 1800, 2700, 3600]
        let entries = checkpoints
            .filter { $0 == 0 || $0 < seconds }
            .map {
                DeploymentEntry(
                    date: entry.date.addingTimeInterval($0),
                    snapshots: entry.snapshots,
                    status: entry.status
                )
            }
        return Timeline(entries: entries, policy: .after(entry.date.addingTimeInterval(seconds)))
    }

    static let sample = [
        DeploymentSnapshot(
            uid: "dpl_sample", projectName: "storefront", state: "READY", target: "production",
            url: "storefront.example.org", commitMessage: "Merge pull request #42",
            createdAt: Date().timeIntervalSince1970 * 1000, fetchedAt: Date().timeIntervalSince1970
        )
    ]
}

struct VercelGlanceWidget: Widget {
    let kind = "VercelGlanceWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: Provider()) { entry in
            WidgetView(entry: entry)
                .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("Deployments")
        .description("Latest Vercel deployment status at a glance.")
        // Lock Screen accessories included: this app answers one question, and
        // the Lock Screen is where that question gets asked most — before the
        // phone is even unlocked.
        .supportedFamilies([
            .systemSmall, .systemMedium,
            .accessoryCircular, .accessoryRectangular, .accessoryInline,
        ])
    }
}

@main
struct VercelGlanceWidgetBundle: WidgetBundle {
    var body: some Widget {
        VercelGlanceWidget()
        // Live Activities need 16.2; the extension itself targets 17, so this
        // availability check is belt-and-braces rather than load-bearing.
        if #available(iOS 16.2, *) {
            BuildActivityWidget()
        }
        // Control Center / Lock Screen control, iOS 18.
        if #available(iOS 18.0, *) {
            StatusControl()
        }
    }
}
