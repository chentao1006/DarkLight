// Dark Light - per-site appearance controller.
// The runtime resolves a configured mode first, then applies a light or dark
// strategy to the current page. Chrome and Safari wrappers can keep this file
// as the shared content engine.

(function () {
// Safari can re-inject this document_start script into a JS realm that
// survived a soft navigation (e.g. an SPA route change or a bfcache
// restore) instead of a genuinely fresh page. Re-running the top-level
// `let`/`const` declarations below in that surviving realm throws
// "Can't create duplicate variable" and aborts the whole script before
// markPrepaintReady() ever runs, leaving the anti-flicker overlay stuck
// forever. Bail out instead of crashing.
if (window.__darkLightContentScriptLoaded) return;
window.__darkLightContentScriptLoaded = true;

// Exposed on the global object (matching this file's pre-IIFE behaviour as
// a plain top-level script, where these were already global bindings) in
// case a test harness ever drives this file directly, mirroring
// chromium/content.js.
globalThis.applyResolvedSettings = applyResolvedSettings;
globalThis.resolveEffectiveAppearance = resolveEffectiveAppearance;

const SETTINGS_KEY = 'darkLightSettings';
const ENABLED_KEY = 'darkLightEnabled';
const ENTITLEMENTS_KEY = 'darkLightEntitlements';
const SETTINGS_VERSION = 2;
const FREE_RULE_LIMIT = 3;
const MODE_FOLLOW_SYSTEM = 'followSystem';
const MODE_FORCE_DARK = 'forceDark';
const MODE_FORCE_LIGHT = 'forceLight';
const MODE_TIME_BASED = 'timeBased';
const MODE_PRESERVE_SITE = 'preserveSite';
const MODE_INHERIT = 'inherit';
const VALID_DEFAULT_MODES = [MODE_FORCE_DARK, MODE_FORCE_LIGHT, MODE_FOLLOW_SYSTEM, MODE_TIME_BASED, MODE_PRESERVE_SITE];
const PRO_MODES = new Set([MODE_TIME_BASED]);

const MATCH_ATTRS = [
  'theme',
  'data-theme',
  'data-color-mode',
  'data-color-scheme',
  'data-mode',
  'data-appearance',
  'data-bs-theme'
];

const THEME_CLASSES = [
  'dark',
  'light',
  'dark-mode',
  'light-mode',
  'dark-theme',
  'light-theme',
  'theme-dark',
  'theme-light',
  'night',
  'day',
  'night-mode',
  'day-mode',
  'theme-system'
];

// Sites with a complete native dark theme that a generated one cannot match
// (Bilibili keeps a light mint canvas and wave illustration behind Dark
// Reader). The site reads its preference from a cookie while its scripts
// start, which is after this document_start script, so switching the cookie
// here selects the native theme, including its dark background artwork.
const NATIVE_THEME_ADAPTERS = [
  {
    domain: 'bilibili.com',
    cookie: 'theme_style',
    darkClass: 'bili_dark'
  }
];

let currentSettings = null;
// Master switch from the popup. When off, every page is left untouched.
let extensionEnabled = true;
// Never start a child renderer while the containing page's policy is unknown.
let pageHostname = window === window.top ? window.location.hostname : null;
let pendingSettings = null;
if (pageHostname === null) {
  chrome.runtime.sendMessage({ action: 'getPageHostname' }, (hostname) => {
    pageHostname = chrome.runtime.lastError ? '' : hostname || '';
    if (pendingSettings) applyResolvedSettings(pendingSettings);
    pendingSettings = null;
  });
}
let currentEntitlements = { supportsPro: true, isPro: false, iCloudSyncEnabled: false };
let activeAppearance = null;
let activeDarkTheme = darkThemePreset('standard');
let themeObserver = null;
let darkReadabilityScrollHandler = null;
let darkReadabilityScrollFrame = null;
let appearanceRunId = 0;
let systemSchemeMediaQuery = null;
let systemSchemeChangeHandler = null;
let timeBasedRefreshTimer = null;
let darkReaderResumeRestartTimer = null;
let darkReaderSystemAppearanceRestartTimer = null;
const themeSnapshots = new WeakMap();
const lightSurfaceForegroundSnapshots = new WeakMap();

loadSettings((settings) => {
  applyResolvedSettings(settings);
});
loadEntitlements((entitlements) => {
  const wasRestricted = requiresProUpgrade();
  currentEntitlements = entitlements;
  if (currentSettings && wasRestricted !== requiresProUpgrade()) {
    lastAppliedState = null;
    applyResolvedSettings(currentSettings);
  }
});
setupSystemAppearanceListener();

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== 'local' || !changes[ENABLED_KEY]) return;
  loadSettings(applyResolvedSettings);
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && changes[SETTINGS_KEY]) {
    applyResolvedSettings(normalizeSettings(changes[SETTINGS_KEY].newValue));
  }
  if (namespace === 'local' && changes[ENTITLEMENTS_KEY]) {
    const wasRestricted = requiresProUpgrade();
    currentEntitlements = normalizeEntitlements(changes[ENTITLEMENTS_KEY].newValue);
    if (currentSettings && wasRestricted !== requiresProUpgrade()) {
      lastAppliedState = null;
      applyResolvedSettings(currentSettings);
    }
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.action === 'darkLightRefresh') {
    loadSettings((settings) => {
      const stateBeforeRefresh = lastAppliedState;
      applyResolvedSettings(settings);
      // Safari sends this when a tab is activated. If the page was suspended
      // while Dark Reader was applying styles, merely re-reading unchanged
      // settings cannot complete that interrupted dynamic-theme pass.
      if (stateBeforeRefresh === lastAppliedState) {
        restartDarkReaderAfterTabActivation();
      }
    });
  }
});

let lastAppliedState = null;

function shouldSkipFrameAppearance(settings) {
  if (!extensionEnabled) return true;
  if (window === window.top) return false;
  if (!pageHostname) return true;
  const rule = resolveRule(pageHostname, settings);
  return (rule && rule.mode !== MODE_INHERIT ? rule.mode : settings.defaultMode) === MODE_PRESERVE_SITE;
}

