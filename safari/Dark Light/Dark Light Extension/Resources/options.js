const SETTINGS_KEY = 'darkLightSettings';
const ENTITLEMENTS_KEY = 'darkLightEntitlements';
const SETTINGS_VERSION = 2;
const FREE_RULE_LIMIT = 3;
const SAFARI_NATIVE_APP_ID = 'com.ct106.darklight.Extension';
const VALID_DEFAULT_MODES = ['forceDark', 'forceLight', 'followSystem', 'timeBased', 'preserveSite'];
const PRO_MODES = new Set(['timeBased']);
const PREMIUM_AUTO_REFRESH_INTERVAL_MS = 2000;
const PREMIUM_AUTO_REFRESH_TIMEOUT_MS = 120000;

let settings = null;
let editingRuleId = null;
let entitlements = { supportsPro: true, isPro: false, iCloudSyncEnabled: false };
let premiumAutoRefreshTimer = null;
let premiumAutoRefreshStartedAt = 0;
let premiumOpenInFlight = false;
let pendingSync = null;
let syncRevision = 0;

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
  trackUsage('options_opened');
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
      render();
    });
  }

  localize();
  loadEntitlements((loadedEntitlements) => {
    entitlements = loadedEntitlements;
    loadSettings((loaded) => {
      settings = loaded;
      bindEvents();
      bindEntitlementRefreshEvents();
      render();
    });
  });
});

function bindEvents() {
  document.getElementById('defaultMode').addEventListener('change', (event) => {
    if (isLockedProMode(event.target.value)) {
      event.target.value = settings.defaultMode;
      showProRequired();
      return;
    }
    settings.defaultMode = event.target.value;
    const selectedMode = settings.defaultMode;
    saveSettings(settings, () => {
      if (!chrome.runtime.lastError) trackModeUsage('default_mode_', selectedMode);
      render();
    });
  });

  ['darkTimeStart', 'darkTimeEnd'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      if (requiresProUpgrade()) return showProRequired();
      settings.darkTimeStart = normalizeTime(document.getElementById('darkTimeStart').value, '19:00');
      settings.darkTimeEnd = normalizeTime(document.getElementById('darkTimeEnd').value, '07:00');
      saveSettings(settings, () => {
        if (!chrome.runtime.lastError) trackUsage('schedule_changed');
        render();
      });
    });
  });

  document.getElementById('addRule').addEventListener('click', () => openRuleForm());
  document.getElementById('cancelRule').addEventListener('click', () => { trackUsage('site_rule_form_cancelled'); closeRuleForm(); });
  document.getElementById('saveRule').addEventListener('click', saveRuleFromForm);
  document.getElementById('buyPremium').addEventListener('click', openPremium);
  document.getElementById('iCloudSync').addEventListener('change', toggleICloudSync);
  document.getElementById('exportRules').addEventListener('click', exportRules);
  document.getElementById('importRules').addEventListener('click', () => {
    if (requiresProUpgrade()) {
      showProRequired();
      return;
    }
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', importRules);
  bindThemeEditor('globalTheme', () => {
    if (requiresProUpgrade()) return;
    settings.darkTheme = readThemeEditor('globalTheme');
    saveSettings(settings, () => { if (!chrome.runtime.lastError) trackUsage('global_theme_changed'); render(); });
  });
  bindThemeEditor('ruleTheme', () => {});
  document.getElementById('ruleThemeOverride').addEventListener('change', renderThemeEditors);
  for (const id of ['globalThemeUpgrade','ruleThemeUpgrade']) {
    document.getElementById(id).addEventListener('click', showProRequired);
  }
}

function bindEntitlementRefreshEvents() {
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
    // Background cache updates can trail the device-local native preference.
    entitlements = {
      ...normalizeEntitlements(changes[ENTITLEMENTS_KEY].newValue),
      iCloudSyncEnabled: entitlements.iCloudSyncEnabled
    };
    render();
  });
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace !== 'sync' || !changes[SETTINGS_KEY]) return;
    settings = normalizeSettings(changes[SETTINGS_KEY].newValue);
    render();
  });
}

