import Foundation
import Combine
import StoreKit
import CoreFoundation
import os.log

let proProductIdentifier = "darklight.pro"
let iCloudSettingsKey = "darkLightSettings"
let iCloudSyncEnabledKey = "darkLightICloudSyncEnabled"
private let sharedSettingsSuiteName = "group.com.ct106.darklight"
private let sharedPremiumAccessKey = "darkLightPremiumAccess"
private let iCloudSyncEnabledChangedName = "com.ct106.darklight.iCloudSyncEnabledChanged" as CFString
private let iCloudSyncEnabledChangedNotification = CFNotificationName(
    "com.ct106.darklight.iCloudSyncEnabledChanged" as CFString
)
private let iCloudSyncSetEnabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncSetEnabled" as CFString)
private let iCloudSyncSetDisabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncSetDisabled" as CFString)
private let iCloudSyncStateRequestDarwinNotification = CFNotificationName("com.ct106.darklight.iCloudSyncStateRequest" as CFString)
private let iCloudSyncStateEnabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncStateEnabled" as CFString)
private let iCloudSyncStateDisabledNotification = CFNotificationName("com.ct106.darklight.iCloudSyncStateDisabled" as CFString)
private let iCloudSyncSetRequestNotification = Notification.Name("com.ct106.darklight.iCloudSyncSetRequest")
private let iCloudSyncStateRequestNotification = Notification.Name("com.ct106.darklight.iCloudSyncStateRequest")
private let iCloudSyncStateChangedNotification = Notification.Name("com.ct106.darklight.iCloudSyncStateChanged")
private let iCloudSyncEnabledLocalNotification = Notification.Name("com.ct106.darklight.iCloudSyncEnabledLocal")

@MainActor
final class ProStore: ObservableObject {
    @Published var product: Product?
    #if DARK_LIGHT_TEST_PREMIUM
    @Published var isPro = true
    #else
    @Published var isPro = false
    #endif
    @Published var isLoading = false
    @Published var isPurchasing = false
    @Published var purchaseMessage: String?
    @Published var iCloudSyncEnabled: Bool {
        didSet {
            guard !isApplyingSharedICloudSyncValue else { return }
            Self.writeSharedICloudSyncEnabled(iCloudSyncEnabled)
            CFNotificationCenterPostNotification(
                CFNotificationCenterGetDarwinNotifyCenter(),
                iCloudSyncEnabledChangedNotification,
                nil,
                nil,
                true
            )
            CFNotificationCenterPostNotification(
                CFNotificationCenterGetDarwinNotifyCenter(),
                iCloudSyncEnabled ? iCloudSyncStateEnabledNotification : iCloudSyncStateDisabledNotification,
                nil, nil, true
            )
            Self.broadcastICloudSyncState(iCloudSyncEnabled)
        }
    }

    private static let sharedSettings = UserDefaults(suiteName: sharedSettingsSuiteName)!

    private var transactionUpdatesTask: Task<Void, Never>?
    private var isApplyingSharedICloudSyncValue = false
    private var distributedNotificationObservers: [NSObjectProtocol] = []
    private var localNotificationObserver: NSObjectProtocol?

