# The folds opened in a file collapse again when it opens again

IntelliJ keeps the state of a diff's folds with the diff request (FoldingModelSupport.updateContext, its FoldingCache):
a file opened again shows the folds that were open still open. jetdiff's side-by-side viewer folds a file all
collapsed each time it opens (js/sbs.js `setModels`), and keeps the folds opened only while the file stays open, its
edits included.

Keeping them per file for the session, in memory, would follow IntelliJ, with nothing stored.