function render() {
  renderModeOptions(document.getElementById('defaultMode'), false);
  renderModeOptions(document.getElementById('ruleMode'), true);
  document.getElementById('defaultMode').value = settings.defaultMode;
  document.getElementById('darkTimeStart').value = settings.darkTimeStart;
  document.getElementById('darkTimeEnd').value = settings.darkTimeEnd;
  document.getElementById('darkTimeRange').classList.toggle('hidden', requiresProUpgrade() || !(settings.defaultMode === 'timeBased' ||
    settings.siteRules.some(rule => rule.enabled && rule.mode === 'timeBased')));
  renderProControls();
  loadThemeEditor('globalTheme', settings.darkTheme);
  renderThemeEditors();
  const ruleList = document.getElementById('ruleList');
  ruleList.innerHTML = '';

  if (settings.siteRules.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = I18n.getMessage('emptyRules') || 'No site rules yet';
    ruleList.appendChild(empty);
    return;
  }

  settings.siteRules
    .slice()
    .sort((a, b) => a.pattern.localeCompare(b.pattern))
    .forEach((rule) => {
      const row = document.createElement('div');
      row.className = rule.enabled ? 'rule-row' : 'rule-row is-disabled';

      const main = document.createElement('div');
      main.className = 'rule-main';

      const pattern = document.createElement('div');
      pattern.className = 'rule-pattern';
      pattern.textContent = rule.pattern;

      const meta = document.createElement('div');
      meta.className = 'rule-meta';
      meta.textContent = [
        modeLabel(rule.mode),
        rule.matchSubdomains ? I18n.getMessage('matchSubdomains') : I18n.getMessage('exactDomainOnly'),
        rule.enabled ? I18n.getMessage('enabled') : I18n.getMessage('disabled'),
        rule.darkTheme ? I18n.getMessage('themePreset_' + rule.darkTheme.preset) : ''
      ].filter(Boolean).join(' / ');

      const actions = document.createElement('div');
      actions.className = 'rule-actions';

      const toggle = document.createElement('label');
      toggle.className = 'switch';
      toggle.title = rule.enabled ? I18n.getMessage('enabled') : I18n.getMessage('disabled');
      const toggleInput = document.createElement('input');
      toggleInput.type = 'checkbox';
      toggleInput.setAttribute('role', 'switch');
      toggleInput.setAttribute('aria-label', `${rule.pattern} ${I18n.getMessage('enable') || 'Enable'}`);
      toggleInput.checked = rule.enabled;
      toggleInput.addEventListener('change', () => {
        rule.enabled = toggleInput.checked;
        const enabled = rule.enabled;
        saveSettings(settings, () => {
          if (!chrome.runtime.lastError) trackUsage(enabled ? 'site_rule_enabled' : 'site_rule_disabled');
          render();
        });
      });
      const toggleTrack = document.createElement('span');
      toggleTrack.className = 'switch-track';
      toggle.appendChild(toggleInput);
      toggle.appendChild(toggleTrack);

      const editBtn = document.createElement('button');
      editBtn.textContent = I18n.getMessage('editSite') || 'Edit';
      editBtn.addEventListener('click', () => openRuleForm(rule));

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'delete';
      deleteBtn.textContent = I18n.getMessage('deleteSite') || 'Delete';
      deleteBtn.addEventListener('click', () => {
        if (!confirmDeleteRule(rule)) return;
        settings.siteRules = settings.siteRules.filter((item) => item.id !== rule.id);
        saveSettings(settings, () => {
          if (!chrome.runtime.lastError) trackUsage('site_rule_deleted');
          render();
        });
      });

      main.appendChild(pattern);
      main.appendChild(meta);
      actions.appendChild(toggle);
      actions.appendChild(editBtn);
      actions.appendChild(deleteBtn);
      row.appendChild(main);
      row.appendChild(actions);
      ruleList.appendChild(row);
    });
}

function confirmDeleteRule(rule) {
  const fallback = `Delete rule for ${rule.pattern}?`;
  const message = (I18n.getMessage('deleteRuleConfirm') || fallback).replace('{site}', rule.pattern);
  return window.confirm(message);
}

function openRuleForm(rule) {
  trackUsage(rule ? 'site_rule_edit_opened' : 'site_rule_form_opened');
  if (!rule && requiresProUpgrade() && settings.siteRules.length >= FREE_RULE_LIMIT) {
    showProRequired();
    return;
  }

  editingRuleId = rule ? rule.id : null;
  document.getElementById('rulePattern').value = rule ? rule.pattern : '';
  // Older rules may still use "Use Default"; show the current default mode instead.
  document.getElementById('ruleMode').value = !rule ? 'forceDark' : rule.mode === 'inherit' ? settings.defaultMode : rule.mode;
  document.getElementById('ruleSubdomains').checked = rule ? rule.matchSubdomains !== false : true;
  document.getElementById('ruleThemeOverride').checked = !!rule?.darkTheme;
  loadThemeEditor('ruleTheme', rule?.darkTheme ?? settings.darkTheme);
  renderThemeEditors();
  document.getElementById('ruleForm').classList.remove('hidden');
  document.getElementById('rulePattern').focus();
}

