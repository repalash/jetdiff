# Keys to expand and collapse the folds of unchanged lines

IntelliJ's folds of unchanged lines are the editor's fold regions, so its folding actions work on them, on both sides
at once: Expand and Collapse at the caret (⌘+ ⌘−; Ctrl+NumPad+ Ctrl+NumPad−, Ctrl+= Ctrl+−), Expand All and Collapse
All (⌘⇧+ ⌘⇧−; Ctrl+Shift+NumPad+ Ctrl+Shift+NumPad−). jetdiff's side-by-side viewer has the click on a fold and the
Collapse Unchanged Fragments toggle (which expands all when turned off and collapses all when turned on, as IntelliJ's
does), but no keys: ⌘/Ctrl with + or −, Shift or not, size the editor font here (js/main.js `onKey`).

Options: Expand All and Collapse All in Search Everywhere, with no keys; or IntelliJ's keys in the editors, the font
size keeping them outside the editors.
