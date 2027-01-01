const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const platforms = [
  ['chromium', 'chromium'],
  ['firefox', 'firefox'],
  ['safari', 'safari/Dark Light/Dark Light Extension/Resources']
];
const noopEvent = {addListener() {}};
function setup(platform, dir) {
  let listener;
  const posts = [];
  const state = { consent: true, permissionError: false, transportError: false };
  const runtime = {
    id: 'test-extension',
    getURL(page) { return 'extension://test/' + page; },
    getManifest() { return {version: '99.1.1'}; },
    onInstalled: noopEvent, onStartup: noopEvent,
    onMessage: {addListener(fn) {listener=fn;}}
  };
  const context = vm.createContext({
    chrome: {runtime, storage:{onChanged:noopEvent}, tabs:{onActivated:noopEvent,onUpdated:noopEvent}},
    browser: {runtime, permissions: {async getAll() {
      if (state.permissionError) throw Error('permissions failed');
      return {data_collection: state.consent ? ['technicalAndInteraction'] : []};
    }}},
    navigator: {language:'en-US',platform:'test-platform'},
    fetch: async (url, req) => {
      if (state.transportError) throw Error('network failed');
      posts.push({url, ...req, body: JSON.parse(req.body)});
      return {ok:true};
    },
    console
  });
  vm.runInContext(fs.readFileSync(dir + '/background.js','utf8'),context);
  const send = (message, sender = {id:runtime.id,url:runtime.getURL('options.html')}) =>
    new Promise(resolve=>listener(message,sender,resolve));
  return {context,posts,state,send,runtime};
}

for (const [platform,dir] of platforms) {
  test(platform+': trusted extension UI records fixed event only, normal content and arbitrary names cannot report',async()=>{
    const {posts,send,runtime,state}=setup(platform,dir);
    await send({action:'trackUsageEvent',eventName:'site_rule_added',
      url:'https://private.test', payload:{pattern:'private.test',id:'private-id',backup:'private-backup'}});
    assert.equal(posts.length,1);
    const post=posts[0], event=post.body[0];
    assert.equal(post.url,'https://appstats.ct106.cc/api/v0/events');
    assert.equal(post.credentials,'omit');
    assert.equal(event.eventName,'site_rule_added');
    assert.equal(event.systemProps.deviceModel,platform+'-extension');
    assert.deepEqual(Object.keys(event).sort(), ['eventName','sessionId','systemProps','timestamp']);
    assert.doesNotMatch(JSON.stringify(event), /private/);
    assert.equal((await send({action:'trackUsageEvent',eventName:'https://private.test'})).ok,false);
    assert.equal((await send({action:'trackUsageEvent',eventName:'site_rule_added'},{id:runtime.id,url:'https://private.test'})).ok,false);
    assert.equal((await send({action:'trackUsageEvent',eventName:'site_rule_added'},{id:'wrong',url:runtime.getURL('popup.html')})).ok,false);
    assert.equal(posts.length,1);
    // Non-throwing analytics on a failing transport.
    state.transportError=true;
    assert.equal((await send({action:'trackUsageEvent',eventName:'popup_opened'})).ok,true);
    assert.equal(posts.length,1);
  });

  test(platform+': UI emits only categorical event name and never forwards backup or rule data',()=>{
    const messages=[];
    const ctx=vm.createContext({
      chrome:{runtime:{sendMessage(message,cb){messages.push(message);cb();}},storage:{onChanged:noopEvent}},
      document:{addEventListener(){}},
    });
    vm.runInContext(fs.readFileSync(dir+'/options.js','utf8'),ctx);
    ctx.trackModeUsage('default_mode_','forceDark');
    ctx.trackModeUsage('default_mode_','https://private.test');
    ctx.trackModeUsage('private.test','forceDark');
    assert.deepEqual(JSON.parse(JSON.stringify(messages)), [{action:'trackUsageEvent',eventName:'default_mode_force_dark'}]);
  });
}

test('Firefox consent is checked for every event and unavailable consent fails closed',async()=>{
  const {posts,state,send}=setup('firefox','firefox');
  state.consent=false;
  await send({action:'trackUsageEvent',eventName:'options_opened'});
  assert.equal(posts.length,0);
  state.consent=true;
  await send({action:'trackUsageEvent',eventName:'options_opened'});
  assert.equal(posts.length,1);
  state.consent=false;
  await send({action:'trackUsageEvent',eventName:'options_opened'});
  state.permissionError=true;
  await send({action:'trackUsageEvent',eventName:'options_opened'});
  assert.equal(posts.length,1);
});

test('native analytics accepts only enum events; Premium test build cannot send',()=>{
  const native='safari/Dark Light/Dark Light/';
  const tracker=fs.readFileSync(native+'AptabaseAnalytics.swift','utf8');
  assert.match(tracker,/func trackEvent\(_ eventName: Event\)/);
  assert.match(tracker,/#if DARK_LIGHT_TEST_PREMIUM[\s\S]*?return\s*#endif/);
  assert.match(tracker,/"eventName": eventName\.rawValue/);
  assert.match(tracker,/https:\/\/appstats\.ct106\.cc\/api\/v0\/events/);
  for(const file of ['AppAppearance.swift','ProStore.swift','AppDelegate.swift','ViewController.swift']){
    let source=fs.readFileSync(native+file,'utf8');
    for(const event of source.matchAll(/trackEvent\(\.([a-z_]+)\)/g)) {
      assert.match(tracker,new RegExp('case '+event[1]+'\\b'),file+' '+event[1]);
    }
  }
});
