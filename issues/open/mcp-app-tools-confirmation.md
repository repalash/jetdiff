# The view's tools: does Claude still confirm each call?

Since 0.9.0 the view's read-only tools (`jetdiff_get_view`, `jetdiff_get_edits`, `jetdiff_show`) carry
`annotations: {readOnlyHint: true}`, and `jetdiff_update` `{readOnlyHint: false, destructiveHint: false}`
(js/mcp-tools.js). MCP hosts may skip the confirmation of a read-only tool, but whether Claude does so for an MCP App's
own tools (which it lists from the view, not from the server) is not verified.

To check in claude.ai (web and Desktop) and on a phone, with a fresh connector:

- does Claude ask before `jetdiff_get_view` or `jetdiff_get_edits`, every time, the first time only, or never;
- does it ask before `jetdiff_update`, and does Always allow for it hold for the next view and after an update of
  jetdiff (the tools' definitions stay the same from one release to the next since 0.9.0).

Write what is found into the README's "In Claude" section (its third step says Claude may ask to allow them).
