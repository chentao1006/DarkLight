const SETTINGS_KEY = 'darkLightSettings';
const ENTITLEMENTS_KEY = 'darkLightEntitlements';
const SETTINGS_VERSION = 2;
const FREE_RULE_LIMIT = 3;
const SAFARI_NATIVE_APP_ID = 'com.ct106.darklight.Extension';
const VALID_DEFAULT_MODES = ['forceDark', 'forceLight', 'followSystem', 'timeBased', 'preserveSite'];
const PRO_MODES = new Set(['timeBased']);
const PREMIUM_AUTO_REFRESH_INTERVAL_MS = 2000;
const PREMIUM_AUTO_REFRESH_TIMEOUT_MS = 120000;
let currentEntitlements = { supportsPro: true, isPro: false, iCloudSyncEnabled: false };

// Only fixed, anonymous feature actions may be reported. Never pass page URLs,
// rule contents, backup contents, or user-entered strings to telemetry.
function trackUsage(eventName) {
  try {
    chrome.runtime.sendMessage?.({ action: 'trackUsageEvent', eventName }, () => {
      void chrome.runtime.lastError;
    });
  } catch (_) {
    // Analytics is best effort and must not interrupt the feature.
  }
}

function trackModeUsage(scope, mode) {
  const suffix = { forceDark: 'force_dark', forceLight: 'force_light', followSystem: 'follow_system',
    timeBased: 'time_based', preserveSite: 'preserve_site', inherit: 'inherit' }[mode];
  if (suffix && (scope === 'default_mode_' || scope === 'site_mode_')) trackUsage(scope + suffix);
}