    init() {
        iCloudSyncEnabled = Self.loadICloudSyncEnabled()
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            Unmanaged.passUnretained(self).toOpaque(),
            { _, observer, _, _, _ in
                guard let observer else { return }
                let proStore = Unmanaged<ProStore>.fromOpaque(observer).takeUnretainedValue()
                Task { @MainActor in
                    proStore.refreshICloudSyncEnabled()
                }
            },
            iCloudSyncEnabledChangedName,
            nil,
            .deliverImmediately
        )
        [iCloudSyncSetEnabledNotification, iCloudSyncSetDisabledNotification, iCloudSyncStateRequestDarwinNotification].forEach { name in
            CFNotificationCenterAddObserver(
                CFNotificationCenterGetDarwinNotifyCenter(),
                Unmanaged.passUnretained(self).toOpaque(),
                { _, observer, name, _, _ in
                    guard let observer, let rawName = name?.rawValue as String? else { return }
                    let store = Unmanaged<ProStore>.fromOpaque(observer).takeUnretainedValue()
                    Task { @MainActor in
                        if rawName == "com.ct106.darklight.iCloudSyncSetEnabled" { store.iCloudSyncEnabled = true }
                        else if rawName == "com.ct106.darklight.iCloudSyncSetDisabled" { store.iCloudSyncEnabled = false }
                        else if rawName == "com.ct106.darklight.iCloudSyncStateRequest" {
                            CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), store.iCloudSyncEnabled ? iCloudSyncStateEnabledNotification : iCloudSyncStateDisabledNotification, nil, nil, true)
                        }
                    }
                }, name.rawValue, nil, .deliverImmediately
            )
        }
        #if os(macOS)
        let setRequestObserver = DistributedNotificationCenter.default().addObserver(
            forName: iCloudSyncSetRequestNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let enabled = notification.userInfo?["enabled"] as? Bool else { return }
            os_log(.default, "iCloud sync App received set request: %{public}@", String(enabled))
            Task { @MainActor in
                guard let self else { return }
                if self.iCloudSyncEnabled != enabled {
                    self.iCloudSyncEnabled = enabled
                } else {
                    Self.broadcastICloudSyncState(enabled)
                }
            }
        }
        let stateRequestObserver = DistributedNotificationCenter.default().addObserver(
            forName: iCloudSyncStateRequestNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            os_log(.default, "iCloud sync App received state request")
            Task { @MainActor in
                guard let self else { return }
                Self.broadcastICloudSyncState(self.iCloudSyncEnabled)
            }
        }
        distributedNotificationObservers = [setRequestObserver, stateRequestObserver]
        #endif
        transactionUpdatesTask = listenForTransactionUpdates()
        localNotificationObserver = NotificationCenter.default.addObserver(
            forName: iCloudSyncEnabledLocalNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let enabled = notification.userInfo?["enabled"] as? Bool else { return }
            Task { @MainActor in
                guard let self, self.iCloudSyncEnabled != enabled else { return }
                self.isApplyingSharedICloudSyncValue = true
                self.iCloudSyncEnabled = enabled
                self.isApplyingSharedICloudSyncValue = false
            }
        }
        Task {
            await refresh()
        }
    }

    private static func loadICloudSyncEnabled() -> Bool {
        sharedSettings.synchronize()
        if let enabled = sharedSettings.object(forKey: iCloudSyncEnabledKey) as? Bool {
            return enabled
        }

        // One-time migration of values written by versions that stored this
        // device-local preference in iCloud KVS.
        let iCloudStore = NSUbiquitousKeyValueStore.default
        iCloudStore.synchronize()
        guard let enabled = iCloudStore.object(forKey: iCloudSyncEnabledKey) as? Bool else {
            return false
        }
        writeSharedICloudSyncEnabled(enabled)
        return enabled
    }

    private static func readSharedICloudSyncEnabled() -> Bool? {
        sharedSettings.synchronize()
        return sharedSettings.object(forKey: iCloudSyncEnabledKey) as? Bool
    }

    private static func writeSharedICloudSyncEnabled(_ enabled: Bool) {
        sharedSettings.set(enabled, forKey: iCloudSyncEnabledKey)
        sharedSettings.synchronize()
        // iPadOS builds prior to the App Group implementation read this key.
        let iCloudStore = NSUbiquitousKeyValueStore.default
        iCloudStore.set(enabled, forKey: iCloudSyncEnabledKey)
        iCloudStore.synchronize()
        os_log(.default, "iCloud sync app write: %{public}@", String(enabled))
    }

    private static func writeSharedPremiumAccess(_ hasAccess: Bool) {
        sharedSettings.set(hasAccess, forKey: sharedPremiumAccessKey)
        sharedSettings.synchronize()
    }

    func refreshICloudSyncEnabled() {
        let enabled = Self.loadICloudSyncEnabled()
        if enabled != iCloudSyncEnabled {
            isApplyingSharedICloudSyncValue = true
            iCloudSyncEnabled = enabled
            isApplyingSharedICloudSyncValue = false
        }
    }

    deinit {
        if let localNotificationObserver {
            NotificationCenter.default.removeObserver(localNotificationObserver)
        }
        #if os(macOS)
        distributedNotificationObservers.forEach { DistributedNotificationCenter.default().removeObserver($0) }
        #endif
        CFNotificationCenterRemoveObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            Unmanaged.passUnretained(self).toOpaque(),
            CFNotificationName("com.ct106.darklight.iCloudSyncEnabledChanged" as CFString),
            nil
        )
        transactionUpdatesTask?.cancel()
    }

    func refresh() async {
        await refreshEntitlements()
        await loadProductIfNeeded()
    }

    private func refreshEntitlements() async {
        isPro = await Self.hasUnlockedPro()
        Self.writeSharedPremiumAccess(isPro)
    }

    // StoreKit may return an empty array without throwing. Retrying from the
    // Premium sheet keeps a temporary storefront/network error recoverable.
    func loadProductIfNeeded() async {
        guard !isPro, product == nil, !isLoading else { return }
        #if !DARK_LIGHT_TEST_PREMIUM
        isLoading = true
        defer { isLoading = false }
        AptabaseAnalytics.shared.trackEvent(.premium_product_load_started)
        do {
            product = try await Product.products(for: [proProductIdentifier]).first
            AptabaseAnalytics.shared.trackEvent(product == nil ? .premium_product_unavailable : .premium_product_loaded)
        } catch {
            product = nil
            AptabaseAnalytics.shared.trackEvent(.premium_product_load_failed)
        }
        #endif
    }

    private static func broadcastICloudSyncState(_ enabled: Bool) {
        os_log(.default, "iCloud sync App broadcast state: %{public}@", String(enabled))
        NotificationCenter.default.post(
            name: iCloudSyncEnabledLocalNotification,
            object: nil,
            userInfo: ["enabled": enabled]
        )
        #if os(macOS)
        DistributedNotificationCenter.default().post(
            name: iCloudSyncStateChangedNotification,
            object: nil,
            userInfo: ["enabled": enabled]
        )
        #endif
    }

    static func setICloudSyncEnabledFromExtension(_ enabled: Bool) {
        sharedSettings.set(enabled, forKey: iCloudSyncEnabledKey)
        sharedSettings.synchronize()
        broadcastICloudSyncState(enabled)
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(),
            iCloudSyncEnabledChangedNotification,
            nil,
            nil,
            true
        )
    }

    func purchase() async {
        guard !isPurchasing, !isPro else { return }
        guard let product else {
            AptabaseAnalytics.shared.trackEvent(.purchase_unavailable)
            purchaseMessage = "purchaseUnavailable"
            return
        }

        AptabaseAnalytics.shared.trackEvent(.purchase_started)
        purchaseMessage = nil
        isPurchasing = true
        defer { isPurchasing = false }

        do {
            let result = try await product.purchase()
            switch result {
            case .success(let verification):
                let transaction = try checkVerified(verification)
                await transaction.finish()
                await refreshEntitlements()
                purchaseMessage = isPro ? "purchaseUnlocked" : "purchaseIncomplete"
                AptabaseAnalytics.shared.trackEvent(isPro ? .purchase_succeeded : .purchase_incomplete)
            case .userCancelled:
                AptabaseAnalytics.shared.trackEvent(.purchase_cancelled)
                purchaseMessage = nil
            case .pending:
                AptabaseAnalytics.shared.trackEvent(.purchase_pending)
                purchaseMessage = "purchasePending"
            @unknown default:
                AptabaseAnalytics.shared.trackEvent(.purchase_incomplete)
                purchaseMessage = "purchaseIncomplete"
            }
        } catch {
            AptabaseAnalytics.shared.trackEvent(.purchase_failed)
            purchaseMessage = "purchaseFailed"
        }
    }

    func restore() async {
        guard !isPurchasing else { return }
        AptabaseAnalytics.shared.trackEvent(.restore_started)
        purchaseMessage = nil
        isPurchasing = true
        defer { isPurchasing = false }

        do {
            try await AppStore.sync()
            await refreshEntitlements()
            purchaseMessage = isPro ? "purchaseRestored" : "purchaseNotFound"
            AptabaseAnalytics.shared.trackEvent(isPro ? .restore_succeeded : .restore_not_found)
        } catch {
            AptabaseAnalytics.shared.trackEvent(.restore_failed)
            purchaseMessage = "restoreFailed"
        }
    }

    static func hasUnlockedPro() async -> Bool {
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

    private func listenForTransactionUpdates() -> Task<Void, Never> {
        Task {
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result else {
                    continue
                }
                await transaction.finish()
                await self.refresh()
            }
        }
    }

    private func checkVerified<T>(_ result: VerificationResult<T>) throws -> T {
        switch result {
        case .verified(let safe):
            return safe
        case .unverified:
            throw StoreError.failedVerification
        }
    }

    enum StoreError: Error {
        case failedVerification
    }
}
