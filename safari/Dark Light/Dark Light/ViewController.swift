import Foundation
import SwiftUI
import Combine
import SafariServices
import StoreKit
import WebKit

let extensionBundleIdentifier = "com.ct106.darklight.Extension"
let safariBundleIdentifier = "com.apple.Safari" // only used on mac
let openPremiumNotification = Notification.Name("DarkLightOpenPremium")
let interfaceLanguageDidChangeNotification = Notification.Name("DarkLightInterfaceLanguageDidChange")
let interfaceLanguageDefaultsKey = "DarkLight.interfaceLanguage"

enum PremiumDeepLink {
    private static var pendingOpenPremium = false

    static func handlesPremiumURL(_ urls: [URL]) -> Bool {
        urls.contains { $0.scheme == "darklight" && $0.host == "premium" }
    }

    static func requestOpenPremium() {
        DispatchQueue.main.async {
            pendingOpenPremium = true
            NotificationCenter.default.post(name: openPremiumNotification, object: nil)
        }
    }

    static func consumePendingOpenPremium() -> Bool {
        guard pendingOpenPremium else {
            return false
        }
        pendingOpenPremium = false
        return true
    }
}

// MARK: - Localization Strings
let localizedStrings: [String: [String: String]] = [
    "en": [
        "pageTitle": "Dark Light",
        "appIconAlt": "Dark Light Icon",
        "heroTitle": "Dark Light",
        "heroIntro": "Dark Light lets you control website appearance: Follow System, Preserve Site Design, Force Dark, or Force Light. On macOS, experimental App Theme Control helps selected apps without automatic light and dark themes.",
        "macUsageTitle": "How to enable on Mac",
        "macStep1": "Open Safari.",
        "macStep2": "Enable Dark Light in Safari Extensions Preferences.",
        "macStep3": "Click \"Always Allow on Every Website\".",
        "iphoneUsageTitle": "How to enable on iPhone",
        "ipadUsageTitle": "How to enable on iPad",
        "iosUsageTitle": "How to enable on iOS",
        "iosStep1": "Tap the button below to open App Settings.",
        "iosStep2": "In the list, find and tap Safari > Extensions.",
        "iosStep3": "Tap Dark Light and toggle it On.",
        "iosStep4": "Tap \"All Websites\" and select \"Allow\".",
        "statusUnknownSettings": "Dark Light is ready to be enabled.",
        "statusOnSettings": "Dark Light is enabled and ready to use in Safari.",
        "statusOffIOS": "Dark Light is currently disabled in Safari. You can turn it on in Settings.",
        "statusUnknownPreferences": "Dark Light is ready to be enabled.",
        "enableInSafariSettingsMac": "Open Safari > Settings > Extensions and turn on Dark Light.",
        "statusOnPreferences": "Dark Light is enabled and ready to use in Safari.",
        "statusOffMac": "Dark Light is currently disabled in Safari. You can turn it on in Preferences.",
        "proTitle": "Dark Light Premium",
        "proIntro": "Unlock more ways to control your web appearance.",
        "premiumFeatureModes": "Switch automatically by your own schedule.",
        "premiumFeatureThemes": "Choose pure black, soft dark or warm dark themes; adjust brightness, contrast and warmth for each website.",
        "premiumThemeOLED": "Pure black",
        "premiumThemeSoft": "Soft dark",
        "premiumThemeWarm": "Warm dark",
        "premiumFeatureRules": "Keep a rule for every website, beyond the 3 free rules.",
        "premiumFeatureImportExport": "Back up your rules and transfer them to another device.",
        "premiumFeatureICloud": "Keep website rules in sync across Safari devices with iCloud.",
        "proUnlocked": "Premium is unlocked.",
        "proLocked": "One-time purchase · No subscription",
        "premiumFeatureMacApps": "Set themes for unlimited Mac apps and switch by time (experimental).",
        "proPriceLoading": "Loading price…",
        "proPriceRetry": "Retry loading price",
        "purchaseUnavailable": "The App Store price is unavailable. Try again.",
        "purchaseUnlocked": "Premium is unlocked.",
        "purchasePending": "Purchase pending Apple approval.",
        "purchaseIncomplete": "Purchase did not complete. Try again or restore purchases.",
        "purchaseFailed": "Purchase failed. Please try again.",
        "purchaseRestored": "Purchases restored.",
        "purchaseNotFound": "No Premium purchase was found.",
        "restoreFailed": "Restore failed. Please try again.",
        "proPriceUnavailable": "Purchase unavailable",
        "buyPro": "Buy Premium",
        "restorePurchases": "Restore Purchases",
        "iCloudSync": "iCloud Sync",
        "iCloudSyncDetail": "Sync site rules across your Safari devices with iCloud.",
        "openingSafariExtensions": "Opening Safari extension settings...",
        "safariExtensionsOpenRequested": "Safari extension settings were requested. Check Safari Settings > Extensions.",
        "safariExtensionsOpenFailed": "Could not open Safari extension settings.",
        "openPreferencesIOS": "Open Apps Settings",
        "openPreferencesMac": "Open Safari Extensions",
        "openSafari": "Open Safari"
    ],
    "zh": [
        "pageTitle": "暗光",
        "appIconAlt": "暗光图标",
        "heroTitle": "暗光",
        "heroIntro": "暗光让你掌控网页外观：跟随系统外观、维持网站设计、强制深色或强制浅色。macOS 上的应用主题控制作为实验性功能，面向没有自动适配深浅色主题的选定应用。",
        "macUsageTitle": "在 Mac 上如何开启",
        "macStep1": "打开 Safari。",
        "macStep2": "在 Safari 的扩展偏好设置中勾选暗光。",
        "macStep3": "点击“在每个网站上始终允许”。",
        "iphoneUsageTitle": "在 iPhone 上如何开启",
        "ipadUsageTitle": "在 iPad 上如何开启",
        "iosUsageTitle": "在 iOS 上如何开启",
        "iosStep1": "点击下方按钮打开 Apps 设置。",
        "iosStep2": "在列表中找到并进入 Safari 浏览器 > 扩展。",
        "iosStep3": "点击“暗光”并将其开关打开。",
        "iosStep4": "点击“所有网站”，选择“允许”。",
        "statusUnknownSettings": "暗光已准备好开启。",
        "statusOnSettings": "暗光已在 Safari 中启用，可以直接使用。",
        "statusOffIOS": "暗光当前处于关闭状态。你可以在设置中启用它。",
        "statusUnknownPreferences": "暗光已准备好开启。",
        "enableInSafariSettingsMac": "请在 Safari 浏览器 > 设置 > 扩展中勾选“暗光”。",
        "statusOnPreferences": "暗光已在 Safari 中启用，可以直接使用。",
        "statusOffMac": "暗光当前处于关闭状态。你可以在偏好设置中启用它。",
        "proTitle": "暗光高级版",
        "proIntro": "解锁更多网页外观控制方式。",
        "premiumFeatureModes": "按自定义时间自动切换网页深浅色。",
        "premiumFeatureThemes": "纯黑、柔和深色及暖色主题，按网站独立调整亮度、对比度和暖色调。",
        "premiumThemeOLED": "纯黑",
        "premiumThemeSoft": "柔和深色",
        "premiumThemeWarm": "暖色深色",
        "premiumFeatureRules": "突破免费版 3 条规则限制，为每个网站保留所需外观。",
        "premiumFeatureImportExport": "备份规则，轻松转移到其他设备。",
        "premiumFeatureICloud": "通过 iCloud 在 Safari 设备间自动同步网站规则。",
        "proUnlocked": "高级版已解锁。",
        "proLocked": "一次购买，无需订阅",
        "premiumFeatureMacApps": "为无限个 Mac 应用设置主题，并按时间自动切换（实验性）。",
        "proPriceLoading": "正在加载价格…",
        "proPriceRetry": "重新加载价格",
        "purchaseUnavailable": "暂时无法获取 App Store 价格，请重试。",
        "purchaseUnlocked": "高级版已解锁。",
        "purchasePending": "购买正在等待 Apple 确认。",
        "purchaseIncomplete": "购买未完成，请重试或恢复购买。",
        "purchaseFailed": "购买失败，请重试。",
        "purchaseRestored": "购买已恢复。",
        "purchaseNotFound": "未找到高级版购买记录。",
        "restoreFailed": "恢复购买失败，请重试。",
        "proPriceUnavailable": "暂不可购买",
        "buyPro": "购买高级版",
        "restorePurchases": "恢复购买",
        "iCloudSync": "iCloud 同步",
        "iCloudSyncDetail": "通过 iCloud 在你的 Safari 设备之间同步网站规则。",
        "openingSafariExtensions": "正在打开 Safari 扩展设置...",
        "safariExtensionsOpenRequested": "已请求打开 Safari 扩展设置。请查看 Safari 设置 > 扩展。",
        "safariExtensionsOpenFailed": "无法打开 Safari 扩展设置。",
        "openPreferencesIOS": "打开 Apps 设置",
        "openPreferencesMac": "打开 Safari 扩展设置",
        "openSafari": "打开 Safari"
    ],
    "ja": [
        "pageTitle": "Dark Light",
        "appIconAlt": "Dark Light アイコン",
        "heroTitle": "Dark Light",
        "heroIntro": "Dark Light ではウェブサイトの外観を管理できます。システムに従う、サイトデザインを維持、強制ダーク、強制ライトを選択できます。macOS では、ライト／ダーク表示に自動対応しないアプリ向けの実験的なアプリテーマ管理も利用できます。",
        "macUsageTitle": "Macでの有効化方法",
        "macStep1": "Safariを開きます。",
        "macStep2": "Safariの機能拡張環境設定でDark Lightを有効にします。",
        "macStep3": "「すべてのWebサイトで常に許可」をクリックします。",
        "iphoneUsageTitle": "iPhoneでの有効化方法",
        "ipadUsageTitle": "iPadでの有効化方法",
        "iosUsageTitle": "iOSでの有効化方法",
        "iosStep1": "下のボタンをタップして「設定」アプリを開きます。",
        "iosStep2": "リストで「Safari」>「拡張機能」を見つけてタップします。",
        "iosStep3": "「Dark Light」をタップしてオンにします。",
        "iosStep4": "「すべてのWebサイト」をタップして「許可」を選択します。",
        "statusUnknownSettings": "Dark Lightを有効にする準備ができました。",
        "statusOnSettings": "Dark LightはSafariで有効になっており、すぐに使用できます。",
        "statusOffIOS": "Dark Lightは現在Safariで無効になっています。設定で有効にすることができます。",
        "statusUnknownPreferences": "Dark Lightを有効にする準備ができました。",
        "enableInSafariSettingsMac": "Safari > 設定 > 機能拡張 で Dark Light をオンにしてください。",
        "statusOnPreferences": "Dark LightはSafariで有効になっており、すぐに使用できます。",
        "statusOffMac": "Dark Lightは現在Safariで無効になっています。環境設定で有効にすることができます。",
        "proTitle": "Dark Light Premium",
        "proIntro": "ウェブの表示をもっと自由に。",
        "premiumFeatureModes": "設定した時刻に合わせて自動切替。",
        "premiumFeatureThemes": "漆黒、ソフトダーク、暖色ダーク。サイトごとに明るさ、コントラスト、暖色を調整。",
        "premiumThemeOLED": "漆黒",
        "premiumThemeSoft": "ソフトダーク",
        "premiumThemeWarm": "暖色ダーク",
        "premiumFeatureRules": "無料版の3件を超えて、サイトごとのルールを保存。",
        "premiumFeatureImportExport": "ルールをバックアップし、別のデバイスに移行。",
        "premiumFeatureICloud": "iCloudでSafariデバイス間のサイトルールを同期。",
        "proUnlocked": "Premiumはロック解除済みです。",
        "proLocked": "買い切り・サブスクリプション不要",
        "premiumFeatureMacApps": "Macアプリのテーマを無制限に設定し、時刻に合わせて切替（実験的）。",
        "proPriceLoading": "価格を読み込み中…",
        "proPriceRetry": "価格を再読み込み",
        "purchaseUnavailable": "App Storeの価格を取得できません。再試行してください。",
        "purchaseUnlocked": "Premiumが解除されました。",
        "purchasePending": "Appleの承認待ちです。",
        "purchaseIncomplete": "購入が完了しませんでした。再試行するか購入を復元してください。",
        "purchaseFailed": "購入に失敗しました。再試行してください。",
        "purchaseRestored": "購入を復元しました。",
        "purchaseNotFound": "Premiumの購入が見つかりませんでした。",
        "restoreFailed": "復元に失敗しました。再試行してください。",
        "proPriceUnavailable": "購入できません",
        "buyPro": "Premiumを購入",
        "restorePurchases": "購入を復元",
        "iCloudSync": "iCloud同期",
        "iCloudSyncDetail": "iCloudでSafariデバイス間のサイトルールを同期します。",
        "openPreferencesIOS": "設定アプリを開く",
        "openPreferencesMac": "Safari機能拡張を開く",
        "openSafari": "Safariを開く"
    ],
    "ko": [
        "pageTitle": "Dark Light",
        "appIconAlt": "Dark Light 아이콘",
        "heroTitle": "Dark Light",
        "heroIntro": "Dark Light는 웹사이트의 모양을 관리합니다. 시스템 따르기, 사이트 디자인 유지, 다크 강제 또는 라이트 강제를 선택할 수 있습니다. macOS에서는 밝은색과 어두운색 테마에 자동으로 맞춰 전환되지 않는 앱을 위한 실험 기능인 앱 테마 제어도 사용할 수 있습니다.",
        "macUsageTitle": "Mac에서 활성화하는 방법",
        "macStep1": "Safari를 엽니다.",
        "macStep2": "Safari 확장 프로그램 환경설정에서 Dark Light를 활성화합니다.",
        "macStep3": "\"모든 웹사이트에서 항상 허용\"을 클릭합니다.",
        "iphoneUsageTitle": "iPhone에서 활성화하는 방법",
        "ipadUsageTitle": "iPad에서 활성화하는 방법",
        "iosUsageTitle": "iOS에서 활성화하는 방법",
        "iosStep1": "아래 버튼을 탭하여 설정 앱을 엽니다.",
        "iosStep2": "목록에서 Safari > 확장 프로그램을 찾아 탭합니다.",
        "iosStep3": "Dark Light를 탭하고 켭니다.",
        "iosStep4": "\"모든 웹사이트\"를 탭하고 \"허용\"을 선택합니다.",
        "statusUnknownSettings": "Dark Light를 활성화할 준비가 되었습니다.",
        "statusOnSettings": "Dark Light가 Safari에서 활성화되어 바로 사용할 수 있습니다.",
        "statusOffIOS": "Dark Light가 현재 Safari에서 비활성화되어 있습니다. 설정에서 켤 수 있습니다.",
        "statusUnknownPreferences": "Dark Light를 활성화할 준비가 되었습니다.",
        "enableInSafariSettingsMac": "Safari > 설정 > 확장 프로그램에서 Dark Light를 켜세요.",
        "statusOnPreferences": "Dark Light가 Safari에서 활성화되어 바로 사용할 수 있습니다.",
        "statusOffMac": "Dark Light가 현재 Safari에서 비활성화되어 있습니다. 환경설정에서 켤 수 있습니다.",
        "proTitle": "Dark Light Premium",
        "proIntro": "웹 화면을 더 자유롭게 제어하세요.",
        "premiumFeatureModes": "지정한 시간에 자동 전환하세요.",
        "premiumFeatureThemes": "완전한 검정, 부드러운 어두운 테마, 따뜻한 어두운 테마. 사이트별 밝기, 대비, 따뜻함 조정.",
        "premiumThemeOLED": "완전한 검정",
        "premiumThemeSoft": "부드러운 어두움",
        "premiumThemeWarm": "따뜻한 어두움",
        "premiumFeatureRules": "무료 규칙 3개 제한 없이 사이트별 규칙을 저장하세요.",
        "premiumFeatureImportExport": "규칙을 백업하고 다른 기기로 옮기세요.",
        "premiumFeatureICloud": "iCloud로 Safari 기기 간 사이트 규칙을 동기화하세요.",
        "proUnlocked": "Premium이 잠금 해제되었습니다.",
        "proLocked": "일회성 구매 · 구독 없음",
        "premiumFeatureMacApps": "Mac 앱 테마를 무제한으로 설정하고 시간에 맞춰 전환하세요(실험적).",
        "proPriceLoading": "가격 불러오는 중…",
        "proPriceRetry": "가격 다시 불러오기",
        "purchaseUnavailable": "App Store 가격을 불러올 수 없습니다. 다시 시도하세요.",
        "purchaseUnlocked": "Premium이 잠금 해제되었습니다.",
        "purchasePending": "Apple의 승인을 기다리고 있습니다.",
        "purchaseIncomplete": "구매가 완료되지 않았습니다. 다시 시도하거나 구매를 복원하세요.",
        "purchaseFailed": "구매에 실패했습니다. 다시 시도하세요.",
        "purchaseRestored": "구매가 복원되었습니다.",
        "purchaseNotFound": "Premium 구매 내역이 없습니다.",
        "restoreFailed": "복원에 실패했습니다. 다시 시도하세요.",
        "proPriceUnavailable": "구매할 수 없음",
        "buyPro": "Premium 구매",
        "restorePurchases": "구매 복원",
        "iCloudSync": "iCloud 동기화",
        "iCloudSyncDetail": "iCloud로 Safari 기기 간 사이트 규칙을 동기화합니다.",
        "openPreferencesIOS": "설정 앱 열기",
        "openPreferencesMac": "Safari 확장 프로그램 열기",
        "openSafari": "Safari 열기"
    ],
    "es": [
        "pageTitle": "Dark Light",
        "appIconAlt": "Icono de Dark Light",
        "heroTitle": "Dark Light",
        "heroIntro": "Dark Light controla la apariencia de los sitios web: seguir el sistema, conservar el diseño, forzar oscuro o forzar claro. En macOS, el control experimental de tema de apps ayuda a las apps seleccionadas que no se adaptan automáticamente a los temas claro y oscuro.",
        "macUsageTitle": "Cómo habilitar en Mac",
        "macStep1": "Abre Safari.",
        "macStep2": "Habilita Dark Light en las Preferencias de Extensiones de Safari.",
        "macStep3": "Haz clic en \"Permitir siempre en todos los sitios web\".",
        "iphoneUsageTitle": "Cómo habilitar en iPhone",
        "ipadUsageTitle": "Cómo habilitar en iPad",
        "iosUsageTitle": "Cómo habilitar en iOS",
        "iosStep1": "Toca el botón a continuación para abrir Configuración.",
        "iosStep2": "En la lista, busca y toca Safari > Extensiones.",
        "iosStep3": "Toca Dark Light y actívalo.",
        "iosStep4": "Toca \"Todos los sitios web\" y selecciona \"Permitir\".",
        "statusUnknownSettings": "Dark Light está listo para ser habilitado.",
        "statusOnSettings": "Dark Light está habilitado y listo para usarse en Safari.",
        "statusOffIOS": "Dark Light está actualmente deshabilitado en Safari. Puedes activarlo en Configuración.",
        "statusUnknownPreferences": "Dark Light está listo para ser habilitado.",
        "enableInSafariSettingsMac": "Abre Safari > Ajustes > Extensiones y activa Dark Light.",
        "statusOnPreferences": "Dark Light está habilitado y listo para usarse en Safari.",
        "statusOffMac": "Dark Light está actualmente deshabilitado en Safari. Puedes activarlo en Preferencias.",
        "proTitle": "Dark Light Premium",
        "proIntro": "Desbloquea más opciones para controlar la apariencia web.",
        "premiumFeatureModes": "Cambia automáticamente según tu horario.",
        "premiumFeatureThemes": "Negro puro, oscuro suave y oscuro cálido; ajusta el brillo, contraste y calidez por sitio.",
        "premiumThemeOLED": "Negro puro",
        "premiumThemeSoft": "Oscuro suave",
        "premiumThemeWarm": "Oscuro cálido",
        "premiumFeatureRules": "Supera el límite de 3 reglas gratuitas y guarda reglas para cada sitio.",
        "premiumFeatureImportExport": "Haz copias de seguridad de tus reglas y llévalas a otro dispositivo.",
        "premiumFeatureICloud": "Sincroniza las reglas entre dispositivos Safari con iCloud.",
        "proUnlocked": "Premium está desbloqueado.",
        "proLocked": "Pago único · Sin suscripción",
        "premiumFeatureMacApps": "Configura temas para apps Mac sin límite y cambia por horario (experimental).",
        "proPriceLoading": "Cargando precio…",
        "proPriceRetry": "Volver a cargar el precio",
        "purchaseUnavailable": "El precio de App Store no está disponible. Inténtalo de nuevo.",
        "purchaseUnlocked": "Premium desbloqueado.",
        "purchasePending": "Compra pendiente de aprobación de Apple.",
        "purchaseIncomplete": "Compra sin completar. Reintenta o restaura compras.",
        "purchaseFailed": "No se pudo comprar. Inténtalo de nuevo.",
        "purchaseRestored": "Compras restauradas.",
        "purchaseNotFound": "No se encontró una compra Premium.",
        "restoreFailed": "No se pudo restaurar. Inténtalo de nuevo.",
        "proPriceUnavailable": "Compra no disponible",
        "buyPro": "Comprar Premium",
        "restorePurchases": "Restaurar compras",
        "iCloudSync": "Sincronización de iCloud",
        "iCloudSyncDetail": "Sincroniza reglas de sitios entre tus dispositivos Safari con iCloud.",
        "openPreferencesIOS": "Abrir Configuración",
        "openPreferencesMac": "Abrir extensiones de Safari",
        "openSafari": "Abrir Safari"
    ],
    "fr": [
        "pageTitle": "Dark Light",
        "appIconAlt": "Icône Dark Light",
        "heroTitle": "Dark Light",
        "heroIntro": "Dark Light gère l’apparence des sites web : Suivre le système, Conserver le design, Forcer sombre ou Forcer clair. Sur macOS, le contrôle expérimental du thème des apps aide les apps sélectionnées qui ne s’adaptent pas automatiquement aux thèmes clair et sombre.",
        "macUsageTitle": "Comment activer sur Mac",
        "macStep1": "Ouvrez Safari.",
        "macStep2": "Activez Dark Light dans les Préférences des extensions Safari.",
        "macStep3": "Cliquez sur \"Toujours autoriser sur tous les sites Web\".",
        "iphoneUsageTitle": "Comment activer sur iPhone",
        "ipadUsageTitle": "Comment activer sur iPad",
        "iosUsageTitle": "Comment activer sur iOS",
        "iosStep1": "Touchez le bouton ci-dessous pour ouvrir les Réglages.",
        "iosStep2": "Dans la liste, trouvez et touchez Safari > Extensions.",
        "iosStep3": "Touchez Dark Light et activez-le.",
        "iosStep4": "Touchez \"Tous les sites Web\" et sélectionnez \"Autoriser\".",
        "statusUnknownSettings": "Dark Light est prêt à être activé.",
        "statusOnSettings": "Dark Light est activé et prêt à être utilisé dans Safari.",
        "statusOffIOS": "Dark Light est actuellement désactivé dans Safari. Vous pouvez l\'activer dans les Réglages.",
        "statusUnknownPreferences": "Dark Light est prêt à être activé.",
        "enableInSafariSettingsMac": "Ouvrez Safari > Réglages > Extensions et activez Dark Light.",
        "statusOnPreferences": "Dark Light est activé et prêt à être utilisé dans Safari.",
        "statusOffMac": "Dark Light est actuellement désactivé dans Safari. Vous pouvez l\'activer dans les Préférences.",
        "proTitle": "Dark Light Premium",
        "proIntro": "Débloquez davantage de réglages d’apparence web.",
        "premiumFeatureModes": "Changez automatiquement selon votre horaire.",
        "premiumFeatureThemes": "Noir pur, sombre doux et sombre chaud ; ajustez la luminosité, le contraste et la chaleur par site.",
        "premiumThemeOLED": "Noir pur",
        "premiumThemeSoft": "Sombre doux",
        "premiumThemeWarm": "Sombre chaud",
        "premiumFeatureRules": "Dépassez les 3 règles gratuites et enregistrez une règle pour chaque site.",
        "premiumFeatureImportExport": "Sauvegardez vos règles et transférez-les vers un autre appareil.",
        "premiumFeatureICloud": "Synchronisez vos règles entre appareils Safari avec iCloud.",
        "proUnlocked": "Premium est débloqué.",
        "proLocked": "Achat unique · Sans abonnement",
        "premiumFeatureMacApps": "Thèmes illimités pour les apps Mac et changement selon l’heure (expérimental).",
        "proPriceLoading": "Chargement du prix…",
        "proPriceRetry": "Recharger le prix",
        "purchaseUnavailable": "Le prix App Store est indisponible. Réessayez.",
        "purchaseUnlocked": "Premium est débloqué.",
        "purchasePending": "Achat en attente de validation Apple.",
        "purchaseIncomplete": "Achat non terminé. Réessayez ou restaurez vos achats.",
        "purchaseFailed": "Échec de l’achat. Réessayez.",
        "purchaseRestored": "Achats restaurés.",
        "purchaseNotFound": "Aucun achat Premium trouvé.",
        "restoreFailed": "Échec de la restauration. Réessayez.",
        "proPriceUnavailable": "Achat indisponible",
        "buyPro": "Acheter Premium",
        "restorePurchases": "Restaurer les achats",
        "iCloudSync": "Synchronisation iCloud",
        "iCloudSyncDetail": "Synchronisez les règles de site entre vos appareils Safari avec iCloud.",
        "openPreferencesIOS": "Ouvrir les Réglages",
        "openPreferencesMac": "Ouvrir les extensions Safari",
        "openSafari": "Ouvrir Safari"
    ],
    "de": [
        "pageTitle": "Dark Light",
        "appIconAlt": "Dark Light Symbol",
        "heroTitle": "Dark Light",
        "heroIntro": "Dark Light verwaltet das Erscheinungsbild von Websites: System folgen, Website-Design beibehalten, Dunkel erzwingen oder Hell erzwingen. Unter macOS hilft die experimentelle App-Themensteuerung ausgewählten Apps, die sich nicht automatisch an helle und dunkle Themes anpassen.",
        "macUsageTitle": "Wie man es auf dem Mac aktiviert",
        "macStep1": "Öffnen Sie Safari.",
        "macStep2": "Aktivieren Sie Dark Light in den Safari-Erweiterungseinstellungen.",
        "macStep3": "Klicken Sie auf \"Auf jeder Website immer zulassen\".",
        "iphoneUsageTitle": "Wie man es auf dem iPhone aktiviert",
        "ipadUsageTitle": "Wie man es auf dem iPad aktiviert",
        "iosUsageTitle": "Wie man es auf iOS aktiviert",
        "iosStep1": "Tippen Sie auf die Schaltfläche unten, um die Einstellungen zu öffnen.",
        "iosStep2": "Suchen und tippen Sie in der Liste auf Safari > Erweiterungen.",
        "iosStep3": "Tippen Sie auf Dark Light und schalten Sie es ein.",
        "iosStep4": "Tippen Sie auf \"Alle Websites\" und wählen Sie \"Zulassen\".",
        "statusUnknownSettings": "Dark Light kann jetzt aktiviert werden.",
        "statusOnSettings": "Dark Light ist in Safari aktiviert und einsatzbereit.",
        "statusOffIOS": "Dark Light ist derzeit in Safari deaktiviert. Sie können es in den Einstellungen einschalten.",
        "statusUnknownPreferences": "Dark Light kann jetzt aktiviert werden.",
        "enableInSafariSettingsMac": "Öffne Safari > Einstellungen > Erweiterungen und aktiviere Dark Light.",
        "statusOnPreferences": "Dark Light ist in Safari aktiviert und einsatzbereit.",
        "statusOffMac": "Dark Light ist derzeit in Safari deaktiviert. Sie können es in den Einstellungen einschalten.",
        "proTitle": "Dark Light Premium",
        "proIntro": "Mehr Möglichkeiten zur Steuerung des Website-Erscheinungsbilds.",
        "premiumFeatureModes": "Automatisch nach deinem Zeitplan wechseln.",
        "premiumFeatureThemes": "Reines Schwarz, sanft dunkles und warm dunkles Design; Helligkeit, Kontrast und Wärme je Website ändern.",
        "premiumThemeOLED": "Reines Schwarz",
        "premiumThemeSoft": "Sanft dunkel",
        "premiumThemeWarm": "Warm dunkel",
        "premiumFeatureRules": "Speichere Regeln für jede Website, über die 3 kostenlosen Regeln hinaus.",
        "premiumFeatureImportExport": "Sichere Regeln und übertrage sie auf andere Geräte.",
        "premiumFeatureICloud": "Synchronisiere Website-Regeln über iCloud auf Safari-Geräten.",
        "proUnlocked": "Premium ist freigeschaltet.",
        "proLocked": "Einmalkauf · Kein Abo",
        "premiumFeatureMacApps": "Designs für unbegrenzt viele Mac-Apps und zeitgesteuerter Wechsel (experimentell).",
        "proPriceLoading": "Preis wird geladen…",
        "proPriceRetry": "Preis erneut laden",
        "purchaseUnavailable": "App-Store-Preis nicht verfügbar. Bitte erneut versuchen.",
        "purchaseUnlocked": "Premium ist freigeschaltet.",
        "purchasePending": "Kauf wartet auf Bestätigung durch Apple.",
        "purchaseIncomplete": "Kauf nicht abgeschlossen. Erneut versuchen oder Käufe wiederherstellen.",
        "purchaseFailed": "Kauf fehlgeschlagen. Bitte erneut versuchen.",
        "purchaseRestored": "Käufe wiederhergestellt.",
        "purchaseNotFound": "Kein Premium-Kauf gefunden.",
        "restoreFailed": "Wiederherstellung fehlgeschlagen. Bitte erneut versuchen.",
        "proPriceUnavailable": "Kauf nicht verfügbar",
        "buyPro": "Premium kaufen",
        "restorePurchases": "Käufe wiederherstellen",
        "iCloudSync": "iCloud-Sync",
        "iCloudSyncDetail": "Synchronisieren Sie Website-Regeln per iCloud zwischen Ihren Safari-Geräten.",
        "openPreferencesIOS": "Einstellungen öffnen",
        "openPreferencesMac": "Safari-Erweiterungen öffnen",
        "openSafari": "Safari öffnen"
    ]
]

