import SwiftUI
import WidgetKit

struct WidgetView: View {
    let entry: DeploymentEntry
    @Environment(\.widgetFamily) var family

    var body: some View {
        if case .signedOut(let reason) = entry.status {
            SignedOutView(reason: reason)
        } else {
            switch family {
            case .systemSmall:
                SmallWidgetView(entry: entry)
            case .accessoryCircular:
                AccessoryCircularView(entry: entry)
            case .accessoryRectangular:
                AccessoryRectangularView(entry: entry)
            case .accessoryInline:
                AccessoryInlineView(entry: entry)
            default:
                MediumWidgetView(entry: entry)
            }
        }
    }
}

/// Derived from the two ramps in `src/lib/tokens.ts`, then re-measured for the
/// widget. The widget's resolved container (~#EFEFF0) is darker than the app's
/// `surface` (#FFFFFF), so two light values needed a further step down to clear
/// 4.5:1 here: READY 0D7F3F -> 0C7739 and CANCELED 737373 -> 6B6B6B. App tokens
/// passing does not imply widget tokens pass.
/// The previous literals were a
/// single dark-mode ramp used in both appearances, scoring 1.99:1 (READY) and
/// 1.87:1 (BUILDING) against the widget's resolved light container - well under
/// the 4.5:1 that 10-11pt bold text requires. Every value below is the measured
/// light or dark token; do not "brighten" one without re-measuring both.
private func adaptive(light: UInt32, dark: UInt32) -> Color {
    Color(uiColor: UIColor { trait in
        UIColor(rgb: trait.userInterfaceStyle == .dark ? dark : light)
    })
}

private extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(
            red: CGFloat((rgb >> 16) & 0xFF) / 255,
            green: CGFloat((rgb >> 8) & 0xFF) / 255,
            blue: CGFloat(rgb & 0xFF) / 255,
            alpha: 1
        )
    }
}

private func stateColor(_ state: String) -> Color {
    switch state {
    case "READY":
        return adaptive(light: 0x0C7739, dark: 0x45D483)
    case "ERROR":
        return adaptive(light: 0xC9252D, dark: 0xFF6166)
    case "BUILDING":
        return adaptive(light: 0xA35200, dark: 0xF1A10A)
    // Queued-family states, matching status-dot.tsx - these are waiting, not
    // building, and the app renders them neutral rather than amber.
    case "QUEUED", "INITIALIZING", "UPLOADING":
        return adaptive(light: 0x666666, dark: 0xA1A1A1)
    case "CANCELED", "BLOCKED":
        return adaptive(light: 0x6B6B6B, dark: 0x8F8F8F)
    default:
        return adaptive(light: 0x666666, dark: 0xA1A1A1)
    }
}

/// `now` is `entry.date`, never `Date()`. A widget view is rendered once and
/// then left on screen, so `Date()` reports the moment WidgetKit happened to
/// render — which is why the timeline carries several entries of the same data
/// (see `Provider.timeline`). Reading the wall clock here would pin every one of
/// them to the same string and undo that.
///
/// `spoken` exists because VoiceOver reads "2m" as "two em". The glyph is for
/// the eye; the sentence is for the ear.
private func age(ms: TimeInterval, now: Date) -> (short: String, spoken: String) {
    let s = max(0, Int(now.timeIntervalSince1970 - ms / 1000))
    if s < 60 { return ("\(s)s", spoken(s, "second")) }
    if s < 3600 { return ("\(s / 60)m", spoken(s / 60, "minute")) }
    if s < 86400 { return ("\(s / 3600)h", spoken(s / 3600, "hour")) }
    return ("\(s / 86400)d", spoken(s / 86400, "day"))
}

private func spoken(_ count: Int, _ unit: String) -> String {
    "\(count) \(unit)\(count == 1 ? "" : "s") ago"
}

/// Tapping a widget that cannot take you to the thing it is warning you about is
/// a dead end. Pre-deep-link cached blobs carry no `uid`, so those fall back to
/// opening the app.
private func deepLink(_ uid: String?) -> URL {
    guard let uid, let url = URL(string: "vercelglance://deployment/\(uid)") else {
        return URL(string: "vercelglance://")!
    }
    return url
}

/// Age of the *data*, from `fetchedAt` in seconds — as distinct from
/// `age(ms:now:)`, which reports age of the *deployment* from `createdAt`
/// in milliseconds. Conflating the two prints a fresh-looking timestamp over
/// stale data, which is the precise failure this whole feature exists to
/// prevent. nil below 30 minutes: a marker that is always on is a marker nobody
/// reads.
private func dataAge(since fetchedAt: TimeInterval, now: Date) -> String? {
    let s = Int(now.timeIntervalSince1970 - fetchedAt)
    guard s >= 1800 else { return nil }
    if s < 3600 { return "updated \(s / 60)m ago" }
    if s < 86400 { return "updated \(s / 3600)h ago" }
    return "updated \(s / 86400)d ago"
}

