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

function safari(initial, cloud, { deferRead = false } = {}) {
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
          case 'getProState':
          case 'setICloudSyncEnabled':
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
    refresh: (action = 'refreshProState') => new Promise(resolve => {
      onMessage({ action, enabled: true }, {}, resolve);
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
