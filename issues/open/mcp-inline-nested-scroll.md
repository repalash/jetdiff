# The view inline in a chat without full screen scrolls inside the conversation

In Claude, the view inline is the card (no scrolling of its own) and the diff opens full screen. A chat that has no full
screen gets the viewer in the card's place instead (mcp/shell.js `expandInline`, at most 600px high), and its tree and
editors scroll inside the conversation, which scrolls too: nested scrolling, which MCP Apps' design guidelines advise
against. The alternative is to show only the card there and open the diff on jetdiff.com; decide once such a chat is in
use (issues/open/mcp-other-hosts.md).
