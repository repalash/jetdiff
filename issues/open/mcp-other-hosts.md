# MCP App in hosts other than Claude

The MCP App works in any host that speaks MCP Apps, but jetdiff shows in it only where the host's pages may frame
jetdiff.com/embed. The Worker lets Claude frame it: claude.ai, and the sandbox origin Claude serves this server's views
from (`<32 hex digits of sha256("https://jetdiff.com/mcp")>.claudemcpcontent.com`, worker/index.js `embedAncestors`).
Another host's view gets "jetdiff did not open here" and Open on jetdiff.com.

- Each host's origins: ChatGPT (chatgpt.com, and its `*.oaiusercontent.com` sandbox per app, from `ui.domain` in its own
  format), VS Code, Goose, and others. A host's exact sandbox origin is safe to list; a wildcard over a shared sandbox
  domain is not (another app on that host could frame jetdiff, see the README's security notes). `EMBED_ANCESTORS`
  lists more origins for a deployment; jetdiff.com sets none yet.
- `ui.domain` is host-specific, and a stateless server cannot tell which host reads `resources/read` before 2026-07-28
  (no clientInfo on the request). jetdiff.com always sends Claude's. Check what other hosts do with a value meant for
  Claude, and send each its own where the request names the client (2026-07-28's `_meta`).
- Claude's mobile apps: untested. They render views in a WebView; check that the frame loads, and what `frame-ancestors`
  sees there.
- Claude Code and other hosts without MCP Apps get the link in the tool's text.
