import SwiftUI
import VercelCore

struct MenuContentView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openSettings) private var openSettings
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if model.isConnected {
                connectedView
            } else {
                disconnectedView
            }
        }
        .frame(width: 340)
        // Rows arrive from a 30-second poll, not from a tap, so the animation is
        // implicit and bound to identity: a state flipping to ERROR should read
        // as a change, and an instant swap reads as "it was always like that".
        .animation(reduceMotion ? nil : .snappy, value: model.deployments.map(\.id))
        .animation(reduceMotion ? nil : .smooth, value: model.lastError)
    }

    private var connectedView: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Deployments")
                    .font(.headline)
                Spacer()
                if let fetched = model.lastFetchedAt {
                    Text(fetched, style: .relative)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Button {
                    Task { await model.refresh() }
                } label: {
                    // Pressing refresh used to produce no visible change at all
                    // when the data came back identical, which reads as a dead
                    // button. The spinning glyph is the receipt.
                    Image(systemName: "arrow.clockwise")
                        .symbolEffect(
                            .rotate,
                            options: .repeating,
                            isActive: model.isRefreshing && !reduceMotion
                        )
                }
                .buttonStyle(.borderless)
                .disabled(model.isRefreshing)
                .accessibilityLabel("Refresh deployments")
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)

            if let error = model.lastError {
                Label(error, systemImage: "exclamationmark.triangle")
                    .font(.caption)
                    .foregroundStyle(.red)
                    .padding(.horizontal, 14)
                    .padding(.bottom, 8)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }

            Divider()

            if model.deployments.isEmpty {
                Text("No deployments")
                    .foregroundStyle(.secondary)
                    .padding(14)
            } else {
                ForEach(model.deployments.prefix(8)) { d in
                    DeploymentRow(deployment: d)
                        // 0.97, not 0: a row that scales out of existence reads
                        // as the app breaking rather than as a list updating.
                        .transition(.opacity.combined(with: .scale(scale: 0.97)))
                }
            }

            Divider()

            HStack {
                SettingsLink {
                    Text("Settings…")
                }
                .buttonStyle(.borderless)
                Spacer()
                Button("Quit") {
                    NSApplication.shared.terminate(nil)
                }
                .buttonStyle(.borderless)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
        }
    }

    private var disconnectedView: some View {
        VStack(spacing: 12) {
            Image(systemName: "key")
                .font(.system(size: 28))
                .foregroundStyle(.secondary)
            Text("Connect a Vercel token to start monitoring.")
                .font(.callout)
                .foregroundStyle(.secondary)
            SettingsLink {
                Text("Open Settings…")
            }
        }
        .padding(20)
    }
}

private struct DeploymentRow: View {
    let deployment: Deployment
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hovering = false

    private var stateColor: Color {
        switch deployment.state {
        case .ready: .green
        case .error: .red
        case .building, .initializing, .uploading: .orange
        default: .secondary
        }
    }

    var body: some View {
        Button {
            if let url = URL(string: "https://\(deployment.url)") {
                NSWorkspace.shared.open(url)
            }
        } label: {
            HStack(spacing: 8) {
                // A symbol rather than a Circle so the one state that is
                // genuinely in motion — a build still running — can say so. This
                // is the only animation in the menu that carries information.
                Image(systemName: "circle.fill")
                    .font(.system(size: 8))
                    .foregroundStyle(stateColor)
                    .symbolEffect(
                        .pulse,
                        options: .repeating,
                        isActive: deployment.isLive && !reduceMotion
                    )
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 4) {
                        Text(deployment.name)
                            .font(.callout.weight(.semibold))
                        if deployment.target == "production" {
                            Text("prod")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                    Text(deployment.meta?.githubCommitMessage?.components(separatedBy: "\n").first ?? deployment.url)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 1) {
                    Text(deployment.state.rawValue)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(stateColor)
                    Text(Date(timeIntervalSince1970: deployment.createdAt / 1000), style: .relative)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
            // `.plain` strips every affordance, so a row that opens a browser
            // looked exactly like static text. Hover highlight is what a menu
            // row is expected to do on macOS.
            .background(hovering ? Color.primary.opacity(0.08) : .clear)
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .accessibilityHint("Opens the deployment in your browser")
    }
}
