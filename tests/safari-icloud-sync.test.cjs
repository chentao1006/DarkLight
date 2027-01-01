const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname,
  '../safari/Dark Light/Dark Light Extension/Resources/background.js'), 'utf8');
const key = 'darkLightSettings';
const rule = (pattern, mode = 'forceDark') => ({ pattern, mode });
const settings = (...siteRules) => ({ defaultMode: 'preserveSite', siteRules });

function safari(initial, cloud, { deferRead = false, writeError } = {}) {
  const local = { darkLightLegacyFollowSystem: false };
  const sync = initial === undefined ? {} : { [key]: structuredClone(initial) };
  const pushes = [];
  const writes = [];
  const changes = [];
  let onMessage;
  let pendingRead;
  const noEvent = { addListener() {} };
  const entitled = { ok: true, isPro: true, iCloudSyncEnabled: true };
  let cloudReply = cloud;
  const chrome = {
    storage: {
      local: {
        get(keys, cb) { cb(Object.fromEntries(keys.map(k => [k, local[k]]))); },
        set(data, cb) { Object.assign(local, structuredClone(data)); cb?.(); },
      },
      sync: {
        get(keys, cb) {
          const result = Object.fromEntries(keys.map(k => [k, structuredClone(sync[k])]));
          cb(result);
        },
        set(data, cb) {
          const oldValue = sync[key];
          Object.assign(sync, structuredClone(data));
          const newValue = structuredClone(sync[key]);
          writes.push(newValue);
          queueMicrotask(() => {
            cb?.();
            if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
              changes.forEach(fn => fn({ [key]: { oldValue, newValue } }, 'sync'));
            }
          });
        },
      },
      onChanged: { addListener(fn) { changes.push(fn); } },
    },
    tabs: { query(_opts, cb) { cb([]); }, onActivated: noEvent, onUpdated: noEvent },
    runtime: {
      onInstalled: noEvent,
      onStartup: noEvent,
      onMessage: { addListener(fn) { onMessage = fn; } },
      sendNativeMessage(_bundle, message, cb) {
        switch (message.action) {
          case 'getProState': return cb(entitled);
          case 'setICloudSyncEnabled':
            if (writeError) return cb({ ok: false, error: writeError });
            entitled.iCloudSyncEnabled = message.enabled;
            return cb(entitled);
          case 'getCloudSettings':
            if (deferRead) { pendingRead = cb; return; }
            return cb(cloudReply);
          case 'setCloudSettings':
            pushes.push(structuredClone(message.settings));
            return cb({ ok: true });
          default:
            throw new Error('Unexpected native action: ' + message.action);
        }
      },
    },
  };
  vm.runInNewContext(source, { chrome }, { filename: 'background.js' });
  return {
    get settings() { return sync[key]; },
    writes, pushes,
    get cached() { return local.darkLightEntitlements; },
    refresh: (action = 'refreshProState', enabled = true) => new Promise(resolve => {
      onMessage({ action, enabled }, {}, resolve);
    }),
    edit(value) { chrome.storage.sync.set({ [key]: value }); },
    returnCloud() { pendingRead(cloudReply); },
    setCloudReply(value) { cloudReply = value; },
  };
}

test('an empty cloud rule list never replaces existing local rules', async () => {
  const existing = settings(rule('local.example'));
  const app = safari(existing, { ok: true, settings: settings() });
  await app.refresh('setICloudSyncEnabled');
  assert.deepEqual(app.settings, existing);
  assert.deepEqual(app.writes, []);
  assert.deepEqual(app.pushes, [existing]);
});

test('a device with no local settings still imports cloud-only rules', async () => {
  const cloud = settings(rule('cloud.example'));
  const app = safari(undefined, { ok: true, settings: cloud });
  await app.refresh();
  assert.deepEqual(app.settings, cloud);
  assert.deepEqual(app.writes, [cloud]);
});

test('disjoint rules merge once and a same-site local choice wins', async () => {
  const mine = rule('shared.example', 'forceLight');
  const localOnly = rule('local.example');
  const cloudOnly = rule('cloud.example');
  const app = safari(settings(mine, localOnly), {
    ok: true, settings: settings(rule('shared.example'), cloudOnly),
  });
  await app.refresh();
  const merged = settings(mine, cloudOnly, localOnly);
  assert.deepEqual(app.writes, [merged]);
  assert.deepEqual(app.settings, merged);
  assert.deepEqual(app.pushes, [merged]);
});

test('a failed read writes nothing and can retry on the next refresh', async () => {
  const existing = settings(rule('local.example'));
  const app = safari(existing, { ok: false, error: 'temporary' });
  await app.refresh();
  assert.deepEqual(app.settings, existing);
  assert.deepEqual(app.writes, []);
  assert.deepEqual(app.pushes, []);

  app.setCloudReply({ ok: true, settings: null });
  await app.refresh();
  assert.deepEqual(app.pushes, [existing]);
});

test('a local edit while native messaging is pending is included in the merge', async () => {
  const cloudOnly = rule('cloud.example');
  const original = rule('local.example');
  const updated = rule('local.example', 'forceLight');
  const app = safari(settings(original), { ok: true, settings: settings(cloudOnly) },
    { deferRead: true });
  const done = app.refresh();
  app.edit(settings(updated));
  app.returnCloud();
  await done;
  const merged = settings(cloudOnly, updated);
  assert.deepEqual(app.writes, [settings(updated), merged]);
  assert.deepEqual(app.settings, merged);
  assert.deepEqual(app.pushes, [settings(updated), merged]);
});

test('turning sync off keeps Premium available', async () => {
  const app = safari(settings(), null);
  const state = await app.refresh('setICloudSyncEnabled', false);
  assert.equal(state.supportsPro, true);
  assert.equal(state.isPro, true);
  assert.equal(state.iCloudSyncEnabled, false);
});

