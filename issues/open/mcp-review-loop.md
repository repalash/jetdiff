# MCP App, step 2: the review loop with the agent

Step 1 (0.4.0, and drawn in the chat's own sandbox since 0.5.0) shows a GitHub link in jetdiff inside the chat,
read-only; nothing goes back to the agent. Step 2 makes jetdiff the place where the user reviews what the agent
changed, and the agent hears the review:

- The agent's changes shown: a tool that opens a change set the agent names (its branch against the base, or a commit it
  just pushed), and, once local folders work (mcp-local-folders.md), the files it edited on the disk.
- What the user does flows back. `ui/update-model-context` (MCP Apps) keeps the agent's view of the review current
  without a turn: the file and line shown, the changes reverted or accepted with the arrows, the edits typed, the files
  marked Viewed. `ui/message` sends a turn when the user asks for one: "Apply these edits", "Explain this change", a
  comment on a line (jetdiff has no inline comments yet).
- The viewer is drawn in the chat's own page now (mcp/app.html, js/mcp-app.js), so it can send these itself; it is
  read-only, so the review loop needs editing there first (jetdiff's edits model, state.edits and the Shelf in main.js,
  would have to move out of main.js to be shared).
- Decide what the agent may do back: app-only tools (`visibility: ["app"]`) the page calls, such as reading an edit, and
  tools the model calls to move the view (open a file at a line, step to a difference), through the host's `tools/call`
  to the app (the app's `tools` capability).

Check Claude's limits first: app tools and messages are not offered in every organization
(https://claude.com/docs/connectors/building/mcp-apps/app-tools, …/send-messages).
