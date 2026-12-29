const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const base = path.join(__dirname, '../safari/Dark Light');
const resources = path.join(base, 'Dark Light Extension/Resources');
function read(name) { return fs.readFileSync(path.join(resources, name), 'utf8'); }

for (const file of ['popup.js', 'options.js']) {
  test(file + ': failed native handoff gives recovery hint and stops polling; retry succeeds', () => {
    const source = read(file);
    const fn = source.match(/function openPremium\(\) \{[\s\S]*?\n\s*\}\n(?=\s*function)/)[0];
    let starts = 0, stops = 0, messages = 0;
    const alerts = [];
    const runtime = {sendMessage(message, cb) {
      messages++;
      assert.equal(message.action, 'openPremium');
      cb(messages === 1 ? {ok: false} : {ok: true});
    }};
    const context = {premiumOpenInFlight: false, startPremiumAutoRefresh() { starts++; },
      stopPremiumAutoRefresh() { stops++; }, chrome: {runtime}, I18n: {getMessage: () => 'Open app manually'},
      alert: s => alerts.push(s), setTimeout() {}};
    vm.createContext(context);
    vm.runInContext(fn + '\nopenPremium(); openPremium();', context);
    assert.equal(messages, 2);
    assert.equal(starts, 2);
    assert.equal(stops, 1);
    assert.deepEqual(alerts, ['Open app manually']);
    assert.equal(context.premiumOpenInFlight, false);
  });
}

test('all seven Safari locales explain Premium and offer manual recovery', () => {
  for (const locale of ['en','zh_CN','de','es','fr','ja','ko']) {
    const messages = JSON.parse(read('_locales/' + locale + '/messages.json'));
    for (const key of ['proStatusLocked', 'buyPremium', 'openPremiumFailed'])
      assert.ok(messages[key]?.message?.length > 0, locale + ': ' + key);
  }
});

test('native Premium localized statuses and benefit list are present in every app language', () => {
  const source = fs.readFileSync(path.join(base, 'Dark Light/ViewController.swift'), 'utf8');
  const keys = ['premiumFeatureModes','premiumFeatureRules','premiumFeatureMacApps','premiumFeatureImportExport','premiumFeatureICloud','proPriceLoading','proPriceRetry','purchaseUnavailable','purchaseUnlocked','purchasePending','purchaseIncomplete','purchaseFailed','purchaseRestored','purchaseNotFound','restoreFailed'];
  for (const locale of ['en','zh','de','es','fr','ja','ko']) {
    const dict = source.split('    "' + locale + '": [')[1].split('\n    ]')[0];
    for(const key of keys) assert.match(dict, new RegExp('"' + key + '": ".+"'), locale + ': ' + key);
  }
});