function closeRuleForm() {
  editingRuleId = null;
  document.getElementById('ruleForm').classList.add('hidden');
}

function saveRuleFromForm() {
  const pattern = normalizePattern(document.getElementById('rulePattern').value);
  const mode = document.getElementById('ruleMode').value;
  const matchSubdomains = document.getElementById('ruleSubdomains').checked;
  if (!pattern || !allowedRuleModes().includes(mode)) { trackUsage('site_rule_form_invalid'); return; }
  const originalRule = settings.siteRules.find(rule => rule.id === editingRuleId);
  if (isLockedProMode(mode) && (originalRule?.mode !== mode || originalRule?.pattern !== pattern)) {
    showProRequired(); return;
  }

  const overrideTheme = !requiresProUpgrade() && document.getElementById('ruleThemeOverride').checked;
  const applyTheme = target => {
    if (requiresProUpgrade()) return; // no loss of previously purchased configurations
    if (overrideTheme) target.darkTheme = readThemeEditor('ruleTheme');
    else delete target.darkTheme;
  };

  const duplicate = settings.siteRules.find((rule) => rule.pattern === pattern && rule.id !== editingRuleId);
  if (duplicate) {
    duplicate.mode = mode;
    duplicate.enabled = true;
    duplicate.matchSubdomains = matchSubdomains;
    applyTheme(duplicate);
    settings.siteRules = settings.siteRules.filter((rule) => rule.id !== editingRuleId);
  } else if (editingRuleId) {
    const rule = settings.siteRules.find((item) => item.id === editingRuleId);
    if (rule) {
      rule.pattern = pattern;
      rule.mode = mode;
      rule.matchSubdomains = matchSubdomains;
      applyTheme(rule);
    }
  } else {
    if (requiresProUpgrade() && settings.siteRules.length >= FREE_RULE_LIMIT) {
      showProRequired();
      return;
    }
    const rule = { id: createId(), pattern, mode, enabled: true, matchSubdomains };
    applyTheme(rule);
    settings.siteRules.push(rule);
  }

  const edited = !!editingRuleId || !!duplicate;
  closeRuleForm();
  saveSettings(settings, () => {
    if (!chrome.runtime.lastError) {
      trackUsage(edited ? 'site_rule_edited' : 'site_rule_added');
      trackModeUsage('site_mode_', mode);
      if (!requiresProUpgrade()) trackUsage(overrideTheme ? 'site_theme_override_saved' : 'site_theme_override_removed');
    }
    render();
  });
}

function renderProControls() {
  const proStatus = document.getElementById('proStatus');
  const addRule = document.getElementById('addRule');
  const iCloudSync = document.getElementById('iCloudSync');
  const exportRulesButton = document.getElementById('exportRules');
  const importRulesButton = document.getElementById('importRules');
  const buyPremiumButton = document.getElementById('buyPremium');

  document.querySelector('.pro-section').classList.toggle('hidden', !entitlements.supportsPro);

  if (entitlements.isPro) {
    proStatus.textContent = entitlements.iCloudSyncEnabled
      ? I18n.getMessage('proStatusICloudOn') || 'Premium unlocked. iCloud sync is on.'
      : I18n.getMessage('proStatusICloudOff') || 'Premium unlocked. iCloud sync is off.';
  } else {
    proStatus.textContent = I18n.getMessage('proStatusLocked') || `Free includes ${FREE_RULE_LIMIT} site rules. Premium adds custom schedules, themes, unlimited rules, backup and iCloud sync.`;
  }

  iCloudSync.checked = entitlements.iCloudSyncEnabled;
  iCloudSync.disabled = !!pendingSync || !entitlements.isPro;
  if (pendingSync) iCloudSync.setAttribute('aria-busy', 'true');
  else iCloudSync.removeAttribute('aria-busy');
  buyPremiumButton.classList.toggle('hidden', entitlements.isPro);
  exportRulesButton.disabled = requiresProUpgrade();
  importRulesButton.disabled = requiresProUpgrade();
  addRule.disabled = false;
}

