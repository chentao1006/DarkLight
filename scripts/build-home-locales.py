#!/usr/bin/env python3
"""Generate static, independently crawlable homepage locales."""
from html import escape
from pathlib import Path
import json
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
HOST = 'https://darklight.ct106.com'
LOCALES = json.loads(Path(__file__).with_name('homepage-extra-locales.json').read_text())
TEMPLATE = Path(__file__).with_suffix('.tmpl').read_text()
PATHS = {code: '/' if code == 'en' else f'/{code.lower()}/' for code in LOCALES}
OG = {'en':'en_US','zh-Hans':'zh_CN','de':'de_DE','es':'es_ES','fr':'fr_FR','ja':'ja_JP','ko':'ko_KR'}
BLOG = json.loads(Path(__file__).with_name('blog-locales.json').read_text())
ICONS = ['☀','◐','◑','◇','◷']
HOME_REDIRECT = """<script>
(function(){
  const paths=PATHS;
  const normalize = value => {
    if (!value) return null;
    let s = String(value).toLowerCase().replaceAll('_','-');
    if (s === 'zh' || s.startsWith('zh-')) return 'zh-Hans';
    return Object.keys(paths).find(c=>c.toLowerCase()===s) || Object.keys(paths).find(c=>c.toLowerCase()===s.split('-')[0]);
  };
  let query = normalize(new URLSearchParams(location.search).get('lang'));
  let saved;
  try {
    saved = normalize(localStorage.getItem('homepage-language') || localStorage.getItem('lang'));
    if(query) localStorage.setItem('homepage-language',query);
  } catch(e) {}
  let preferred=query || saved || (navigator.languages || [navigator.language]).map(normalize).find(Boolean);
  if (preferred && preferred !== 'en') location.replace(paths[preferred]+location.hash);
})();
</script>""".replace('PATHS',json.dumps(PATHS,ensure_ascii=False))
PICKER_SCRIPT = """<script>
document.querySelectorAll('.language-list a').forEach(a=>a.addEventListener('click',()=>{
  try { localStorage.setItem('homepage-language',a.hreflang); } catch(e) {}
}));
</script>"""
def esc(v):
    return escape(str(v),quote=True)
def tag(name,value,prop='name'):
    return f'<meta {prop}="{name}" content="{esc(value)}">'
def seo(lang,d):
    url=HOST+PATHS[lang]
    image=HOST+'/assets/promo_1280x800.png'
    parts=[f'<title>{esc(d["title"])}</title>',tag('description',d['description']),
        f'<link rel="canonical" href="{url}">']
    for code,path in PATHS.items():
        parts.append(f'<link rel="alternate" hreflang="{code}" href="{HOST+path}">')
    parts.append(f'<link rel="alternate" hreflang="x-default" href="{HOST}/">')
    for k,v in {'type':'website','site_name':'Dark Light','title':d['title'],'description':d['description'],'url':url,'image':image,'image:width':1280,'image:height':800,'image:alt':d['promo_alt'],'locale':OG[lang]}.items():
        parts.append(tag('og:'+k,v,'property'))
    parts.extend(tag('og:locale:alternate',val,'property') for code,val in OG.items() if code!=lang)
    for k,v in {'card':'summary_large_image','title':d['title'],'description':d['description'],'image':image,'image:alt':d['promo_alt']}.items():
        parts.append(tag('twitter:'+k,v))
    schema={'@context':'https://schema.org','@type':'SoftwareApplication','name':'Dark Light','url':url,'description':d['description'],'applicationCategory':'UtilitiesApplication','operatingSystem':'macOS, iOS, iPadOS, Chrome, Firefox','inLanguage':lang,'image':image}
    parts.append('<script type="application/ld+json">'+json.dumps(schema,ensure_ascii=False).replace('<','\\u003c')+'</script>')
    return '\n'.join(parts)
def generate(lang,d,root=False):
    # English explicit selection points at /en/ rather than language-negotiated root.
    nav=''.join(f'<a href="{"/en/" if code=="en" else path}" hreflang="{code}" lang="{code}"'+(' aria-current="page"' if code==lang else '')+f'>{esc(LOCALES[code]["language"])}</a>' for code,path in PATHS.items())
    guide='/guides/'+lang.lower()+'/'
    values={k:esc(v) for k,v in d.items() if isinstance(v,str)}
    values.update(blog_path='/blog/'+(lang.lower() if lang in BLOG else 'en')+'/',blog_label=esc(BLOG[lang]['blog'] if lang in BLOG else {'es':'Blog (EN)','fr':'Blog (EN)','ko':'블로그 (EN)'}[lang]),lang=lang,head=seo(lang,d),home=PATHS[lang],guide=guide,article=guide+'force-light-mode-safari/',languages=nav,
       modes='\n'.join(f'<article class="mode"><span aria-hidden="true">{icon}</span><h3>{esc(title)}</h3><p>{esc(body)}</p></article>' for icon,(title,body) in zip(ICONS,d['modes'])),
       steps=''.join(f'<li>{esc(step)}</li>' for step in d['steps']),redirect=(HOME_REDIRECT if root else '')+PICKER_SCRIPT)
    rendered=re.sub(r'@@(\w+)@@',lambda m:values[m[1]],TEMPLATE)
    assert '@@' not in rendered
    target=ROOT/('index.html' if root else lang.lower()+'/index.html')
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(rendered,encoding='utf-8')
for language,copy in LOCALES.items():
    generate(language,copy)
generate('en',LOCALES['en'],True)

# Preserve guide URLs and enumerate canonical homepages only.
ns='http://www.sitemaps.org/schemas/sitemap/0.9'
ET.register_namespace('',ns)
tree=ET.Element('{'+ns+'}urlset')
urls=[HOST+path for path in PATHS.values()]
urls += [HOST+'/'+str(file.relative_to(ROOT).parent)+'/' for file in sorted((ROOT/'guides').glob('**/index.html'))]
urls += [HOST+'/'+str(file.relative_to(ROOT).parent)+'/' for file in sorted((ROOT/'blog').glob('**/index.html'))]
for url in urls:
    ET.SubElement(ET.SubElement(tree,'{'+ns+'}url'),'{'+ns+'}loc').text=url
ET.indent(tree,space='  ')
ET.ElementTree(tree).write(ROOT/'sitemap.xml',encoding='utf-8',xml_declaration=True)