document.addEventListener('DOMContentLoaded', async () => {
    trackUsage('popup_opened');
    if (navigator.userAgent.includes('iPhone')) {
        document.body.style.width = '100%';
    }

    await I18n.init();

    const extLangSwitcher = document.getElementById('extLangSwitcher');
    if (extLangSwitcher) {
        extLangSwitcher.value = I18n.currentLang;
        extLangSwitcher.addEventListener('change', async (e) => {
            await new Promise(resolve => chrome.runtime.sendMessage({
                action: 'setInterfaceLanguage',
                language: e.target.value
            }, resolve));
            await I18n.init();
            trackUsage('language_changed');
            localize();
            renderICloudSync();
            renderModeOptions(defaultMode, false);
            renderModeOptions(siteMode, true);
            if (typeof renderSiteRule === 'function') {
                renderSiteRule();
            }
        });
    }

    localize();

    const masterSwitch = document.getElementById('masterSwitch');
    const renderMasterSwitch = () => {
        document.body.classList.toggle('is-paused', !masterSwitch.checked);
    };
    chrome.storage.local.get(['darkLightEnabled'], (result) => {
        masterSwitch.checked = result.darkLightEnabled !== false;
        renderMasterSwitch();
    });
    masterSwitch.addEventListener('change', () => {
        const enabled = masterSwitch.checked;
        chrome.storage.local.set({ darkLightEnabled: enabled }, () => {
            trackUsage(chrome.runtime.lastError ? 'settings_save_failed' : enabled ? 'extension_enabled' : 'extension_disabled');
        });
        renderMasterSwitch();
    });

    const defaultMode = document.getElementById('defaultMode');
    const darkTimeRange = document.getElementById('darkTimeRange');
    const darkTimeStart = document.getElementById('darkTimeStart');
    const darkTimeEnd = document.getElementById('darkTimeEnd');
    const siteMode = document.getElementById('siteMode');
    const matchSubdomains = document.getElementById('matchSubdomains');
    const siteRuleEnabled = document.getElementById('siteRuleEnabled');
    const currentHostnameEl = document.getElementById('currentHostname');
    const openOptions = document.getElementById('openOptions');
    const buyPremium = document.getElementById('buyPremium');
    const sitePanel = document.getElementById('sitePanel');
    const premiumPanel = document.getElementById('premiumPanel');
    const iCloudSync = document.getElementById('iCloudSync');
    const iCloudSyncPanel = document.getElementById('iCloudSyncPanel');
    const iCloudSyncDetail = document.getElementById('iCloudSyncDetail');

    let settings = null;
    let pendingSync = null;
    let syncRevision = 0;
    let entitlements = { supportsPro: true, isPro: false, iCloudSyncEnabled: false };
    let currentHostname = '';
    let premiumAutoRefreshTimer = null;
    let premiumAutoRefreshStartedAt = 0;
    let premiumOpenInFlight = false;

    const versionEl = document.getElementById('version');
    if (versionEl && chrome.runtime.getManifest) {
        versionEl.textContent = 'v' + chrome.runtime.getManifest().version;
    }

    loadEntitlements((loadedEntitlements) => {
        entitlements = loadedEntitlements;
        currentEntitlements = entitlements;
        renderPremiumPanel();
        renderICloudSync();
        renderModeOptions(defaultMode, false);
        renderModeOptions(siteMode, true);
        loadSettings((loaded) => {
            settings = loaded;
            defaultMode.value = settings.defaultMode;
            darkTimeStart.value = settings.darkTimeStart;
            darkTimeEnd.value = settings.darkTimeEnd;
            renderDarkTimeRange();

            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                const tab = tabs[0];
                if (!tab || !tab.url) {
                    sitePanel.classList.add('hidden');
                    return;
                }

                const isNormalPage = tab.url.startsWith('http://') || tab.url.startsWith('https://');
                if (!isNormalPage) {
                    sitePanel.classList.add('hidden');
                    return;
                }

                try {
                    currentHostname = normalizePattern(new URL(tab.url).hostname);
                    currentHostnameEl.textContent = currentHostname;
                    chrome.action.getBadgeText({ tabId: tab.id }, (text) => {
                        if (text) {
                            const activeBanner = document.getElementById('activeBanner');
                            if (activeBanner) {
                                activeBanner.classList.remove('hidden');
                                updateActiveBanner(resolveEffectiveMode(currentHostname, settings));
                            }
                        }
                    });
                    renderSiteRule();
                } catch (e) {
                    sitePanel.classList.add('hidden');
                }
            });
        });
    });

    defaultMode.addEventListener('change', () => {
        if (isLockedProMode(defaultMode.value, entitlements)) {
            trackUsage('premium_feature_blocked');
            defaultMode.value = settings.defaultMode;
            openPremium();
            return;
        }
        settings.defaultMode = defaultMode.value;
        const selectedMode = settings.defaultMode;
        saveSettings(settings, () => {
            if (!chrome.runtime.lastError) trackModeUsage('default_mode_', selectedMode);
            renderDarkTimeRange();
            renderSiteRule();
            notifyActiveTab();
        });
    });

    [darkTimeStart, darkTimeEnd].forEach((input) => input.addEventListener('change', () => {
        if (requiresProUpgrade(entitlements)) { trackUsage('premium_feature_blocked'); return openPremium(); }
        settings.darkTimeStart = normalizeTime(darkTimeStart.value, '19:00');
        settings.darkTimeEnd = normalizeTime(darkTimeEnd.value, '07:00');
        saveSettings(settings, () => {
            if (!chrome.runtime.lastError) trackUsage('schedule_changed');
            notifyActiveTab();
        });
    }));

    siteMode.addEventListener('change', () => {
        if (!currentHostname) return;
        setRuleForCurrentSite(siteMode.value);
    });

    siteRuleEnabled.addEventListener('change', () => {
        if (!currentHostname) return;
        setSiteRuleEnabled(siteRuleEnabled.checked);
    });

    matchSubdomains.addEventListener('change', () => {
        if (!currentHostname) return;
        const rule = resolveRule(currentHostname, settings, true);
        if (!rule) return;
        rule.matchSubdomains = matchSubdomains.checked;
        const match = rule.matchSubdomains;
        saveSettings(settings, () => {
            if (!chrome.runtime.lastError) trackUsage(match ? 'site_rule_subdomains_enabled' : 'site_rule_subdomains_disabled');
            renderSiteRule();
            notifyActiveTab();
        });
    });

    openOptions.addEventListener('click', () => {
        trackUsage('options_requested');
        chrome.runtime.openOptionsPage();
    });

    buyPremium.addEventListener('click', openPremium);

    iCloudSync.addEventListener('change', () => {
        if (isICloudSyncLocked(entitlements)) {
            trackUsage('premium_feature_blocked');
            renderICloudSync();
            openPremium();
            return;
        }

        if (pendingSync) return;
        const enabled = iCloudSync.checked;
        const revision = ++syncRevision;
        pendingSync = {
            enabled,
            timeout: setTimeout(() => {
                console.warn('[DarkLight] iCloud sync change not confirmed', enabled);
                finishSyncChange();
                renderICloudSync();
            }, 10000)
        };
        renderICloudSync();
        chrome.runtime.sendMessage({ action: 'setICloudSyncEnabled', enabled }, (response) => {
            const error = chrome.runtime.lastError?.message || response?.error;
            if (revision !== syncRevision) return;
            if (error) console.warn('[DarkLight] iCloud sync update failed', error);
            // The host may still apply the request after a shared settings error.
            refreshICloudSyncState();
        });
    });

    function finishSyncChange() {
        clearTimeout(pendingSync.timeout);
        pendingSync = null;
        syncRevision++;
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            refreshEntitlements();
        }
    });
    window.addEventListener('focus', refreshEntitlements);
    setInterval(() => {
        if (!document.hidden) refreshICloudSyncState();
    }, 1000);
    chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace !== 'local' || !changes[ENTITLEMENTS_KEY]) return;
        // Only native reads confirm the device-local sync preference.
        entitlements = {
            ...normalizeEntitlements(changes[ENTITLEMENTS_KEY].newValue),
            iCloudSyncEnabled: entitlements.iCloudSyncEnabled
        };
        currentEntitlements = entitlements;
        renderPremiumPanel();
        renderICloudSync();
        renderModeOptions(defaultMode, false);
        renderModeOptions(siteMode, true);
        if (settings) {
            settings = normalizeSettings(settings);
            defaultMode.value = settings.defaultMode;
            renderSiteRule();
        }
    });

    function renderPremiumPanel() {
        premiumPanel.classList.toggle('hidden', !requiresProUpgrade(entitlements));
    }

    function renderICloudSync() {
        const isLocked = isICloudSyncLocked(entitlements);
        iCloudSync.checked = entitlements.iCloudSyncEnabled;
        iCloudSync.disabled = !!pendingSync;
        if (pendingSync) iCloudSync.setAttribute('aria-busy', 'true');
        else iCloudSync.removeAttribute('aria-busy');
        iCloudSync.setAttribute('aria-disabled', String(isLocked || !!pendingSync));
        iCloudSyncPanel.classList.toggle('is-locked', isLocked);
        iCloudSyncDetail.textContent = I18n.getMessage(
            isLocked ? 'iCloudSyncPremiumRequired' : 'iCloudSyncDetail'
        ) || (isLocked ? 'Premium required. Click to unlock iCloud sync.' : 'Sync rules between Safari devices.');
    }

    function renderDarkTimeRange() {
        darkTimeRange.classList.toggle('hidden', requiresProUpgrade(entitlements) || !(settings.defaultMode === 'timeBased' ||
            settings.siteRules.some(rule => rule.enabled && rule.mode === 'timeBased')));
    }

    function renderSiteRule() {
        const rule = resolveRule(currentHostname, settings, true);
        const isActive = !!rule && rule.enabled && rule.mode !== 'inherit';
        siteRuleEnabled.checked = isActive;
        sitePanel.classList.toggle('site-rule-off', !isActive);
        // Off shows the mode the switch would turn on: the saved rule mode, else the default.
        siteMode.value = rule && rule.mode !== 'inherit' ? rule.mode : settings.defaultMode;
        matchSubdomains.checked = rule ? rule.matchSubdomains !== false : true;
        matchSubdomains.disabled = !isActive;

        const activeBanner = document.getElementById('activeBanner');
        renderDarkTimeRange();
        if (activeBanner && !activeBanner.classList.contains('hidden')) {
            updateActiveBanner(resolveEffectiveMode(currentHostname, settings));
        }
    }

    function setSiteRuleEnabled(enabled) {
        const rule = resolveRule(currentHostname, settings, true);
        if (enabled && rule && isLockedProMode(rule.mode, entitlements)) {
            trackUsage('premium_feature_blocked');
            renderSiteRule(); openPremium(); return;
        }
        if (!enabled || (rule && rule.mode !== 'inherit')) {
            if (!rule) return;
            rule.enabled = enabled;
            saveSettings(settings, () => {
                if (!chrome.runtime.lastError) trackUsage(enabled ? 'site_rule_enabled' : 'site_rule_disabled');
                renderSiteRule();
                notifyActiveTab();
            });
            return;
        }
        setRuleForCurrentSite(siteMode.value);
    }

    function setRuleForCurrentSite(mode) {
        if (isLockedProMode(mode, entitlements)) {
            trackUsage('premium_feature_blocked');
            renderSiteRule(); openPremium(); return;
        }
        const exactRule = settings.siteRules.find((rule) => rule.pattern === currentHostname);
        if (exactRule) {
            exactRule.mode = mode;
            exactRule.enabled = true;
        } else {
            if (requiresProUpgrade(entitlements) && settings.siteRules.length >= FREE_RULE_LIMIT) {
                trackUsage('premium_feature_blocked');
                renderSiteRule();
                openPremium();
                return;
            }
            settings.siteRules.push({
                id: createId(),
                pattern: currentHostname,
                mode,
                enabled: true,
                matchSubdomains: matchSubdomains.checked
            });
        }
        matchSubdomains.disabled = false;
        saveSettings(settings, () => {
            if (!chrome.runtime.lastError) {
                trackUsage(exactRule ? 'site_rule_edited' : 'site_rule_added');
                trackModeUsage('site_mode_', mode);
            }
            renderSiteRule();
            notifyActiveTab();
        });
    }

    function openPremium() {
        if (premiumOpenInFlight) return;
        premiumOpenInFlight = true;
        startPremiumAutoRefresh();
        chrome.runtime.sendMessage({ action: 'openPremium' }, (response) => {
            premiumOpenInFlight = false;
            const runtimeError = chrome.runtime.lastError;
            if (runtimeError || response?.ok !== true) {
                stopPremiumAutoRefresh();
                alert(I18n.getMessage('openPremiumFailed') || 'Could not open Dark Light. Open the app and select Premium.');
            }
        });
        setTimeout(() => {
            premiumOpenInFlight = false;
        }, 2000);
    }

    function refreshEntitlements() {
        if (pendingSync) return;
        const revision = syncRevision;
        loadEntitlements((loadedEntitlements) => {
            if (revision !== syncRevision) return;
            entitlements = loadedEntitlements;
            currentEntitlements = entitlements;
            renderPremiumPanel();
            renderICloudSync();
            renderModeOptions(defaultMode, false);
            renderModeOptions(siteMode, true);
            if (settings) {
                settings = normalizeSettings(settings);
                defaultMode.value = settings.defaultMode;
                renderSiteRule();
            }
            if (entitlements.isPro) {
                stopPremiumAutoRefresh();
            }
        });
    }

    function refreshICloudSyncState() {
        const revision = syncRevision;
        chrome.runtime.sendNativeMessage(SAFARI_NATIVE_APP_ID, { action: 'getProState' }, (response) => {
            if (chrome.runtime.lastError || response?.ok !== true) return;
            if (revision !== syncRevision || typeof response.iCloudSyncEnabled !== 'boolean') return;
            const enabled = response.iCloudSyncEnabled;
            if (pendingSync) {
                if (enabled !== pendingSync.enabled) return;
                finishSyncChange();
            } else if (enabled === entitlements.iCloudSyncEnabled) return;
            entitlements = { ...entitlements, iCloudSyncEnabled: enabled };
            currentEntitlements = entitlements;
            renderICloudSync();
            // Refresh the background entitlement cache too. That path pulls
            // cloud rules when sync was enabled and gates later uploads.
            chrome.runtime.sendMessage({ action: 'refreshProState' }, () => {});
        });
    }

    function startPremiumAutoRefresh() {
        if (premiumAutoRefreshTimer) {
            return;
        }
        premiumAutoRefreshStartedAt = Date.now();
        premiumAutoRefreshTimer = setInterval(() => {
            if (Date.now() - premiumAutoRefreshStartedAt > PREMIUM_AUTO_REFRESH_TIMEOUT_MS) {
                stopPremiumAutoRefresh();
                return;
            }
            refreshEntitlements();
        }, PREMIUM_AUTO_REFRESH_INTERVAL_MS);
        refreshEntitlements();
    }

    function stopPremiumAutoRefresh() {
        if (!premiumAutoRefreshTimer) {
            return;
        }
        clearInterval(premiumAutoRefreshTimer);
        premiumAutoRefreshTimer = null;
    }

    function notifyActiveTab() {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0] && typeof tabs[0].id === 'number') {
                if (currentHostname && settings) {
                    chrome.runtime.sendMessage({
                        action: 'setBadgeState',
                        tabId: tabs[0].id,
                        mode: resolveEffectiveMode(currentHostname, settings)
                    });
                } else {
                    chrome.runtime.sendMessage({ action: 'clearBadgeState', tabId: tabs[0].id });
                }
                chrome.tabs.sendMessage(tabs[0].id, { action: 'darkLightRefresh' }, () => {
                    chrome.runtime.lastError;
                });
            }
        });
    }

});