function refreshEntitlements() {
  if (pendingSync) return;
  const revision = syncRevision;
  loadEntitlements((loadedEntitlements) => {
    if (revision !== syncRevision) return;
    entitlements = loadedEntitlements;
    render();
    if (entitlements.isPro) {
      stopPremiumAutoRefresh();
    }
  });
}

function finishSyncChange() {
  clearTimeout(pendingSync.timeout);
  pendingSync = null;
  syncRevision++;
  renderProControls();
}

function refreshICloudSyncState() {
  const revision = syncRevision;
  chrome.runtime.sendNativeMessage(SAFARI_NATIVE_APP_ID, { action: 'getProState' }, (response) => {
    if (chrome.runtime.lastError || response?.ok !== true) return;
    if (revision !== syncRevision || typeof response.iCloudSyncEnabled !== 'boolean') return;
    const enabled = response.iCloudSyncEnabled;
    if (pendingSync) {
      if (enabled !== pendingSync.enabled) return;
      entitlements = normalizeEntitlements({ ...response, supportsPro: true });
      finishSyncChange();
      chrome.runtime.sendMessage({ action: 'refreshProState' }, () => {});
      return;
    }
    if (enabled === entitlements.iCloudSyncEnabled) return;
    entitlements = { ...entitlements, iCloudSyncEnabled: enabled };
    renderProControls();
    // Keep the background cache in the same state so it can pull rules now
    // and push later rule edits through the existing iCloud path.
    chrome.runtime.sendMessage({ action: 'refreshProState' }, () => {});
  });
}

function toggleICloudSync(event) {
  if (requiresProUpgrade()) {
    event.target.checked = false;
    showProRequired();
    return;
  }

  if (pendingSync) return;
  const enabled = event.target.checked;
  const revision = ++syncRevision;
  // The host can apply a notification even if the shared settings write fails.
  // Only a fresh native read confirms the change. Keep the last confirmed
  // value for recovery if the host never responds.
  pendingSync = {
    enabled,
    timeout: setTimeout(() => {
      console.warn('[DarkLight] iCloud sync change not confirmed', enabled);
      finishSyncChange();
    }, 10000)
  };
  renderProControls();
  chrome.runtime.sendMessage({ action: 'setICloudSyncEnabled', enabled }, (response) => {
    const error = chrome.runtime.lastError?.message || response?.error;
    if (revision !== syncRevision) return;
    if (error) console.warn('[DarkLight] iCloud sync update failed', error);
    // The existing one-second poll retries if this read still sees the old value.
    refreshICloudSyncState();
  });
}

async function exportRules() {
  if (requiresProUpgrade()) {
    showProRequired();
    return;
  }

  trackUsage('rule_backup_export_requested');
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Dark Light',
    settings: normalizeSettings(settings)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const filename = 'dark-light-rules.json';

  // Desktop-mode iPadOS reports MacIntel but still needs the share sheet.
  const mobileApple = /^(iPhone|iPad|iPod)/.test(navigator.platform) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const file = mobileApple && typeof File === 'function'
    ? new File([blob], filename, { type: 'application/json' })
    : null;
  if (file && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({ files: [file], title: 'Dark Light Rules' });
      trackUsage('rule_backup_export_shared');
      return;
    } catch (error) {
      // A cancelled share sheet is not an export failure; do not fall through
      // to a blob navigation that iPadOS cannot open.
      if (error?.name === 'AbortError') { trackUsage('rule_backup_export_cancelled'); return; }
      trackUsage('rule_backup_export_share_failed');
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  trackUsage('rule_backup_export_download_started');
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseRuleBackup(text) {
  const payload = JSON.parse(text);
  const data = payload.settings ?? payload;
  if ((payload.app !== undefined && payload.app !== 'Dark Light') ||
      data.version !== SETTINGS_VERSION || !allowedDefaultModes().includes(data.defaultMode) ||
      !Array.isArray(data.siteRules) || !normalizeTime(data.darkTimeStart) || !normalizeTime(data.darkTimeEnd)) {
    throw new Error('Invalid backup');
  }

  const patterns = new Set();
  const ids = new Set();
  for (const rule of data.siteRules) {
    const pattern = normalizePattern(rule.pattern);
    if (!pattern || /[\s*?#@\\]/.test(pattern) || patterns.has(pattern) ||
        !allowedRuleModes().includes(rule.mode) ||
        typeof rule.enabled !== 'boolean' || typeof rule.matchSubdomains !== 'boolean' ||
        typeof rule.id !== 'string' || !rule.id || ids.has(rule.id)) {
      throw new Error('Invalid or duplicate rule');
    }
    new URL('https://' + pattern);
    patterns.add(pattern);
    ids.add(rule.id);
  }
  return normalizeSettings(data);
}

function chooseImportStrategy(imported) {
  const dialog = document.getElementById('importDialog');
  const form = dialog.querySelector('form');
  const existing = new Set(settings.siteRules.map(rule => rule.pattern));
  const matches = imported.siteRules.filter(rule => existing.has(rule.pattern)).length;
  document.getElementById('importSummary').textContent = I18n.getMessage('importSummary')
    .replace('{count}', imported.siteRules.length).replace('{matches}', matches);
  form.reset();
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'import' ? form.elements.strategy.value : null);
    }, { once: true });
    dialog.showModal();
  });
}