function applyResolvedSettings(settings) {
  if (pageHostname === null) {
    pendingSettings = settings;
    return;
  }
  const normalized = normalizeSettings(settings);
  currentSettings = normalized;
  const allowed = effectiveSettings(normalized);
  const hostname = window.location.hostname;
  const rule = resolveRule(hostname, allowed);
  const configuredMode = shouldSkipFrameAppearance(allowed) ? MODE_PRESERVE_SITE : rule && rule.mode !== MODE_INHERIT ? rule.mode : allowed.defaultMode;
  const effectiveAppearance = resolveEffectiveAppearance(configuredMode, allowed);
  const pageRule = window === window.top ? rule : resolveRule(pageHostname, allowed);
  activeDarkTheme = normalizeDarkTheme(rule?.darkTheme ?? pageRule?.darkTheme ?? allowed.darkTheme) || darkThemePreset('standard');
  scheduleTimeBasedRefresh(configuredMode, allowed);

  const stateString = JSON.stringify(allowed) + '|' + JSON.stringify(activeDarkTheme) + '|' + effectiveAppearance + '|' + configuredMode;
  if (lastAppliedState === stateString) {
    if (configuredMode === MODE_PRESERVE_SITE) {
      try {
        chrome.runtime.sendMessage({ action: 'setBadgeState', mode: configuredMode, effectiveAppearance, source: rule ? 'siteRule' : 'default' });
      } catch (e) {}
    } else {
      try {
        chrome.runtime.sendMessage({ action: 'setBadgeState', mode: configuredMode, effectiveAppearance, source: rule ? 'siteRule' : 'default' });
      } catch (e) {}
    }
    if (effectiveAppearance === 'dark' || document.readyState !== 'loading' || configuredMode === MODE_PRESERVE_SITE) {
      markPrepaintReady();
    }
    return;
  }
  lastAppliedState = stateString;

  const runId = ++appearanceRunId;
  if (activeAppearance !== null || configuredMode !== MODE_PRESERVE_SITE) cleanupAppearanceOverrides();
  syncNativeTheme(configuredMode === MODE_PRESERVE_SITE ? null : effectiveAppearance);
  if (configuredMode === MODE_PRESERVE_SITE) {
    activeAppearance = null;
    try {
      chrome.runtime.sendMessage({
        action: 'setBadgeState',
        mode: configuredMode,
        effectiveAppearance,
        source: rule ? 'siteRule' : 'default'
      });
    } catch (e) {}
    markPrepaintReady();
    return;
  }

  activeAppearance = effectiveAppearance;

  try {
    chrome.runtime.sendMessage({
      action: 'setBadgeState',
      mode: configuredMode,
      effectiveAppearance,
      source: rule ? 'siteRule' : 'default'
    });
  } catch (e) {}

  if (effectiveAppearance === 'dark') {
    applyDarkLight(runId);
  } else {
    applyLightForce(runId);
  }
}

function isCurrentRun(runId) {
  return runId === appearanceRunId;
}

function restartDarkReaderAfterTabActivation() {
  const runId = appearanceRunId;
  if (activeAppearance !== 'dark' || !isCurrentRun(runId)) return;
  if (!window.DarkReader?.disable || !window.DarkReader?.enable) return;

  clearTimeout(darkReaderResumeRestartTimer);
  darkReaderResumeRestartTimer = setTimeout(() => {
    if (!isCurrentRun(runId) || document.visibilityState === 'hidden') return;
    try {
      // This is deliberately a clean Dynamic Theme restart, matching the
      // successful reload path instead of trying to recolour stale output.
      window.DarkReader.disable();
      window.DarkReader.enable(darkReaderOptions());
      [100, 500, 1500].forEach((delay) => {
        setTimeout(() => {
          if (isCurrentRun(runId) && document.visibilityState !== 'hidden') {
            repairLightSurfaces(runId);
          }
        }, delay);
      });
    } catch (e) {
      console.warn('[Dark Light] Could not restart Dark Reader after tab activation.', e);
    }
  }, 0);
}

// Safari can dispatch the system-appearance media-query event while a page is
// still applying its own dark-mode CSS. A single immediate Dark Reader pass
// then captures the halfway state (dark backgrounds with stale foregrounds).
// Rebuild once the page's appearance handler has settled and repeat the
// existing readability repairs until the dynamic stylesheet tree is complete.
function restartDarkReaderAfterSystemAppearanceChange(runId) {
  clearTimeout(darkReaderSystemAppearanceRestartTimer);
  darkReaderSystemAppearanceRestartTimer = setTimeout(() => {
    if (!isCurrentRun(runId) || activeAppearance !== 'dark') return;
    if (!window.DarkReader?.disable || !window.DarkReader?.enable) return;

    try {
      window.DarkReader.disable();
      window.DarkReader.enable(darkReaderOptions());
      [100, 500, 1500].forEach((delay) => {
        setTimeout(() => {
          if (isCurrentRun(runId) && activeAppearance === 'dark') {
            repairLightSurfaces(runId);
          }
        }, delay);
      });
    } catch (e) {
      console.warn('[Dark Light] Could not restart Dark Reader after a system appearance change.', e);
    }
  }, 50);
}

function markPrepaintReady() {
  document.documentElement?.setAttribute('data-dl-ready', 'true');
}

function loadSettings(callback) {
  chrome.storage.local.get([ENABLED_KEY], (result) => {
    extensionEnabled = result[ENABLED_KEY] !== false;
    loadStoredSettings(callback);
  });
}