function localize() {
    I18n.applyToDOM(document);
}

function resolveEffectiveMode(hostname, settings) {
    const rule = resolveRule(hostname, settings, false);
    if (rule && rule.mode !== 'inherit') {
        return isLockedProMode(rule.mode) ? 'followSystem' : rule.mode;
    }
    return isLockedProMode(settings.defaultMode) ? 'followSystem' : settings.defaultMode;
}

function updateActiveBanner(mode) {
    const activeBannerText = document.getElementById('activeBannerText');
    if (!activeBannerText) {
        return;
    }

    const prefix = I18n.getMessage('activeBannerText') || 'Current page mode';
    activeBannerText.textContent = `${prefix}: ${modeLabel(mode)}`;
}

function modeLabel(mode) {
    const key = {
        inherit: 'useDefault',
        followSystem: 'followSystem',
        timeBased: 'timeBased',
        preserveSite: 'preserveSite',
        forceDark: 'forceDark',
        forceLight: 'forceLight'
    }[mode] || 'followSystem';

    return I18n.getMessage(key) || mode || 'followSystem';
}

function loadSettings(callback) {
    chrome.storage.sync.get([
        SETTINGS_KEY,
        'lightForceEnabled',
        'runMode',
        'siteList'
    ], (result) => {
        const existing = result[SETTINGS_KEY];
        if (existing && existing.version === SETTINGS_VERSION) {
            callback(normalizeSettings(existing));
            return;
        }

        const migrated = migrateLegacySettings(result);
        chrome.storage.sync.set({ [SETTINGS_KEY]: migrated }, () => callback(migrated));
    });
}

