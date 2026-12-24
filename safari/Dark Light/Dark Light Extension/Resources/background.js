const SETTINGS_KEY = 'darkLightSettings';
const ENABLED_KEY = 'darkLightEnabled';
const ENTITLEMENTS_KEY = 'darkLightEntitlements';
const LEGACY_FOLLOW_SYSTEM_KEY = 'darkLightLegacyFollowSystem';
const SAFARI_NATIVE_APP_ID = 'com.ct106.darklight.Extension';

const SETTINGS_VERSION = 2;
const MODE_FOLLOW_SYSTEM = 'followSystem';
const MODE_FORCE_DARK = 'forceDark';
const MODE_FORCE_LIGHT = 'forceLight';
const MODE_TIME_BASED = 'timeBased';
const MODE_PRESERVE_SITE = 'preserveSite';
const MODE_INHERIT = 'inherit';
const PREPAINT_SCRIPT_PREFIX = 'dark-light-prepaint-';
const FREE_RULE_LIMIT = 3;
const APTABASE_APP_KEY = 'A-SH-bbdd4c14987492eff040d704134d6906';
const APTABASE_EVENTS_URL = 'https://appstats.ct106.cc/api/v0/events';
const APTABASE_EXTENSION_STARTED_DATE_KEY = 'aptabaseExtensionStartedDate';
const APTABASE_SESSION_ID = `${Math.floor(Date.now() / 1000)}${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
// Only reconcile cloud data once per background-page lifetime.  Repeatedly
// pulling it during entitlement refreshes can overwrite edits made locally.
let hasReconciledICloudSettings = false;

const PREPAINT_CSS_BY_MODE = {
  [MODE_FORCE_LIGHT]: 'prepaint-force-light.css',
  [MODE_FORCE_DARK]: 'prepaint-force-dark.css',
  [MODE_TIME_BASED]: 'prepaint-fallback.css',
  [MODE_FOLLOW_SYSTEM]: 'prepaint-follow-system.css'
};


function setBadgeOff() {
  chrome.action.setBadgeText({ text: '' });
  chrome.tabs.query({}, (tabs) => tabs.forEach((tab) => refreshBadgeForTab(tab.id, tab.url)));
}

function trackAptabaseEvent(eventName) {
  const manifest = chrome.runtime.getManifest();
  const event = {
    timestamp: new Date().toISOString(),
    sessionId: APTABASE_SESSION_ID,
    eventName,
    systemProps: {
      locale: navigator.language || 'unknown',
      osName: navigator.platform || 'browser',
      osVersion: 'unknown',
      deviceModel: 'browser-extension',
      isDebug: false,
      appVersion: manifest.version,
      sdkVersion: `dark-light-extension@${manifest.version}`
    }
  };

  void fetch(APTABASE_EVENTS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'App-Key': APTABASE_APP_KEY
    },
    credentials: 'omit',
    body: JSON.stringify([event])
  }).catch(() => {});
}

function trackExtensionStartedOncePerDay() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  chrome.storage.local.get([APTABASE_EXTENSION_STARTED_DATE_KEY], (result) => {
    if (chrome.runtime.lastError || result[APTABASE_EXTENSION_STARTED_DATE_KEY] === today) return;

    chrome.storage.local.set({ [APTABASE_EXTENSION_STARTED_DATE_KEY]: today }, () => {
      if (!chrome.runtime.lastError) trackAptabaseEvent('extension_started');
    });
  });
}

function refreshTabAppearance(tabId) {
  if (typeof tabId !== 'number') return;

  chrome.tabs.sendMessage(tabId, { action: 'darkLightRefresh' }, () => {
    if (chrome.runtime.lastError) {
      // Ignore tabs without a live content script, such as browser internal pages.
    }
  });
}

function setBadgeState(tabId, appearance, mode, isSiteRule = false) {
  const isForcedDark = mode === 'forceDark';
  const isForcedLight = mode === 'forceLight';
  const isFollowSystem = mode === 'followSystem';
  const isTimeBased = mode === MODE_TIME_BASED;
  const isPreserveSite = mode === 'preserveSite';
  const modeText = isForcedDark ? '🌙' : isForcedLight ? '☀️' : isFollowSystem ? 'A' : isTimeBased ? 'T' : isPreserveSite ? 'O' : '';
  // "S:" marks a site-specific rule instead of the default mode.
  const text = modeText && isSiteRule ? `S:${modeText}` : modeText;
  const color = isForcedDark ? '#2f3a40' : isForcedLight ? '#0b5cff' : '#334155';

  chrome.action.setBadgeText({ text, tabId });
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  // setBadgeTextColor is not supported in Firefox; guard with try/catch
  try {
    chrome.action.setBadgeTextColor({ color: '#ffffff', tabId });
  } catch (_) {
    // Firefox does not support setBadgeTextColor — silently ignore
  }
}

function resolveBadgeForUrl(url, settings) {
  try {
    const hostname = normalizePattern(new URL(url).hostname);
    const matches = settings.siteRules.filter((rule) => {
      if (!rule.enabled) return false;
      return hostname === rule.pattern || (rule.matchSubdomains && hostname.endsWith('.' + rule.pattern));
    });
    matches.sort((a, b) => b.pattern.length - a.pattern.length);
    const rule = matches[0];
    const isSiteRule = !!rule && rule.mode !== MODE_INHERIT;
    return { mode: isSiteRule ? rule.mode : settings.defaultMode, isSiteRule };
  } catch (_) {
    return null;
  }
}

function loadExtensionEnabled(callback) {
  chrome.storage.local.get([ENABLED_KEY], (result) => callback(result[ENABLED_KEY] !== false));
}

function setBadgePaused(tabId) {
  chrome.action.setBadgeText({ text: '—', tabId });
  chrome.action.setBadgeBackgroundColor({ color: '#8a939b', tabId });
  try {
    chrome.action.setBadgeTextColor({ color: '#ffffff', tabId });
  } catch (_) {
    // Firefox does not support setBadgeTextColor — silently ignore
  }
}

function refreshBadgeForTab(tabId, url) {
  if (typeof tabId !== 'number') return;
  loadExtensionEnabled((enabled) => {
    if (!enabled) {
      setBadgePaused(tabId);
      return;
    }
    if (!/^https?:\/\//i.test(url || '')) {
      chrome.action.setBadgeText({ text: '', tabId });
      return;
    }
    loadSettings((settings) => {
      const badge = resolveBadgeForUrl(url, settings);
      if (badge) setBadgeState(tabId, null, badge.mode, badge.isSiteRule);
    });
  });
}

function refreshBadgeForTabId(tabId) {
  chrome.tabs.get(tabId, (tab) => {
    if (!chrome.runtime.lastError) refreshBadgeForTab(tabId, tab?.url);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setBadgeOff();
  syncPrepaintContentScripts();
});
chrome.runtime.onInstalled.addListener(refreshProStateAndSync);
chrome.runtime.onInstalled.addListener(() => {
  loadLegacyFollowSystem((legacyFollowSystem) => {
    getStoredEntitlements((entitlements) => setStoredEntitlements({ ...entitlements, legacyFollowSystem }));
  });
});
chrome.runtime.onStartup.addListener(() => {
  trackExtensionStartedOncePerDay();
  setBadgeOff();
  syncPrepaintContentScripts();
});
chrome.runtime.onStartup.addListener(refreshProStateAndSync);
chrome.tabs.onActivated.addListener(({ tabId }) => {
  refreshTabAppearance(tabId);
  refreshBadgeForTabId(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    refreshBadgeForTab(tabId, changeInfo.url || tab.url);
  }
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== 'local' || !changes[ENABLED_KEY]) return;
  syncPrepaintContentScripts();
  chrome.tabs.query({}, (tabs) => tabs.forEach((tab) => refreshBadgeForTab(tab.id, tab.url)));
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && changes[SETTINGS_KEY]) {
    if (changes[SETTINGS_KEY].newValue?.defaultMode !== MODE_FOLLOW_SYSTEM) {
      revokeLegacyFollowSystem();
    }
    pushSettingsToICloud(changes[SETTINGS_KEY].newValue);
    syncPrepaintContentScripts(changes[SETTINGS_KEY].newValue);
    chrome.tabs.query({}, (tabs) => tabs.forEach((tab) => refreshBadgeForTab(tab.id, tab.url)));
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'getPageHostname') {
    let hostname = '';
    try {
      hostname = new URL(sender.tab?.url).hostname;
    } catch {
      // A tab without a visible URL cannot supply a page policy.
    }
    sendResponse(hostname);
    return;
  }

  if (message.action === 'getInterfaceLanguage') {
    sendNativeMessage({ action: 'getInterfaceLanguage' }, (response) => {
      const language = typeof response?.language === 'string' ? response.language : null;
      const revision = typeof response?.revision === 'number' ? response.revision : 0;
      sendResponse({ language, revision });
    });
    return true;
  }

  if (message.action === 'setInterfaceLanguage') {
    sendNativeMessage({ action: 'setInterfaceLanguage', language: message.language }, (response) => {
      if (response?.ok !== true) {
        sendResponse(response || { ok: false });
        return;
      }
      chrome.storage.local.set({
        userLanguage: response.language,
        hostInterfaceLanguageRevision: response.revision
      }, () => sendResponse(response));
    });
    return true;
  }

  if (message.action === 'setBadgeState') {
    if (sender.frameId > 0) return;
    const tabId = message.tabId ?? sender.tab?.id;
    if (typeof tabId === 'number') {
      loadExtensionEnabled((enabled) => {
        if (enabled) setBadgeState(tabId, message.effectiveAppearance, message.mode, message.source === 'siteRule');
        refreshBadgeForTabId(tabId);
      });
    }
  }
  if (message.action === 'clearBadgeState') {
    const tabId = message.tabId ?? sender.tab?.id;
    if (typeof tabId === 'number') {
      chrome.action.setBadgeText({ text: '', tabId });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  }

  if (message.action === 'getProState') {
    getStoredEntitlements((entitlements) => {
      // This reply is on the first-paint path of every content script.  Do
      // not hold it behind StoreKit: Safari can leave a new address-bar page
      // showing only the document_start prepaint layer while that query is
      // pending.  Return the cached/default state now; storage.onChanged in
      // the content script applies the authoritative result when it arrives.
      sendResponse(entitlements);
      if (!entitlements.checkedAt) {
        refreshProStateAndSync();
      }
    });
    return true;
  }

  if (message.action === 'refreshProState') {
    refreshProStateAndSync((entitlements) => sendResponse(entitlements));
    return true;
  }

  if (message.action === 'setICloudSyncEnabled') {
    sendNativeMessage({ action: 'setICloudSyncEnabled', enabled: message.enabled === true }, (response) => {
      if (response?.ok !== true) {
        console.warn('[DarkLight] iCloud sync update failed', response?.error);
        sendResponse(response);
        return;
      }
      storeEntitlementsFromNative(response, (entitlements) => {
        if (entitlements.isPro && entitlements.iCloudSyncEnabled) {
          // Enabling sync must never make an empty or stale cloud record win
          // over rules that already exist on this device.
          reconcileSettingsWithICloud((_, didReconcile) => {
            if (didReconcile) hasReconciledICloudSettings = true;
            sendResponse(entitlements);
          });
        } else {
          sendResponse(entitlements);
        }
      });
    });
    return true;
  }

  if (message.action === 'openPremium') {
    sendNativeMessage({ action: 'openPremium' }, (response) => {
      if (response?.ok === true) {
        sendResponse(response);
        return;
      }
      openPremiumDeepLinkFallback((fallbackResponse) => {
        sendResponse(fallbackResponse);
      });
    });
    return true;
  }
});

function openPremiumDeepLinkFallback(callback) {
  if (!chrome.tabs?.create) {
    callback?.({ ok: false, error: 'openPremiumFailed' });
    return;
  }

  chrome.tabs.create({ url: 'darklight://premium' }, () => {
    if (chrome.runtime.lastError) {
      callback?.({ ok: false, error: chrome.runtime.lastError.message });
      return;
    }
    callback?.({ ok: true, source: 'tabsCreate' });
  });
}

function defaultEntitlements() {
  return {
    supportsPro: false,
    isPro: true,
    iCloudSyncEnabled: false,
    source: 'local',
    checkedAt: 0
  };
}

function getStoredEntitlements(callback) {
  chrome.storage.local.get([ENTITLEMENTS_KEY], (result) => {
    callback({
      ...defaultEntitlements(),
      ...(result[ENTITLEMENTS_KEY] || {})
    });
  });
}

function setStoredEntitlements(entitlements, callback) {
  chrome.storage.local.set({ [ENTITLEMENTS_KEY]: entitlements }, () => {
    if (typeof callback === 'function') callback(entitlements);
  });
}

function storeEntitlementsFromNative(response, callback) {
  loadLegacyFollowSystem((legacyFollowSystem) => {
    const entitlements = {
      supportsPro: true,
      isPro: response.isPro === true,
      iCloudSyncEnabled: response?.iCloudSyncEnabled === true,
      legacyFollowSystem,
      source: 'native',
      checkedAt: Date.now()
    };
    setStoredEntitlements(entitlements, callback);
  });
}

// Follow System became a Premium default mode. Users whose default was already
// Follow System keep it until they switch the default to another mode.
function loadLegacyFollowSystem(callback) {
  chrome.storage.local.get([LEGACY_FOLLOW_SYSTEM_KEY], (result) => {
    if (typeof result[LEGACY_FOLLOW_SYSTEM_KEY] === 'boolean') {
      callback(result[LEGACY_FOLLOW_SYSTEM_KEY]);
      return;
    }
    chrome.storage.sync.get([SETTINGS_KEY], (syncResult) => {
      const legacyFollowSystem = syncResult[SETTINGS_KEY]?.defaultMode === MODE_FOLLOW_SYSTEM;
      chrome.storage.local.set({ [LEGACY_FOLLOW_SYSTEM_KEY]: legacyFollowSystem }, () => callback(legacyFollowSystem));
    });
  });
}

function revokeLegacyFollowSystem() {
  chrome.storage.local.get([LEGACY_FOLLOW_SYSTEM_KEY], (result) => {
    if (result[LEGACY_FOLLOW_SYSTEM_KEY] === false) return;
    chrome.storage.local.set({ [LEGACY_FOLLOW_SYSTEM_KEY]: false }, () => {
      getStoredEntitlements((entitlements) => setStoredEntitlements({ ...entitlements, legacyFollowSystem: false }));
    });
  });
}

function refreshProStateAndSync(callback) {
  sendNativeMessage({ action: 'getProState' }, (response) => {
    // A failed native read tells us nothing about Premium availability.
    if (response?.ok !== true) {
      console.warn('[DarkLight] Premium refresh failed', response?.error);
      if (callback) getStoredEntitlements(callback);
      return;
    }
    storeEntitlementsFromNative(response, (entitlements) => {
      if (entitlements.isPro && entitlements.iCloudSyncEnabled && !hasReconciledICloudSettings) {
        reconcileSettingsWithICloud((_, didReconcile) => {
          if (didReconcile) hasReconciledICloudSettings = true;
          if (typeof callback === 'function') callback(entitlements);
        });
        return;
      }
      if (typeof callback === 'function') callback(entitlements);
    });
  });
}

function hasSiteRules(settings) {
  return Array.isArray(settings?.siteRules) && settings.siteRules.length > 0;
}

// On first connection, merge the two copies.  The old implementation treated
// the whole cloud object as authoritative, so one device could erase every
// rule on another.  When the same host exists on both devices, the local edit
// wins; unrelated rules from both devices are retained.
function reconcileSettingsWithICloud(callback) {
  pullSettingsFromICloud((cloudSettings, didRead) => {
    if (!didRead) {
      // A transport error is not an empty cloud snapshot.
      callback?.(null, false);
      return;
    }
    // Read the local copy after the native reply so edits made while waiting
    // participate in reconciliation.
    chrome.storage.sync.get([SETTINGS_KEY], (localResult) => {
      if (chrome.runtime.lastError) {
        callback?.(null, false);
        return;
      }
      const localSettings = localResult[SETTINGS_KEY];
      const mergedSettings = mergeSettings(localSettings, cloudSettings);
      if (!mergedSettings) {
        callback?.(null, true);
        return;
      }

      if (JSON.stringify(mergedSettings) !== JSON.stringify(localSettings)) {
        // The settings-change listener forwards this final snapshot to iCloud.
        chrome.storage.sync.set({ [SETTINGS_KEY]: mergedSettings }, () => {
          if (chrome.runtime.lastError) {
            callback?.(null, false);
            return;
          }
          callback?.(mergedSettings, true);
        });
        return;
      }

      // No local change event will fire when the local rules already win.
      if (JSON.stringify(mergedSettings) !== JSON.stringify(cloudSettings)) {
        pushSettingsToICloud(mergedSettings);
      }
      callback?.(mergedSettings, true);
    });
  });
}

function mergeSettings(localSettings, cloudSettings) {
  const local = localSettings && typeof localSettings === 'object' ? localSettings : null;
  const cloud = cloudSettings && typeof cloudSettings === 'object' ? cloudSettings : null;
  if (!local && !cloud) return null;
  if (!local) return cloud;
  if (!cloud) return local;

  const rules = new Map();
  const addRules = (settings) => {
    (Array.isArray(settings.siteRules) ? settings.siteRules : []).forEach((rule) => {
      if (!rule || typeof rule !== 'object') return;
      const key = rule.pattern || rule.id;
      if (key) rules.set(key, rule);
    });
  };
  addRules(cloud);
  addRules(local);
  return { ...cloud, ...local, siteRules: [...rules.values()] };
}

function pullSettingsFromICloud(callback) {
  sendNativeMessage({ action: 'getCloudSettings' }, (response) => {
    const settings = response?.settings;
    const valid = settings === null ||
      (settings && typeof settings === 'object' && !Array.isArray(settings));
    if (response?.ok !== true || !valid) {
      callback?.(null, false);
      return;
    }
    // Never expose the raw cloud snapshot as local settings.
    callback?.(settings, true);
  });
}

function pushSettingsToICloud(settings) {
  if (!settings || typeof settings !== 'object') return;

  getStoredEntitlements((entitlements) => {
    if (!entitlements.isPro || !entitlements.iCloudSyncEnabled) return;
    sendNativeMessage({ action: 'setCloudSettings', settings }, () => {});
  });
}

function sendNativeMessage(message, callback) {
  if (!chrome.runtime.sendNativeMessage) {
    callback?.({ ok: false, error: 'nativeMessagingUnavailable' });
    return;
  }

  try {
    chrome.runtime.sendNativeMessage(SAFARI_NATIVE_APP_ID, message, (response) => {
      if (chrome.runtime.lastError) {
        callback?.({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      callback?.(response || { ok: false, error: 'emptyResponse' });
    });
  } catch (error) {
    callback?.({ ok: false, error: String(error) });
  }
}


function syncPrepaintContentScripts(settingsOverride) {
  if (!chrome.scripting?.getRegisteredContentScripts) return;

  const applySettings = (settings) => loadExtensionEnabled((enabled) => applySettingsForState(settings, enabled));
  const applySettingsForState = (settings, enabled) => {
    getStoredEntitlements((entitlements) => {
      let finalSettings = normalizeSettings(settings);
      if (entitlements.supportsPro && !entitlements.isPro) {
        finalSettings.siteRules = finalSettings.siteRules.slice(0, FREE_RULE_LIMIT);
      }
      const scripts = enabled ? buildPrepaintContentScripts(finalSettings) : [];

      chrome.scripting.getRegisteredContentScripts({}, (registeredScripts) => {
        if (chrome.runtime.lastError) return;

        const registeredIds = (registeredScripts || [])
          .map((script) => script.id)
          .filter((id) => typeof id === 'string' && id.startsWith(PREPAINT_SCRIPT_PREFIX));

        // Keep a correct persistent document_start stylesheet in place while
        // the background worker wakes up; unregistering it creates a white
        // first-frame window before a replacement can be registered.
        if (hasMatchingPrepaintScripts(registeredScripts || [], scripts)) return;

        const registerNext = () => {
          if (scripts.length === 0) return;
          chrome.scripting.registerContentScripts(scripts, () => {});
        };

        if (registeredIds.length === 0) {
          registerNext();
          return;
        }

        chrome.scripting.unregisterContentScripts({ ids: registeredIds }, () => {
          if (chrome.runtime.lastError) return;
          registerNext();
        });
      });
    });
  };

  if (settingsOverride) {
    applySettings(settingsOverride);
    return;
  }
  loadSettings(applySettings);
}

function hasMatchingPrepaintScripts(registeredScripts, expectedScripts) {
  const registered = (registeredScripts || [])
    .filter((script) => typeof script.id === 'string' && script.id.startsWith(PREPAINT_SCRIPT_PREFIX))
    .sort((a, b) => a.id.localeCompare(b.id));
  const expected = (expectedScripts || []).slice().sort((a, b) => a.id.localeCompare(b.id));

  return registered.length === expected.length && expected.every((script, index) => {
    const existing = registered[index];
    return existing.id === script.id &&
      sameStringArrays(existing.matches, script.matches) &&
      sameStringArrays(existing.excludeMatches, script.excludeMatches) &&
      sameStringArrays(existing.css, script.css) &&
      existing.runAt === script.runAt &&
      existing.allFrames === script.allFrames &&
      existing.persistAcrossSessions === script.persistAcrossSessions;
  });
}

function sameStringArrays(left, right) {
  const normalizedLeft = (left || []).slice().sort();
  const normalizedRight = (right || []).slice().sort();
  return normalizedLeft.length === normalizedRight.length && normalizedLeft.every((value, index) => value === normalizedRight[index]);
}

function buildPrepaintContentScripts(settings) {
  const allEnabledRules = settings.siteRules.filter((rule) => rule.enabled && rule.mode !== MODE_INHERIT);
  const rules = allEnabledRules.filter((rule) => PREPAINT_CSS_BY_MODE[rule.mode]);
  const usedIds = new Set();
  const scripts = [];
  const defaultCss = PREPAINT_CSS_BY_MODE[settings.defaultMode];

  if (defaultCss) {
    const defaultExcludeMatches = unique(allEnabledRules
      .filter((rule) => rule.mode !== MODE_INHERIT && rule.mode !== settings.defaultMode)
      .flatMap(matchPatternsForRule));

    const defaultScript = {
      id: PREPAINT_SCRIPT_PREFIX + 'default',
      matches: ['<all_urls>'],
      css: [defaultCss],
      runAt: 'document_start',
      allFrames: false,
      persistAcrossSessions: true
    };
    if (defaultExcludeMatches.length > 0) defaultScript.excludeMatches = defaultExcludeMatches;
    usedIds.add(defaultScript.id);
    scripts.push(defaultScript);
  }

  return scripts.concat(rules.map((rule, index) => {
    const matches = matchPatternsForRule(rule);
    if (matches.length === 0) return null;
    const excludeMatches = unique(allEnabledRules.filter((other) => other !== rule && isMoreSpecificCoveredRule(rule, other)).flatMap(matchPatternsForRule));
    const script = {
      id: createPrepaintScriptId(rule, index, usedIds),
      matches,
      css: [PREPAINT_CSS_BY_MODE[rule.mode]],
      runAt: 'document_start',
      allFrames: false,
      persistAcrossSessions: true
    };
    if (excludeMatches.length > 0) script.excludeMatches = excludeMatches;
    return script;
  }).filter(Boolean));
}

function createPrepaintScriptId(rule, index, usedIds) {
  const rawId = rule.id || rule.pattern || String(index);
  const safeId = rawId.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || String(index);
  let scriptId = PREPAINT_SCRIPT_PREFIX + safeId;
  if (!usedIds.has(scriptId)) {
    usedIds.add(scriptId);
    return scriptId;
  }
  scriptId = `${scriptId}-${index}`;
  usedIds.add(scriptId);
  return scriptId;
}

function matchPatternsForRule(rule) {
  const host = normalizePattern(rule.pattern);
  if (!host) return [];
  const patterns = [`*://${host}/*`];
  if (rule.matchSubdomains !== false && host !== 'localhost' && !isIPAddress(host)) {
    patterns.push(`*://*.${host}/*`);
  }
  return patterns;
}

