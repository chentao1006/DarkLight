const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const platforms = {
  Chrome: 'chromium',
  Firefox: 'firefox',
  Safari: 'safari/Dark Light/Dark Light Extension/Resources'
};
const backup = {
  version: 2, defaultMode: 'timeBased', darkTimeStart: '21:15', darkTimeEnd: '06:30',
  siteRules: ['forceDark', 'forceLight', 'followSystem', 'timeBased', 'preserveSite', 'inherit']
    .map((mode, i) => ({ id: String(i), pattern: 'site' + i + '.test', mode,
      enabled: i !== 1, matchSubdomains: i !== 2 }))
};

function options(platform, initial, device = {}) {
  const noop = () => {};
  const state = { alerts: [], writes: [], accept: true };
  const form = { elements: { strategy: {} }, reset() { this.elements.strategy.value = 'keep'; } };
  const dialog = {
    querySelector: () => form,
    addEventListener: (_, fn) => { dialog.closed = fn; },
    showModal() {
      if (state.strategy) form.elements.strategy.value = state.strategy;
      if (state.accept) dialog.returnValue = 'import';
      dialog.closed();
    }
  };
  class TestURL extends URL {
    static createObjectURL(blob) { state.blob = blob; return 'blob:test'; }
  }
  const context = vm.createContext({
    initial: structuredClone(initial), URL: TestURL, Blob, File,
    navigator: { ...device, canShare: () => true, share: async () => { state.shared = true; } }, setTimeout: noop,
    document: {
      getElementById: id => id === 'importDialog' ? dialog : state,
      addEventListener: noop, body: { appendChild: noop },
      createElement: () => ({ style: {}, click() { state.download = this.download; }, remove: noop })
    },
    window: {},
    alert: key => state.alerts.push(key), I18n: { getMessage: key => key },
    chrome: { runtime: {}, storage: { onChanged: { addListener: noop },
      sync: { set(data, done) {
        if (state.fail) context.chrome.runtime.lastError = { message: 'quota' };
        else state.writes.push(structuredClone(data.darkLightSettings));
        done();
        delete context.chrome.runtime.lastError;
      } }
    } }
  });
  vm.runInContext(fs.readFileSync(platforms[platform] + '/options.js', 'utf8'), context);
  vm.runInContext('settings = initial; render = closeRuleForm = () => {}', context);
  if (platform === 'Safari') vm.runInContext('entitlements = {supportsPro: true, isPro: true}', context);
  state.export = async () => { await context.exportRules(); return state.blob?.text(); };
  state.import = text => context.importRules({ target: { files: [new Blob([text])] } });
  return state;
}

for (const from of Object.keys(platforms)) {
  for (const to of Object.keys(platforms)) {
    if (from === to) continue;
    test(from + ' → ' + to, async () => {
      const target = options(to, { ...backup, siteRules: [] });
      target.strategy = 'replace';
      await target.import(await options(from, backup).export());
      assert.deepEqual(target.writes, [backup]);
      assert.deepEqual(JSON.parse(await target.export()).settings, backup);
    });
  }

  for (const strategy of [undefined, 'update', 'replace']) {
    test(from + ' import strategy ' + (strategy || 'default'), async () => {
      const local = { ...backup, defaultMode: 'forceLight', darkTimeStart: '17:00', siteRules: [
        { ...backup.siteRules[0], id: 'local', mode: 'forceLight' },
        { ...backup.siteRules[1], pattern: 'local.test' }
      ] };
      const page = options(from, local);
      page.strategy = strategy;
      await page.import(JSON.stringify(backup));
      const [saved] = page.writes;
      if (strategy === 'replace') return assert.deepEqual(saved, backup);
      assert.equal(saved.defaultMode, local.defaultMode);
      assert.equal(saved.darkTimeStart, local.darkTimeStart);
      assert.equal(saved.siteRules.length, 7);
      assert.equal(new Set(saved.siteRules.map(r => r.id)).size, 7);
      assert.deepEqual(saved.siteRules[1], local.siteRules[1]);
      assert.deepEqual(saved.siteRules[0], strategy === 'update'
        ? { ...backup.siteRules[0], id: 'local' } : local.siteRules[0]);
      await page.import(JSON.stringify(backup));
      assert.deepEqual(page.writes[1], saved);
    });
  }

  test(from + ' preserves settings on errors and cancellation', async () => {
    const page = options(from, backup);
    for (const text of ['{', '{}', JSON.stringify({ ...backup, version: 999 }),
      JSON.stringify({ ...backup, siteRules: [...backup.siteRules, backup.siteRules[0]] }),
      JSON.stringify({ ...backup, darkTimeStart: '25:00' })]) {
      await page.import(text);
      assert.equal(page.alerts.pop(), 'importFailed');
    }
    const empty = JSON.stringify({ ...backup, siteRules: [] });
    page.accept = false;
    await page.import(empty);
    page.accept = true;
    page.fail = true;
    await page.import(empty);
    assert.equal(page.alerts.pop(), 'importSaveFailed');
    assert.deepEqual(page.writes, []);
    assert.deepEqual(JSON.parse(await page.export()).settings, backup);
  });
}

test('Safari on Mac downloads even when file sharing is available', async () => {
  const page = options('Safari', backup, { platform: 'MacIntel', maxTouchPoints: 0 });
  await page.export();
  assert.equal(page.shared, undefined);
  assert.equal(page.download, 'dark-light-rules.json');
});

test('Safari on iPhone and desktop-mode iPad keeps file sharing', async () => {
  for (const platform of ['iPhone', 'MacIntel']) {
    const page = options('Safari', backup, { platform, maxTouchPoints: 5 });
    await page.export();
    assert.equal(page.shared, true);
    assert.equal(page.download, undefined);
  }
});

test('Optional personalized palettes survive all cross-browser v2 backup transfers', async () => {
  const themed = { ...backup, darkTheme: {preset: 'warm', brightness: 91, contrast: 108, warmth: 27},
    siteRules: backup.siteRules.map((rule, index) => index === 0
      ? { ...rule, darkTheme: {preset: 'oled', brightness: 100, contrast: 100, warmth: 0} }
      : rule) };
  for (const from of Object.keys(platforms)) {
    for (const to of Object.keys(platforms)) {
      const target = options(to, { ...backup, siteRules: [] });
      target.strategy = 'replace';
      await target.import(await options(from, themed).export());
      assert.deepEqual(target.writes, [themed]);
      assert.deepEqual(JSON.parse(await target.export()).settings, themed);
    }
  }
});