class SetupViewModel: ObservableObject {
    @Published var isEnabled: Bool? = nil
    @Published var currentLanguage: String = "en"
    @Published var preferencesMessage: String? = nil
    
    init() {
        if let savedLanguage = UserDefaults.standard.string(forKey: interfaceLanguageDefaultsKey),
           localizedStrings.keys.contains(savedLanguage) {
            currentLanguage = savedLanguage
        } else {
            let locale = Locale.current.languageCode ?? "en"
            if localizedStrings.keys.contains(locale) {
                currentLanguage = locale
            } else if locale.starts(with: "zh") {
                currentLanguage = "zh"
            }
            UserDefaults.standard.set(currentLanguage, forKey: interfaceLanguageDefaultsKey)
        }
        refreshExtensionState()
        
        #if os(macOS)
        NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.refreshExtensionState()
        }
        #else
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.refreshExtensionState()
        }
        #endif
    }
    
    func refreshExtensionState() {
        #if os(macOS)
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { (state, error) in
            DispatchQueue.main.async {
                if let error = error as NSError? {
                    // Safari reports a disabled extension as SFErrorNoExtensionFound
                    // even though it is listed in Settings > Extensions.
                    self.isEnabled = error.domain == SFErrorDomain ? false : nil
                } else {
                    self.isEnabled = state?.isEnabled
                }
            }
        }
        #else
        if #available(iOS 26.2, *) {
            SFSafariExtensionManager.getStateOfExtension(withIdentifier: extensionBundleIdentifier) { (state, error) in
                DispatchQueue.main.async {
                    if error != nil {
                        self.isEnabled = nil
                    } else {
                        self.isEnabled = state?.isEnabled
                    }
                }
            }
        } else {
            // getStateOfExtension is not available on iOS < 26.2
            // Fall back to unknown state; the UI will prompt the user to open Settings
            self.isEnabled = nil
        }
        #endif
    }
    
    func t(_ key: String) -> String {
        return localizedStrings[currentLanguage]?[key] ?? localizedStrings["en"]?[key] ?? ""
    }
    
    func openPreferences() {
        AptabaseAnalytics.shared.trackEvent(.safari_settings_requested)
        #if os(macOS)
        preferencesMessage = t("openingSafariExtensions")
        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { error in
            DispatchQueue.main.async {
                if let error {
                    AptabaseAnalytics.shared.trackEvent(.safari_settings_open_failed)
                    if (error as NSError).domain == SFErrorDomain {
                        // The same error makes the settings pane unreachable for a
                        // disabled extension, so point to it instead.
                        self.preferencesMessage = self.t("enableInSafariSettingsMac")
                    } else {
                        self.preferencesMessage = "\(self.t("safariExtensionsOpenFailed")) \(error.localizedDescription)"
                    }
                    self.activateSafari()
                    return
                }
                AptabaseAnalytics.shared.trackEvent(.safari_settings_opened)
                self.preferencesMessage = self.t("safariExtensionsOpenRequested")
                self.refreshExtensionState()
            }
        }
        #else
        let urls = [
            "App-Prefs:root=SAFARI&path=WEB_EXTENSIONS",
            "App-Prefs:root=SAFARI",
            "prefs:root=SAFARI",
            "App-Prefs:root=APPS",
            "App-Prefs:"
        ].compactMap { URL(string: $0) }
        
        func tryOpenURL(at index: Int) {
            guard index < urls.count else {
                AptabaseAnalytics.shared.trackEvent(.safari_settings_open_failed)
                exit(0)
            }
            UIApplication.shared.open(urls[index], options: [:]) { success in
                if !success {
                    tryOpenURL(at: index + 1)
                } else {
                    AptabaseAnalytics.shared.trackEvent(.safari_settings_opened)
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                        exit(0)
                    }
                }
            }
        }
        tryOpenURL(at: 0)
        #endif
    }
    
    func openSafari() {
        AptabaseAnalytics.shared.trackEvent(.safari_open_requested)
        #if os(macOS)
        activateSafari {
            DispatchQueue.main.async {
                // Hide instead of closing: closing the last window may invoke
                // the app delegate's normal termination policy.
                NSApplication.shared.windows
                    .first(where: { $0.contentViewController is ViewController })?
                    .orderOut(nil)
            }
        }
        #else
        if let url = URL(string: "x-web-search://") {
            UIApplication.shared.open(url, options: [:]) { _ in
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                    exit(0)
                }
            }
        } else {
            exit(0)
        }
        #endif
    }
    
    #if os(macOS)
    private func activateSafari(completion: (() -> Void)? = nil) {
        if let appURL = NSWorkspace.shared.urlForApplication(withBundleIdentifier: safariBundleIdentifier) {
            NSWorkspace.shared.openApplication(at: appURL, configuration: NSWorkspace.OpenConfiguration()) { _, _ in
                completion?()
            }
        } else {
            completion?()
        }
    }
    #endif
}

