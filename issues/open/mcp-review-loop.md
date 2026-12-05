# MCP App, step 2: the review loop with the agent, what is left

Since 0.6.0 the view is the agent's editor: open_in_jetdiff takes the agent's own change (files or a patch) as well as a
GitHub link; the user edits the new side (typing, the arrows, Undo); the view's tools (js/mcp-tools.js) give the agent
what is shown, the edits as a patch and the changes taken back, a file at a line, and a follow-up version
(jetdiff_update); Send writes the chat a message about the edits; `ui/update-model-context` tells the model the file,
line and selection where the host takes it. The agent commits and pushes; the view saves nothing.

Left:

- Draw while the agent writes: `ui/notifications/tool-input-partial` carries the arguments as far as they are written,
  so the files could show one by one (a patch cut short parses up to its last whole hunk). The page takes the content
  from the complete input only.
- More of the review in the model's context: the files marked Viewed (the view has no Viewed marks yet), the changes
  taken back as they happen (jetdiff_get_edits reports them when asked).
- Comments on a line, sent with Send ("Explain this change", "Why this?"): jetdiff has no inline comments yet.
- jetdiff_update for a GitHub link's view (a follow-up commit the agent pushed: the view could read it from GitHub).
- Check in Claude itself: the approval prompt for the view's tools, Send (Claude's `ui/message` and whether it shows
  the patch), `ui/update-model-context`, and the 25 s the page gives a tool. The tests' chat (tests/mcp-host.js) speaks
  the protocol as the spec writes it; Claude was not tried. Claude's limits first: app tools and messages are not
  offered in every organization (https://claude.com/docs/connectors/building/mcp-apps/app-tools, …/send-messages).