function loadStoredSettings(callback) {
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

function migrateLegacySettings(result) {
  const legacyEnabled = result.lightForceEnabled !== false;
  const siteList = Array.isArray(result.siteList) ? result.siteList : [];
  const runMode = result.runMode || 'inclusion';
  const siteRules = [];

  if (legacyEnabled && runMode === 'inclusion') {
    siteList.forEach((site) => {
      siteRules.push(createRule(site, MODE_FORCE_LIGHT));
    });
  }

  return normalizeSettings({
    version: SETTINGS_VERSION,
    defaultMode: legacyEnabled && runMode !== 'inclusion' ? MODE_FORCE_LIGHT : MODE_FOLLOW_SYSTEM,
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
  const validDefaultModes = allowedDefaultModes();
  const validRuleModes = allowedRuleModes();
  const normalized = {
    version: SETTINGS_VERSION,
    defaultMode: validDefaultModes.includes(settings.defaultMode) ? settings.defaultMode : MODE_FOLLOW_SYSTEM,
    darkTimeStart: normalizeTime(settings.darkTimeStart, '19:00'),
    darkTimeEnd: normalizeTime(settings.darkTimeEnd, '07:00'),
    ...darkThemeField(settings?.darkTheme),
    siteRules: []
  };

  if (Array.isArray(settings.siteRules)) {
    normalized.siteRules = settings.siteRules
      .map((rule) => ({
        id: rule.id || String(Date.now() + Math.random()),
        pattern: normalizePattern(rule.pattern),
        mode: validRuleModes.includes(rule.mode) ? rule.mode : MODE_FOLLOW_SYSTEM,
        enabled: rule.enabled !== false,
        matchSubdomains: rule.matchSubdomains !== false,
          ...darkThemeField(rule.darkTheme)
      }))
      .filter((rule) => rule.pattern);
  }

  return normalized;
}

function effectiveSettings(settings) {
  if (!requiresProUpgrade()) return settings;
  const {darkTheme, ...base} = settings;
  return {
    ...base,
    defaultMode: isLockedProMode(base.defaultMode) ? MODE_FOLLOW_SYSTEM : base.defaultMode,
    siteRules: base.siteRules.slice(0, FREE_RULE_LIMIT).map(({darkTheme, ...rule}) => ({
      ...rule, mode: isLockedProMode(rule.mode) ? MODE_FOLLOW_SYSTEM : rule.mode
    }))
  };
}

function allowedDefaultModes() {
  return VALID_DEFAULT_MODES;
}

function allowedRuleModes() {
  return [...allowedDefaultModes(), MODE_INHERIT];
}

function isLockedProMode(mode) {
  return PRO_MODES.has(mode) && currentEntitlements.supportsPro && !currentEntitlements.isPro;
}

function requiresProUpgrade() {
  return currentEntitlements.supportsPro && !currentEntitlements.isPro;
}

function loadEntitlements(callback) {
  chrome.runtime.sendMessage({ action: 'getProState' }, (response) => {
    if (chrome.runtime.lastError) {
      chrome.storage.local.get([ENTITLEMENTS_KEY], (result) => {
        callback(normalizeEntitlements(result[ENTITLEMENTS_KEY]));
      });
      return;
    }
    callback(normalizeEntitlements(response));
  });
}

function normalizeEntitlements(entitlements) {
  return {
    supportsPro: true,
    isPro: entitlements?.supportsPro === true && entitlements?.isPro === true,
    iCloudSyncEnabled: entitlements?.iCloudSyncEnabled === true
  };
}

function createRule(pattern, mode) {
  return {
    id: String(Date.now() + Math.random()),
    pattern: normalizePattern(pattern),
    mode,
    enabled: true,
    matchSubdomains: true
  };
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

function resolveRule(hostname, settings) {
  const normalizedHost = normalizePattern(hostname);
  const matches = settings.siteRules.filter((rule) => {
    if (!rule.enabled) return false;
    if (normalizedHost === rule.pattern) return true;
    return rule.matchSubdomains && normalizedHost.endsWith('.' + rule.pattern);
  });

  matches.sort((a, b) => b.pattern.length - a.pattern.length);
  return matches[0] || null;
}

function resolveEffectiveAppearance(configuredMode, settings = currentSettings) {
  if (configuredMode === MODE_FORCE_DARK) return 'dark';
  if (configuredMode === MODE_FORCE_LIGHT) return 'light';
  if (configuredMode === MODE_TIME_BASED) {
    return isDarkTime(new Date(), settings?.darkTimeStart, settings?.darkTimeEnd) ? 'dark' : 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function normalizeTime(value, fallback) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

function timeToMinutes(value) {
  const [hours, minutes] = normalizeTime(value, '00:00').split(':').map(Number);
  return hours * 60 + minutes;
}

function isDarkTime(now, start, end) {
  const startMinutes = timeToMinutes(normalizeTime(start, '19:00'));
  const endMinutes = timeToMinutes(normalizeTime(end, '07:00'));
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (startMinutes === endMinutes) return true;
  return startMinutes < endMinutes
    ? nowMinutes >= startMinutes && nowMinutes < endMinutes
    : nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

function scheduleTimeBasedRefresh(configuredMode, settings) {
  if (timeBasedRefreshTimer) {
    clearTimeout(timeBasedRefreshTimer);
    timeBasedRefreshTimer = null;
  }
  if (configuredMode !== MODE_TIME_BASED) return;

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const boundaries = [timeToMinutes(settings.darkTimeStart), timeToMinutes(settings.darkTimeEnd)];
  const minutesUntilBoundary = Math.min(...boundaries.map((boundary) => {
    const delta = (boundary - nowMinutes + 1440) % 1440;
    return delta === 0 ? 1440 : delta;
  }));
  const nextBoundary = new Date(now);
  nextBoundary.setSeconds(1, 0);
  nextBoundary.setMinutes(nextBoundary.getMinutes() + minutesUntilBoundary);
  timeBasedRefreshTimer = setTimeout(() => {
    timeBasedRefreshTimer = null;
    if (currentSettings) applyResolvedSettings(currentSettings);
  }, Math.max(1000, nextBoundary.getTime() - Date.now()));
}

function setupSystemAppearanceListener() {
  if (typeof window.matchMedia !== 'function') return;

  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemAppearanceChanged = () => {
    if (!currentSettings) return;

    const rule = resolveRule(window.location.hostname, currentSettings);
    const configuredMode = rule && rule.mode !== MODE_INHERIT ? rule.mode : currentSettings.defaultMode;
    if (configuredMode !== MODE_FOLLOW_SYSTEM) return;

    applyResolvedSettings(currentSettings);
    if (activeAppearance === 'dark') {
      restartDarkReaderAfterSystemAppearanceChange(appearanceRunId);
    }
  };

  if (systemSchemeMediaQuery && systemSchemeChangeHandler) {
    removeMediaQueryListener(systemSchemeMediaQuery, systemSchemeChangeHandler);
  }

  addMediaQueryListener(mediaQuery, onSystemAppearanceChanged);
  systemSchemeMediaQuery = mediaQuery;
  systemSchemeChangeHandler = onSystemAppearanceChanged;
}

function addMediaQueryListener(mediaQuery, handler) {
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handler);
  } else if (typeof mediaQuery.addListener === 'function') {
    mediaQuery.addListener(handler);
  }
}

function removeMediaQueryListener(mediaQuery, handler) {
  if (typeof mediaQuery.removeEventListener === 'function') {
    mediaQuery.removeEventListener('change', handler);
  } else if (typeof mediaQuery.removeListener === 'function') {
    mediaQuery.removeListener(handler);
  }
}

function getLuminance(r, g, b) {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    c = c / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function parseColor(colorStr) {
  if (!colorStr || colorStr === 'transparent' || colorStr === 'rgba(0, 0, 0, 0)') {
    return null;
  }
  const match = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (match) {
    const a = match[4] !== undefined ? parseFloat(match[4]) : 1;
    if (a < 0.1) return null;
    return { r: parseInt(match[1], 10), g: parseInt(match[2], 10), b: parseInt(match[3], 10), a };
  }
  return null;
}

function isNeutralColor(color) {
  if (!color) return false;
  return Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b) < 24;
}

function isDarkColor(r, g, b) {
  return getLuminance(r, g, b) < 0.12;
}

function isLightColor(r, g, b) {
  return getLuminance(r, g, b) > 0.4;
}

function isTextDark(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  const color = parseColor(style.color);
  return color && getLuminance(color.r, color.g, color.b) < 0.25;
}

function getEffectiveBackground(el) {
  if (!el) return null;
  const style = window.getComputedStyle(el);
  const bg = parseColor(style.backgroundColor);
  if (bg) return bg;

  const bgImage = style.backgroundImage;
  if (bgImage && bgImage !== 'none') {
    const gradientColors = bgImage.match(/rgba?\(\d+,\s*\d+,\s*\d+(?:,\s*[\d.]+)?\)/g);
    if (gradientColors) {
      let darkCount = 0;
      for (const colorStr of gradientColors) {
        const c = parseColor(colorStr);
        if (c && isDarkColor(c.r, c.g, c.b)) darkCount++;
      }
      if (darkCount > gradientColors.length / 2) return parseColor(gradientColors[0]);
    }
  }

  return null;
}

function isPageDark() {
  const majorTargets = document.querySelectorAll('body > div, #app, #__next, div, section, main, article');
  for (const el of majorTargets) {
    const rect = el.getBoundingClientRect();
    if (rect.width > window.innerWidth * 0.6 && rect.height > window.innerHeight * 0.4) {
      const bg = getEffectiveBackground(el);
      if (bg && bg.a > 0.5 && isLightColor(bg.r, bg.g, bg.b)) return false;
    }
  }

  const targets = [document.documentElement, document.body];
  for (const el of targets) {
    if (!el) continue;
    const style = window.getComputedStyle(el);
    if (style.colorScheme === 'dark') return true;

    const bg = getEffectiveBackground(el);
    if (!bg) continue;
    if (isLightColor(bg.r, bg.g, bg.b)) return false;
    if (isDarkColor(bg.r, bg.g, bg.b) && !isTextDark(el)) return true;
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    const content = themeColorMeta.getAttribute('content');
    if (content && content.toLowerCase() === '#000000') return true;
  }

  if (document.body) {
    const children = document.body.children;
    let darkBgCount = 0;
    let darkTextCount = 0;
    let sampled = 0;
    const maxSample = Math.min(children.length, 12);
    for (let i = 0; i < maxSample; i++) {
      const child = children[i];
      if (!child || child.tagName === 'SCRIPT' || child.tagName === 'STYLE' || child.tagName === 'LINK' || child.tagName === 'NOSCRIPT') continue;
      const rect = child.getBoundingClientRect();
      if (rect.width < 50 || rect.height < 20) continue;

      const bg = getEffectiveBackground(child);
      if (bg && isDarkColor(bg.r, bg.g, bg.b)) darkBgCount++;
      if (isTextDark(child)) darkTextCount++;
      sampled++;
    }
    if (sampled > 0 && (darkBgCount / sampled >= 0.4) && (darkTextCount / sampled < 0.3)) return true;
  }

  try {
    const samplePoints = [
      [window.innerWidth * 0.5, window.innerHeight * 0.1],
      [window.innerWidth * 0.5, window.innerHeight * 0.5],
      [window.innerWidth * 0.1, window.innerHeight * 0.5],
      [window.innerWidth * 0.9, window.innerHeight * 0.5],
      [window.innerWidth * 0.5, window.innerHeight * 0.9]
    ];
    let darkBgSamples = 0;
    let darkTextSamples = 0;
    let totalSamples = 0;
    for (const [x, y] of samplePoints) {
      const el = document.elementFromPoint(x, y);
      if (!el) continue;
      let current = el;
      let foundBg = false;
      while (current && current !== document.documentElement) {
        const bg = getEffectiveBackground(current);
        if (bg) {
          if (isDarkColor(bg.r, bg.g, bg.b)) darkBgSamples++;
          foundBg = true;
          break;
        }
        current = current.parentElement;
      }
      if (foundBg) {
        if (isTextDark(el)) darkTextSamples++;
        totalSamples++;
      }
    }
    if (totalSamples >= 3 && (darkBgSamples / totalSamples >= 0.5) && (darkTextSamples / totalSamples < 0.3)) {
      return true;
    }
  } catch (e) {
    return false;
  }

  return false;
}

function flipThemeSignalsToLight() {
  injectStyle('dark-light-color-scheme', `
    :root, html, body {
      color-scheme: light !important;
    }
  `);

  flipThemeSignals('light');

  injectStyle('dark-light-theme-overrides', `
    :root[data-theme="dark"], :root.dark,
    [data-theme="dark"] body, .dark body {
      --background: 0 0% 100% !important;
      --foreground: 222.2 84% 4.9% !important;
      background-color: white !important;
      color: #1a1a1a !important;
    }
  `);
}

function flipThemeSignalsToDark() {
  injectStyle('dark-light-color-scheme', `
    :root, html, body {
      color-scheme: dark !important;
    }
  `);

  flipThemeSignals('dark');
}

function flipThemeSignals(target) {
  [document.documentElement, document.body].forEach((el) => {
    if (!el) return;
    captureThemeSnapshot(el);
    const classesToRemove = [];
    const classesToAdd = [];

    THEME_CLASSES.forEach((cls) => {
      if (!el.classList.contains(cls)) return;
      
      if (target === 'dark' && /light|day/i.test(cls)) {
        classesToRemove.push(cls);
        classesToAdd.push(cls.replace(/light/gi, 'dark').replace(/day/gi, 'night'));
      } else if (target === 'light' && /dark|night/i.test(cls)) {
        classesToRemove.push(cls);
        classesToAdd.push(cls.replace(/dark/gi, 'light').replace(/night/gi, 'day'));
      }
    });

    if (target === 'dark') classesToAdd.push('dark');
    if (target === 'light') classesToAdd.push('light');

    classesToRemove.forEach((cls) => {
      if (!classesToAdd.includes(cls)) {
        el.classList.remove(cls);
      }
    });
    
    classesToAdd.forEach((cls) => {
      if (!el.classList.contains(cls)) {
        el.classList.add(cls);
      }
    });

    MATCH_ATTRS.forEach((attr) => {
      const val = el.getAttribute(attr);
      if (!val) return;
      if (target === 'dark' && /light|day/i.test(val)) {
        el.setAttribute(attr, val.replace(/light/gi, 'dark').replace(/day/gi, 'night'));
      }
      if (target === 'light' && /dark|night/i.test(val)) {
        el.setAttribute(attr, val.replace(/dark/gi, 'light').replace(/night/gi, 'day'));
      }
    });

    const inlineStyle = el.getAttribute('style') || '';
    if (target === 'dark' && /color-scheme:\s*light/i.test(inlineStyle)) {
      el.setAttribute('style', inlineStyle.replace(/color-scheme:\s*light/gi, 'color-scheme: dark'));
    }
    if (target === 'light' && /color-scheme:\s*dark/i.test(inlineStyle)) {
      el.setAttribute('style', inlineStyle.replace(/color-scheme:\s*dark/gi, 'color-scheme: light'));
    }
  });
}

// Selects a site's own theme for the resolved appearance; null restores the
// preference the user had before Dark Light changed it. The original value is
// kept in a cookie on the same domain so every subdomain restores the same one.
function syncNativeTheme(appearance) {
  const hostname = window.location.hostname;
  const adapter = NATIVE_THEME_ADAPTERS.find((item) => hostname === item.domain || hostname.endsWith('.' + item.domain));
  if (!adapter) return;

  const backupName = 'dl_orig_' + adapter.cookie;
  const current = readCookie(adapter.cookie);
  const backup = readCookie(backupName);

  if (appearance === 'dark' || appearance === 'light') {
    if (backup === null) writeCookie(backupName, current === null ? '-' : current, adapter.domain);
    if (current !== appearance) writeCookie(adapter.cookie, appearance, adapter.domain);
    document.documentElement?.classList.toggle(adapter.darkClass, appearance === 'dark');
    return;
  }

  if (backup === null) return;
  if (backup === '-') {
    writeCookie(adapter.cookie, '', adapter.domain, 0);
  } else {
    writeCookie(adapter.cookie, backup, adapter.domain);
  }
  writeCookie(backupName, '', adapter.domain, 0);
  document.documentElement?.classList.toggle(adapter.darkClass, backup === 'dark');
}

function readCookie(name) {
  const entry = document.cookie.split('; ').find((item) => item.startsWith(name + '='));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

function writeCookie(name, value, domain, maxAge = 31536000) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; domain=.${domain}; max-age=${maxAge}; SameSite=Lax`;
}

function captureThemeSnapshot(el) {
  if (themeSnapshots.has(el)) return;

  const attrs = {};
  MATCH_ATTRS.forEach((attr) => {
    attrs[attr] = el.hasAttribute(attr) ? el.getAttribute(attr) : null;
  });

  themeSnapshots.set(el, {
    className: el.getAttribute('class'),
    style: el.getAttribute('style'),
    attrs
  });
}

function restoreThemeSnapshots() {
  [document.documentElement, document.body].forEach((el) => {
    if (!el || !themeSnapshots.has(el)) return;
    const snapshot = themeSnapshots.get(el);

    restoreNullableAttribute(el, 'class', snapshot.className);
    restoreNullableAttribute(el, 'style', snapshot.style);
    Object.keys(snapshot.attrs).forEach((attr) => {
      restoreNullableAttribute(el, attr, snapshot.attrs[attr]);
    });

    themeSnapshots.delete(el);
  });
}

function restoreNullableAttribute(el, attr, value) {
  if (value === null) {
    el.removeAttribute(attr);
  } else {
    el.setAttribute(attr, value);
  }
}

function injectStyle(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
}

function cleanupAppearanceOverrides() {
  if (darkReadabilityScrollHandler) {
    window.removeEventListener('scroll', darkReadabilityScrollHandler);
    darkReadabilityScrollHandler = null;
  }
  if (darkReadabilityScrollFrame !== null) {
    cancelAnimationFrame(darkReadabilityScrollFrame);
    darkReadabilityScrollFrame = null;
  }

  if (window.DarkReader?.isEnabled?.()) {
    window.DarkReader.disable();
  }

  restoreThemeSnapshots();

  if (themeObserver) {
    themeObserver.disconnect();
    themeObserver = null;
  }

  [
    'dark-light-color-scheme',
    'dark-light-theme-overrides',
    'dark-light-invert',
    'dark-light-bg-reinvert',
    'dark-light-dark-tokens'
  ].forEach((id) => {
    document.getElementById(id)?.remove();
  });

  document.querySelectorAll('[data-dl-darkened]').forEach((el) => {
    el.style.removeProperty('background-color');
    el.style.removeProperty('color');
    el.style.removeProperty('border-color');
    el.style.removeProperty('box-shadow');
    el.removeAttribute('data-dl-darkened');
  });

  document.querySelectorAll('[data-dl-foreground]').forEach((el) => {
    el.style.removeProperty('color');
    el.style.removeProperty('-webkit-text-fill-color');
    el.style.removeProperty('fill');
    el.style.removeProperty('stroke');
    el.style.removeProperty('text-shadow');
    el.style.removeProperty('opacity');
    el.removeAttribute('data-dl-foreground');
  });

  document.querySelectorAll('[data-dl-preserved-foreground]').forEach((el) => {
    const snapshot = lightSurfaceForegroundSnapshots.get(el);
    ['color', '-webkit-text-fill-color'].forEach((property) => {
      el.style.removeProperty(property);
      const original = snapshot?.[property];
      if (original?.value) el.style.setProperty(property, original.value, original.priority);
    });
    el.removeAttribute('data-dl-preserved-foreground');
  });

  document.querySelectorAll('[data-dl-light-control-foreground]').forEach((el) => {
    el.style.removeProperty('color');
    el.style.removeProperty('-webkit-text-fill-color');
    el.removeAttribute('data-dl-light-control-foreground');
  });

  document.querySelectorAll('[data-dl-illuminated]').forEach((el) => {
    el.style.removeProperty('filter');
    el.querySelectorAll('img, video, canvas, svg, [style*="background-image"]').forEach((media) => {
      media.style.removeProperty('filter');
    });
    el.removeAttribute('data-dl-illuminated');
  });

  document.querySelectorAll('[data-dl-bg]').forEach((el) => {
    el.removeAttribute('data-dl-bg');
    el.style.removeProperty('filter');
  });
}

function applyFilterInversion(runId) {
  if (!isCurrentRun(runId)) return;
  if (document.getElementById('dark-light-invert')) return;

  injectStyle('dark-light-invert', `
    html {
      filter: invert(1) hue-rotate(180deg) !important;
    }

    img,
    video,
    canvas,
    .emoji,
    iframe {
      filter: invert(1) hue-rotate(180deg) !important;
    }

    svg image {
      filter: invert(1) hue-rotate(180deg) !important;
    }
  `);

  requestAnimationFrame(() => {
    if (isCurrentRun(runId)) reInvertBackgroundImages();
  });
}

function reInvertBackgroundImages() {
  if (document.getElementById('dark-light-bg-reinvert')) return;

  const walker = document.createTreeWalker(
    document.body || document.documentElement,
    NodeFilter.SHOW_ELEMENT,
    null
  );

  const leafRules = [];
  const containerRules = [];
  let count = 0;
  let node;

  while ((node = walker.nextNode()) && count < 5000) {
    count++;
    const style = window.getComputedStyle(node);
    const bg = style.backgroundImage;
    if (!bg || bg === 'none' || !bg.includes('url(')) continue;

    const uid = 'dl-' + Math.random().toString(36).substr(2, 6);
    node.setAttribute('data-dl-bg', uid);

    const hasMediaChildren = node.querySelector('img, video, canvas, iframe');
    const isLarge = node.offsetWidth > window.innerWidth * 0.4 && node.offsetHeight > window.innerHeight * 0.4;

    if (hasMediaChildren || isLarge || node === document.body || node === document.documentElement) {
      containerRules.push(`
        [data-dl-bg="${uid}"] {
          position: relative !important;
          background-image: none !important;
          z-index: 0 !important;
        }
        [data-dl-bg="${uid}"]::before {
          content: "" !important;
          position: absolute !important;
          inset: 0 !important;
          background-image: ${bg} !important;
          background-size: ${style.backgroundSize} !important;
          background-position: ${style.backgroundPosition} !important;
          background-repeat: ${style.backgroundRepeat} !important;
          background-attachment: ${style.backgroundAttachment} !important;
          filter: invert(1) hue-rotate(180deg) !important;
          z-index: -1 !important;
          pointer-events: none !important;
          opacity: ${style.opacity} !important;
        }
      `);
    } else {
      leafRules.push(`[data-dl-bg="${uid}"] { filter: invert(1) hue-rotate(180deg) !important; }`);
    }
  }

  if (leafRules.length > 0 || containerRules.length > 0) {
    injectStyle('dark-light-bg-reinvert', leafRules.join('\n') + '\n' + containerRules.join('\n'));
  }
}

// Palette is shared by Dark Reader and the existing readability repair path.
function baseDarkPalette(preset = activeDarkTheme.preset) {
  const palettes = {
    standard: ['#111315', '#171a1d', '#202429', '#343a40', '#e7e9ec', '#b2bac2'],
    oled: ['#000000', '#080808', '#171717', '#353535', '#ededed', '#b8b8b8'],
    soft: ['#26282d', '#2d3037', '#373b43', '#515761', '#e0e1e4', '#b8bdc5'],
    warm: ['#211b17', '#2a221d', '#352b24', '#534239', '#f0e4d4', '#c7b4a0']
  };
  return palettes[preset] || palettes.standard;
}

function darkReaderOptions() {
  const [bg, , , , fg] = baseDarkPalette();
  const { brightness, contrast, warmth, preset } = activeDarkTheme;
  const theme = { brightness, contrast, sepia: warmth, immediateModify: true };
  // Leave the historical default Dark Reader palette intact for basic users.
  if (preset !== 'standard') {
    theme.darkSchemeBackgroundColor = bg;
    theme.darkSchemeTextColor = fg;
  }
  return theme;
}

function filterDarkColor(hex) {
  const { brightness, contrast, warmth } = activeDarkTheme;
  const b = brightness / 100, c = contrast / 100, w = warmth / 100;
  let [r,g,blue] = hex.slice(1).match(/../g).map(v => parseInt(v,16) * b);
  [r,g,blue] = [r,g,blue].map(v => Math.max(0, Math.min(255, (v - 128) * c + 128)));
  const warm = [r*(1-.607*w)+g*.769*w+blue*.189*w, r*.349*w+g*(1-.314*w)+blue*.168*w, r*.272*w+g*.534*w+blue*(1-.869*w)];
  return '#' + warm.map(v=>Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2,'0')).join('');
}

function repairDarkColor(legacy, slot) {
  const {preset, brightness, contrast, warmth} = activeDarkTheme;
  return preset === 'standard' && brightness === 100 && contrast === 100 && warmth === 0
    ? legacy : darkPalette()[slot];
}

function darkPalette() {
  return baseDarkPalette().map(filterDarkColor);
}

function applyDarkTokenLayer() {
  const [bg,surface,surface2,border,fg,muted] = darkPalette();
  injectStyle('dark-light-dark-tokens', `
    :root {
      --dl-bg: ${bg};
      --dl-surface: ${surface};
      --dl-surface-2: ${surface2};
      --dl-border: ${border};
      --dl-text: ${fg};
      --dl-muted: ${muted};
    }

    html, body {
      background-color: var(--dl-bg) !important;
      color: var(--dl-text) !important;
    }

    body {
      color-scheme: dark !important;
    }

    main, article, section, aside, nav, header, footer,
    div, form, table, thead, tbody, tr, td, th,
    dialog, [role="dialog"], [role="menu"], [role="listbox"],
    [class*="card"], [class*="panel"], [class*="modal"], [class*="popover"],
    [class*="dropdown"], [class*="container"], [class*="content"] {
      border-color: var(--dl-border) !important;
    }

    /* Compact cards darkened by darkenLightCardSurfaces() keep readable text.
       Scoped to marked elements: a blanket [class*="panel"] background paints
       transparent overlays opaque (e.g. Bilibili's fixed, pointer-events:none
       .video-note-sidebar-panel hid the whole right column). */
    [data-dl-darkened]:is([class*="card"], [class*="panel"]) :is(p, span, li, label, strong, em, small, h1, h2, h3, h4, h5, h6, i) {
      color: inherit !important;
    }

    p, span, li, label, strong, em, small, h1, h2, h3, h4, h5, h6,
    td, th, blockquote, pre, code {
      color: inherit;
    }

    input, textarea, select {
      background-color: var(--dl-surface-2) !important;
      color: var(--dl-text) !important;
      border-color: var(--dl-border) !important;
      color-scheme: dark !important;
    }

    input[type="text"], input[type="search"], input:not([type]),
    textarea {
      background-color: ${repairDarkColor('#171b1f', 2)} !important;
      color: ${repairDarkColor('#f0f3f6', 4)} !important;
      border-color: ${repairDarkColor('#4b5560', 3)} !important;
      box-shadow: inset 0 0 0 1px rgba(148, 163, 184, 0.28) !important;
    }

    input::placeholder, textarea::placeholder {
      color: ${repairDarkColor('#9aa5af', 5)} !important;
      opacity: 1 !important;
    }

    button, input[type="button"], input[type="submit"], input[type="reset"],
    [role="button"], [class*="button"], [class*="Button"] {
      border-color: ${repairDarkColor('#59636e', 3)};
      color-scheme: dark !important;
      text-shadow: none !important;
      opacity: 1 !important;
    }

    center input[type="submit"],
    form input[type="submit"],
    input.gNO89b,
    input.RNmpXc,
    input[name="btnK"],
    input[name="btnI"] { color-scheme: dark !important; }

    img, video, canvas, svg {
      opacity: 1 !important;
    }

    pre, code, kbd, samp {
      background-color: ${repairDarkColor('#171a1d', 1)} !important;
      color: ${repairDarkColor('#e7e9ec', 4)} !important;
      border-color: var(--dl-border) !important;
    }

    ::selection {
      background-color: #315c9f !important;
      color: #ffffff !important;
    }
  `);
}

function hasDominantMedia(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  const media = el.querySelectorAll('img, picture, video, canvas, svg');
  if (media.length === 0) return false;

  let mediaArea = 0;
  media.forEach((item) => {
    const mediaRect = item.getBoundingClientRect();
    mediaArea += Math.max(0, mediaRect.width) * Math.max(0, mediaRect.height);
  });

  const textLength = (el.innerText || '').trim().length;
  const areaRatio = mediaArea / (rect.width * rect.height);
  return areaRatio > 0.28 && textLength < 120;
}

function getReadableBackground(el) {
  let current = el;
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    const bg = getEffectiveBackground(current);
    if (bg) return bg;
    current = current.parentElement;
  }
  return { r: 17, g: 19, b: 21, a: 1 };
}

function captureLightSurfaceForegrounds() {
  if (!document.body) return;
  const captured = new Set();
  document.querySelectorAll('a, button, [role="button"], input[type="button"], input[type="submit"]').forEach((surface) => {
    const background = getEffectiveBackground(surface);
    if (!background || !isLightColor(background.r, background.g, background.b)) return;
    [surface, ...surface.querySelectorAll('*')].forEach((el) => {
      if (captured.has(el)) return;
      captured.add(el);
    lightSurfaceForegroundSnapshots.set(el, {
      color: { value: el.style.getPropertyValue('color'), priority: el.style.getPropertyPriority('color') },
      '-webkit-text-fill-color': { value: el.style.getPropertyValue('-webkit-text-fill-color'), priority: el.style.getPropertyPriority('-webkit-text-fill-color') },
      computedColor: window.getComputedStyle(el).color,
      computedTextFillColor: window.getComputedStyle(el).webkitTextFillColor
    });
    });
  });
}

function restoreLightSurfaceForegrounds() {
  document.querySelectorAll('[data-dl-preserved-foreground]').forEach((el) => {
    const snapshot = lightSurfaceForegroundSnapshots.get(el);
    if (!snapshot) return;
    const surface = el.closest('a, button, [role="button"], input[type="button"], input[type="submit"]') || el;
    if (!isLightSurface(surface)) {
      restorePreservedForeground(el, snapshot);
      return;
    }
    el.setAttribute('data-dl-preserved-foreground', 'true');
    el.style.setProperty('color', snapshot.computedColor, 'important');
    if (snapshot.computedTextFillColor && snapshot.computedTextFillColor !== snapshot.computedColor) {
      el.style.setProperty('-webkit-text-fill-color', snapshot.computedTextFillColor, 'important');
    }
  });

  document.querySelectorAll('a, button, [role="button"], input[type="button"], input[type="submit"]').forEach((surface) => {
    if (!isLightSurface(surface)) return;
    [surface, ...surface.querySelectorAll('*')].forEach((el) => {
      const snapshot = lightSurfaceForegroundSnapshots.get(el);
      if (!snapshot) return;
      el.setAttribute('data-dl-preserved-foreground', 'true');
      el.style.setProperty('color', snapshot.computedColor, 'important');
      if (snapshot.computedTextFillColor && snapshot.computedTextFillColor !== snapshot.computedColor) {
        el.style.setProperty('-webkit-text-fill-color', snapshot.computedTextFillColor, 'important');
      }
    });
  });
}

function isLightSurface(surface) {
  const background = getReadableBackground(surface);
  return background && isLightColor(background.r, background.g, background.b);
}

function restorePreservedForeground(el, snapshot) {
  ['color', '-webkit-text-fill-color'].forEach((property) => {
    el.style.removeProperty(property);
    const original = snapshot[property];
    if (original?.value) el.style.setProperty(property, original.value, original.priority);
  });
  el.removeAttribute('data-dl-preserved-foreground');
}

function repairLightControlForegrounds() {
  document.querySelectorAll('a, button, [role="button"], input[type="button"], input[type="submit"]').forEach((el) => {
    const background = getEffectiveBackground(el);
    if (!background || !isLightColor(background.r, background.g, background.b)) return;

    const snapshot = lightSurfaceForegroundSnapshots.get(el);
    const preserved = parseColor(snapshot?.computedColor);
    const color = preserved && getLuminance(preserved.r, preserved.g, preserved.b) < 0.5
      ? snapshot.computedColor
      : repairDarkColor('#1f2328', 2);
    el.setAttribute('data-dl-light-control-foreground', 'true');
    el.style.setProperty('color', color, 'important');
    el.style.setProperty('-webkit-text-fill-color', color, 'important');
  });
}

function setReadableForeground(el, color) {
  el.setAttribute('data-dl-foreground', 'true');
  el.style.setProperty('color', color, 'important');
  el.style.setProperty('-webkit-text-fill-color', color, 'important');
  el.style.setProperty('text-shadow', 'none', 'important');
  el.style.setProperty('opacity', '1', 'important');
}

function setReadableVectorForeground(el, color) {
  el.setAttribute('data-dl-foreground', 'true');
  el.style.setProperty('color', color, 'important');
  el.style.setProperty('fill', color, 'important');
  el.style.setProperty('stroke', color, 'important');
  el.style.setProperty('opacity', '1', 'important');
}

function isVisibleElement(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0.05;
}

function liftDarkForegrounds() {
  if (!document.body) return;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node.closest('img, picture, video, canvas')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let count = 0;
  let node;
  while ((node = walker.nextNode()) && count < 6000) {
    count++;
    const el = node;
    if (!isVisibleElement(el)) continue;

    const bg = getReadableBackground(el);
    const bgLum = getLuminance(bg.r, bg.g, bg.b);
    const isDarkBg = bgLum < 0.22;
    if (!isDarkBg) continue;

    const style = window.getComputedStyle(el);
    const color = parseColor(style.color);
    // A dark blue or dark brand colour is no more readable than dark grey on
    // a dark surface.  Preserve colours only when their actual contrast is
    // sufficient; hue must not exempt an unreadable foreground.
    if (isNeutralColor(color) && getLuminance(color.r, color.g, color.b) < 0.45) {
      setReadableForeground(el, repairDarkColor('#f1f5f9', 4));
    }

    if (el.matches('svg, path, circle, rect, polygon, line, polyline, use, [role="img"], [aria-hidden="true"]')) {
      const fill = parseColor(style.fill);
      const stroke = parseColor(style.stroke);
      const fillIsDark = fill && getLuminance(fill.r, fill.g, fill.b) < 0.45;
      const strokeIsDark = stroke && getLuminance(stroke.r, stroke.g, stroke.b) < 0.45;
      // Only lift vectors whose own paint is too dark. Recolouring every SVG
      // after load erases meaningful status and brand colours.
      if ((fillIsDark && isNeutralColor(fill)) || (strokeIsDark && isNeutralColor(stroke))) {
        setReadableVectorForeground(el, repairDarkColor('#f1f5f9', 4));
      }
    }
  }
}

function darkenPersistentLightContainers() {
  if (!document.body) return;

  const selector = [
    'body > div',
    '#app',
    '#__next',
    'main',
    'article',
    'section',
    'aside',
    'nav',
    'header',
    'footer',
    'table',
    'thead',
    'tbody',
    'tr',
    'td',
    'th',
    '[role="main"]',
    '[role="dialog"]',
    '[class*="card"]',
    '[class*="panel"]',
    '[class*="modal"]',
    '[class*="content"]',
    '[class*="container"]',
    '[class*="wrapper"]',
    '[class*="layout"]',
    '[class*="page-wrapper"]',
    '[class*="site-wrapper"]'
  ].join(',');

  document.querySelectorAll(selector).forEach((el) => {
    if (el.hasAttribute('data-dl-darkened')) return;
    if (el.closest('svg, picture, video, canvas')) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 40) return;
    if (hasDominantMedia(el)) return;

    const bg = getEffectiveBackground(el);
    if (!bg || !isLightColor(bg.r, bg.g, bg.b)) return;

    el.setAttribute('data-dl-darkened', 'true');
    el.style.setProperty('background-color', rect.width > window.innerWidth * 0.55 ? repairDarkColor('#111315', 0) : repairDarkColor('#1a1f24', 1), 'important');
    el.style.setProperty('color', repairDarkColor('#e7e9ec', 4), 'important');
    el.style.setProperty('border-color', repairDarkColor('#343a40', 3), 'important');
  });
}

// Compact navigation cards often keep their own light CSS variable after a
// suspended Dynamic Theme pass. Only darken cards that actually paint a light
// background; transparent card/panel wrappers and overlays stay untouched.
function darkenLightCardSurfaces() {
  if (!document.body) return;

  document.querySelectorAll('[class*="card"], [class*="panel"]').forEach((el) => {
    if (el.hasAttribute('data-dl-darkened')) return;
    if (el.closest('svg, picture, video, canvas')) return;

    const bg = getEffectiveBackground(el);
    if (!bg || bg.a < 0.5 || !isLightColor(bg.r, bg.g, bg.b)) return;

    el.setAttribute('data-dl-darkened', 'true');
    el.style.setProperty('background-color', repairDarkColor('#171a1d', 1), 'important');
    el.style.setProperty('color', repairDarkColor('#e7e9ec', 4), 'important');
  });
}

function darkenVisibleLightBlocks() {
  if (!document.body) return;

  const targets = document.querySelectorAll('div, form, center, [role="search"], [role="button"], [role="contentinfo"]');
  let inspected = 0;

  targets.forEach((el) => {
    if (inspected > 1800) return;
    inspected++;
    if (el.hasAttribute('data-dl-darkened')) return;
    if (el.closest('svg, picture, video, canvas')) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 28) return;
    if (rect.bottom < 0 || rect.top > window.innerHeight) return;
    if (hasDominantMedia(el)) return;

    const bg = getEffectiveBackground(el);
    if (!bg || !isLightColor(bg.r, bg.g, bg.b)) return;

    const isWideBand = rect.width > window.innerWidth * 0.7;
    const isControlLike = el.matches('form, [role="search"], [role="button"]') || el.querySelector('input, textarea, select, button');
    if (!isWideBand && !isControlLike) return;

    el.setAttribute('data-dl-darkened', 'true');
    el.style.setProperty('background-color', isWideBand ? repairDarkColor('#111315', 0) : repairDarkColor('#1a1f24', 1), 'important');
    el.style.setProperty('color', repairDarkColor('#e7e9ec', 4), 'important');
    el.style.setProperty('border-color', repairDarkColor('#3d4650', 3), 'important');
    el.style.setProperty('box-shadow', 'none', 'important');
  });
}

function applyDarkLight(runId) {
  if (!isCurrentRun(runId)) return;
  flipThemeSignalsToDark();
  setupDarkReadabilityScrollRepair(runId);

  const startDarkReader = () => {
    if (!isCurrentRun(runId)) return;
    captureLightSurfaceForegrounds();
    if (window.DarkReader?.enable) {
      try {
        window.DarkReader.setFetchMethod?.(window.fetch.bind(window));
        window.DarkReader.enable(darkReaderOptions());
        repairLightSurfaces(runId);
      } catch (e) {
        console.warn('[Dark Light] Dark Reader failed, falling back to basic dark mode.', e);
        applyDarkTokenLayer();
        darkenPersistentLightContainers();
        darkenLightCardSurfaces();
        darkenVisibleLightBlocks();
        liftDarkForegrounds();
        markPrepaintReady();
      }
    } else {
      applyDarkTokenLayer();
      darkenPersistentLightContainers();
      darkenLightCardSurfaces();
      darkenVisibleLightBlocks();
      liftDarkForegrounds();
      markPrepaintReady();
    }
  };

  // Start from the same document_start path for both address-bar navigation
  // and reload. Dark Reader watches styles added while the document is parsed.
  startDarkReader();

  const hasDynamicStyleOutput = () => {
    const authorSheets = Array.from(document.styleSheets).filter((sheet) => {
      return !sheet.ownerNode?.classList?.contains('darkreader');
    });
    if (authorSheets.length === 0) return true;

    return Array.from(document.querySelectorAll('style.darkreader--sync')).some((style) => {
      try {
        return (style.sheet?.cssRules?.length || 0) > 0;
      } catch (_) {
        return false;
      }
    });
  };

  const revealFinalAppearance = () => {
    if (!isCurrentRun(runId)) return;
    if (!hasDynamicStyleOutput()) {
      requestAnimationFrame(revealFinalAppearance);
      return;
    }
    requestAnimationFrame(() => {
      if (!isCurrentRun(runId)) return;
      repairLightSurfaces(runId);
      markPrepaintReady();
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', revealFinalAppearance, { once: true });
  } else {
    revealFinalAppearance();
  }

  const reinforceNativeSignals = () => {
    if (!isCurrentRun(runId)) return;
    flipThemeSignalsToDark();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(reinforceNativeSignals, 50);
    });
  } else {
    setTimeout(reinforceNativeSignals, 50);
  }

  window.addEventListener('load', () => setTimeout(reinforceNativeSignals, 200));
  observeThemeChanges(() => {
    if (!isCurrentRun(runId)) return;
    flipThemeSignalsToDark();
    repairLightSurfaces(runId);
  });
}

// The fallback readability pass intentionally works on visible elements only.
// Some long, server-rendered pages therefore need the same pass when already
// present rows enter the viewport; this is not a DOM-insertion/lazy-load path.
function setupDarkReadabilityScrollRepair(runId) {
  if (darkReadabilityScrollHandler) {
    window.removeEventListener('scroll', darkReadabilityScrollHandler);
  }

  darkReadabilityScrollHandler = () => {
    if (darkReadabilityScrollFrame !== null) return;
    darkReadabilityScrollFrame = requestAnimationFrame(() => {
      darkReadabilityScrollFrame = null;
      if (!isCurrentRun(runId) || activeAppearance !== 'dark') return;
      repairLightSurfaces(runId);
    });
  };
  window.addEventListener('scroll', darkReadabilityScrollHandler, { passive: true });
}

// Legacy forums often set a light background directly on table cells. Dark Reader
// can leave those cells behind, so pair its result with the existing readability pass.
function repairLightSurfaces(runId) {
  requestAnimationFrame(() => {
    if (!isCurrentRun(runId)) return;
    applyDarkTokenLayer();
    darkenPersistentLightContainers();
    darkenLightCardSurfaces();
    darkenVisibleLightBlocks();
    liftDarkForegrounds();
    restoreLightSurfaceForegrounds();
    repairLightControlForegrounds();
  });
}

function applyLightForce(runId) {
  if (!isCurrentRun(runId)) return;

  const detectAndFix = (releasePrepaint = false) => {
    if (!isCurrentRun(runId)) return;
    requestAnimationFrame(() => {
      if (!isCurrentRun(runId)) return;
      if (isPageDark()) {
        applyFilterInversion(runId);
      }
      if (releasePrepaint) {
        markPrepaintReady();
      }
    });
  };

  if (document.readyState === 'loading') {
    detectAndFix(false);
    document.addEventListener('DOMContentLoaded', () => detectAndFix(true), { once: true });
  } else {
    detectAndFix(true);
  }

  window.addEventListener('load', () => detectAndFix(false), { once: true });
  observeThemeChanges(() => {
    if (!isCurrentRun(runId)) return;
    if (!document.getElementById('dark-light-invert')) {
      requestAnimationFrame(() => {
        if (!isCurrentRun(runId)) return;
        if (isPageDark()) applyFilterInversion(runId);
      });
    }
  });
}

function observeThemeChanges(callback) {
  if (themeObserver) {
    themeObserver.disconnect();
  }

  const observerOptions = {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['class', 'theme', 'data-theme', 'data-color-mode', 'data-color-scheme', 'style', 'data-bs-theme']
  };

  themeObserver = new MutationObserver(() => {
    clearTimeout(themeObserver._timer);
    themeObserver._timer = setTimeout(() => {
      if (themeObserver) themeObserver.disconnect();
      callback();
      if (themeObserver && document.documentElement) {
        themeObserver.observe(document.documentElement, observerOptions);
      }
    }, 200);
  });

  if (document.documentElement) {
    themeObserver.observe(document.documentElement, observerOptions);
  }
}
})();
