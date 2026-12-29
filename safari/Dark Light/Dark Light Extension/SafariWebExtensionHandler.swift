//
//  SafariWebExtensionHandler.swift
//  Dark Light Extension
//
//  Created by 陈涛 on 2026/6/18.
//

import SafariServices
import os.log
import StoreKit
import CoreFoundation
#if os(macOS)
import AppKit
#endif

private let iCloudSyncEnabledChangedNotification = CFNotificationName(
    "com.ct106.darklight.iCloudSyncEnabledChanged" as CFString
)
private let iCloudSyncSetEnabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncSetEnabled" as CFString)
private let iCloudSyncSetDisabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncSetDisabled" as CFString)
private let iCloudSyncStateRequestDarwinNotification = CFNotificationName("com.ct106.darklight.iCloudSyncStateRequest" as CFString)
private let iCloudSyncStateEnabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncStateEnabled" as CFString)
private let iCloudSyncStateDisabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncStateDisabled" as CFString)

#if os(macOS)
private enum ExtensionICloudSyncState {
    private static let setRequest = Notification.Name("com.ct106.darklight.iCloudSyncSetRequest")
    private static let stateRequest = Notification.Name("com.ct106.darklight.iCloudSyncStateRequest")
    private static let stateChanged = Notification.Name("com.ct106.darklight.iCloudSyncStateChanged")
    private static var value: Bool?
    private static let observer = DistributedNotificationCenter.default().addObserver(
        forName: stateChanged,
        object: nil,
        queue: .main
    ) { notification in
        value = notification.userInfo?["enabled"] as? Bool
        os_log(.default, "iCloud sync Extension received state: %{public}@", String(describing: value))
    }
    private static let darwinObserver: Void = {
        [iCloudSyncStateEnabledNotification, iCloudSyncStateDisabledNotification].forEach { name in
            CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, name, _, _ in
                guard let rawName = name?.rawValue as String? else { return }
                value = rawName == "com.ct106.darklight.iCloudSyncStateEnabled"
            }, name.rawValue, nil, .deliverImmediately)
        }
    }()

    static func currentValue() -> Bool? {
        _ = observer
        _ = darwinObserver
        return value
    }

    static func requestCurrentValue() {
        _ = observer
        _ = darwinObserver
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), iCloudSyncStateRequestDarwinNotification, nil, nil, true)
        os_log(.default, "iCloud sync Extension requested state")
        DistributedNotificationCenter.default().post(
            name: stateRequest,
            object: nil
        )
    }

    static func requestSetValue(_ enabled: Bool) {
        _ = observer
        _ = darwinObserver
        value = enabled
        os_log(.default, "iCloud sync Extension sent set request: %{public}@", String(enabled))
        DistributedNotificationCenter.default().post(
            name: setRequest,
            object: nil,
            userInfo: ["enabled": enabled]
        )
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), enabled ? iCloudSyncSetEnabledNotification : iCloudSyncSetDisabledNotification, nil, nil, true)
    }
}
#endif

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private let proProductIdentifier = "darklight.pro"
    private let settingsKey = "darkLightSettings"
    private let iCloudSyncEnabledKey = "darkLightICloudSyncEnabled"
    private let sharedSettingsSuiteName = "group.com.ct106.darklight"
    private let sharedPremiumAccessKey = "darkLightPremiumAccess"
    private let interfaceLanguageKey = "darkLightInterfaceLanguage"
    private let interfaceLanguageRevisionKey = "darkLightInterfaceLanguageRevision"

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem

        let profile: UUID?
        if #available(iOS 17.0, macOS 14.0, *) {
            profile = request?.userInfo?[SFExtensionProfileKey] as? UUID
        } else {
            profile = request?.userInfo?["profile"] as? UUID
        }

        let message: Any?
        if #available(iOS 15.0, macOS 11.0, *) {
            message = request?.userInfo?[SFExtensionMessageKey]
        } else {
            message = request?.userInfo?["message"]
        }

        os_log(.default, "Received message from browser.runtime.sendNativeMessage: %@ (profile: %@)", String(describing: message), profile?.uuidString ?? "none")

        Task {
            let responseMessage = await handleMessage(message, context: context)
            let response = NSExtensionItem()
            if #available(iOS 15.0, macOS 11.0, *) {
                response.userInfo = [ SFExtensionMessageKey: responseMessage ]
            } else {
                response.userInfo = [ "message": responseMessage ]
            }

            context.completeRequest(returningItems: [ response ], completionHandler: nil)
        }
    }

    private func handleMessage(_ message: Any?, context: NSExtensionContext) async -> [String: Any] {
        guard let payload = message as? [String: Any],
              let action = payload["action"] as? String else {
            return ["ok": false, "error": "invalidMessage"]
        }

        switch action {
        case "getInterfaceLanguage":
            return interfaceLanguageResponse()
        case "setInterfaceLanguage":
            return setInterfaceLanguageResponse(payload)
        case "getProState":
            return await proStateResponse()
        case "getCloudSettings":
            return await cloudSettingsResponse()
        case "setCloudSettings":
            return await setCloudSettingsResponse(payload)
        case "setICloudSyncEnabled":
            return await setICloudSyncEnabledResponse(payload)
        case "openPremium":
            return await openPremiumResponse(context: context)
        default:
            return ["ok": false, "error": "unknownAction"]
        }
    }

    private func interfaceLanguageResponse() -> [String: Any] {
        let store = NSUbiquitousKeyValueStore.default
        store.synchronize()
        return [
            "ok": true,
            "language": store.string(forKey: interfaceLanguageKey) ?? NSNull(),
            "revision": store.double(forKey: interfaceLanguageRevisionKey)
        ]
    }

    private func setInterfaceLanguageResponse(_ payload: [String: Any]) -> [String: Any] {
        guard let language = payload["language"] as? String,
              ["en", "zh", "ja", "ko", "es", "fr", "de"].contains(language) else {
            return ["ok": false, "error": "invalidLanguage"]
        }

        let store = NSUbiquitousKeyValueStore.default
        let revision = Date().timeIntervalSince1970
        store.set(language, forKey: interfaceLanguageKey)
        store.set(revision, forKey: interfaceLanguageRevisionKey)
        store.synchronize()
        return ["ok": true, "language": language, "revision": revision]
    }

    private func proStateResponse() async -> [String: Any] {
        let isPro = await hasUnlockedPro()
        let syncEnabled = isICloudSyncEnabled()
        os_log(
            .default,
            "iCloud sync read: %{public}@; bundle: %{public}@",
            String(syncEnabled),
            Bundle.main.bundleIdentifier ?? "unknown"
        )

        return [
            "ok": true,
            "isPro": isPro,
            "iCloudSyncEnabled": syncEnabled
        ]
    }

    private func cloudSettingsResponse() async -> [String: Any] {
        let isPro = await hasUnlockedPro()
        guard isPro && isICloudSyncEnabled() else {
            return [
                "ok": true,
                "isPro": isPro,
                "iCloudSyncEnabled": isICloudSyncEnabled(),
                "settings": NSNull()
            ]
        }

        let store = NSUbiquitousKeyValueStore.default
        store.synchronize()
        return [
            "ok": true,
            "isPro": isPro,
            "iCloudSyncEnabled": true,
            "settings": store.dictionary(forKey: settingsKey) ?? NSNull()
        ]
    }

    private func setCloudSettingsResponse(_ payload: [String: Any]) async -> [String: Any] {
        let isPro = await hasUnlockedPro()
        guard isPro && isICloudSyncEnabled() else {
            return [
                "ok": false,
                "isPro": isPro,
                "iCloudSyncEnabled": isICloudSyncEnabled(),
                "error": "iCloudSyncUnavailable"
            ]
        }

        guard let settings = payload["settings"] as? [String: Any] else {
            return ["ok": false, "error": "invalidSettings"]
        }

        let store = NSUbiquitousKeyValueStore.default
        store.set(settings, forKey: settingsKey)
        store.synchronize()
        return [
            "ok": true,
            "isPro": true,
            "iCloudSyncEnabled": true
        ]
    }

    private func setICloudSyncEnabledResponse(_ payload: [String: Any]) async -> [String: Any] {
        let isPro = await hasUnlockedPro()
        guard isPro else {
            return ["ok": false, "isPro": false, "error": "proRequired"]
        }

        let enabled = payload["enabled"] as? Bool ?? false
        #if os(macOS)
        ExtensionICloudSyncState.requestSetValue(enabled)
        // Persist locally as well as in the legacy KVS key in case the host
        // app is not running to receive the distributed notification.
        guard writeSharedICloudSyncEnabled(enabled) else {
            return ["ok": false, "isPro": true, "error": "sharedSettingsWriteFailed"]
        }
        #else
        guard writeSharedICloudSyncEnabled(enabled) else {
            return ["ok": false, "isPro": true, "error": "sharedSettingsWriteFailed"]
        }
        #endif
        os_log(
            .default,
            "iCloud sync write: %{public}@; bundle: %{public}@",
            String(enabled),
            Bundle.main.bundleIdentifier ?? "unknown"
        )
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(),
            iCloudSyncEnabledChangedNotification,
            nil,
            nil,
            true
        )
        #if os(macOS)
        DistributedNotificationCenter.default().post(
            name: Notification.Name("com.ct106.darklight.iCloudSyncEnabledChanged"),
            object: nil,
            userInfo: ["enabled": enabled]
        )
        #endif
        return [
            "ok": true,
            "isPro": true,
            "iCloudSyncEnabled": enabled
        ]
    }

    private func isICloudSyncEnabled() -> Bool {
        #if os(macOS)
        if let enabled = ExtensionICloudSyncState.currentValue() {
            return enabled
        }
        ExtensionICloudSyncState.requestCurrentValue()
        #endif
        sharedSettings.synchronize()
        if let enabled = sharedSettings.object(forKey: iCloudSyncEnabledKey) as? Bool {
            return enabled
        }

        let iCloudStore = NSUbiquitousKeyValueStore.default
        iCloudStore.synchronize()
        guard let enabled = iCloudStore.object(forKey: iCloudSyncEnabledKey) as? Bool else {
            return false
        }
        writeSharedICloudSyncEnabled(enabled)
        return enabled
    }

    private var sharedSettings: UserDefaults {
        UserDefaults(suiteName: sharedSettingsSuiteName)!
    }

    private func readSharedPremiumAccess() -> Bool? {
        sharedSettings.synchronize()
        return sharedSettings.object(forKey: sharedPremiumAccessKey) as? Bool
    }

    @discardableResult
    private func writeSharedICloudSyncEnabled(_ enabled: Bool) -> Bool {
        sharedSettings.set(enabled, forKey: iCloudSyncEnabledKey)
        let didWriteSharedSettings = sharedSettings.synchronize()
        // Keep this legacy value while old iOS/iPadOS builds are supported.
        // Those builds have no App Group channel and read the preference only
        // from iCloud KVS.
        let iCloudStore = NSUbiquitousKeyValueStore.default
        iCloudStore.set(enabled, forKey: iCloudSyncEnabledKey)
        iCloudStore.synchronize()
        return didWriteSharedSettings
    }

    private func openPremiumResponse(context: NSExtensionContext) async -> [String: Any] {
        guard let url = URL(string: "darklight://premium") else {
            return ["ok": false, "error": "invalidURL"]
        }

        #if os(macOS)
        let opened = NSWorkspace.shared.open(url)
        return opened ? ["ok": true] : ["ok": false, "error": "openURLFailed"]
        #else
        return await withCheckedContinuation { continuation in
            context.open(url) { success in
                continuation.resume(returning: success ? ["ok": true] : ["ok": false, "error": "openURLFailed"])
            }
        }
        #endif
    }

    private func hasUnlockedPro() async -> Bool {
        if let hasAccess = readSharedPremiumAccess() {
            return hasAccess
        }
        #if DARK_LIGHT_TEST_PREMIUM
        return true
        #else
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result else {
                continue
            }
            if transaction.productID == proProductIdentifier && transaction.revocationDate == nil {
                return true
            }
        }
        return false
        #endif
    }
}
