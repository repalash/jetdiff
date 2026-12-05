# MCP App: Undo forgets a file's history when another file opens

The view in the chat (js/mcp-app.js) makes a new pair of Monaco models each time a file opens (or the view, theme or
layout changes), with the user's text in it. The edits stay (`edits` by path), but Undo goes back only to where the file
was opened: the history before is in the models disposed. jetdiff.com keeps one model per edited file
(main.js `state.models`) for this.

Keep the new side's model of each edited file while the view is open, and show it again when the file opens.
