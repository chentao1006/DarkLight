// Real browser integration test with isolated profile, native StoreKit bridge fixture and loopback webpage.
// Usage: DARKLIGHT_PUPPETEER=/path/to/puppeteer node tests/theme-browser.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require(process.env.DARKLIGHT_PUPPETEER || 'puppeteer');
const root = process.env.DARKLIGHT_PROJECT || path.resolve(__dirname,'..');
const resources = path.join(root,'safari/Dark Light/Dark Light Extension/Resources');
const {pathToFileURL} = require('node:url');
const http = require('node:http');
const base = {version:2,defaultMode:'forceDark',darkTimeStart:'19:00',darkTimeEnd:'07:00',siteRules:[]};
const site = (pattern,mode='forceDark')=>({id:pattern,pattern,mode,enabled:true,matchSubdomains:false});
const oled={preset:'oled',brightness:100,contrast:100,warmth:0};
const warm={preset:'warm',brightness:95,contrast:100,warmth:22};
async function stub(page, config, paid, lang='en') {
 await page.evaluateOnNewDocument((config, paid, lang) => {
  const sync = {darkLightSettings:structuredClone(config)};
  const local = {userLanguage:lang, darkLightEntitlements:{supportsPro:true,isPro:paid,iCloudSyncEnabled:false}};
  let nativeCalls=0, writes=0;
  const subscriptions=[], contentMessages=[];
  function store(values,namespace) { return {
    get(keys, cb) {queueMicrotask(()=>cb(Object.fromEntries(keys.map(k=>[k, structuredClone(values[k])]))));},
    set(next, cb) {
      const changes={}; for(const [k,v] of Object.entries(next)){changes[k]={oldValue:structuredClone(values[k]),newValue:structuredClone(v)};values[k]=v;}
      if(namespace==='sync') writes++;
      queueMicrotask(()=>{for(const listener of subscriptions)listener(changes,namespace);cb?.();});
    }
  }}
  const ext = {
    storage:{local:store(local,'local'),sync:store(sync,'sync'),onChanged:{addListener:(fn)=>subscriptions.push(fn)}},
    i18n:{getUILanguage:()=>lang,getMessage:()=>''},
    runtime:{
      getManifest:()=>({version:'1.2.12'}),
      sendNativeMessage(bundle,msg,cb){queueMicrotask(()=>cb({ok:true,...local.darkLightEntitlements}));},
      sendMessage(msg,cb){
        if(msg.action==='openPremium')nativeCalls++;
        queueMicrotask(()=>cb?.(msg.action==='getInterfaceLanguage'?{language:lang,revision:1}:msg.action==='openPremium'?{ok:true}:msg.action==='getPageHostname'?location.hostname:{ok:true,...local.darkLightEntitlements}));
      },
      onMessage:{addListener:fn=>contentMessages.push(fn)},
      openOptionsPage(){},
    },
    tabs:{query(opts,cb){queueMicrotask(()=>cb([{id:42,url:'https://a.test/'}]))},sendMessage(id,msg,cb){queueMicrotask(()=>cb?.());}},
    action:{getBadgeText({tabId},cb){queueMicrotask(()=>cb('🌙'));}}
  };
  for (const key of Object.keys(ext)) Object.defineProperty(window.chrome,key,{value:ext[key],configurable:true});
  window.testStore={config:()=>structuredClone(sync.darkLightSettings),writes:()=>writes,purchases:()=>nativeCalls,
    paid:value=>ext.storage.local.set({darkLightEntitlements:{supportsPro:true,isPro:value,iCloudSyncEnabled:false}}),
    settings:value=>ext.storage.sync.set({darkLightSettings:value})};
 }, config, paid,lang);
}
function delay(ms){return new Promise(r=>setTimeout(r,ms));}
async function setRange(page,id,v){await page.$eval('#'+id,(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},v)}
(async()=>{
 let browser,server;
 try {
  browser=await puppeteer.launch({headless:true,executablePath:process.env.DARKLIGHT_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--allow-file-access-from-files','--disable-background-networking','--no-first-run','--disable-sync']});
  const errors=[];
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewport({width:390,height:850,deviceScaleFactor:1});
  await stub(page,{...base,siteRules:[site('a.test'),site('b.test'),site('c.test')]},false,'zh');
  await page.goto(pathToFileURL(path.join(resources,'options.html')).href);
  await page.waitForFunction(()=>document.getElementById('globalThemePreviewOnly').offsetHeight>0);
  await page.select('#defaultMode','followSystem');
  await page.waitForFunction(()=>testStore.config().defaultMode==='followSystem');
  await page.select('#defaultMode','preserveSite');
  await page.waitForFunction(()=>testStore.config().defaultMode==='preserveSite');
  await page.select('#defaultMode','timeBased');
  await page.waitForFunction(()=>testStore.purchases()===1);
  assert.equal(await page.evaluate(()=>testStore.config().defaultMode),'preserveSite');
  await page.click('#addRule');
  await delay(200); // Native upgrade handoff debounced; no 4th rule form.
  assert.equal(await page.$eval('#ruleForm',e=>e.classList.contains('hidden')),true);
  await page.select('#globalThemePreset','oled');
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('globalThemePreview')).backgroundColor==='rgb(0, 0, 0)');
  assert.equal(await page.evaluate(()=>testStore.config().darkTheme),undefined,'free preview never saves');
  await page.screenshot({path:'/tmp/dl-options-free-zh.png',fullPage:true});
  await page.evaluate(()=>testStore.paid(true));
  await page.waitForFunction(()=>document.getElementById('globalThemePreviewOnly').classList.contains('hidden'));
  await page.select('#globalThemePreset','oled');
  await page.waitForFunction(()=>testStore.config().darkTheme?.preset==='oled');
  await setRange(page,'globalThemeBrightness',92);
  await page.waitForFunction(()=>testStore.config().darkTheme?.brightness===92);
  await page.click('#addRule');
  await page.type('#rulePattern','d.test');
  await page.select('#ruleMode','timeBased');
  await page.click('#ruleThemeOverride');
  await page.select('#ruleThemePreset','warm');
  await setRange(page,'ruleThemeContrast',108);
  await page.screenshot({path:'/tmp/dl-options-pro-zh.png',fullPage:true});
  await page.$eval('#saveRule',e=>e.click());
  await page.waitForFunction(()=>testStore.config().siteRules.length===4);
  let stored=await page.evaluate(()=>testStore.config());
  assert.deepEqual(stored.siteRules[3].darkTheme,{...warm,contrast:108});
  assert.equal(stored.darkTheme.brightness,92);
  assert.equal(await page.$eval('#darkTimeRange',e=>e.classList.contains('hidden')),false,'schedule available for site even with different default');
  await page.evaluate(()=>testStore.paid(false));
  await page.waitForFunction(()=>document.getElementById('globalThemePreviewOnly').offsetHeight>0);
  assert.equal(await page.evaluate(()=>testStore.config().siteRules.length),4,'old paid rules not deleted on entitlement loss');
  assert.equal(await page.evaluate(()=>testStore.config().darkTheme.brightness),92,'paid preset retained on entitlement loss');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow on phone option layout');
  assert.deepEqual(errors,[]);
  console.log('PASS options actual DOM: four free modes, schedule locked, free sample preview only, paid 4th rule, global/per-site sliders, saved schedule, entitlement loss preserves preferences, 390px fit.');
  await page.close();
  // Exercise the actual extension entry point, including free and paid mode picks.
  const popup=await browser.newPage();
  popup.on('pageerror',e=>errors.push(e.message));
  await popup.setViewport({width:320,height:680});
  await stub(popup,{...base},false,'zh');
  await popup.goto(pathToFileURL(path.join(resources,'popup.html')).href);
  await popup.waitForFunction(()=>document.getElementById('currentHostname').textContent==='a.test');
  await popup.select('#defaultMode','followSystem');
  await popup.waitForFunction(()=>testStore.config().defaultMode==='followSystem');
  await popup.select('#siteMode','preserveSite');
  await popup.waitForFunction(()=>testStore.config().siteRules[0]?.mode==='preserveSite');
  await popup.select('#siteMode','timeBased');
  await popup.waitForFunction(()=>testStore.purchases()===1);
  assert.equal(await popup.evaluate(()=>testStore.config().siteRules[0].mode),'preserveSite');
  await popup.evaluate(()=>testStore.paid(true));
  await popup.waitForFunction(()=>document.getElementById('premiumPanel').classList.contains('hidden'));
  await popup.select('#siteMode','timeBased');
  await popup.waitForFunction(()=>testStore.config().siteRules[0]?.mode==='timeBased');
  await popup.waitForFunction(()=>!document.getElementById('darkTimeRange').classList.contains('hidden'));
  assert.deepEqual(errors,[]);
  await popup.screenshot({path:'/tmp/dl-popup-pro-zh.png',fullPage:true});
  await popup.close();
  console.log('PASS actual 320px popup mode choices, current-site preserve, store paywall, paid scheduled site controls.');
  // Real webpage with actual bundled Dark Reader and actual content controller, not a screenshot mock.
  server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><head><style>html,body{background:#fff;color:#222} .card{background:#fafafa;padding:12px;border:1px solid #ccc} a{color:#004fee}</style></head><body><main><h1>A real webpage</h1><div class="card">Reading sample <a href="#">Link</a><input placeholder="Hello"></div></main></body></html>')});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const tpage=await browser.newPage();
  tpage.on('pageerror',e=>errors.push(e.message));
  await tpage.setViewport({width:900,height:650});
  await stub(tpage,{...base,darkTheme:oled,siteRules:[{...site('localhost'),darkTheme:warm}]},true);
  // Per-host case using actual IP website (localhost alias may resolve IPv6, so explicit address in rule).
  await tpage.goto('http://127.0.0.1:'+server.address().port);
  await tpage.addScriptTag({path:path.join(resources,'vendor/darkreader/darkreader.js')});
  await tpage.evaluate(()=>{window.themes=[];const original=window.DarkReader.enable;window.DarkReader.enable=(opts,...rest)=>{themes.push({...opts});return original(opts,...rest);}});
  await tpage.addScriptTag({path:path.join(resources,'content.js')});
  const bg=()=>tpage.$eval('body',e=>getComputedStyle(e).backgroundColor);
  await tpage.waitForFunction(()=>document.documentElement.hasAttribute('data-dl-ready')&&document.getElementById('dark-light-dark-tokens'));
  assert.equal(await bg(),'rgb(0, 0, 0)');
  assert.equal(await tpage.evaluate(()=>themes.at(-1).darkSchemeBackgroundColor),'#000000');
  await tpage.screenshot({path:'/tmp/dl-live-oled.png'});
  await tpage.evaluate((base,warm,oled)=>testStore.settings({...base,darkTheme:oled,siteRules:[{id:'site',pattern:'127.0.0.1',mode:'forceDark',enabled:true,matchSubdomains:false,darkTheme:warm}]}),base,warm,oled);
  await tpage.waitForFunction(()=>themes.at(-1)?.sepia===22&&document.documentElement.hasAttribute('data-dl-ready'));
  await delay(300);
  const warmBg=await bg();
  assert.notEqual(warmBg,'rgb(0, 0, 0)');
  const actual=await tpage.evaluate(()=>themes.at(-1));
  assert.equal(actual.brightness,95);assert.equal(actual.sepia,22);
  await tpage.screenshot({path:'/tmp/dl-live-warm.png'});
  await tpage.evaluate(()=>testStore.paid(false));
  await tpage.waitForFunction(()=>themes.at(-1)?.sepia===0&&themes.at(-1)?.brightness===100);
  await delay(250);
  const freeBg=await bg();assert.notEqual(freeBg,warmBg);assert.notEqual(freeBg,'rgb(0, 0, 0)');assert.equal(await tpage.evaluate(()=>themes.at(-1).darkSchemeBackgroundColor),undefined);
  await tpage.evaluate(base=>testStore.settings({...base,defaultMode:'preserveSite'}),base);
  await tpage.waitForFunction(()=>!document.getElementById('dark-light-dark-tokens'));
  assert.equal(await bg(),'rgb(255, 255, 255)');
  assert.deepEqual(errors,[]);
  console.log('PASS live webpage: actual vendor rendered OLED RGB(0,0,0), site-specific warm '+warmBg+', stored brightness/contrast/sepia passed to Dark Reader, free fallback, original site restore. Screenshots in /tmp/dl-{options,live}-*.png.');
 }finally{if(server)server.close();if(browser)await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
