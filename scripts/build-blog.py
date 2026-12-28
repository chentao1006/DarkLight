#!/usr/bin/env python3
from pathlib import Path
import json, html
ROOT=Path(__file__).resolve().parent.parent
D=json.loads(Path(__file__).with_name('blog-locales.json').read_text())
H=json.loads(Path(__file__).with_name('homepage-extra-locales.json').read_text())
HOST='https://darklight.ct106.com'
slug='dark-mode-original-design'
e=html.escape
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
      content=f'<h1>{e(title)}</h1><article class="subcard"><p class="eyebrow">2026-12-28</p><h2><a href="{article}">{e(c["title"])}</a></h2><p>{e(c["intro"])}</p></article>'
    else:
      content=f'''<article><p class="eyebrow"><a href="{blog}">{e(c["blog"])}</a> · <time datetime="2026-12-28">2026-12-28</time></p><h1>{e(title)}</h1><p class="lede">{e(c["intro"])}</p><h2>{e(c["heading"])}</h2><p>{e(c["scene"])}</p><figure class="scenario"><div class="example-grid"><div class="reading"><strong>{e(c["one"])}</strong><span class="line"></span><span class="line"></span><span class="line short"></span><small>{e(c["dark"])}</small></div><div class="portfolio"><strong>{e(c["two"])}</strong><div class="swatches"><span></span><span></span></div><small>{e(c["preserve"])}</small></div></div><figcaption>{e(c["visual"])}</figcaption></figure><h2>{e(c["solution"])}</h2><p>{e(c["body"])}</p><p>{e(c["scope"])}</p><p>{e(c["end"])}</p><section class="section"><h2>{e(c["more"])}</h2><p><a href="{guide}force-light-mode-safari/">{e(c["guide"])}</a></p><div class="actions store-actions"><a class="store-badge store-badge-chrome" href="https://chromewebstore.google.com/detail/dark-light/jmckaadolajjpcmlciacmdenlfkolnhf"><img src="/assets/chrome-web-store-badge.png" alt="Available in the Chrome Web Store"></a><a class="store-badge-firefox" href="https://addons.mozilla.org/firefox/addon/dark-light-web-mode/"><img src="/assets/firefox.png" alt=""><span><span class="badge-label">Get the Add-on for</span><span class="badge-name">Firefox</span></span></a></div></section></article>'''
    page=f'''<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)} – Dark Light</title><meta name="description" content="{e(c["intro"])}"><link rel="canonical" href="{HOST+path}">{alt}<meta property="og:type" content="{"website" if listing else "article"}"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(c["intro"])}"><meta property="og:url" content="{HOST+path}"><meta property="og:image" content="{HOST}/assets/promo_1280x800.png"><link rel="icon" href="/favicon-32.png"><link rel="stylesheet" href="/assets/home.css"><link rel="stylesheet" href="/assets/blog.css"></head><body><header><div class="shell topbar"><a class="wordmark" href="{home}"><img src="/assets/icon-48.png" alt="" width="36" height="36">Dark Light</a><nav><a href="{home}#features">{e(H[lang]["nav_features"])}</a><a href="{home}#install">{e(H[lang]["nav_install"])}</a><a href="{guide}">{e(H[lang]["nav_guides"])}</a><a href="{blog}">{e(c["blog"])}</a><details class="language"><summary>{e(H[lang]["language"])}</summary><div class="language-list">{links}</div></details></nav></div></header><main class="shell blog-main">{content}</main><footer><div class="shell footer"><a class="wordmark" href="{home}"><img src="/assets/icon-48.png" alt="" width="28" height="28">Dark Light</a><span>© Tao Chen</span><a href="/privacy.html">Privacy</a><a href="https://ct106.com/">ct106.com</a></div></footer><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{{"token":"a138292d1b6543fcb26f3e56b5a3f7d1"}}'></script></body></html>'''
    target=ROOT/path.lstrip('/')/'index.html'
    target.parent.mkdir(parents=True,exist_ok=True); target.write_text(page)
