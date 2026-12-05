# The viewer in the chat: more of jetdiff

The MCP App's viewer (js/mcp-app.js) is lean: the header, the files' tree (or a card on a phone), the side-by-side or
unified diff with F7, the file keys and Collapse Unchanged Fragments, a branch's files on their own, images, and (since
0.6.0) the new side editable with the arrows and Undo. Open on jetdiff.com goes to the same place for the rest. What
could come next, by how much it helps a review in a chat:

- The Markdown preview (markdown.js) for `.md` files, which now show as code.
- The labels the site shows over a diff (whitespace only, line endings, a byte-order mark: main.js `headTagsHtml`), and
  the notes on what GitHub listed in part (`incomplete`, `commitsIncomplete`, `noMergeBase`).
- A pull request's commits (pick one or a range, as the site's Changes from…), and its description.
- The diff settings (Ignore whitespace, Highlight words or lines, Sync scrolling), now IntelliJ's defaults.
- Go to Declaration and TypeScript's hovers (typescript.js, its own worker: the same blob start as Monaco's, see
  editor.js).

Much of this lives in main.js, which runs the site on import: each needs its part moved into a module of its own first
(shared-helpers.md), without changing what the site does.
