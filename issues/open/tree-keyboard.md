# The file tree has no keyboard navigation

The files' tree (js/tree.js `FileTree`), on jetdiff.com and in the MCP App's view, takes clicks only: its rows are not
focusable and the arrow keys do nothing. Files are still reachable by keyboard (Previous and Next File, their keys, F7
past the last difference, Search Everywhere on the site), but MCP Apps' design guidelines and WCAG ask for the tree
itself: as IntelliJ's tree, focus on the tree, Up and Down to move, Left and Right to fold a folder, Enter to open, with
`role="tree"` and `aria-activedescendant`. The tree draws only the rows in view, so the selection lives in its rows'
model, not in the DOM.