struct SetupView: View {
    @StateObject var viewModel = SetupViewModel()
    @StateObject var proStore = ProStore()
    @State private var showingPremiumDetails = false
    @Environment(\.colorScheme) var colorScheme

    private var appVersion: String? {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    }

    #if os(macOS)
    private func updateMainWindowTitle() {
        NSApplication.shared.windows
            .first(where: { $0.contentViewController is ViewController })?
            .title = viewModel.t("pageTitle")
    }
    #endif

    #if os(macOS)

    private var appThemeControlTitle: String {
        switch viewModel.currentLanguage {
        case "zh": return "应用主题控制"
        case "ja": return "アプリテーマ管理"
        case "ko": return "앱 테마 제어"
        case "es": return "Control de tema de apps"
        case "fr": return "Contrôle du thème des apps"
        case "de": return "App-Themensteuerung"
        default: return "App Theme Control"
        }
    }

    private var appThemeControlDetail: String {
        switch viewModel.currentLanguage {
        case "zh": return "为没有自动适配深浅色主题的 Mac 应用设置显示主题"
        case "ja": return "ライト／ダーク表示に自動対応しない Mac アプリのテーマを設定"
        case "ko": return "밝은색과 어두운색 테마에 자동으로 맞춰 전환되지 않는 Mac 앱의 테마 설정"
        case "es": return "Configura el tema de apps Mac sin adaptación automática a claro y oscuro"
        case "fr": return "Réglez le thème des apps Mac sans adaptation automatique au clair et sombre"
        case "de": return "Thema für Mac-Apps ohne automatische Hell-Dunkel-Anpassung festlegen"
        default: return "Set a theme for Mac apps without automatic light and dark themes"
        }
    }