/// One line, always. Unconstrained, the longer states hyphenate and wrap in the
/// small family - "CANCELED" renders as "CANCE-LED" - which also grows the row
/// and pushes the project name down. INITIALIZING and UPLOADING are the same
/// length class.
///
/// 0.5 is measured, not picked. Worst case is the 141pt small widget, leaving
/// ~88pt for the label after padding, dot, spacing and the relative time. Bold
/// caption2 widths for the longest state, INITIALIZING: 71pt at the default
/// size, 103pt at XXXL, 120pt at AX1 - so the floor has to reach 0.5 to keep
/// AX1 whole, where 0.75 already ellipsizes it. Past AX1 nothing rescues it:
/// caption2 is 29pt at AX3 and 40pt at AX5, where even "READY" measures 128pt
/// against a 53pt slot. Ellipsis is the deliberate trade there, since a wrapped
/// label breaks the whole layout rather than just its own tail.
private struct StateLabel: View {
    let state: String

    var body: some View {
        Text(state)
            .font(.caption2.weight(.bold))
            .foregroundStyle(stateColor(state))
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }
}

private extension DeploymentEntry {
    /// When the data on screen was fetched: the cache marker on a stale entry,
    /// otherwise the snapshots' own stamp. Freshness belongs to the data, not to
    /// the status — an entry built `.fresh` and left on screen for 45 minutes is
    /// showing 45-minute-old data, and keying the footer off `.stale` alone meant
    /// exactly that case printed no marker at all.
    var fetchedAt: TimeInterval? {
        if case .stale(let since) = status { return since }
        return snapshots.first?.fetchedAt
    }
}

private struct StalenessFooter: View {
    let entry: DeploymentEntry

    var body: some View {
        if let since = entry.fetchedAt, let label = dataAge(since: since, now: entry.date) {
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}

struct SmallWidgetView: View {
    let entry: DeploymentEntry

    var body: some View {
        if let d = entry.snapshots.first {
            let created = age(ms: d.createdAt, now: entry.date)
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    // The dot restates the state label's colour and nothing else.
                    Circle().fill(stateColor(d.state)).frame(width: 8, height: 8)
                        .accessibilityHidden(true)
                    StateLabel(state: d.state)
                    Spacer()
                    Text(created.short)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .accessibilityLabel(created.spoken)
                }
                // Redacted on the lock screen and in always-on display. The
                // state dot and label above are deliberately left readable:
                // "is anything broken" should survive redaction, "which project
                // and which commit" should not.
                Text(d.projectName)
                    .font(.headline)
                    .lineLimit(1)
                    .privacySensitive()
                if let commit = d.commitMessage {
                    Text(commit)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                        .privacySensitive()
                }
                // A failed build is the one case with an obvious next action,
                // and iOS 17 lets the widget take it without opening the app.
                // Shown only for ERROR: a button on every state would compete
                // with the status itself for the small family's few points.
                if #available(iOS 17.0, *), d.state == "ERROR", let uid = d.uid {
                    Button(intent: RedeployIntent(deploymentId: uid)) {
                        Label("Redeploy", systemImage: "arrow.clockwise")
                            .font(.caption2.weight(.semibold))
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.mini)
                }
                StalenessFooter(entry: entry)
            }
            .padding(12)
            // systemSmall is one big tap target — it takes `widgetURL`, not
            // `Link`, and a `Link` here would be ignored.
            .widgetURL(deepLink(d.uid))
        } else {
            EmptyWidgetView()
        }
    }
}

struct MediumWidgetView: View {
    let entry: DeploymentEntry