function mergeRuleBackup(current, imported, strategy) {
  if (strategy === 'replace') return imported;
  const incoming = new Map(imported.siteRules.map(rule => [rule.pattern, rule]));
  const ids = new Set(current.siteRules.map(rule => rule.id));
  const siteRules = current.siteRules.map(rule => {
    const match = incoming.get(rule.pattern);
    incoming.delete(rule.pattern);
    return match && strategy === 'update' ? { ...match, id: rule.id } : rule;
  });
  for (const rule of incoming.values()) {
    let id = rule.id;
    while (ids.has(id)) id = createId();
    ids.add(id);
    siteRules.push({ ...rule, id });
  }
  return { ...current, siteRules };
}

async function importRules(event) {
  if (requiresProUpgrade()) {
    showProRequired();
    event.target.value = '';
    return;
  }
  const file = event.target.files[0];
  if (!file) return;
  trackUsage('rule_backup_import_requested');
  event.target.value = '';
  let imported;
  try {
    imported = parseRuleBackup(await file.text());
  } catch {
    trackUsage('rule_backup_import_invalid');
    alert(I18n.getMessage('importFailed'));
    return;
  }
  const strategy = await chooseImportStrategy(imported);
  if (!strategy) { trackUsage('rule_backup_import_cancelled'); return; }
  imported = mergeRuleBackup(settings, imported, strategy);

  // Keep the current settings usable if sync storage rejects the backup.
  chrome.storage.sync.set({ [SETTINGS_KEY]: imported }, () => {
    if (chrome.runtime.lastError) {
      trackUsage('rule_backup_import_save_failed');
      alert(I18n.getMessage('importSaveFailed'));
      return;
    }
    if (['keep', 'update', 'replace'].includes(strategy)) trackUsage('rule_backup_import_' + strategy);
    settings = imported;
    closeRuleForm();
    render();
  });
}

function showProRequired() {
  trackUsage('premium_feature_blocked');
  openPremium();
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

function modeLabel(mode) {
  const key = {
    inherit: 'useDefault',
    followSystem: 'followSystem',
    timeBased: 'timeBased',
    preserveSite: 'preserveSite',
    forceDark: 'forceDark',
    forceLight: 'forceLight'
  }[mode];
  return I18n.getMessage(key) || mode;
}

function renderModeOptions(select, isRuleMode) {
  const currentValue = select.value;
  const modes = allowedDefaultModes();
  select.innerHTML = '';
  modes.forEach((mode) => {
    const option = document.createElement('option');
    option.value = mode;
    option.textContent = `${modeLabel(mode)}${showsProBadge(mode) ? `（${I18n.getMessage('proBadge') || 'Premium'}）` : ''}`;
    select.appendChild(option);
  });
  select.value = modes.includes(currentValue) ? currentValue : modes[0];
}

function localize() {
  I18n.applyToDOM(document);

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    const message = I18n.getMessage(key);
    if (message) el.placeholder = message;
  });

  const appName = I18n.getMessage('appName') || 'Dark Light';
  const manageRules = I18n.getMessage('manageRules') || 'Options';
  document.title = `${appName} - ${manageRules}`;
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

