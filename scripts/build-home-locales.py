#!/usr/bin/env python3
"""Generate static, independently crawlable homepage locales."""
from html import escape
from pathlib import Path
import json
from share_metadata import ICON, with_share_metadata
from store_badges import APPLE_BADGES, CHROME_LABELS, FIREFOX_LABELS
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
HOST = 'https://darklight.ct106.com'
LOCALES = json.loads(Path(__file__).with_name('homepage-extra-locales.json').read_text())
TEMPLATE = Path(__file__).with_suffix('.tmpl').read_text()
PATHS = {code: '/' if code == 'en' else f'/{code.lower()}/' for code in LOCALES}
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
  const url = new URL(location.href);
  let query = normalize(url.searchParams.get('lang'));
  let saved;
  try {
    saved = normalize(localStorage.getItem('dark-light-user-language-v2'));
  } catch(e) {}
  const preferences = navigator.languages?.length ? navigator.languages : [navigator.language];
  const preferred=query || saved || Array.from(preferences).map(normalize).find(Boolean) || 'en';
  if (query || preferred !== 'en') {
    if (query) url.searchParams.delete('lang');
    location.replace((preferred==='en'?'/en/':paths[preferred])+url.search+url.hash);
  }
})();
</script>""".replace('PATHS',json.dumps(PATHS,ensure_ascii=False))
def esc(v):
    return escape(str(v),quote=True)
def tag(name,value,prop='name'):
    return f'<meta {prop}="{name}" content="{esc(value)}">'
def seo(lang,d):
    url=HOST+PATHS[lang]
    image=ICON
    parts=[f'<title>{esc(d["title"])}</title>',tag('description',d['description']),
        f'<link rel="canonical" href="{url}">']
    for code,path in PATHS.items():
        parts.append(f'<link rel="alternate" hreflang="{code}" href="{HOST+path}">')
    parts.append(f'<link rel="alternate" hreflang="x-default" href="{HOST}/">')
    schema={'@context':'https://schema.org','@type':'SoftwareApplication','name':'Dark Light','url':url,'description':d['description'],'applicationCategory':'UtilitiesApplication','operatingSystem':'macOS, iOS, iPadOS, Chrome, Firefox','inLanguage':lang,'image':image}
    parts.append('<script type="application/ld+json">'+json.dumps(schema,ensure_ascii=False).replace('<','\\u003c')+'</script>')
    return '\n'.join(parts)
def generate(lang,d,root=False):
    # English explicit selection points at /en/ rather than language-negotiated root.
    nav=''.join(f'<a href="{"/en/" if code=="en" else path}" hreflang="{code}" lang="{code}"'+(' aria-current="page"' if code==lang else '')+f'>{esc(LOCALES[code]["language"])}</a>' for code,path in PATHS.items())
    guide='/guides/'+lang.lower()+'/'
    values={k:esc(v) for k,v in d.items() if isinstance(v,str)}
    values.update(language_label={'en': 'Language', 'zh-Hans': '语言', 'zh-Hant': '語言', 'ja': '言語', 'ko': '언어', 'de': 'Sprache', 'es': 'Idioma', 'fr': 'Langue', 'it': 'Lingua', 'pt-BR': 'Idioma'}[lang],blog_path='/blog/'+(lang.lower() if lang in BLOG else 'en')+'/',blog_label=esc(BLOG[lang]['blog'] if lang in BLOG else {'es':'Blog (EN)','fr':'Blog (EN)','ko':'블로그 (EN)'}[lang]),lang=lang,head=seo(lang,d),home=PATHS[lang],guide=guide,article=guide+'force-light-mode-safari/',languages=nav,
       modes='\n'.join(f'<article class="mode"><span aria-hidden="true">{icon}</span><h3>{esc(title)}</h3><p>{esc(body)}</p></article>' for icon,(title,body) in zip(ICONS,d['modes'])),
       steps=''.join(f'<li>{esc(step)}</li>' for step in d['steps']),redirect=(HOME_REDIRECT if root else ''), apple_badge=APPLE_BADGES[lang][0], apple_alt=esc(APPLE_BADGES[lang][1]), apple_width=APPLE_BADGES[lang][2], apple_height=APPLE_BADGES[lang][3], chrome_alt=esc(CHROME_LABELS[lang]), firefox_alt=esc(FIREFOX_LABELS[lang]))
    rendered=re.sub(r'@@(\w+)@@',lambda m:values[m[1]],TEMPLATE)
    rendered=with_share_metadata(rendered, '/' if root else '/'+lang.lower()+'/')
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
blog_dates={}
for post in json.loads(Path(__file__).with_name('blog-posts.json').read_text()):
    for lang in post['locales']:
        blog=HOST+'/blog/'+lang.lower()+'/'
        blog_dates[blog+post['slug']+'/']=post['date']
        blog_dates[blog]=max(blog_dates.get(blog,''),post['date'])
for url in urls:
    entry=ET.SubElement(tree,'{'+ns+'}url')
    ET.SubElement(entry,'{'+ns+'}loc').text=url
    if url in blog_dates:
        ET.SubElement(entry,'{'+ns+'}lastmod').text=blog_dates[url]
ET.indent(tree,space='  ')
ET.ElementTree(tree).write(ROOT/'sitemap.xml',encoding='utf-8',xml_declaration=True)
