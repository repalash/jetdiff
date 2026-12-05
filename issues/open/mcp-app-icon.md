# MCP App: jetdiff's icon in Claude

Claude shows a server's own icon in the title bar of a view in the side panel or full screen, from `serverInfo.icons`
(or the tool's `icons`) in the initialize result: one inline `data:image/png;base64,` icon of 64 to 128 px, under 10 KB
(https://claude.com/docs/connectors/building/mcp-apps/design-guidelines#declare-an-app-icon-for-claude). worker/mcp.js
sends none, so Claude shows its generic connector icon. Make a 96 px PNG of icons/icon.svg at build time and send it
(also in 2026-07-28's `server/discover`), and the tool's own.
