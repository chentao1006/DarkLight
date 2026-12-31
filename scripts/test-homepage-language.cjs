const {strict: assert}=require('node:assert');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const source=readFileSync('index.html','utf8');
const scripts=[...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const script=scripts.find(s=>s.includes('location.replace'));assert(script);
function redirect(href, languages, old, selected, language='en-US') {
  const url=new URL(href,'https://darklight.ct106.com');
  const storage=new Map([['homepage-language',old],['lang',old],['dark-light-user-language-v2',selected]]);
  let target;
  runInNewContext(script,{URL,URLSearchParams,navigator:{languages,language},localStorage:{getItem:key=>storage.get(key)||null,setItem:()=>assert.fail('automatic selection must never be stored')},location:{href:url.href,replace:path=>target=path,search:url.search,hash:url.hash}});
  return target;
}
assert.equal(redirect('/', ['zh-CN','en-US'],'en'),'/zh-hans/');
assert.equal(redirect('/', ['zh-Hant-TW','en-US'],'en'),'/zh-hans/');
assert.equal(redirect('/', ['ar-SA','de-DE'],'en'),'/de/');
assert.equal(redirect('/', ['en-US','zh-CN'],'zh-Hans'),undefined);
assert.equal(redirect('/', [],'en',null,'ja-JP'),'/ja/');
assert.equal(redirect('/', ['zh-CN'],'en','fr'),'/fr/');
assert.equal(redirect('/?lang=fr&utm=qa#top',['zh-CN'],'ja'),'/fr/?utm=qa#top');
assert.equal(redirect('/?lang=en#top',['zh-CN'],'ja'),'/en/#top');
for(const locale of ['en','zh-hans','de','es','fr','ja','ko'])assert(!readFileSync(`${locale}/index.html`,'utf8').includes('location.replace'));
console.log('System-first root, old cache isolation, explicit choices, query/hash, and locale routes verified.');
