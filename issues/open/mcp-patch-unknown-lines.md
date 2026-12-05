# MCP App: the lines a patch does not show

An agent's change given as a patch alone shows only the lines of its hunks; the view puts each at its line number and
leaves the lines between them empty (js/patch.js `sidesOf`). Since 0.6.1 those lines are folded for good, in both views,
with no line numbers and a wave in their place (folding.js `installFixed`, sbs.js `setUnknownLines`, and hidden areas
in the unified view); a click or the Collapse toggle does not unfold them. Past the last hunk, Monaco's empty last line
folds too when the hunk's context says the file goes on (`more`).

Left:

- A selection that spans such a fold (from a line above it to one below) and is deleted or typed over changes the
  hidden lines: the patch jetdiff_get_edits gives then has empty lines that are not empty in the real file, and cannot
  apply there. An edit filter that refuses changes in the unknown ranges (Monaco has no read-only ranges) would keep
  them whole.
- An edit on the last line a hunk showed has no context after it: git apply and patch take such a hunk for the end of
  the file, so jetdiff_get_edits then says to use `git apply --unidiff-zero`.
- Whether the file goes on past the last hunk is a guess from the hunk's context (as long as the patch's context: likely
  more); a file that ends exactly three lines after its last change shows a wave at its end.
