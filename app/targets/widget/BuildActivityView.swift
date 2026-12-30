import ActivityKit
import SwiftUI
import WidgetKit

/// Lock Screen banner and Dynamic Island presentation for a running build.
///
/// The elapsed time uses SwiftUI's `Text(timerInterval:)`, which ticks in the
/// system process — the app does not have to be running, and no update needs to
/// be pushed just to move a clock. Only real state changes cost an update,
/// which matters because ActivityKit budgets them.
@available(iOS 16.2, *)
struct BuildActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: BuildActivityAttributes.self) { context in
            LockScreenView(context: context)
                .activityBackgroundTint(Color.black.opacity(0.6))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(context.attributes.projectName, systemImage: stateSymbol(context.state.state))
                        .font(.caption)
                        .foregroundStyle(stateTint(context.state.state))
                        .lineLimit(1)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    elapsed(context.state).font(.caption.monospacedDigit())
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.detail ?? context.attributes.target)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            } compactLeading: {
                Image(systemName: stateSymbol(context.state.state)).foregroundStyle(stateTint(context.state.state))
            } compactTrailing: {
                elapsed(context.state).font(.caption2.monospacedDigit()).frame(maxWidth: 44)
            } minimal: {
                Image(systemName: stateSymbol(context.state.state)).foregroundStyle(stateTint(context.state.state))
            }
            // Tapping anywhere opens the deployment the activity is about.
            .widgetURL(URL(string: "vercelglance://deployment/\(context.attributes.deploymentId)"))
        }
    }
}

@available(iOS 16.2, *)
private struct LockScreenView: View {
    let context: ActivityViewContext<BuildActivityAttributes>

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: stateSymbol(context.state.state))
                .font(.title2)
                .foregroundStyle(stateTint(context.state.state))
            VStack(alignment: .leading, spacing: 2) {
                Text(context.attributes.projectName)
                    .font(.headline)
                    .lineLimit(1)
                Text(context.state.detail ?? context.attributes.target)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                elapsed(context.state).font(.title3.monospacedDigit())
                Text(stateLabel(context.state.state))
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(stateTint(context.state.state))
            }
        }
        .padding()
    }
}

/// A live timer while the build runs, a frozen duration once it settles.
@available(iOS 16.2, *)
@ViewBuilder
private func elapsed(_ state: BuildActivityAttributes.ContentState) -> some View {
    if let finished = state.finishedAt {
        Text(durationString(from: state.startedAt, to: finished))
    } else {
        Text(timerInterval: state.startedAt...Date().addingTimeInterval(3600), countsDown: false)
    }
}

private func durationString(from: Date, to: Date) -> String {
    let seconds = Int(max(0, to.timeIntervalSince(from)))
    return seconds < 60 ? "\(seconds)s" : "\(seconds / 60)m \(seconds % 60)s"
}

private func stateSymbol(_ state: String) -> String {
    switch state {
    case "READY": return "checkmark.circle.fill"
    case "ERROR": return "exclamationmark.triangle.fill"
    case "CANCELED": return "stop.circle.fill"
    case "QUEUED": return "clock.fill"
    default: return "hammer.fill"
    }
}

private func stateTint(_ state: String) -> Color {
    switch state {
    case "READY": return .green
    case "ERROR": return .red
    case "CANCELED": return .gray
    default: return .orange
    }
}

private func stateLabel(_ state: String) -> String {
    state == "BUILDING" ? "BUILDING" : state
}