function loadEntitlements(callback) {
    // Do not render the background page's cached entitlement here. This UI
    // needs the state held by the native extension handler right now.
    chrome.runtime.sendNativeMessage(SAFARI_NATIVE_APP_ID, { action: 'getProState' }, (response) => {
        if (!chrome.runtime.lastError && response?.ok === true) {
            console.debug('[DarkLight] native iCloud sync state', response.iCloudSyncEnabled);
            callback(normalizeEntitlements({
                supportsPro: true,
                isPro: response.isPro,
                iCloudSyncEnabled: response.iCloudSyncEnabled
            }));
            return;
        }
        chrome.runtime.sendMessage({ action: 'refreshProState' }, (fallback) => {
            if (chrome.runtime.lastError) {
                chrome.storage.local.get([ENTITLEMENTS_KEY], (result) => callback(normalizeEntitlements(result[ENTITLEMENTS_KEY])));
                return;
            }
            callback(normalizeEntitlements(fallback));
        });
    });
}

function normalizeEntitlements(entitlements) {
    return {
        supportsPro: true,
        isPro: entitlements?.supportsPro === true && entitlements?.isPro === true,
        iCloudSyncEnabled: entitlements?.iCloudSyncEnabled === true
    };
}

function requiresProUpgrade(entitlements) {
    return entitlements.supportsPro && !entitlements.isPro;
}