    var body: some View {
        if entry.snapshots.isEmpty {
            EmptyWidgetView()
        } else {
            VStack(alignment: .leading, spacing: 8) {
                // id: \.url, not \.projectName. Snapshots are the three newest
                // deployments account-wide, so the same project appearing twice
                // is the normal case for one developer. With duplicate ids
                // SwiftUI renders the first element for every collision, which
                // showed a failed build as READY under a stale success.
                ForEach(entry.snapshots.prefix(3), id: \.url) { d in
                    let created = age(ms: d.createdAt, now: entry.date)
                    // Per-row `Link` is the whole point of the medium family:
                    // three deployments, three destinations.
                    Link(destination: deepLink(d.uid)) {
                        HStack(spacing: 8) {
                            Circle().fill(stateColor(d.state)).frame(width: 8, height: 8)
                                .accessibilityHidden(true)
                            Text(d.projectName)
                                .font(.subheadline.weight(.semibold))
                                .lineLimit(1)
                                .privacySensitive()
                            Spacer()
                            StateLabel(state: d.state)
                            Text(created.short)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .frame(minWidth: 32, alignment: .trailing)
                                .accessibilityLabel(created.spoken)
                        }
                        // Without this each row reads as four separate
                        // elements, so "which project is red" takes four swipes.
                        .accessibilityElement(children: .combine)
                    }
                }
                HStack {
                    Spacer()
                    StalenessFooter(entry: entry)
                }
            }
            .padding(12)
        }
    }
}

struct SignedOutView: View {
    let reason: SignedOutReason

    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: "person.crop.circle.badge.exclamationmark")
                .font(.title2)
                .foregroundStyle(.secondary)
            Text(reason == .noToken ? "Sign in to Vercel Glance" : "Sign in again")
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        // A prompt to sign in that does not open the sign-in screen is a poster.
        .widgetURL(URL(string: "vercelglance://settings"))
    }
}

/// Signed in, fetch succeeded, account genuinely has no deployments. The old
/// copy here was "Open Vercel Glance to sync", which stopped being true the
/// moment the extension started fetching for itself.
struct EmptyWidgetView: View {
    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: "arrow.up.arrow.down.circle")
                .font(.title2)
                .foregroundStyle(.secondary)
            Text("No deployments yet")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

// MARK: - Previews
//
// The extension has no test target, and adding one to a hand-maintained
// project.pbxproj costs more than it returns. These are the check: every state
// the timeline can produce, renderable in the canvas in both appearances.

#if DEBUG
private func previewSnapshot(_ state: String, _ name: String, _ ageHours: Double) -> DeploymentSnapshot {
    DeploymentSnapshot(
        uid: "dpl_\(name)",
        projectName: name,
        state: state,
        target: "production",
        url: "\(name).vercel.app",
        commitMessage: "Fix the thing that broke the other thing",
        createdAt: (Date().timeIntervalSince1970 - ageHours * 3600) * 1000,
        fetchedAt: Date().timeIntervalSince1970
    )
}

private let previewSnapshots = [
    previewSnapshot("ERROR", "storefront", 0.2),
    previewSnapshot("BUILDING", "glance", 1),
    previewSnapshot("READY", "worker", 6)
]

/// The existing previewSnapshots top out at "BUILDING", so none of them exercise
/// the state label at the width that made it wrap. INITIALIZING is the longest
/// string stateColor knows about; CANCELED is the one seen breaking in the
/// gallery. The small family renders only `.first`, so the long state has to
/// lead. Step the canvas through the Dynamic Type sizes: the label shrinks and
/// stays whole through AX1, ellipsizes beyond it, and never wraps to two lines.
private let longStatePreviewSnapshots = [
    previewSnapshot("INITIALIZING", "vercel-glance", 0.05),
    previewSnapshot("CANCELED", "storefront", 2),
    previewSnapshot("UPLOADING", "worker", 3)
]

/// Decodes a real v7-shaped payload rather than hand-building structs, so a
/// mapping mistake in WidgetAPI blanks this canvas instead of shipping.
private let decodedPreviewSnapshots: [DeploymentSnapshot] = {
    struct Response: Decodable { let deployments: [Item] }
    struct Item: Decodable {
        let uid: String?
        let name: String
        let url: String
        let state: String?
        let target: String?
        let createdAt: TimeInterval
        let meta: Meta?
        struct Meta: Decodable { let githubCommitMessage: String? }
    }

    let json = """
    {"deployments":[{"uid":"dpl_abc123","name":"storefront","url":"storefront.example.org","state":"ERROR",
    "target":"production","createdAt":\(Date().timeIntervalSince1970 * 1000),
    "meta":{"githubCommitMessage":"Merge pull request #42\\nwith a body line"}}]}
    """

    guard let decoded = try? JSONDecoder().decode(Response.self, from: Data(json.utf8)) else {
        return []
    }
    let now = Date().timeIntervalSince1970
    return decoded.deployments.map {
        DeploymentSnapshot(
            uid: $0.uid,
            projectName: $0.name, state: $0.state ?? "QUEUED", target: $0.target, url: $0.url,
            commitMessage: $0.meta?.githubCommitMessage?
                .split(separator: "\n", maxSplits: 1).first.map(String.init),
            createdAt: $0.createdAt, fetchedAt: now
        )
    }
}()

