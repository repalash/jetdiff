# An added or deleted file in the unified view shows the empty side's line as a change

On jetdiff.com, a deleted file in the unified view (Monaco's diff editor of its text against an empty one) shows its
lines removed, then its last line break's empty line removed too ("2 −") and the empty side's one line added ("1 +"),
which is not in the file; an added file shows the empty old side's line removed. main.js `fileChanges` makes such a
file one change for the side-by-side viewer, but the unified view computes its own diff.

Also, the side-by-side viewer shows a deleted file's one editor at half the width (style.css keeps `.sbs-left` at half,
for `.sbs.one-L` too), where an added file's takes the whole width.

The MCP App's view (js/mcp-app.js, 0.6.1) shows such a file in the side-by-side viewer's one editor in either view,
the change ending at the last line with text, and the deleted file's editor at full width (mcp/app.html). The site could
do the same.

Fixed in 0.6.2: main.js shows such a file in the side-by-side viewer's one editor in either view (`sbsFor`), its change
ending at the last line with text (`fileChanges`), and style.css gives a deleted file's editor the full width.