    private var appThemeControlExperimentalLabel: String {
        switch viewModel.currentLanguage {
        case "zh": return "实验性功能"
        case "ja": return "実験的機能"
        case "ko": return "실험적 기능"
        case "es": return "Función experimental"
        case "fr": return "Fonction expérimentale"
        case "de": return "Experimentelle Funktion"
        default: return "Experimental"
        }
    }
    #endif
    
    var body: some View {
        ZStack {
            // Background Blobs
            GeometryReader { geo in
                Circle()
                    .fill(Color.blue)
                    .frame(width: 300, height: 300)
                    .blur(radius: 100)
                    .opacity(0.4)
                    .offset(x: -100, y: -50)
                
                Circle()
                    .fill(Color.green)
                    .frame(width: 250, height: 250)
                    .blur(radius: 100)
                    .opacity(0.4)
                    .offset(x: geo.size.width - 150, y: geo.size.height - 150)
            }
            .ignoresSafeArea()
            
            ScrollView {
                VStack(spacing: 20) {
                    // Header
                    VStack(spacing: 10) {
                        #if os(macOS)
                        Image(nsImage: NSImage(named: "AppIcon") ?? NSImage())
                            .resizable()
                            .frame(width: 96, height: 96)
                            .clipShape(RoundedRectangle(cornerRadius: 22))
                            .shadow(color: Color.black.opacity(0.15), radius: 15, x: 0, y: 10)
                            .padding(.bottom, 6)
                        #else
                        Image(uiImage: UIImage(named: "AppIconImage") ?? UIImage())
                            .resizable()
                            .frame(width: 96, height: 96)
                            .clipShape(RoundedRectangle(cornerRadius: 22))
                            .shadow(color: Color.black.opacity(0.15), radius: 15, x: 0, y: 10)
                            .padding(.bottom, 6)
                        #endif
                        
                        Text(viewModel.t("heroTitle"))
                            .font(.title2)
                            .fontWeight(.bold)
                        if let appVersion, !appVersion.isEmpty {
                            Text("v\(appVersion)")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }

                    #if os(macOS)
                    Button(action: {
                        (NSApplication.shared.delegate as? AppDelegate)?.showAppThemeControl()
                    }) {
                        HStack(spacing: 14) {
                            Image(systemName: "macwindow.and.pointer.arrow")
                                .font(.title2.weight(.semibold))
                                .foregroundStyle(Color.accentColor)
                                .frame(width: 46, height: 46)
                                .background(Color.accentColor.opacity(0.14), in: RoundedRectangle(cornerRadius: 12))

                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 8) {
                                    Text(appThemeControlTitle)
                                        .font(.headline)
                                        .foregroundStyle(.primary)
                                    Text(appThemeControlExperimentalLabel)
                                        .font(.caption2.weight(.medium))
                                        .foregroundStyle(Color.accentColor)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 3)
                                        .background(Color.accentColor.opacity(0.14), in: Capsule())
                                }
                                Text(appThemeControlDetail)
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.leading)
                            }

                            Spacer(minLength: 8)

                            Image(systemName: "chevron.right")
                                .font(.headline.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                        .padding(18)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color(NSColor.windowBackgroundColor).opacity(0.62))
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                        .overlay(
                            RoundedRectangle(cornerRadius: 16)
                                .stroke(Color.accentColor.opacity(0.28), lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                    #endif
                    
                    // Usage Card
                    VStack(alignment: .leading, spacing: 12) {
                        #if os(macOS)
                        Text(viewModel.t("macUsageTitle"))
                            .font(.headline)
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .top) { Text("1.").foregroundColor(.secondary); Text(viewModel.t("macStep1")).foregroundColor(.secondary) }
                            HStack(alignment: .top) { Text("2.").foregroundColor(.secondary); Text(viewModel.t("macStep2")).foregroundColor(.secondary) }
                            HStack(alignment: .top) { Text("3.").foregroundColor(.secondary); Text(viewModel.t("macStep3")).foregroundColor(.secondary) }
                        }
                        .font(.subheadline)
                        #else
                        Text(viewModel.t("iosUsageTitle"))
                            .font(.headline)
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .top) { Text("1.").foregroundColor(.secondary); Text(viewModel.t("iosStep1")).foregroundColor(.secondary) }
                            HStack(alignment: .top) { Text("2.").foregroundColor(.secondary); Text(viewModel.t("iosStep2")).foregroundColor(.secondary) }
                            HStack(alignment: .top) { Text("3.").foregroundColor(.secondary); Text(viewModel.t("iosStep3")).foregroundColor(.secondary) }
                            if !viewModel.t("iosStep4").isEmpty {
                                HStack(alignment: .top) { Text("4.").foregroundColor(.secondary); Text(viewModel.t("iosStep4")).foregroundColor(.secondary) }
                            }
                        }
                        .font(.subheadline)
                        #endif
                    }
                    .padding(24)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    #if os(macOS)
                    .background(Color(NSColor.windowBackgroundColor).opacity(0.5))
                    #else
                    .background(Color(UIColor.secondarySystemBackground).opacity(0.5))
                    #endif
                    .cornerRadius(16)
                    .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.primary.opacity(0.1), lineWidth: 1))
                    .shadow(color: Color.black.opacity(0.05), radius: 16, y: 8)
                    
                    // Status Banner
                    HStack {
                        Text(statusText)
                            .font(.subheadline)
                            .fontWeight(.medium)
                            .frame(maxWidth: .infinity)
                    }
                    .padding(.vertical, 14)
                    .padding(.horizontal, 16)
                    #if os(macOS)
                    .background(Color(NSColor.windowBackgroundColor).opacity(0.5))
                    #else
                    .background(Color(UIColor.secondarySystemBackground).opacity(0.5))
                    #endif
                    .cornerRadius(8)
                    .overlay(
                        RoundedRectangle(cornerRadius: 8)
                            .stroke(Color.primary.opacity(0.1), lineWidth: 1)
                    )
                    .overlay(
                        Rectangle()
                            .fill(statusColor)
                            .frame(width: 4)
                            .padding(.vertical, 1),
                        alignment: .leading
                    )

                    // Actions
                    HStack(spacing: 16) {
                        if viewModel.isEnabled != true {
                            Button(action: {
                                viewModel.openPreferences()
                            }) {
                                #if os(macOS)
                                Text(viewModel.t("openPreferencesMac"))
                                #else
                                Text(viewModel.t("openPreferencesIOS"))
                                #endif
                            }
                        }
                        
                        Button(action: {
                            viewModel.openSafari()
                        }) {
                            Text(viewModel.t("openSafari"))
                        }
                    }
                    .padding(.top, 10)
                    
                    if let preferencesMessage = viewModel.preferencesMessage {
                        Text(preferencesMessage)
                            .font(.caption)
                            .foregroundColor(.secondary)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: 480)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.top, 60)
                .padding(.bottom, 40)
                .frame(maxWidth: 540)
                .frame(maxWidth: .infinity)
            }
            
            // Top Controls
            VStack {
                HStack {
                    Button(action: {
                        showingPremiumDetails = true
                    }) {
                        Label(viewModel.t("proTitle"), systemImage: "star.circle")
                    }
                    .buttonStyle(.bordered)
                    
                    Spacer()
                    
                    Picker("", selection: $viewModel.currentLanguage) {
                        Text("English").tag("en")
                        Text("简体中文").tag("zh")
                        Text("日本語").tag("ja")
                        Text("한국어").tag("ko")
                        Text("Español").tag("es")
                        Text("Français").tag("fr")
                        Text("Deutsch").tag("de")
                    }
                    .pickerStyle(.menu)
                    .frame(width: 120)
                }
                .padding()
                Spacer()
            }
        }
        #if os(macOS)
        .background(Color(NSColor.windowBackgroundColor))
        #else
        .background(Color(UIColor.systemBackground))
        #endif
        .sheet(isPresented: $showingPremiumDetails) {
            PremiumDetailsView(viewModel: viewModel, proStore: proStore)
        }
        .onAppear {
            #if os(macOS)
            updateMainWindowTitle()
            (NSApplication.shared.delegate as? AppDelegate)?
                .updateInterfaceLanguage(viewModel.currentLanguage)
            #endif
            if PremiumDeepLink.consumePendingOpenPremium() {
                showingPremiumDetails = true
            }
        }
        #if os(macOS)
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            proStore.refreshICloudSyncEnabled()
        }
        #endif
        .onChange(of: viewModel.currentLanguage) { language in
            UserDefaults.standard.set(language, forKey: interfaceLanguageDefaultsKey)
            #if os(macOS)
            updateMainWindowTitle()
            (NSApplication.shared.delegate as? AppDelegate)?.updateInterfaceLanguage(language)
            #endif
        }
        .onReceive(NotificationCenter.default.publisher(for: openPremiumNotification)) { _ in
            showingPremiumDetails = true
        }
        .onReceive(NotificationCenter.default.publisher(for: interfaceLanguageDidChangeNotification)) { notification in
            guard let language = notification.userInfo?["language"] as? String,
                  localizedStrings.keys.contains(language),
                  viewModel.currentLanguage != language else {
                return
            }
            viewModel.currentLanguage = language
        }
    }
    
    var statusText: String {
        if viewModel.isEnabled == true {
            #if os(macOS)
            return viewModel.t("statusOnPreferences")
            #else
            return viewModel.t("statusOnSettings")
            #endif
        } else if viewModel.isEnabled == false {
            #if os(macOS)
            return viewModel.t("statusOffMac")
            #else
            return viewModel.t("statusOffIOS")
            #endif
        } else {
            #if os(macOS)
            return viewModel.t("statusUnknownPreferences")
            #else
            return viewModel.t("statusUnknownSettings")
            #endif
        }
    }
    
    var statusColor: Color {
        if viewModel.isEnabled == true {
            return .green
        } else if viewModel.isEnabled == false {
            return .orange
        } else {
            return .clear
        }
    }
}

