//
//  AptabaseAnalytics.swift
//  Dark Light
//

import Foundation

/// Sends anonymous, fixed feature and lifecycle events without collecting
/// account, browsing, screen, or device-identifying data.
final class AptabaseAnalytics {
    static let shared = AptabaseAnalytics()

    // No free-form data or user content can be passed into the analytics API.
    enum Event: String {
        case premium_product_load_started
        case premium_product_load_failed
        case premium_product_unavailable
        case premium_product_loaded
        case purchase_unavailable
        case purchase_started
        case purchase_succeeded
        case purchase_incomplete
        case purchase_cancelled
        case purchase_pending
        case purchase_failed
        case restore_started
        case restore_succeeded
        case restore_not_found
        case restore_failed
        case safari_settings_requested
        case safari_open_requested
        case safari_settings_opened
        case safari_settings_open_failed
        case premium_viewed
        case host_icloud_sync_enabled
        case host_icloud_sync_disabled
        case mac_app_control_opened
        case login_item_enable_requested
        case login_item_disable_requested
        case login_item_updated
        case login_item_approval_required
        case login_item_update_failed
        case mac_app_control_enabled
        case mac_app_control_disabled
        case screen_capture_permission_requested
        case screen_capture_permission_granted
        case screen_capture_permission_not_granted
        case mac_app_rule_premium_blocked
        case mac_app_rule_limit_blocked
        case mac_app_rule_edited
        case mac_app_rule_added
        case mac_app_rule_enabled
        case mac_app_rule_disabled
        case mac_app_mode_force_dark
        case mac_app_mode_force_light
        case mac_app_mode_follow_system
        case mac_app_mode_time_based
        case mac_app_mode_preserve
        case mac_app_schedule_changed
        case mac_app_rule_deleted
        case mac_app_rules_paused
        case app_started
        case daily_check_in
    }

    private static let appKey = "A-SH-bbdd4c14987492eff040d704134d6906"
    private static let eventsURL = URL(string: "https://appstats.ct106.cc/api/v0/events")!

    private let sessionID: String
    private let urlSession: URLSession

    private init() {
        let epochSeconds = Int(Date().timeIntervalSince1970)
        let randomSuffix = String(format: "%08d", Int.random(in: 0...99_999_999))
        sessionID = "\(epochSeconds)\(randomSuffix)"

        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        urlSession = URLSession(configuration: configuration)
    }

    func trackEvent(_ eventName: Event) {
        #if DARK_LIGHT_TEST_PREMIUM
        // Test entitlements must not generate production analytics.
        return
        #endif
        let event: [String: Any] = [
            "timestamp": ISO8601DateFormatter().string(from: Date()),
            "sessionId": sessionID,
            "eventName": eventName.rawValue,
            "systemProps": [
                "locale": Locale.current.identifier,
                "osName": operatingSystemName,
                "osVersion": ProcessInfo.processInfo.operatingSystemVersionString,
                "deviceModel": deviceFamily,
                "isDebug": isDebugBuild,
                "appVersion": appVersion,
                "sdkVersion": "dark-light@1.0.15"
            ]
        ]

        guard let body = try? JSONSerialization.data(withJSONObject: [event]) else {
            return
        }

        var request = URLRequest(url: Self.eventsURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(Self.appKey, forHTTPHeaderField: "App-Key")
        request.httpBody = body

        urlSession.dataTask(with: request).resume()
    }

    private var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "unknown"
    }

    private var operatingSystemName: String {
        #if os(macOS)
        "macOS"
        #elseif os(iOS)
        "iOS"
        #else
        "Apple"
        #endif
    }

    private var deviceFamily: String {
        #if os(macOS)
        "Mac"
        #elseif os(iOS)
        "iPhone/iPad"
        #else
        "Apple device"
        #endif
    }

    private var isDebugBuild: Bool {
        #if DEBUG
        true
        #else
        false
        #endif
    }
}

@MainActor
final class DailyCheckInScheduler {
    static let shared = DailyCheckInScheduler()

    private var timer: Timer?

    private init() {}

    func start() {
        AptabaseAnalytics.shared.trackEvent(.app_started)
        scheduleNextCheckIn()
    }

    private func scheduleNextCheckIn() {
        timer?.invalidate()

        let now = Date()
        guard let nextMidnight = Calendar.current.nextDate(
            after: now,
            matching: DateComponents(hour: 0, minute: 0, second: 0),
            matchingPolicy: .nextTime
        ) else {
            return
        }

        timer = Timer(fire: nextMidnight, interval: 0, repeats: false) { [weak self] _ in
            Task { @MainActor in
                AptabaseAnalytics.shared.trackEvent(.daily_check_in)
                self?.scheduleNextCheckIn()
            }
        }

        if let timer {
            RunLoop.main.add(timer, forMode: .common)
        }
    }
}