function loadEntitlements(callback) {
  // The native handler owns this device-local preference. Going through the
  // background page can return its stale chrome.storage cache instead.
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

function normalizeEntitlements(nextEntitlements) {
  return {
    supportsPro: true,
    isPro: nextEntitlements?.supportsPro === true && nextEntitlements?.isPro === true,
    iCloudSyncEnabled: nextEntitlements?.iCloudSyncEnabled === true
  };
}

function requiresProUpgrade() {
  return entitlements.supportsPro && !entitlements.isPro;
}

function allowedDefaultModes() {
  return VALID_DEFAULT_MODES;
}

// Mark the scheduled mode as Premium when it cannot be activated.
function showsProBadge(mode) {
  return PRO_MODES.has(mode) && requiresProUpgrade();
}

function isLockedProMode(mode) {
  return PRO_MODES.has(mode) && requiresProUpgrade();
}

function allowedRuleModes() {
  return ['inherit', ...allowedDefaultModes()];
}

function saveSettings(nextSettings, callback) {
  settings = normalizeSettings(nextSettings);
  chrome.storage.sync.set({ [SETTINGS_KEY]: settings }, () => {
    if (chrome.runtime.lastError) trackUsage('settings_save_failed');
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

function normalizeSettings(nextSettings) {
  const validDefaultModes = allowedDefaultModes();
  const validRuleModes = allowedRuleModes();
  return {
    version: SETTINGS_VERSION,
    defaultMode: validDefaultModes.includes(nextSettings.defaultMode) ? nextSettings.defaultMode : 'followSystem',
    darkTimeStart: normalizeTime(nextSettings.darkTimeStart, '19:00'),
    darkTimeEnd: normalizeTime(nextSettings.darkTimeEnd, '07:00'),
    ...darkThemeField(nextSettings?.darkTheme),
    siteRules: Array.isArray(nextSettings.siteRules)
      ? nextSettings.siteRules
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


// Range controls apply on commit, avoiding continuous writes to Safari sync storage.
function readThemeEditor(prefix) {
  const get = key => document.getElementById(prefix + key);
  return normalizeDarkTheme({ preset: get('Preset').value,
    brightness: Number(get('Brightness').value), contrast: Number(get('Contrast').value), warmth: Number(get('Warmth').value) });
}
function loadThemeEditor(prefix, theme) {
  const value = normalizeDarkTheme(theme) || darkThemePreset('standard');
  for (const key of ['preset', 'brightness', 'contrast', 'warmth']) {
    document.getElementById(prefix + key[0].toUpperCase() + key.slice(1)).value = value[key];
  }
  updateThemePreview(prefix);
}
function updateThemePreview(prefix) {
  const theme = readThemeEditor(prefix);
  const palette = {standard:['#111315','#e7e9ec'],oled:['#000000','#ededed'],soft:['#26282d','#e0e1e4'],warm:['#211b17','#f0e4d4']};
  const preview = document.getElementById(prefix + 'Preview');
  const [background, foreground] = palette[theme.preset];
  preview.style.backgroundColor = background;
  preview.style.color = foreground;
  preview.style.filter = `brightness(${theme.brightness}%) contrast(${theme.contrast}%) sepia(${theme.warmth}%)`;
  for (const key of ['Brightness','Contrast','Warmth']) {
    document.getElementById(prefix + key + 'Value').textContent = theme[key.toLowerCase()] + '%';
  }
}
function bindThemeEditor(prefix, onCommit) {
  document.getElementById(prefix + 'Preset').addEventListener('change', event => {
    loadThemeEditor(prefix, darkThemePreset(event.target.value));
    if (!requiresProUpgrade() && ['standard','oled','soft','warm'].includes(event.target.value)) trackUsage('theme_preset_' + event.target.value);
    onCommit();
  });
  for (const key of ['Brightness','Contrast','Warmth']) {
    const slider = document.getElementById(prefix + key);
    slider.addEventListener('input', () => updateThemePreview(prefix));
    slider.addEventListener('change', () => {
      if (!requiresProUpgrade()) trackUsage('theme_' + key.toLowerCase() + '_adjusted');
      onCommit();
    });
  }
}
function renderThemeEditors() {
  const locked = requiresProUpgrade();
  document.getElementById('ruleThemeOverride').disabled = locked;
  document.getElementById('globalThemePreviewOnly').classList.toggle('hidden', !locked);
  for (const prefix of ['globalTheme','ruleTheme']) {
    const enabled = prefix === 'globalTheme' || document.getElementById('ruleThemeOverride').checked;
    document.getElementById(prefix + 'Controls').classList.toggle('hidden', prefix === 'ruleTheme' && (!enabled || locked));
    document.getElementById(prefix + 'Upgrade').classList.toggle('hidden', !locked);
    for (const key of ['Preset','Brightness','Contrast','Warmth']) {
      document.getElementById(prefix + key).disabled = !enabled || (locked && prefix === 'ruleTheme');
    }
  }
}