struct PremiumDetailsView: View {
    @ObservedObject var viewModel: SetupViewModel
    @ObservedObject var proStore: ProStore
    @Environment(\.dismiss) private var dismiss
    
    private var featureKeys: [String] {
        var keys = ["premiumFeatureThemes", "premiumFeatureModes", "premiumFeatureRules", "premiumFeatureImportExport", "premiumFeatureICloud"]
        #if os(macOS)
        keys.insert("premiumFeatureMacApps", at: 2)
        #endif
        return keys
    }
    
    var body: some View {
        #if os(macOS)
        sheetContent.frame(width: 460, alignment: .leading)
        #else
        ScrollView { sheetContent.frame(maxWidth: .infinity, alignment: .leading) }
        #endif
    }

    private func themeSample(_ key: String, background: Color, foreground: Color) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            VStack(alignment: .leading, spacing: 5) {
                Circle().fill(foreground).frame(width: 7, height: 7)
                RoundedRectangle(cornerRadius: 2).fill(foreground.opacity(0.75)).frame(height: 5)
                RoundedRectangle(cornerRadius: 2).fill(foreground.opacity(0.36)).frame(height: 4).padding(.trailing, 18)
                RoundedRectangle(cornerRadius: 2).fill(foreground.opacity(0.36)).frame(height: 4).padding(.trailing, 8)
            }
            .padding(10)
            .frame(maxWidth: .infinity, minHeight: 54, alignment: .leading)
            .background(background, in: RoundedRectangle(cornerRadius: 8))
            Text(viewModel.t(key))
                .font(.caption)
                .foregroundColor(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var sheetContent: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(viewModel.t("proTitle"))
                        .font(.title2)
                        .fontWeight(.semibold)
                    Text(proStore.isPro ? viewModel.t("proUnlocked") : viewModel.t(proStore.product?.type == .nonConsumable ? "proLocked" : "proIntro"))
                        .font(.subheadline)
                        .foregroundColor(proStore.isPro ? .green : .secondary)
                }
                
