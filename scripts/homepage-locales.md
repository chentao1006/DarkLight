# Localized homepages

Edit `build-home-locales.tmpl`, `homepage-extra-locales.json` (all seven languages),
or `assets/home.css`, then run `python3 scripts/build-home-locales.py` at the repo
root. The generator writes the canonical English homepage, its /en/ alias,
and all non-English pages with static content, reciprocal hreflang, social
metadata, structured data and sitemap URLs. The root alone negotiates the
language (query, saved preference, then supported browser language); explicit
locale paths never redirect. The language picker stores only explicit selections in `dark-light-user-language-v2` and ignores all previous automatic cache values.

All product copy must reflect current source and actual platform entitlement
differences. Safari Premium does not apply to Chrome or Firefox. Real UI
images are shipped assets; the hero is labeled as illustrative artwork.

Run `node scripts/test-homepage-language.cjs` to verify root language routing and
legacy cache isolation. Store badges use the official Apple localized artwork
and Google's official Chrome Web Store assets. The Simplified and Traditional
Chinese Chrome branding pages both link the same English badge and prohibit
modifying it, so do not redraw it to localize the text:
https://developer.chrome.com/docs/webstore/branding?hl=zh-cn.
