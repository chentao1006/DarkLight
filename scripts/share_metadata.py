#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""App-icon social metadata for static pages; run after editing hand-authored guides, stories or privacy pages."""
import re
from html import escape
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = 'https://darklight.ct106.com'
ICON = HOST + '/assets/share-icon.png'
PRODUCT = 'Dark Light'
COPY = {'en': [('Dark Light – Website light & dark mode',
         'Brighten dark websites by day, dim bright ones at night, or preserve their original design. Choose a theme '
         'for each site.'),
        ('Dark Light – Website appearance guide',
         'Choose system, original, dark or light appearance for individual websites. Learn how to manage per-site '
         'rules.'),
        ('Dark Light – Force light mode in Safari',
         'Make a dark website easier to read in daylight using a per-site rule, without changing the rest of Safari.')],
 'zh-Hans': [('暗光 - 网页深浅自动切换', '白天让深色网页变亮、夜间让浅色网页变暗，也能保留原始设计。支持按网站设置深浅模式。'),
             ('暗光 - 网页主题使用指南', '按网站选择跟随系统、保留原版、强制深色或强制浅色，灵活管理网页主题。'),
             ('暗光 - Safari 单站浅色模式', '使用单站规则让暗色网页白天更易读，无需改变 Safari 中其他网站的显示模式。')],
 'de': [('Dark Light – Hell und dunkel im Web',
         'Websites tagsüber aufhellen, nachts abdunkeln oder ihr Originaldesign behalten. Das Farbschema für jede '
         'Website frei wählen.'),
        ('Dark Light – Leitfaden für Webseiten',
         'Systemdesign, Originaldesign, helle oder dunkle Darstellung auswählen und Regeln für einzelne Websites '
         'verwalten.'),
        ('Dark Light – Heller Modus in Safari',
         'Eine dunkle Website tagsüber besser lesbar machen, ohne das Erscheinungsbild anderer Seiten in Safari zu '
         'ändern.')],
 'es': [('Dark Light – Modo claro y oscuro web',
         'Aclara sitios oscuros de día, oscurece páginas claras de noche o conserva su diseño original. Elige un modo '
         'por sitio.'),
        ('Dark Light – Guía de apariencia web',
         'Elige el tema del sistema, el diseño original o un modo claro u oscuro y gestiona reglas para cada sitio.'),
        ('Dark Light – Modo claro en Safari',
         'Haz más legible un sitio oscuro durante el día sin cambiar la apariencia de las demás páginas de Safari.')],
 'fr': [('Dark Light – Mode clair et sombre web',
         'Éclaircissez les sites sombres le jour, assombrissez les pages claires la nuit ou gardez leur design '
         'original. Choisissez par site.'),
        ('Dark Light – Guide des thèmes web',
         'Suivez le système, conservez le design original ou choisissez un thème clair ou sombre, site par site.'),
        ('Dark Light – Mode clair dans Safari',
         'Rendez un site sombre plus lisible de jour via une règle propre au site, sans modifier les autres pages de '
         'Safari.')],
 'ja': [('Dark Light – ウェブのライト・ダークモード', '昼は暗いサイトを明るく、夜はまぶしいサイトを暗く。元のデザインを維持し、サイトごとにテーマを選べます。'),
        ('Dark Light – ウェブテーマの使い方', 'システム設定、サイト本来のデザイン、ライト・ダークモードから選択し、サイトごとのルールを管理します。'),
        ('Dark Light – Safari のライトモード', '暗いサイトを日中に読みやすくするための個別設定。Safari のほかのサイトには影響しません。')],
 'ko': [('Dark Light – 웹사이트 라이트·다크 모드', '낮에는 어두운 사이트를 밝게, 밤에는 밝은 사이트를 어둡게 바꾸거나 원래 디자인을 유지하세요. 사이트별 테마를 설정할 수 있습니다.'),
        ('Dark Light – 웹 테마 사용 가이드', '시스템 설정, 원래 디자인, 라이트·다크 모드를 선택하고 사이트별 규칙을 관리하세요.'),
        ('Dark Light – Safari 라이트 모드', '낮에 어두운 웹사이트를 보기 편하게 바꾸는 사이트별 설정입니다. Safari의 다른 웹사이트는 그대로 유지됩니다.')]}
BLOG = {'en': [('Dark Light – Blog',
         'Find practical ideas for reading in dark mode, keeping original colors and using different themes for '
         'different sites.'),
        ('Dark Light – Dark reading, original colors',
         'Use dark mode for long articles while keeping the original colors of design work. A separate appearance rule '
         'for each website.')],
 'zh-Hans': [('暗光 - 博客', '分享网页深浅模式、原始色彩与按网站设置主题的实用经验。'), ('暗光 - 阅读用深色，设计保留原色', '阅读长文使用深色模式，查看设计作品保留原始色彩。按网站设置不同外观。')],
 'de': [('Dark Light – Blog', 'Praktische Ideen für dunkles Lesen, Originalfarben und individuelle Website-Themen.'),
        ('Dark Light – Dunkel lesen, Originalfarben',
         'Lange Artikel im Dunkelmodus lesen und die Originalfarben von Designarbeiten behalten. Das Aussehen je '
         'Website einstellen.')],
 'ja': [('Dark Light – ブログ', 'ダークモードでの読書、元の色の維持、サイトごとのテーマ設定についてのヒント。'),
        ('Dark Light – 読書は暗く、デザインは原色', '長文はダークモードで読み、デザイン作品は元の色で確認。サイトごとに表示を切り替えます。')]}
