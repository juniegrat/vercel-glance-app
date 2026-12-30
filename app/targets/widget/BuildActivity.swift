import ActivityKit
import Foundation

/// A build being tracked on the Lock Screen and in the Dynamic Island.
///
/// This file is compiled into BOTH the app target and the widget extension:
/// the app starts and updates activities, the extension renders them, and
/// ActivityKit matches the two by this type's identity. If the declarations
/// ever diverge — a renamed field, a different module — the activity silently
/// fails to render rather than erroring, so keep it in one file shared by both.
struct BuildActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /// READY | ERROR | BUILDING | QUEUED | CANCELED.
        var state: String
        /// Wall-clock start, used for the live elapsed timer.
        var startedAt: Date
        /// Set once the build settles, so the timer can stop at the real value.
        var finishedAt: Date?
        /// Branch or commit subject, whichever the deployment carried.
        var detail: String?
    }

    /// Fixed for the life of the activity.
    var projectName: String
    var target: String
    var deploymentId: String
}
