import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var tokenInput = ""
    @State private var teamInput = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                LabeledContent("Status") {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(model.isConnected ? .green : .secondary)
                            .frame(width: 8, height: 8)
                        Text(model.isConnected ? "Connected\(model.username.map { " as @\($0)" } ?? "")" : "Not connected")
                    }
                }
            }

            Section("Credentials") {
                SecureField("Vercel access token", text: $tokenInput)
                TextField("Team ID (optional, team_…)", text: $teamInput)
                Text("Create a token at vercel.com → Account Settings → Tokens. Read scope is enough. Stored in the login Keychain only.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if let error {
                Text(error)
                    .foregroundStyle(.red)
                    .font(.caption)
            }

            Section {
                HStack {
                    // Swapping the title to "Validating…" resized the button
                    // mid-press and shoved "Sign out" sideways. Fixed title,
                    // separate indicator.
                    Button("Connect") {
                        connect()
                    }
                    .disabled(busy || tokenInput.trimmingCharacters(in: .whitespaces).isEmpty)

                    if busy {
                        ProgressView()
                            .controlSize(.small)
                            .accessibilityLabel("Validating token")
                    }

                    if model.isConnected {
                        Button("Sign out", role: .destructive) {
                            model.signOut()
                        }
                    }
                }
            }
        }
        .formStyle(.grouped)
        .padding()
    }

    private func connect() {
        let token = tokenInput.trimmingCharacters(in: .whitespaces)
        let team = teamInput.trimmingCharacters(in: .whitespaces)
        busy = true
        error = nil
        Task {
            do {
                try await model.connect(token: token, teamId: team.isEmpty ? nil : team)
                tokenInput = ""
            } catch {
                self.error = String(describing: error)
            }
            busy = false
        }
    }
}