PRIVACY = ('Dark Light – Privacy policy', 'How Dark Light handles usage statistics, browser permissions, local appearance rules and macOS screen permissions.')
LOCALE = {'en':'en_US','zh-Hans':'zh_CN','de':'de_DE','fr':'fr_FR','es':'es_ES','it':'it_IT','ja':'ja_JP','ko':'ko_KR'}
ALT = {'en':'app icon','zh-Hans':'应用图标','de':'App-Symbol','fr':"icône de l’application",'es':'icono de la aplicación','it':'icona dell’app','ja':'アプリアイコン','ko':'앱 아이콘'}
ZH_NAME = {'Sidey':'旁白','Dark Light':'暗光'}[PRODUCT]

class Head(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.title = ''
        self.in_title = False
        self.lang = 'en'
        self.canonical = None
        self.alternates = []
        self.description = None
        self.feed(page)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'html': self.lang = attrs.get('lang', 'en')
        if tag == 'title': self.in_title = True
        if tag == 'link':
            if attrs.get('rel') == 'canonical':
                if self.canonical is not None: raise ValueError('Duplicate canonical')
                self.canonical = attrs['href']
            if attrs.get('rel') == 'alternate' and 'hreflang' in attrs:
                self.alternates.append(attrs['hreflang'])
        if tag == 'meta' and attrs.get('name') == 'description':
            if self.description is not None: raise ValueError('Duplicate description')
            self.description = attrs.get('content')

    def handle_endtag(self, tag):
        if tag == 'title': self.in_title = False

    def handle_data(self, data):
        if self.in_title: self.title += data

def with_share_metadata(page, path):
    """Replace only social metadata, preserving existing canonical, hreflang, and page body."""
    end = page.index('</head>')
    head, tail = page[:end], page[end:]
    parsed = Head(head)
    lang = {'zh':'zh-Hans','zh-hans':'zh-Hans'}.get(parsed.lang,parsed.lang)
    brand = ZH_NAME if lang == 'zh-Hans' else PRODUCT
    alt = brand + ('' if lang == 'zh-Hans' else ' ') + ALT[lang]
    url = parsed.canonical or HOST + path
    if not url.startswith(HOST+'/'):
        raise ValueError('Unexpected canonical: ' + url)
    # Homepage language metadata; explicit page-specific copy for current guides and stories.
    if path == '/privacy.html':
        title, summary = PRIVACY
    elif path.startswith('/guides/'):
        title, summary = COPY[lang][1 if path.count('/') == 3 else 2]
    elif path.startswith('/blog/'):
        if path.count('/') == 3 or path.endswith('/dark-mode-original-design/'):
            title, summary = BLOG[lang][0 if path.count('/') == 3 else 1]
        else:
            title = brand + ' – ' + parsed.title.removesuffix(' – '+brand).removesuffix(' – Dark Light')
            summary = parsed.description or parsed.title
    else:
        title, summary = COPY[lang][0]
    # Keep existing home SEO copy, but give each guide/blog page a meaningful search summary.
    description = summary if path.startswith(('/guides/','/blog/')) or not parsed.description else parsed.description
    head = re.sub(r'\s*<link\s+rel="canonical"\s+href="[^"]*"\s*/?>','',head)
    head = re.sub(r'\s*<meta\s+name="description"\s+content="[^"]*"\s*/?>','',head)
    # All tags are emitted together; no old screenshot or large-card declaration remains.
    head = re.sub(r'\s*<meta\s+(?:name|property)="(?:og:|twitter:)[^"]+"\s+content="[^"]*"\s*/?>', '', head)
    head = re.sub(r'\s*<link\s+rel="image_src"\s+href="[^"]*"\s*/?>','',head)
    head = re.sub(r'\s*<meta\s+itemprop="image"\s+content="[^"]*"\s*/?>','',head)
    head = re.sub(r'\s*<link\s+rel="apple-touch-icon"[^>]*>','',head)
    def meta(key, value, attr):
        return f'<meta {attr}="{key}" content="{escape(str(value),quote=True)}">'
    pairs = {'type':'article' if path.startswith(('/guides/','/blog/')) and path.count('/') > 3 else 'website',
        'site_name':brand,'title':title,'description':summary,'url':url,'image':ICON,
        'image:secure_url':ICON,'image:type':'image/png','image:width':512,'image:height':512,
        'image:alt':alt,'locale':LOCALE[lang]}
    lines = [f'<link rel="canonical" href="{escape(url,quote=True)}">',meta('description',description,'name')]
    lines += [meta('og:'+k,v,'property') for k,v in pairs.items()]
    lines += [meta('og:locale:alternate',LOCALE[l],'property')
              for l in dict.fromkeys(parsed.alternates) if l in LOCALE and l != lang]
    lines += [meta('twitter:'+k,v,'name') for k,v in {
        'card':'summary','title':title,'description':summary,'image':ICON,'image:alt':alt}.items()]
    lines += [f'<link rel="image_src" href="{ICON}">',meta('image',ICON,'itemprop'),
              f'<link rel="apple-touch-icon" href="{ICON}" sizes="512x512">']
    # Put previews before CSS, font declarations or scripts. Limited crawlers can read
    # the first few KB and the charset remains the first declaration.
    anchor = re.search(r'<meta\s+name="viewport"[^>]*>',head)
    if anchor is None:
        raise ValueError('Missing viewport metadata for '+path)
    point = anchor.end()
    return head[:point]+'\n'+'\n'.join(lines)+'\n'+head[point:].lstrip('\n')+tail

def static_pages():
    paths=[ROOT/'privacy.html', *sorted((ROOT/'guides').glob('**/index.html')),
           *sorted((ROOT/'blog').glob('**/index.html'))]
    for file in paths:
        path = '/'+str(file.relative_to(ROOT)).replace('index.html','')
        page=file.read_text()
        result=with_share_metadata(page,path)
        if result != page:
            file.write_text(result)

if __name__ == '__main__':
    static_pages()
