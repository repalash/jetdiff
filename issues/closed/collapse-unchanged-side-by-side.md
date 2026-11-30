# Collapse Unchanged Fragments in the side-by-side viewer

The setting worked only in the unified and aligned views (Monaco's `hideUnchangedRegions`) and was greyed out in the
side-by-side viewer, the default: reviewing a large file meant scrolling around to find the differences.

Done, as IntelliJ's diff does it (FoldingModelSupport with SimpleDiffViewer, DiffLineSeparatorRenderer), in
js/folding.js and js/sbs.js:
- the unchanged runs fold past 4 lines of context around each change (TextDiffSettings' CONTEXT_RANGE), a run of fewer
  than 2 lines left unfolded; three levels nested (4, 8 and 16 lines of context): a click on a fold, in either editor or
  on the divider, opens it a level, both sides at once;
- a fold is one line with IntelliJ's wave across it, bolder under the pointer, joined over the divider by its connector
  (drawConnectorLine), with no line number; the wave stays in phase from one editor across the divider to the other;
- Monaco hides the folded lines (hidden areas) and shows a view zone of one line in their place; the divider (the
  connectors, the line numbers, the apply arrows, the step marker) follows the lines shown, and synced scrolling maps a
  fold to the other side's;
- the caret moved into a fold (Go to Line, Find, Go to Declaration) opens it; the folds around the caret of the editor
  with the focus are not collapsed (runBatchFoldingOperationDoNotCollapseCaret);
- editing, the folds keep their lines (decorations, as IntelliJ's range markers), and when the changes are computed
  again, a new fold inside one that was open is open, inside one collapsed collapsed (its FoldingCache);
- IntelliJ's toggle over the diff (its collapseAll icon), which expands all or collapses all; the unified view's folds,
  Monaco's, have IntelliJ's context too;
- no folds in an added or deleted file, nor with no highlighting (IntelliJ has no changes then);
- a 19,000-line file folds, and opens a fold, with no long task on a phone.

Tests: tests/collapse.spec.js. Left, each its own issue: fold-descriptions, fold-keys, unified-view-folds,
folds-kept-per-file, folds-of-identical-files, wave-color-from-the-schemes.