test('a failed sync write leaves the verified Premium state intact', async () => {
  const app = safari(settings(), { ok: true }, { writeError: 'sharedSettingsWriteFailed' });
  await app.refresh();
  const before = app.cached;
  const result = await app.refresh('setICloudSyncEnabled', false);
  assert.equal(app.cached.supportsPro, true);
  assert.deepEqual(app.cached, before);
  assert.equal(result.error, 'sharedSettingsWriteFailed');
});

const optionsSource = fs.readFileSync(path.join(__dirname,
  '../safari/Dark Light/Dark Light Extension/Resources/options.js'), 'utf8');

for (const enabled of [false, true]) {
  test(`sync switch waits for native confirmation when setting ${enabled}`, () => {
    const attrs = new Set();
    const toggle = {
      checked: enabled,
      setAttribute: name => attrs.add(name),
      removeAttribute: name => attrs.delete(name),
      hasAttribute: name => attrs.has(name),
    };
    const reads = [];
    let reply, timeout;
    const context = vm.createContext({
      document: {
        addEventListener() {},
        getElementById: id => id === 'iCloudSync' ? toggle : { classList: { toggle() {} } },
        querySelector: () => ({ classList: { toggle() {} } }),
      },
      I18n: { getMessage() {} },
      setTimeout(fn) { timeout = fn; },
      clearTimeout() { timeout = null; },
      chrome: { runtime: {
        sendMessage(message, cb) { if (cb) reply = cb; },
        sendNativeMessage(id, message, cb) { reads.push(cb); },
      } },
    });
    const state = value => ({ ok: true, supportsPro: true, isPro: true, iCloudSyncEnabled: value });
    context.initial = state(!enabled);
    vm.runInContext(optionsSource + '\nentitlements = initial;', context);
    context.refreshICloudSyncState();
    const stale = reads.shift();
    context.toggleICloudSync({ target: toggle });
    reply({ ok: false, error: 'sharedSettingsWriteFailed' });
    assert.ok(attrs.has('aria-busy'));
    reads.shift()(state(!enabled));
    assert.ok(toggle.disabled && attrs.has('aria-busy'));
    context.refreshICloudSyncState();
    reads.shift()(state(enabled));
    stale(state(!enabled));
    assert.equal(toggle.checked, enabled);
    assert.equal(toggle.disabled, false);
    assert.ok(!attrs.has('aria-busy'));

    toggle.checked = !enabled;
    context.toggleICloudSync({ target: toggle });
    reply(state(!enabled));
    assert.ok(attrs.has('aria-busy'));
    timeout();
    assert.equal(toggle.checked, enabled);
    assert.equal(toggle.disabled, false);
  });
}

test('popup keeps the spinner through stale native reads and cache events', async () => {
  const source = fs.readFileSync(path.join(__dirname,
    '../safari/Dark Light/Dark Light Extension/Resources/popup.js'), 'utf8');
  const reads = [];
  const attrs = {};
  let init, change, poll, reply, cache;
  const element = { classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {} };
  const toggle = {
    addEventListener(_, fn) { change = fn; },
    setAttribute(name, value) { attrs[name] = value; },
    removeAttribute(name) { delete attrs[name]; },
  };
  vm.runInNewContext(source + '\nlocalize = renderModeOptions = loadSettings = () => {};', {
    navigator: { userAgent: '' },
    document: {
      addEventListener(type, fn) { if (type === 'DOMContentLoaded') init = fn; },
      getElementById: id => id === 'iCloudSync' ? toggle : element,
    },
    window: element,
    I18n: { init() {}, getMessage() {} },
    setInterval(fn) { poll = fn; }, setTimeout() {}, clearTimeout() {},
    chrome: {
      storage: { local: { get() {} }, onChanged: { addListener(fn) { cache = fn; } } },
      runtime: {
        sendNativeMessage(id, msg, cb) { reads.push(cb); },
        sendMessage(msg, cb) { reply = cb; },
      },
    },
  });
  await init();
  const old = { ok: true, supportsPro: true, isPro: true, iCloudSyncEnabled: true };
  reads.shift()(old);
  poll();
  const stale = reads.shift();
  toggle.checked = false;
  change();
  reply({ ...old, iCloudSyncEnabled: false });
  reads.shift()(old);
  assert.equal(attrs['aria-busy'], 'true');
  assert.equal(toggle.disabled, true);
  poll();
  reads.shift()({ ...old, iCloudSyncEnabled: false });
  stale(old);
  cache({ darkLightEntitlements: { newValue: old } }, 'local');
  assert.equal(attrs['aria-busy'], undefined);
  assert.equal(toggle.disabled, false);
  assert.equal(toggle.checked, false);
});

test('personalized dark themes survive iCloud reconciliation and uploads', async () => {
  const warm = {preset:'warm',brightness:92,contrast:106,warmth:25};
  const oled = {preset:'oled',brightness:100,contrast:100,warmth:0};
  const mine = {...settings({...rule('local.example'),darkTheme:oled}),darkTheme:warm};
  const cloud = {...settings({...rule('cloud.example'),darkTheme:warm}),darkTheme:oled};
  const app = safari(mine, {ok:true,settings:cloud});
  await app.refresh();
  assert.equal(app.settings.darkTheme.preset,'warm');
  assert.deepEqual(app.settings.siteRules.find(rule=>rule.pattern==='local.example').darkTheme,oled);
  assert.deepEqual(app.settings.siteRules.find(rule=>rule.pattern==='cloud.example').darkTheme,warm);
  assert.deepEqual(app.pushes.at(-1),app.settings);
});
