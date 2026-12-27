import AppKit

@main
@MainActor
final class LoginItemAppDelegate: NSObject, NSApplicationDelegate {
    // This helper has no storyboard to instantiate and connect its delegate.
    static func main() {
        let application = NSApplication.shared
        let delegate = LoginItemAppDelegate()
        application.delegate = delegate
        withExtendedLifetime(delegate) {
            application.run()
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let helperURL = Bundle.main.bundleURL
        let mainAppURL = (0..<4).reduce(helperURL) { url, _ in
            url.deletingLastPathComponent()
        }

        // Opening an existing instance sends a reopen event instead of argv.
        if let identifier = Bundle(url: mainAppURL)?.bundleIdentifier,
           !NSRunningApplication.runningApplications(withBundleIdentifier: identifier).isEmpty {
            NSApplication.shared.terminate(nil)
            return
        }

        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = false
        configuration.addsToRecentItems = false
        configuration.arguments = ["--darklight-login-item"]

        NSWorkspace.shared.openApplication(at: mainAppURL, configuration: configuration) { _, _ in
            NSApplication.shared.terminate(nil)
        }
    }
}
