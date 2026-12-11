# Engineering constraints

- Do not fix a browser- or site-specific rendering failure by adding hostname,
  URL, iframe-origin, user-agent, or browser-specific exception paths unless
  the user explicitly asks for a compatibility exception.
- First reproduce and identify the shared lifecycle, rendering, or state
  failure. A proposed fix must address that general cause and include a
  verification path that can falsify the hypothesis.
- If evidence is insufficient to establish the cause, report the uncertainty
  and collect diagnostics rather than shipping a workaround that only hides
  the reported case.
