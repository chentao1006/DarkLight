#!/usr/bin/env python3
"""Verify the actual generated pages served by a local static HTTP server."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse, urljoin
from urllib.request import urlopen
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import json, subprocess, hashlib, xml.etree.ElementTree as ET
from store_badges import APPLE_BADGES, CHROME_LABELS

ROOT=Path(__file__).resolve().parent.parent
HOST='https://darklight.ct106.com'
class Page(HTMLParser):
    def __init__(self,content):
        super().__init__(); self.tags=[]; self.feed(content)
    def handle_starttag(self,tag,attrs):
        self.tags.append((tag,dict(attrs)))
    def get(self,tag): return [a for t,a in self.tags if t==tag]
class Quiet(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(ROOT),**kwargs)
    def log_message(self,*args): pass
def digest():
    return {p.name+str(p.parent):hashlib.sha256(p.read_bytes()).hexdigest() for p in [ROOT/'index.html', ROOT/'sitemap.xml', *[ROOT/x/'index.html' for x in ['en','zh-hans','de','es','fr','ja','ko']]]}
before=digest()
subprocess.run(['python3',str(ROOT/'scripts/build-home-locales.py')],check=True)
assert digest()==before,'Generator not idempotent'
server=ThreadingHTTPServer(('127.0.0.1',0),Quiet); Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
def get(path):
    with urlopen(base+path,timeout=5) as response:
        assert response.status==200
        return response.read()
paths=['/','/en/','/zh-hans/','/de/','/es/','/fr/','/ja/','/ko/']
for path in paths:
    content=get(path).decode()
    page=Page(content)
    assert len(page.get('h1'))==1
    assert len(page.get('h3'))==8
    assert len([a for a in page.get('link') if a.get('rel')=='alternate'])==8
    canonical=next(a['href'] for a in page.get('link') if a.get('rel')=='canonical')
    assert canonical==HOST+('/' if path=='/en/' else path)
    assert 'og:image' in [a.get('property') for a in page.get('meta')]
    assert 'twitter:card' in [a.get('name') for a in page.get('meta')]
    import re
    schema=json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>',content).group(1))
    assert schema['url']==canonical and schema['@type']=='SoftwareApplication'
    for name in ('a','img','link'):
        for attrs in page.get(name):
            href=attrs.get('src' if name=='img' else 'href','')
            if href.startswith('/'): get(href)
            if href.startswith('#'): assert any(a.get('id')==href[1:] for t,a in page.tags)
    hero_downloads=[a['href'] for a in page.get('a') if 'store-button' in a.get('class','').split()]
    assert hero_downloads==[
        'https://apps.apple.com/app/dark-light-for-webpages/id6781749180',
        'https://chromewebstore.google.com/detail/dark-light/jmckaadolajjpcmlciacmdenlfkolnhf',
        'https://addons.mozilla.org/firefox/addon/dark-light-web-mode/'], (path,hero_downloads)
    lang=page.get('html')[0]['lang']
    apple_src,apple_alt,*_=APPLE_BADGES[lang]
    assert all(len([a for a in page.get('img') if a.get('src')==src])==2 for src in (apple_src,'/assets/chrome-web-store-badge.png?v=6658570-site','/assets/firefox.png')),path
    assert all(a['alt']==apple_alt for a in page.get('img') if a.get('src')==apple_src)
    assert all(a['alt']==CHROME_LABELS[lang] for a in page.get('img') if 'chrome-web-store-badge' in a.get('src',''))
    assert not any(a.get('href')=='#install' and 'button' in a.get('class','').split() for a in page.get('a')),path
    assert ('location.replace' in content)==(path=='/')
ns={'s':'http://www.sitemaps.org/schemas/sitemap/0.9'}
urls=[el.text for el in ET.fromstring(get('/sitemap.xml')).findall('.//s:loc',ns)]
assert len(urls)==29+sum(len(p['locales']) for p in json.loads((ROOT/'scripts/blog-posts.json').read_text())) and len(set(urls))==len(urls) and HOST+'/en/' not in urls
for url in urls:
    path=urlparse(url).path
    content=get(path).decode()
    if path.startswith('/guides/'):
        page=Page(content)
        lang=page.get('html')[0]['lang']
        apple_src,apple_alt,*_=APPLE_BADGES[lang]
        assert len([a for a in page.get('img') if a.get('src')==apple_src and a.get('alt')==apple_alt])==1,path
        get(apple_src)
    if path.startswith('/blog/'):
        page=Page(content)
        assert len(page.get('h1'))==1
        canonical=next(a['href'] for a in page.get('link') if a.get('rel')=='canonical')
        assert canonical==url
        if len(path.strip('/').split('/'))==2:
            summaries=re.findall(r'<p class="blog-summary">(.*?)</p>',content,re.S)
            assert summaries and len(summaries)==len([a for a in page.get('article') if 'subcard' in a.get('class','')])
            lang=page.get('html')[0]['lang']
            for summary in summaries:
                count=len(re.findall(r'[\u4e00-\u9fff]',summary)) if lang=='zh-Hans' else len(re.sub(r'\s','',summary)) if lang=='ja' else len(summary.split())
                assert count >= (200 if lang in ('zh-Hans','ja') else 150),(path,count)
        else:
            cta=content.split('<section class="blog-download">')[1].split('</section>',1)[0]
            assert '</section></article></main>' in content
            assert all(url in cta for url in ('apps.apple.com/','chromewebstore.google.com/','addons.mozilla.org/'))
            assert APPLE_BADGES[page.get('html')[0]['lang']][0] in cta
        alternates=[a for a in page.get('link') if a.get('rel')=='alternate']
        assert alternates and any(a['href']==url for a in alternates)
        for a in alternates:
            peer=Page(get(urlparse(a['href']).path).decode())
            assert any(b.get('rel')=='alternate' and b.get('href')==url for b in peer.get('link'))
        for name in ('a','img','link'):
            for attrs in page.get(name):
                href=attrs.get('src' if name=='img' else 'href','')
                if href.startswith('/'): get(urlparse(href).path)

assert b'Sitemap: https://darklight.ct106.com/sitemap.xml' in get('/robots.txt')
server.shutdown()
print(f'PASS: 8 homepage URLs, all sitemap endpoints ({len(urls)}), linked assets and internal routes, metadata, canonical/alternate, language routing, and build idempotence')
