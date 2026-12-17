const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

for (const dir of ['chromium', 'firefox', 'safari/Dark Light/Dark Light Extension/Resources']) {
  for (const child of [false, true]) {
    test(dir + (child ? ' preserves embedded content' : ' preserves a standalone page'), () => {
      const settings = { version: 2, defaultMode: 'followSystem', siteRules: [
        { pattern: 'example.org', mode: 'preserveSite' }
      ] };
      const renders = [];
      const listeners = [];
      const noop = () => {};
      let start, reply, handleMessage;
      const event = { addListener: noop };
      const worker = vm.createContext({ URL, console, chrome: {
        runtime: { onInstalled: event, onStartup: event, onMessage: { addListener: fn => { handleMessage = fn; } } },
        storage: { onChanged: event },
        tabs: { onActivated: event, onUpdated: event }
      } });
      vm.runInContext(fs.readFileSync(dir + '/background.js', 'utf8'), worker);
      const manifest = JSON.parse(fs.readFileSync(dir + '/manifest.json', 'utf8'));
      assert.ok(manifest.content_scripts.every(script => !script.css?.length));
      const scripts = worker.buildPrepaintContentScripts(worker.normalizeSettings(settings));
      assert.equal(scripts.length, 1);
      assert.equal(scripts[0].allFrames, false);
      assert.ok(scripts[0].excludeMatches.includes('*://*.example.org/*'));
      const context = {
        window: { top: {}, location: { hostname: 'embedded.test' }, addEventListener: noop,
          matchMedia: () => ({ matches: true, addEventListener: noop }) },
        document: { documentElement: { setAttribute: noop }, addEventListener: noop },
        chrome: {
          storage: {
            local: { get: (_, cb) => { start = () => cb({}); } },
            sync: { get: (_, cb) => cb({ darkLightSettings: settings }) },
            onChanged: { addListener: fn => listeners.push(fn) }
          },
          runtime: {
            sendMessage: (msg, cb) => { if (msg.action === 'getPageHostname') reply = () => handleMessage(msg, { tab: { url: 'https://www.example.org/' } }, cb); },
            onMessage: { addListener: noop }
          }
        },
        renders, setTimeout: noop, clearTimeout: noop, URL, console
      };
      const source = fs.readFileSync(dir + '/content.js', 'utf8');
      if (!child) {
        context.window.top = context.window;
        context.window.location.hostname = 'www.example.org';
        context.window.DarkReader = { enable: () => renders.push('dark') };
        vm.runInNewContext(source, context);
        start();
        assert.equal(reply, undefined);
        listeners.forEach(fn => fn({ darkLightSettings: { newValue: settings } }, 'sync'));
        assert.deepEqual(renders, []);
        return;
      }
      vm.runInNewContext(source.replace('function applyResolvedSettings(settings) {', `
        cleanupAppearanceOverrides = () => {};
        applyDarkLight = () => renders.push('dark');
        applyLightForce = () => renders.push('light');
        function applyResolvedSettings(settings) {`), context);
      start();
      assert.deepEqual(renders, []);
      reply();
      assert.deepEqual(renders, []);
      const update = newValue => listeners.forEach(fn => fn({ darkLightSettings: { newValue } }, 'sync'));
      update({ ...settings, siteRules: [] });
      assert.deepEqual(renders, ['dark']);
      update(settings);
      update(settings);
      assert.deepEqual(renders, ['dark']);
    });
  }
}
