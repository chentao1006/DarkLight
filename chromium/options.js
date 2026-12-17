const SETTINGS_KEY = 'darkLightSettings';
const SETTINGS_VERSION = 2;
const VALID_DEFAULT_MODES = ['forceDark', 'forceLight', 'followSystem', 'timeBased', 'preserveSite'];

let settings = null;
let editingRuleId = null;

document.addEventListener('DOMContentLoaded', async () => {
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
      localize();
      render();
    });
  }

  localize();
  loadSettings((loaded) => {
    settings = loaded;
    bindEvents();
    render();
  });
});

function bindEvents() {
  const importFile = document.getElementById('importFile');
  document.getElementById('importRules').addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', importRules);
  document.getElementById('exportRules').addEventListener('click', exportRules);

  document.getElementById('defaultMode').addEventListener('change', (event) => {
    settings.defaultMode = event.target.value;
    saveSettings(settings, render);
  });
  ['darkTimeStart', 'darkTimeEnd'].forEach((id) => document.getElementById(id).addEventListener('change', () => {
    settings.darkTimeStart = normalizeTime(document.getElementById('darkTimeStart').value, '19:00');
    settings.darkTimeEnd = normalizeTime(document.getElementById('darkTimeEnd').value, '07:00');
    saveSettings(settings, render);
  }));

  document.getElementById('addRule').addEventListener('click', () => openRuleForm());
  document.getElementById('cancelRule').addEventListener('click', closeRuleForm);
  document.getElementById('saveRule').addEventListener('click', saveRuleFromForm);
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== 'sync' || !changes[SETTINGS_KEY]) return;
  settings = normalizeSettings(changes[SETTINGS_KEY].newValue);
  render();
});

function render() {
  renderModeOptions(document.getElementById('defaultMode'), false);
  renderModeOptions(document.getElementById('ruleMode'), true);
  document.getElementById('defaultMode').value = settings.defaultMode;
  document.getElementById('darkTimeStart').value = settings.darkTimeStart;
  document.getElementById('darkTimeEnd').value = settings.darkTimeEnd;
  document.getElementById('darkTimeRange').classList.toggle('hidden', settings.defaultMode !== 'timeBased');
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
        rule.enabled ? I18n.getMessage('enabled') : I18n.getMessage('disabled')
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
        saveSettings(settings, render);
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
        saveSettings(settings, render);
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
  editingRuleId = rule ? rule.id : null;
  document.getElementById('rulePattern').value = rule ? rule.pattern : '';
  // Older rules may still use "Use Default"; show the current default mode instead.
  document.getElementById('ruleMode').value = !rule ? 'forceDark' : rule.mode === 'inherit' ? settings.defaultMode : rule.mode;
  document.getElementById('ruleSubdomains').checked = rule ? rule.matchSubdomains !== false : true;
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
  if (!pattern || !allowedRuleModes().includes(mode)) return;

  const duplicate = settings.siteRules.find((rule) => rule.pattern === pattern && rule.id !== editingRuleId);
  if (duplicate) {
    duplicate.mode = mode;
    duplicate.enabled = true;
    duplicate.matchSubdomains = matchSubdomains;
    settings.siteRules = settings.siteRules.filter((rule) => rule.id !== editingRuleId);
  } else if (editingRuleId) {
    const rule = settings.siteRules.find((item) => item.id === editingRuleId);
    if (rule) {
      rule.pattern = pattern;
      rule.mode = mode;
      rule.matchSubdomains = matchSubdomains;
    }
  } else {
    settings.siteRules.push({
      id: createId(),
      pattern,
      mode,
      enabled: true,
      matchSubdomains
    });
  }

  closeRuleForm();
  saveSettings(settings, render);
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
    option.textContent = modeLabel(mode);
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

function exportRules() {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Dark Light',
    settings: normalizeSettings(settings)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'dark-light-rules.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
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
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  let imported;
  try {
    imported = parseRuleBackup(await file.text());
  } catch {
    alert(I18n.getMessage('importFailed'));
    return;
  }
  const strategy = await chooseImportStrategy(imported);
  if (!strategy) return;
  imported = mergeRuleBackup(settings, imported, strategy);

  // Keep the current settings usable if sync storage rejects the backup.
  chrome.storage.sync.set({ [SETTINGS_KEY]: imported }, () => {
    if (chrome.runtime.lastError) {
      alert(I18n.getMessage('importSaveFailed'));
      return;
    }
    settings = imported;
    closeRuleForm();
    render();
  });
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

function allowedDefaultModes() {
  return VALID_DEFAULT_MODES;
}

function allowedRuleModes() {
  return ['inherit', ...allowedDefaultModes()];
}

function saveSettings(nextSettings, callback) {
  settings = normalizeSettings(nextSettings);
  chrome.storage.sync.set({ [SETTINGS_KEY]: settings }, callback);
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

function normalizeSettings(nextSettings) {
  const validDefaultModes = allowedDefaultModes();
  const validRuleModes = allowedRuleModes();
  return {
    version: SETTINGS_VERSION,
    defaultMode: validDefaultModes.includes(nextSettings.defaultMode) ? nextSettings.defaultMode : 'followSystem',
    darkTimeStart: normalizeTime(nextSettings.darkTimeStart, '19:00'),
    darkTimeEnd: normalizeTime(nextSettings.darkTimeEnd, '07:00'),
    siteRules: Array.isArray(nextSettings.siteRules)
      ? nextSettings.siteRules
        .map((rule) => ({
          id: rule.id || createId(),
          pattern: normalizePattern(rule.pattern),
          mode: validRuleModes.includes(rule.mode) ? rule.mode : 'followSystem',
          enabled: rule.enabled !== false,
          matchSubdomains: rule.matchSubdomains !== false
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
