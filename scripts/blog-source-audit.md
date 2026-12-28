# Editorial verification — 2026-12-28

Topic: Dark mode for reading, original colors for design.
Chrome Web Store and Firefox Add-ons both list public 1.2.8 (2026-12-23), App Store lookup US reports 1.2.8 (free download). Article covers desktop Chrome and Firefox only; no paid-feature claims. Audited tag v1.2.8 dca40cdcfa89db0bb5870c03470262174502d5e8.

* `chromium/popup.html`, `firefox/popup.html`: defaultMode, siteMode, siteRuleEnabled, matchSubdomains, openOptions UI.
* Both `popup.js`: normal HTTP(S) tab, hostname, defaultMode update, setRuleForCurrentSite saves/enables rule, notifyActiveTab, resolveEffectiveMode uses active rule or default; options button opens rules page.
* Both `content.js`: resolveRule excludes disabled rules, matches exact/subdomain as configured, longest match first; preserveSite branch cleans up prior overrides and releases injected appearance/native theme.
* Both `options.js`: rule management/edit and enabled status.
* `_locales/en/messages.json`, `zh_CN`, `de`, `ja`: exact localized Chrome labels; Firefox shared labels checked.
* Visual is an original hypothetical comparison, expressly not a UI screenshot. No live user data or firsthand use claimed.
