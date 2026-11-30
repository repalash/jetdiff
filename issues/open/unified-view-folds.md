# The unified view's folds are Monaco's, not IntelliJ's

With Collapse Unchanged Fragments on, the unified and aligned views are Monaco's diff editor with its
`hideUnchangedRegions` (js/main.js `monacoOptions`, with IntelliJ's 4 lines of context): a bar saying *N hidden lines*,
with Monaco's buttons that show 20 more lines at a time, or all. IntelliJ's unified viewer (UnifiedDiffViewer,
UnifiedFoldingModel) folds as its side-by-side one does: a line with the wave, a click opening it a level (8, then 16
lines of context, then all), as jetdiff's side-by-side viewer does now (js/folding.js).

Matching IntelliJ there means turning `hideUnchangedRegions` off and folding the diff editor's editors as the
side-by-side viewer does; the unified view's deleted lines are Monaco's view zones, which the folds would have to count.