function isMoreSpecificCoveredRule(parentRule, childRule) {
  if (!parentRule.matchSubdomains) return false;
  if (childRule.pattern.length <= parentRule.pattern.length) return false;
  return childRule.pattern.endsWith('.' + parentRule.pattern);
}

function isIPAddress(host) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

function unique(items) {
  return [...new Set(items)];
}

function loadSettings(callback) {
  chrome.storage.sync.get([SETTINGS_KEY, 'lightForceEnabled', 'runMode', 'siteList'], (result) => {
    const existing = result[SETTINGS_KEY];
    if (existing && existing.version === SETTINGS_VERSION) {
      callback(normalizeSettings(existing));
      return;
    }
    const migrated = migrateLegacySettings(result);
    chrome.storage.sync.set({ [SETTINGS_KEY]: migrated }, () => callback(migrated));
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
        id: String(Date.now() + Math.random()),
        pattern,
        mode: MODE_FORCE_LIGHT,
        enabled: true,
        matchSubdomains: true
      });
    });
  }
  return normalizeSettings({
    version: SETTINGS_VERSION,
    defaultMode: legacyEnabled && runMode !== 'inclusion' ? MODE_FORCE_LIGHT : MODE_FOLLOW_SYSTEM,
    siteRules
  });
}

function normalizeSettings(settings) {
  const validDefaultModes = [MODE_FOLLOW_SYSTEM, MODE_FORCE_DARK, MODE_FORCE_LIGHT, MODE_TIME_BASED, MODE_PRESERVE_SITE];
  const validRuleModes = [...validDefaultModes, MODE_INHERIT];
  const normalized = {
    version: SETTINGS_VERSION,
    defaultMode: validDefaultModes.includes(settings?.defaultMode) ? settings.defaultMode : MODE_FOLLOW_SYSTEM,
    darkTimeStart: normalizeTime(settings?.darkTimeStart, '19:00'),
    darkTimeEnd: normalizeTime(settings?.darkTimeEnd, '07:00'),
    siteRules: []
  };
  if (Array.isArray(settings?.siteRules)) {
    normalized.siteRules = settings.siteRules.map((rule) => ({
      id: rule.id || String(Date.now() + Math.random()),
      pattern: normalizePattern(rule.pattern),
      mode: validRuleModes.includes(rule.mode) ? rule.mode : MODE_FOLLOW_SYSTEM,
      enabled: rule.enabled !== false,
      matchSubdomains: rule.matchSubdomains !== false
    })).filter((rule) => rule.pattern);
  }
  return normalized;
}

function normalizeTime(value, fallback) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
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
  return pattern.trim().replace(/^\*\./, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase();
}