                Spacer()
                
                Button(action: { dismiss() }) {
                    Image(systemName: "xmark")
                }
                .buttonStyle(.borderless)
            }
            
            
            HStack(alignment: .top, spacing: 10) {
                themeSample("premiumThemeOLED", background: .black, foreground: Color(red: 0.93, green: 0.93, blue: 0.93))
                themeSample("premiumThemeSoft", background: Color(red: 0.15, green: 0.16, blue: 0.18), foreground: Color(red: 0.88, green: 0.88, blue: 0.89))
                themeSample("premiumThemeWarm", background: Color(red: 0.13, green: 0.10, blue: 0.09), foreground: Color(red: 0.94, green: 0.89, blue: 0.83))
            }
            VStack(alignment: .leading, spacing: 10) {
                ForEach(featureKeys, id: \.self) { key in
                    Label(viewModel.t(key), systemImage: "checkmark.circle.fill")
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                        .labelStyle(.titleAndIcon)
                }
            }
            
            Divider()
            
            if proStore.isPro {
                Toggle(isOn: Binding(
                    get: { proStore.iCloudSyncEnabled },
                    set: { enabled in
                        proStore.iCloudSyncEnabled = enabled
                        AptabaseAnalytics.shared.trackEvent(enabled ? .host_icloud_sync_enabled : .host_icloud_sync_disabled)
                    }
                )) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(viewModel.t("iCloudSync"))
                            .font(.subheadline)
                            .fontWeight(.semibold)
                        Text(viewModel.t("iCloudSyncDetail"))
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
                .toggleStyle(.switch)
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    if proStore.isLoading || proStore.isPurchasing {
                        HStack {
                            ProgressView().controlSize(.small)
                            if proStore.isLoading {
                                Text(viewModel.t("proPriceLoading"))
                            }
                        }
                    } else if let product = proStore.product {
                        Button(action: {
                            Task { await proStore.purchase() }
                        }) {
                            Text("\(viewModel.t("buyPro")) · \(product.displayPrice)")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                    } else {
                        Text(viewModel.t("purchaseUnavailable"))
                            .font(.caption)
                            .foregroundColor(.secondary)
                        Button(viewModel.t("proPriceRetry")) {
                            Task { await proStore.loadProductIfNeeded() }
                        }
                        .buttonStyle(.bordered)
                    }

                    Button(viewModel.t("restorePurchases")) {
                        Task { await proStore.restore() }
                    }
                    .buttonStyle(.borderless)
                    .disabled(proStore.isPurchasing)
                }
            }
            
            if let message = proStore.purchaseMessage {
                Text(viewModel.t(message))
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
        }
        .padding(24)
        .onAppear {
            AptabaseAnalytics.shared.trackEvent(.premium_viewed)
            proStore.refreshICloudSyncEnabled()
            Task { await proStore.loadProductIfNeeded() }
        }
    }
}

#if os(macOS)
import Cocoa

class ViewController: NSViewController {
    override func viewDidLoad() {
        super.viewDidLoad()

        let hostingView = NSHostingView(rootView: SetupView())
        hostingView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(hostingView)
        NSLayoutConstraint.activate([
            hostingView.topAnchor.constraint(equalTo: view.topAnchor),
            hostingView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            hostingView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            hostingView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
    }
}
#endif

#if os(iOS)
import UIKit

class ViewController: UIViewController {
    var webView: WKWebView?
    
    override func loadView() {
        super.loadView()
    }
    
    override func viewDidLoad() {
        super.viewDidLoad()
        
        webView?.isHidden = true
        webView?.removeFromSuperview()
        
        let setupView = SetupView()
        let hostingController = UIHostingController(rootView: setupView)
        hostingController.view.translatesAutoresizingMaskIntoConstraints = false
        
        addChild(hostingController)
        view.addSubview(hostingController.view)
        hostingController.didMove(toParent: self)
        
        NSLayoutConstraint.activate([
            hostingController.view.topAnchor.constraint(equalTo: view.topAnchor),
            hostingController.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            hostingController.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            hostingController.view.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
    }
}
#endif
