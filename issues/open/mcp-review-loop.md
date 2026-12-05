# MCP App, step 2: the review loop with the agent

Step 1 (0.4.0) shows a GitHub link in jetdiff inside the chat; nothing goes back to the agent. Step 2 makes jetdiff the
place where the user reviews what the agent changed, and the agent hears the review:

- The agent's changes shown: a tool that opens a change set the agent names (its branch against the base, or a commit it
  just pushed), and, once local folders work (mcp-local-folders.md), the files it edited on the disk.
- What the user does flows back. `ui/update-model-context` (MCP Apps) keeps the agent's view of the review current
  without a turn: the file and line shown, the changes reverted or accepted with the arrows, the edits typed, the files
  marked Viewed. `ui/message` sends a turn when the user asks for one: "Apply these edits", "Explain this change", a
  comment on a line (jetdiff has no inline comments yet).
- The page (mcp/app.html) gets these from jetdiff through its MessagePort (js/embed.js), as it gets the location now, and
  passes them on; jetdiff's edits model (state.edits, the Shelf) already holds what to send.
- Decide what the agent may do back: app-only tools (`visibility: ["app"]`) the page calls, such as reading an edit, and
  tools the model calls to move the view (open a file at a line, step to a difference), through the host's `tools/call`
  to the app (the app's `tools` capability).

Check Claude's limits first: app tools and messages are not offered in every organization
(https://claude.com/docs/connectors/building/mcp-apps/app-tools, …/send-messages).