function isICloudSyncLocked(entitlements) {
    return !entitlements.supportsPro || !entitlements.isPro;
}

function allowedDefaultModes(entitlements) {
    return VALID_DEFAULT_MODES;
}

// Mark the scheduled mode as Premium when it cannot be activated.
function showsProBadge(mode, entitlements = currentEntitlements) {
    return PRO_MODES.has(mode) && requiresProUpgrade(entitlements);
}

function isLockedProMode(mode, entitlements = currentEntitlements) {
      return PRO_MODES.has(mode) && requiresProUpgrade(entitlements);
}

function allowedRuleModes(entitlements) {
    return ['inherit', ...allowedDefaultModes(entitlements)];
}

function renderModeOptions(select, isSiteMode) {
    const currentValue = select.value;
    const modes = isSiteMode ? allowedRuleModes(currentEntitlements).filter((mode) => mode !== 'inherit') : allowedDefaultModes(currentEntitlements);
    select.innerHTML = '';
    modes.forEach((mode) => {
        const option = document.createElement('option');
        option.value = mode;
        option.textContent = `${modeLabel(mode)}${showsProBadge(mode) ? `（${I18n.getMessage('proBadge') || 'Premium'}）` : ''}`;
        select.appendChild(option);
    });
    select.value = modes.includes(currentValue) ? currentValue : modes[0];
}

