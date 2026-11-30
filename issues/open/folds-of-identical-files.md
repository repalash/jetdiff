# A file with no differences is not folded

With Collapse Unchanged Fragments on, IntelliJ folds a file with no differences (a whitespace change ignored, a change
of the line endings or of the byte-order mark alone) into one fold: a single line with the wave. jetdiff's side-by-side
viewer shows such a file whole (js/folding.js `install`): Monaco cannot hide all of an editor's lines (its view model
shows them all again when asked to).

A fold that leaves the first line shown, the wave after it, would come close.
