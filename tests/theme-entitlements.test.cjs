
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const dir = 'safari/Dark Light/Dark Light Extension/Resources';
const source = name => fs.readFileSync(dir + '/' + name, 'utf8');
const noEvent = {addListener() {}};
const chrome = {
  runtime: {onInstalled: noEvent, onStartup: noEvent, onMessage: noEvent, sendMessage() {}},
  storage: {local: {get() {}}, onChanged: noEvent},
  tabs: {onActivated: noEvent, onUpdated: noEvent}
};
const controls = () => vm.createContext({URL, console, document: {addEventListener() {}}, chrome});
const free = {supportsPro: true, isPro: false};
const premium = {supportsPro: true, isPro: true};
const theme = {preset: 'warm', brightness: 98, contrast: 106, warmth: 21};
const rules = ['forceDark', 'forceLight', 'timeBased', 'preserveSite'].map((mode,i)=>({id:String(i),pattern:i+'.test',mode,enabled:true,matchSubdomains:false,darkTheme:theme}));
const settings = {version:2,defaultMode:'timeBased', darkTimeStart:'19:00',darkTimeEnd:'07:00',darkTheme:theme,siteRules:rules};
const json = x => JSON.parse(JSON.stringify(x));
test('Safari popup and options unlock all four basic modes and gate schedules', () => {
  for (const name of ['popup.js','options.js']) {
    const cx = controls();
    vm.runInContext(source(name), cx);
    vm.runInContext(name === 'popup.js' ? 'currentEntitlements = {supportsPro:true,isPro:false}' : 'entitlements = {supportsPro:true,isPro:false}', cx);
    for (const mode of ['forceDark','forceLight','followSystem','preserveSite']) {
      assert.equal(cx.isLockedProMode(mode),false,name+': '+mode);
      assert.equal(cx.showsProBadge(mode), false);
    }
    assert.equal(cx.isLockedProMode('timeBased'),true);
    assert.equal(cx.showsProBadge('timeBased'),true);
    assert.deepEqual(json(cx.normalizeSettings(settings)),settings,'do not destroy locked user data');
  }
});
test('Safari prepaint and badge rendering policy enforces free rule count and schedule', () => {
  const cx = controls(); vm.runInContext(source('background.js'),cx);
  const actual = cx.settingsForRendering(settings,free);
  assert.equal(actual.defaultMode, 'followSystem');
  assert.equal(actual.siteRules.length,3);
  assert.equal(actual.siteRules[2].mode,'followSystem');
  assert.equal(cx.resolveBadgeForUrl('https://3.test/',actual).mode,'followSystem');
  assert.equal(cx.resolveBadgeForUrl('https://3.test/',cx.settingsForRendering(settings,premium)).mode,'preserveSite');
  assert.equal(cx.defaultEntitlements().isPro, false);
});
test('Safari content uses purchased palettes and never applies them on free run', () => {
  const cx = controls();
  cx.window = {top:null, location:{hostname:'a.test'}, matchMedia:()=>({matches:false,addEventListener(){}})};
  cx.window.top = cx.window;
  // Capture only test seams; production IIFE remains isolated in website documents.
  let s = source('content.js').replace('globalThis.applyResolvedSettings = applyResolvedSettings;', 'globalThis.applyResolvedSettings = applyResolvedSettings; globalThis.qa = { normalizeSettings, effectiveSettings, normalizeDarkTheme, darkReaderOptions, darkPalette, setEntitlements: x => {currentEntitlements = x;}, setTheme: x => {activeDarkTheme = normalizeDarkTheme(x);} };');
  vm.runInContext(s,cx);
  cx.qa.setEntitlements(free);
  const before = JSON.stringify(settings);
  const restricted = json(cx.qa.effectiveSettings(cx.qa.normalizeSettings(settings)));
  assert.equal(restricted.defaultMode,'followSystem');
  assert.equal(restricted.siteRules.length,3);
  assert.equal(restricted.siteRules[2].mode,'followSystem');
  assert.equal(restricted.darkTheme,undefined);
  assert.ok(restricted.siteRules.every(rule=>rule.darkTheme===undefined));
  assert.equal(JSON.stringify(settings),before);
  cx.qa.setEntitlements(premium);
  const unlocked = json(cx.qa.effectiveSettings(cx.qa.normalizeSettings(settings)));
  assert.deepEqual(unlocked,settings);
  cx.qa.setTheme({preset:'oled',brightness:100,contrast:100,warmth:0});
  assert.equal(cx.qa.darkPalette()[0],'#000000');
  assert.equal(cx.qa.darkReaderOptions().darkSchemeBackgroundColor,'#000000');
  cx.qa.setTheme({preset:'warm',brightness:85,contrast:120,warmth:35});
  const actual = cx.qa.darkReaderOptions();
  assert.equal(actual.brightness,85);
  assert.equal(actual.contrast,120);
  assert.equal(actual.sepia,35);
  assert.equal(actual.darkSchemeBackgroundColor,'#211b17');
  assert.deepEqual(json(cx.qa.normalizeDarkTheme({preset:'invalid',brightness:900,contrast:-10,warmth:800})), {preset:'standard',brightness:125,contrast:75,warmth:40});
});
test('all seven extension languages translate the theme feature', () => {
  const ids = ['darkThemeTitle','darkThemeDetail','themePreset_standard','themePreset_oled','themePreset_soft','themePreset_warm','themeBrightness','themeContrast','themeWarmth','themePreview','themeOverride','themeUpgrade','themePreviewOnly','manageThemes'];
  for (const lang of ['en','zh_CN','de','es','fr','ja','ko']) {
    const strings = JSON.parse(source('_locales/'+lang+'/messages.json'));
    ids.forEach(k => assert.ok(strings[k]?.message, lang + ': ' + k));
  }
});
test('native Mac premium gates schedules, not system mode; previous date rules are grandfathered', () => {
  const swift = fs.readFileSync('safari/Dark Light/Dark Light/AppAppearance.swift','utf8');
  assert.match(swift,/var requiresPremium: Bool \{ self == \.timeBased \}/);
  assert.match(swift,/static let freeAppRuleLimit = 3/);
  assert.match(swift,/grandfatheredTimeRules\.v2/i);
  assert.match(swift,/guard canUse\(\.timeBased, for: rule\.bundleIdentifier\) else \{ return nil \}/);
  assert.match(swift,/hasPremiumAccess \? rules : Array\(rules.prefix\(Self.freeAppRuleLimit\)\)/);
});