#Preview("medium fresh", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: previewSnapshots, status: .fresh)
}

#Preview("medium stale", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(
        date: .now,
        snapshots: previewSnapshots,
        status: .stale(since: Date().timeIntervalSince1970 - 4 * 3600)
    )
}

#Preview("small fresh", as: .systemSmall) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: previewSnapshots, status: .fresh)
}

#Preview("small stale", as: .systemSmall) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(
        date: .now,
        snapshots: previewSnapshots,
        status: .stale(since: Date().timeIntervalSince1970 - 9 * 3600)
    )
}

#Preview("small longest state", as: .systemSmall) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: longStatePreviewSnapshots, status: .fresh)
}

#Preview("medium longest state", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: longStatePreviewSnapshots, status: .fresh)
}

#Preview("signed out", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: [], status: .signedOut(.noToken))
}

#Preview("token rejected", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: [], status: .signedOut(.tokenRejected))
}

#Preview("empty", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: [], status: .fresh)
}

/// The frozen-clock check. One entry per timeline and the ages on screen never
/// move between refreshes, which are 20-30 minutes apart — so the staleness
/// footer, which only fires past 30 minutes, could never appear inside a
/// 15-minute request. Step the canvas through these three: the ages must
/// advance, and the footer must appear on the last one.
#Preview("medium ageing", as: .systemMedium) {
    VercelGlanceWidget()
} timeline: {
    let fetched = Date().timeIntervalSince1970
    DeploymentEntry(date: .now, snapshots: previewSnapshots, status: .stale(since: fetched))
    DeploymentEntry(
        date: Date().addingTimeInterval(900), snapshots: previewSnapshots, status: .stale(since: fetched)
    )
    DeploymentEntry(
        date: Date().addingTimeInterval(1860), snapshots: previewSnapshots, status: .stale(since: fetched)
    )
}

/// Empty here means the JSON decode failed — see decodedPreviewSnapshots.
#Preview("decoded payload", as: .systemSmall) {
    VercelGlanceWidget()
} timeline: {
    DeploymentEntry(date: .now, snapshots: decodedPreviewSnapshots, status: .fresh)
}
#endif


// MARK: - Lock Screen

/// Lock Screen accessories are rendered as a stencil: colour is stripped, so
/// state can only be carried by glyph and text. That constraint is why these
/// views count rather than tint — "2 failing" survives the render, red does not.
private func counts(_ entry: DeploymentEntry) -> (failing: Int, building: Int) {
    (
        entry.snapshots.filter { $0.state == "ERROR" }.count,
        entry.snapshots.filter { $0.state == "BUILDING" || $0.state == "QUEUED" }.count
    )
}

private func accessorySymbol(_ entry: DeploymentEntry) -> String {
    let c = counts(entry)
    if c.failing > 0 { return "exclamationmark.triangle.fill" }
    if c.building > 0 { return "hammer.fill" }
    return "checkmark.circle.fill"
}

struct AccessoryCircularView: View {
    let entry: DeploymentEntry

    var body: some View {
        let c = counts(entry)
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 1) {
                Image(systemName: accessorySymbol(entry))
                    .font(.system(size: 15, weight: .semibold))
                if c.failing > 0 || c.building > 0 {
                    Text("\(c.failing > 0 ? c.failing : c.building)")
                        .font(.system(size: 12, weight: .bold))
                }
            }
        }
        .widgetURL(deepLink(nil))
    }
}

struct AccessoryRectangularView: View {
    let entry: DeploymentEntry

    var body: some View {
        let c = counts(entry)
        VStack(alignment: .leading, spacing: 1) {
            Label(
                c.failing > 0 ? "\(c.failing) failing"
                    : c.building > 0 ? "\(c.building) building" : "All clear",
                systemImage: accessorySymbol(entry)
            )
            .font(.headline)
            .lineLimit(1)
            if let newest = entry.snapshots.first {
                Text(newest.projectName)
                    .font(.caption)
                    .lineLimit(1)
                    .privacySensitive()
            }
            StalenessFooter(entry: entry)
        }
        .widgetURL(deepLink(entry.snapshots.first?.uid))
    }
}

struct AccessoryInlineView: View {
    let entry: DeploymentEntry

    var body: some View {
        let c = counts(entry)
        // One line, one glyph, no wrapping — inline is a single Text by
        // contract, so anything richer is silently truncated.
        Label(
            c.failing > 0 ? "\(c.failing) failing"
                : c.building > 0 ? "\(c.building) building" : "Vercel OK",
            systemImage: accessorySymbol(entry)
        )
    }
}
