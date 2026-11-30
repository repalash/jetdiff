# Editing a branch, not only a pull request

Decided (Q24–Q26), not built:
- the branch popup, as in the IDE, with New Branch…; `?branch=`, `/tree/` and `/blob/` links;
- the full file tree of the branch and a single-file view;
- edits and new files, committed with the existing Commit panel;
- edits are kept per branch and shared with the pull request view of that branch (no migration of the per-PR edits).

Later: delete and rename files, open a pull request from a new branch, Checkout Tag or Revision, search in file contents.

Done:
- `jd.edits` is keyed `owner/repo:branch` (a pull request's under its head repository and branch, a fork's in the
  fork): `{head, files: {path: text}, added?: [path], pending?, shelf?}`, `added` the new files (also on `pending` and
  shelved files). The Shelf is per branch. A file missing at both heads counts as the same when edits carry over.
- `?branch=owner/repo/name[&file=]`, and `/owner/repo/tree/<branch>[/<path>]` and `/blob/<branch>/<path>` (404.html,
  the start page, the Open dialog) through `?tree=` and `?blob=`, resolved to the longest matching branch with one
  `git/matching-refs` request.
- The branch view: the Project tree (folders closed, no Viewed marks; read per folder when GitHub truncates the
  recursive tree, with a note), a file on its own (`#view-file`, its Markdown rendered with Preview), the pencil and an
  edited file against the branch's head in the diff viewer; New File… (tree toolbar, context menu, Search Everywhere),
  committed as added (`commitFiles` writes mode 100644 and refuses a path already in the branch); read-only reasons (no
  write access, a protected branch refusing the push, no token, offline).
- A pull request's view lists the edits it does not change (a new file as added, another as modified).
- The branch popup on the title bar's chip (PR and branch views): search, New Branch… (taking the edits along when
  asked), Commit…, Recent, the branches grouped by prefix (default first, starred) with Open, Compare with Current,
  Open Its Pull Request, New Branch from Here; keys ↑↓ Enter → ← Escape. Tests: tests/branch.spec.js.

The "Later" list is in issues/open/branch-editing-later.md.
