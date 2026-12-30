import AppIntents
import SwiftUI
import WidgetKit

/// A Control Center / Lock Screen control (iOS 18) showing whether anything is
/// broken, straight from the shared snapshot.
///
/// This is the app's whole promise reduced to its smallest possible surface: no
/// launch, no navigation, no network — a glyph that is green, amber or red in
/// the place iOS puts controls. Tapping opens the app for the detail.
@available(iOS 18.0, *)
struct StatusControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.example.vercelglance.status") {
            ControlWidgetButton(action: OpenGlanceIntent()) {
                let snapshots = SnapshotStore.load()
                let failing = snapshots.contains { $0.state == "ERROR" }
                let building = snapshots.contains { $0.state == "BUILDING" || $0.state == "QUEUED" }
                Label(
                    failing ? "Failing" : building ? "Building" : "All clear",
                    systemImage: failing
                        ? "exclamationmark.triangle.fill"
                        : building ? "hammer.fill" : "checkmark.circle.fill"
                )
            }
        }
        .displayName("Vercel status")
        .description("Whether anything is failing or still building.")
    }
}

/// Opening the app is the whole action — the control answers, the app explains.
@available(iOS 18.0, *)
struct OpenGlanceIntent: AppIntent {
    static var title: LocalizedStringResource = "Open Vercel Glance"
    static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        .result()
    }
}
