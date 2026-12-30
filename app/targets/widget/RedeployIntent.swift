import AppIntents
import Foundation
import WidgetKit

/// Redeploy, run from the widget itself — no app launch.
///
/// The extension already holds everything this needs: the token comes from the
/// shared Keychain the same way the timeline refresh reads it, so no state has
/// to be handed across from the app. Failures are deliberately swallowed into a
/// timeline reload rather than thrown: an interactive widget has nowhere to
/// show an error, and the next refresh shows the truth either way.
@available(iOS 17.0, *)
struct RedeployIntent: AppIntent {
    static var title: LocalizedStringResource = "Redeploy"
    static var description = IntentDescription("Re-run the latest deployment for this project.")
    /// Keeps the press in the extension instead of foregrounding the app.
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Deployment ID")
    var deploymentId: String

    init() {}
    init(deploymentId: String) {
        self.deploymentId = deploymentId
    }

    func perform() async throws -> some IntentResult {
        guard case let .ok(credentials) = CredentialStore.load() else {
            return .result()
        }
        var components = URLComponents(string: "https://api.vercel.com/v13/deployments")!
        if let teamId = credentials.teamId, !teamId.isEmpty {
            components.queryItems = [URLQueryItem(name: "teamId", value: teamId)]
        }
        var request = URLRequest(url: components.url!)
        request.httpMethod = "POST"
        request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["deploymentId": deploymentId])

        _ = try? await URLSession.shared.data(for: request)
        // Whatever happened, the widget should stop showing the pre-press state.
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
