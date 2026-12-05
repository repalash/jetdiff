# MCP App in hosts other than Claude, and on Claude's phone apps

Since 0.5.0 the MCP App frames nothing: the viewer is drawn in the host's sandbox, loading jetdiff's files from the
server's origin (`resourceDomains`) and reading GitHub's API (`connectDomains`). Any host that honours those, allows
inline scripts (the spec's default policy does) and writes the page into a document should show it; the tests' strict
host (tests/mcp-host.js) and the ext-apps basic-host do.

- Each host's `ui.domain`: it is host-specific, and a stateless server cannot tell which host reads `resources/read`
  before 2026-07-28 (no clientInfo on the request). jetdiff.com always sends Claude's. Check what other hosts do with a
  value meant for Claude, and send each its own where the request names the client (2026-07-28's `_meta`).
- ChatGPT reads its own widget metadata (`openai/widgetCSP` with `resource_domains` and `connect_domains`): check
  whether it reads the MCP Apps `_meta.ui.csp` too, else send both.
- Claude's iPhone and Android apps: not tried on a device yet. They render the view in a WebView (WKWebView on iOS);
  check the card, full screen with the safe areas, the drawer, and Monaco's touch scrolling there.
  On WebKit Monaco writes to the clipboard on every click (its installWebKitWriteTextWorkaround), which a frame without
  `clipboard-write` refuses: console errors and a `Canceled` rejection, nothing visible (seen with the iPhone user agent
  in Chromium). Ask for `permissions: {clipboardWrite: {}}` in `_meta.ui` if that quiets it where the host honours it.
- Claude Code and other hosts without MCP Apps get the link in the tool's text.
