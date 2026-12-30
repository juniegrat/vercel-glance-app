import AppKit
import SwiftUI
import VercelCore

@main
struct VercelGlanceMacApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        MenuBarExtra {
            MenuContentView()
                .environment(model)
        } label: {
            MenuBarLabel()
                .environment(model)
                // Booting from the *content* meant polling did not start until
                // the user first opened the menu — so the icon sat on its
                // no-data state (previously a green check) for as long as nobody
                // clicked. The label is the part that is on screen from launch.
                .task { model.boot() }
        }
        .menuBarExtraStyle(.window)

        Settings {
            SettingsView()
                .environment(model)
                .frame(width: 520, height: 340)
        }
    }
}

private struct MenuBarLabel: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Image(systemName: model.menuBarSymbol)
            .foregroundStyle(model.menuBarTintRed ? .red : .primary)
            .accessibilityLabel(model.menuBarAccessibilityLabel)
    }
}
