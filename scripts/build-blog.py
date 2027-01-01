#!/usr/bin/env python3
from pathlib import Path
import json
from share_metadata import with_share_metadata
from blog_schema import add_blog_schema
from store_badges import CHROME_LABELS, FIREFOX_LABELS
import html,re
ROOT=Path(__file__).resolve().parent.parent
D=json.loads(Path(__file__).with_name('blog-locales.json').read_text())
H=json.loads(Path(__file__).with_name('homepage-extra-locales.json').read_text())
POSTS=json.loads(Path(__file__).with_name('blog-posts.json').read_text())
HOST='https://darklight.ct106.com'
slug='dark-mode-original-design'
e=html.escape
LABELS={'en': 'Language', 'zh-Hans': '语言', 'zh-Hant': '語言', 'ja': '言語', 'ko': '언어', 'de': 'Sprache', 'es': 'Idioma', 'fr': 'Langue', 'it': 'Lingua', 'pt-BR': 'Idioma'}
DOWNLOAD_CTA={
'en':('Get Dark Light','Choose the store for your device or browser, then install Dark Light to customize how websites look.'),
'zh-Hans':('下载暗光','选择与设备或浏览器对应的官方商店，安装暗光，自由调整网页的深浅外观。'),
'de':('Dark Light herunterladen','Wähle den passenden Store für dein Gerät oder deinen Browser und installiere Dark Light, um das Erscheinungsbild von Websites anzupassen.'),
'ja':('Dark Light を入手','お使いのデバイスやブラウザーに対応する公式ストアからインストールし、ウェブサイトの外観を自分好みに調整しましょう。')}
def download_section(lang,home):
    html=(ROOT/home.strip('/')/'index.html').read_text()
    badges=re.search(r'<div class="actions store-actions"[^>]*>.*?</div>',html,re.S)[0]
    assert all(url in badges for url in ('apps.apple.com/','chromewebstore.google.com/','addons.mozilla.org/'))
    heading,copy=DOWNLOAD_CTA[lang]
    return f'<section class="blog-download"><h2>{e(heading)}</h2><p>{e(copy)}</p>{badges}</section>'
def render_page(lang, home, blog, guide, path, title, description, blog_label, content, alt, links):
    brand='暗光' if lang=='zh-Hans' else 'Dark Light'
    page_class='blog-index' if path==blog else 'blog-detail'
    privacy=H[lang].get('footer_privacy',{'zh-Hans':'隐私政策','de':'Datenschutz','ja':'プライバシー','en':'Privacy'}[lang])
    return f'''<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)} – {brand}</title><meta name="description" content="{e(description)}"><link rel="canonical" href="{HOST+path}">{alt}<link rel="icon" href="/favicon-32.png"><link rel="stylesheet" href="/assets/home.css?v=6658570-site"><link rel="stylesheet" href="/assets/blog.css?v=20270101-layout4"><link rel="stylesheet" href="/language-menu.css?v=20261231"><script src="/language-menu.js?v=6658570-site" defer></script></head><body><header><div class="shell topbar"><a class="wordmark" href="{home}"><img src="/assets/icon-48.png" alt="" width="36" height="36">{brand}</a><nav><a href="{home}#features">{e(H[lang]["nav_features"])}</a><a href="{home}#install">{e(H[lang]["nav_install"])}</a><a href="{guide}">{e(H[lang]["nav_guides"])}</a><a href="{blog}" aria-current="page">{e(blog_label)}</a><details class="language"><summary aria-label="{LABELS[lang]}: {e(H[lang]["language"])}"><svg class="language-globe" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg> {e(H[lang]["language"])}</summary><div class="language-list">{links}</div></details></nav></div></header><main class="shell blog-main {page_class}">{content}</main><footer><div class="shell footer"><a class="wordmark" href="{home}"><img src="/assets/icon-48.png" alt="" width="28" height="28">{brand}</a><span>© Tao Chen</span><a href="/privacy.html">{e(privacy)}</a><a href="https://ct106.com/">ct106.com</a></div></footer><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{{"token":"a138292d1b6543fcb26f3e56b5a3f7d1"}}'></script></body></html>'''

def seo_page(page, path, lang, home, blog):
    brand = '暗光' if lang == 'zh-Hans' else 'Dark Light'
    label = D[lang]['blog']
    homepage = {'zh-Hans':'首页','en':'Home','de':'Startseite','ja':'ホーム'}[lang]
    return add_blog_schema(with_share_metadata(page, path), brand, HOST+home, HOST+blog, homepage, label)

