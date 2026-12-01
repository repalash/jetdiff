# Changelog

What changed in each version of jetdiff deployed to [jetdiff.com](https://jetdiff.com). The version is
`package.json`'s; a new feature raises the minor number, a fix the patch number (0.x while jetdiff is young).

## 0.1.0 — 2026-12-01

The first versioned release: what jetdiff does today.

**GitHub**
- Pull requests, commits, compares, branches and whole repositories (their default branch), from any github.com link,
  `owner/repo`, `owner/repo#123`, or the same URL with `jetdiff.com` in place of `github.com`.
- A tree of the changed files, whole files with highlighting, the commits and their log, the conversation (Timeline),
  Viewed marks, Search Everywhere (Double Shift), Go to Declaration (TypeScript's own service for TypeScript and
  JavaScript), Next and Previous Difference (F7), JetBrains and VS Code keymaps.
- Edits on a pull request or any branch, committed and pushed with Amend and Undo; New Branch, New File, the branch
  popup; the Shelf; a branch you cannot push to says so.
- Sign in with GitHub or a token; a repository GitHub does not show says why (not signed in, the app not installed on
  its owner or not given the repository), with a button to fix it.
- Big pull requests: thousands of files, 19,000-line files, a stalled or lost network said in plain words.

**Diff viewer**
- IntelliJ's side-by-side viewer and a unified one; word-level highlighting; Markdown as a rendered diff.
- Arrows on each change into the side being edited (IntelliJ's icons and keys): Revert or Accept a block, or only the
  lines selected in it; Append with Ctrl or ⌘; Undo.
- Collapse Unchanged Fragments in both views, as IntelliJ folds them.
- Themes: IntelliJ Dark (the default), Light and High Contrast; VS Code Dark Modern and Light Modern; Material Theme UI.

**This device**
- Open Folder: edit a folder's files, saved to it as you type (Chrome, Edge), or a read-only copy whose edits are
  downloaded (Firefox, Safari, iPhone).
- Compare Folders, as a merge tool: both sides edited and saved, files copied or deleted from the list.
- Folders dropped on the page open, two are compared.
- Offline: the app works with no network once opened; pull requests saved for offline, and offline packs.

**Start page**
- GitHub and This device sections; the link field completes `https://github.com/` and repositories opened before.
