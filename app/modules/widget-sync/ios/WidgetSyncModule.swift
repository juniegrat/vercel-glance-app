import ActivityKit
import ExpoModulesCore
import WidgetKit

/// The Keychain access group shared by the app and the widget extension.
///
/// `$(AppIdentifierPrefix)` is expanded into Info.plist at build time, so this
/// resolves identically in both targets without hardcoding a team ID — which
/// would break silently the moment the signing team changes, and on free
/// personal-team provisioning that is a realistic event.
enum KeychainGroup {
  static let suffix = "com.example.vercelglance.shared"

  /// nil off a real build (the prefix is only substituted by Xcode), in which
  /// case SecureStore falls back to the app's default group and the widget
  /// simply keeps showing whatever the app last synced.
  static let resolved: String? = {
    guard let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
      !prefix.isEmpty
    else { return nil }
    return prefix + suffix
  }()
}

/// Writes deployment snapshots into the App Group container the WidgetKit
/// extension reads from, then pokes WidgetKit to reload timelines.
///
/// This is a local Expo module rather than an RCT bridge module because
/// modules under `modules/` are autolinked: they survive `npx expo prebuild`
/// untouched. The previous WidgetSync.swift/.m pair was only a member of the
/// app target by virtue of the checked-in Xcode project, so regenerating that
/// project silently dropped it — the JS `NativeModules.WidgetSync` lookup
/// would just start returning undefined and widget sync would no-op.
public class WidgetSyncModule: Module {
  private static let suiteName = "group.com.example.vercelglance"
  private static let key = "latest_deployments"

  public func definition() -> ModuleDefinition {
    Name("WidgetSync")

    // Read synchronously by credentials.ts, so no team-prefixed string is
    // hardcoded in JS. `Constants` is the Expo Modules equivalent of the
    // bridge's constantsToExport.
    Constants([
      "accessGroup": KeychainGroup.resolved
    ])

    AsyncFunction("saveSnapshots") { (payload: String) -> Bool in
      guard let defaults = UserDefaults(suiteName: Self.suiteName) else {
        throw AppGroupUnavailableException()
      }
      guard let data = payload.data(using: .utf8) else {
        throw PayloadEncodingException()
      }
      defaults.set(data, forKey: Self.key)
      WidgetCenter.shared.reloadAllTimelines()
      return true
    }

    /*
     * Live Activities. One activity per deployment id, keyed by the attributes
     * so `update` and `end` can find it again after the app is relaunched —
     * ActivityKit owns the lifetime, not this module, and a dictionary of
     * handles here would be wrong the moment the process restarts.
     */

    /// Whether the user has Live Activities enabled at all. Off is a normal
    /// setting, not an error, so the caller checks rather than catching.
    Function("liveActivitiesEnabled") { () -> Bool in
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    AsyncFunction("startBuildActivity") {
      (deploymentId: String, projectName: String, target: String, state: String,
       startedAtMs: Double, detail: String?) -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }

      // Already tracking this deployment: update rather than stack a second
      // banner for the same build.
      if let existing = Self.activity(for: deploymentId) {
        await existing.update(
          ActivityContent(
            state: .init(state: state, startedAt: Date(timeIntervalSince1970: startedAtMs / 1000),
                         finishedAt: nil, detail: detail),
            staleDate: nil))
        return true
      }

      let attributes = BuildActivityAttributes(
        projectName: projectName, target: target, deploymentId: deploymentId)
      let content = BuildActivityAttributes.ContentState(
        state: state, startedAt: Date(timeIntervalSince1970: startedAtMs / 1000),
        finishedAt: nil, detail: detail)
      do {
        _ = try Activity.request(
          attributes: attributes,
          content: ActivityContent(state: content, staleDate: Date().addingTimeInterval(3600)),
          pushType: nil)
        return true
      } catch {
        throw LiveActivityException(error.localizedDescription)
      }
    }

    AsyncFunction("endBuildActivity") {
      (deploymentId: String, state: String, startedAtMs: Double, detail: String?) -> Bool in
      guard #available(iOS 16.2, *), let activity = Self.activity(for: deploymentId) else {
        return false
      }
      let final = BuildActivityAttributes.ContentState(
        state: state, startedAt: Date(timeIntervalSince1970: startedAtMs / 1000),
        finishedAt: Date(), detail: detail)
      // Left on screen briefly so the outcome is readable: a banner that
      // vanishes the instant a build goes red tells the user nothing.
      await activity.end(ActivityContent(state: final, staleDate: nil), dismissalPolicy: .after(.now + 120))
      return true
    }
  }

  @available(iOS 16.2, *)
  private static func activity(for deploymentId: String) -> Activity<BuildActivityAttributes>? {
    Activity<BuildActivityAttributes>.activities.first { $0.attributes.deploymentId == deploymentId }
  }
}

internal final class LiveActivityException: GenericException<String> {
  override var reason: String { "Live Activity request failed: \(param)" }
}

internal final class AppGroupUnavailableException: Exception {
  override var reason: String {
    "App Group suite unavailable — check the application-groups entitlement"
  }
}

internal final class PayloadEncodingException: Exception {
  override var reason: String { "Snapshot payload was not valid UTF-8" }
}