for lang,c in D.items():
  lower=lang.lower()
  home='/en/' if lang=='en' else '/'+lower+'/'
  blog='/blog/'+lower+'/'
  article=blog+slug+'/'
  guide='/guides/'+lower+'/'
  for listing in [True,False]:
    path=blog if listing else article
    title=c['blog'] if listing else c['title']
    alt=''.join(f'<link rel="alternate" hreflang="{k}" href="{HOST}/blog/{k.lower()}/{"" if listing else slug+"/"}">' for k in D)
    links=''.join(f'<a href="/blog/{k.lower()}/{"" if listing else slug+"/"}" hreflang="{k}" lang="{k}"'+(' aria-current="page"' if k==lang else '')+'>'+e(H[k]['language'])+'</a>' for k in D)
    if listing:
      content=f'<h1>{e(title)}</h1>'
      for post in sorted(POSTS,key=lambda p:p['date'],reverse=True):
        if lang not in post['locales']: continue
        item=post['locales'][lang]
        content+=f'<article class="subcard"><time class="blog-date" datetime="{post["date"]}">{post["date"]}</time><h2><a href="{blog+post["slug"]+"/"}">{e(item["title"])}</a></h2><p class="blog-summary">{e(item["list_summary"])}</p></article>'
      content+=f'<article class="subcard"><time class="blog-date" datetime="2026-12-28">2026-12-28</time><h2><a href="{article}">{e(c["title"])}</a></h2><p class="blog-summary">{e(c["list_summary"])}</p></article>'
    else:
      content=f'''<article><p class="eyebrow"><a href="{blog}">{e(c["blog"])}</a> · <time datetime="2026-12-28">2026-12-28</time></p><h1>{e(title)}</h1><p class="lede">{e(c["intro"])}</p><h2>{e(c["heading"])}</h2><p>{e(c["scene"])}</p><figure class="scenario"><div class="example-grid"><div class="reading"><strong>{e(c["one"])}</strong><span class="line"></span><span class="line"></span><span class="line short"></span><small>{e(c["dark"])}</small></div><div class="portfolio"><strong>{e(c["two"])}</strong><div class="swatches"><span></span><span></span></div><small>{e(c["preserve"])}</small></div></div><figcaption>{e(c["visual"])}</figcaption></figure><h2>{e(c["solution"])}</h2><p>{e(c["body"])}</p><p>{e(c["scope"])}</p><p>{e(c["end"])}</p><section class="section"><h2>{e(c["more"])}</h2><p><a href="{guide}force-light-mode-safari/">{e(c["guide"])}</a></p></section>{download_section(lang,home)}</article>'''
    page=render_page(lang,home,blog,guide,path,title,c["intro"],c["blog"],content,alt,links)
    target=ROOT/path.lstrip('/')/'index.html'
    target.parent.mkdir(parents=True,exist_ok=True); target.write_text(seo_page(page, path, lang, home, blog))

# Add new articles from the data file without replacing previously published articles.
for post in POSTS:
  for lang,c in post['locales'].items():
    lower=lang.lower(); home='/'+lower+'/'; blog='/blog/'+lower+'/'; guide='/guides/'+lower+'/'
    path=blog+post['slug']+'/'
    alt=''.join(f'<link rel="alternate" hreflang="{k}" href="{HOST}/blog/{k.lower()}/{post["slug"]}/">' for k in post['locales'])
    links=''.join(f'<a href="/blog/{k.lower()}/{post["slug"]}/" hreflang="{k}" lang="{k}"'+(' aria-current="page"' if k==lang else '')+'>'+e(H[k]['language'])+'</a>' for k in post['locales'])
    label=D[lang]['blog']; date=post['date']; title=c['title']; diagram=c['diagram']
    content=f'<article><p class="eyebrow"><a href="{blog}">{e(label)}</a> · <time datetime="{date}">{date}</time></p><h1>{e(title)}</h1><p class="lede">{e(c["intro"])}</p>'
    for i,(heading,body) in enumerate(c['sections']):
      content+=f'<h2>{e(heading)}</h2><p>{e(body)}</p>'
      if i==0:
        content+=f'<figure class="scenario"><div class="example-grid"><div class="portfolio"><strong>{e(diagram[0])}</strong><span class="line"></span><span class="line short"></span></div><div class="reading"><strong>{e(diagram[1])}</strong><span class="line"></span><span class="line short"></span></div></div><figcaption>{e(diagram[2])}</figcaption></figure>'
    content+=f'<section class="section"><h2><a href="{guide}force-light-mode-safari/">{e(c["related"])}</a></h2><p><a href="{blog}">{e(label)}</a></p></section>{download_section(lang,home)}</article>'
    page=render_page(lang,home,blog,guide,path,title,c.get('summary',c['intro']),label,content,alt,links)
    target=ROOT/path.lstrip('/')/'index.html'; target.parent.mkdir(parents=True,exist_ok=True); target.write_text(seo_page(page, path, lang, home, blog))
