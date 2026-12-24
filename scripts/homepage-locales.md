# Localized homepages

Edit `build-home-locales.tmpl`, `homepage-extra-locales.json` (all seven languages),
or `assets/home.css`, then run `python3 scripts/build-home-locales.py` at the repo
root. The generator writes the canonical English homepage, its /en/ alias,
and all non-English pages with static content, reciprocal hreflang, social
metadata, structured data and sitemap URLs. The root alone negotiates the
language (query, saved preference, then supported browser language); explicit
locale paths never redirect. The language picker stores the explicit choice.

All product copy must reflect current source and actual platform entitlement
differences. Safari Premium does not apply to Chrome or Firefox. Real UI
images are shipped assets; the hero is labeled as illustrative artwork.