function saveSettings(nextSettings, callback) {
    const normalized = normalizeSettings(nextSettings);
    chrome.storage.sync.set({ [SETTINGS_KEY]: normalized }, () => {
        if (chrome.runtime.lastError) {
            trackUsage('settings_save_failed');
            console.error('[DarkLight] saveSettings error:', chrome.runtime.lastError.message);
        }
        if (typeof callback === 'function') callback();
    });
}

function migrateLegacySettings(result) {
    const legacyEnabled = result.lightForceEnabled !== false;
    const siteList = Array.isArray(result.siteList) ? result.siteList : [];
    const runMode = result.runMode || 'inclusion';
    const siteRules = [];

    if (legacyEnabled && runMode === 'inclusion') {
        siteList.forEach((site) => {
            const pattern = normalizePattern(site);
            if (!pattern) return;
            siteRules.push({
                id: createId(),
                pattern,
                mode: 'forceLight',
                enabled: true,
                matchSubdomains: true
            });
        });
    }

    return normalizeSettings({
        version: SETTINGS_VERSION,
        defaultMode: legacyEnabled && runMode !== 'inclusion' ? 'forceLight' : 'followSystem',
        siteRules
    });
}


// Optional v2 fields; legacy backups remain byte-for-byte compatible when absent.
function darkThemePreset(preset) {
  const presets = {
    standard: { preset: 'standard', brightness: 100, contrast: 100, warmth: 0 },
    oled: { preset: 'oled', brightness: 100, contrast: 100, warmth: 0 },
    soft: { preset: 'soft', brightness: 100, contrast: 90, warmth: 0 },
    warm: { preset: 'warm', brightness: 95, contrast: 100, warmth: 22 }
  };
  return { ...(presets[preset] || presets.standard) };
}
function normalizeDarkTheme(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const preset = darkThemePreset(['standard', 'oled', 'soft', 'warm'].includes(value.preset) ? value.preset : 'standard');
  const clamp = (number, fallback, min, max) => typeof number === 'number' && Number.isFinite(number)
    ? Math.round(Math.max(min, Math.min(max, number))) : fallback;
  return {
    preset: preset.preset,
    brightness: clamp(value.brightness, preset.brightness, 75, 125),
    contrast: clamp(value.contrast, preset.contrast, 75, 125),
    warmth: clamp(value.warmth, preset.warmth, 0, 40)
  };
}
function darkThemeField(value) {
  const darkTheme = normalizeDarkTheme(value);
  return darkTheme ? { darkTheme } : {};
}

function normalizeSettings(settings) {
    const validDefaultModes = allowedDefaultModes(currentEntitlements);
    const validRuleModes = allowedRuleModes(currentEntitlements);
    return {
        version: SETTINGS_VERSION,
        defaultMode: validDefaultModes.includes(settings.defaultMode) ? settings.defaultMode : 'followSystem',
        darkTimeStart: normalizeTime(settings.darkTimeStart, '19:00'),
        darkTimeEnd: normalizeTime(settings.darkTimeEnd, '07:00'),
    ...darkThemeField(settings?.darkTheme),
        siteRules: Array.isArray(settings.siteRules)
            ? settings.siteRules
                .map((rule) => ({
                    id: rule.id || createId(),
                    pattern: normalizePattern(rule.pattern),
                    mode: validRuleModes.includes(rule.mode) ? rule.mode : 'followSystem',
                    enabled: rule.enabled !== false,
                    matchSubdomains: rule.matchSubdomains !== false,
          ...darkThemeField(rule.darkTheme)
                }))
                .filter((rule) => rule.pattern)
            : []
    };
}

function normalizeTime(value, fallback) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

function resolveRule(hostname, settings, includeDisabled) {
    const matches = settings.siteRules.filter((rule) => {
        if (!includeDisabled && !rule.enabled) return false;
        if (hostname === rule.pattern) return true;
        return rule.matchSubdomains && hostname.endsWith('.' + rule.pattern);
    });
    matches.sort((a, b) => b.pattern.length - a.pattern.length);
    return matches[0] || null;
}

function normalizePattern(pattern) {
    if (!pattern || typeof pattern !== 'string') return '';
    try {
        if (/^https?:\/\//i.test(pattern)) {
            return new URL(pattern).hostname.toLowerCase();
        }
    } catch (e) {
        return '';
    }
    return pattern
        .trim()
        .replace(/^\*\./, '')
        .replace(/^www\./, '')
        .replace(/\/.*$/, '')
        .toLowerCase();
}

function createId() {
    return String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);
}
