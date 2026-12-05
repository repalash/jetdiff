# Shared helpers left to fold

- `localStorage` access is wrapped in try/catch separately in main.js (`store`), github.js (token, snapshot) and offline.js: one helper in util.js.
- A commit's subject, author and date are formatted the same way in log.js and main.js.
- `listPullRequests` (github.js) works out a PR's merged state like `prState` in main.js.
- `languageName` (editor.js) capitalizes like `cap` in main.js; `languageForPath` finds the extension like `extension()` in icons.js.
- Which cache keys belong to a repository (`/repos/o/r/`, `repo:o/r`) is written in offline.js (`removeRepo`) and tools/make-pack.py.
- The cache names are literals in sw.js and constants in github.js.
- `FONT` in main.js repeats the CSS `--code-font` (Monaco needs the string).
- The MCP App's viewer (mcp-app.js) repeats main.js's diff plumbing, as main.js runs the site on import: the hidden diff
  editor that computes line changes (`computeDiff`, `waitForDiff`, `setDiffModels`, `DIFF_TIME`), the unified view's
  steps (`uniStepIndex`, `uniGoTo`, `lineAt`), the file labels, and `FONT`, `fontSize` and the file keys. A module of
  their own (diff.js) would serve both.
- Since 0.6.0 it repeats main.js's edit plumbing too, in a small form: an edit's bands following the text a moment
  later (`_edited`, main.js's edit listener and its re-diff), an arrow's change applied as one step of Undo (`_apply`:
  `changeEdit` and `pushEdits` from apply.js, with the side-by-side or unified view's changes), the unified view's
  `DiffArrows` wired to it, Undo from the toolbar, and the editable side's label without the lock. main.js keeps its
  own (with the Shelf, storage and commits); an edit session of its own module would serve both.
