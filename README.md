<p align="center"><picture><source media="(prefers-color-scheme: light)" srcset="icons/icon-light.svg"><img src="icons/icon.svg" width="88" alt=""></picture></p>

<h1 align="center">jetdiff</h1>

<p align="center">Code changes in an IDE-style side-by-side diff, on any device, online or offline.</p>

<p align="center"><a href="https://jetdiff.com">jetdiff.com</a> · <a href="CHANGELOG.md">Changelog</a></p>

![A threepipe pull request in jetdiff](docs/hero.webp)

jetdiff opens a GitHub pull request, a commit or a compare the way an IDE's diff shows it: a tree of the changed
files, and whole files side by side with curved connectors between the changes. It also opens a branch, with all its
files, to edit them and commit, and a folder of the device, to edit its files or compare it with another. It is a
static web app with no server of its own: it talks to the GitHub API from the browser, and loads everything else (its
libraries and fonts too) from the site itself. It runs in Chrome or Edge 89, Firefox 108, Safari 16.4 (iOS 16.4) or later; an older browser
gets a message saying so.

## Features

- **Side-by-side diff** of whole files, with connectors between matching changes, synced scrolling, word-level
  highlighting and line numbers of both sides in the gutter. A unified view is one click away (and the default on a
  phone). **Collapse Unchanged Fragments** folds the lines between the changes away, as in the IDE.
- **Labels** for what a diff cannot show: a change of whitespace only, of the line endings (CRLF → LF) or of the
  byte-order mark, and Markdown changes the preview does not show (link targets, image sources, HTML attributes,
  reference definitions); files with edits made here and not pushed are labelled too.
- **Changed-files tree** grouped by directory, with Viewed checkboxes that sync with GitHub's own when signed in. As on
  GitHub, a file marked Viewed that changes afterwards (a new push) is not viewed any more.
- **Commits**: a log with a graph line; select a commit or a range to see only its changes.
- **Timeline**: the description, comments and reviews with their inline threads, rendered as Markdown, with the
  reactions to the description and the comments (counts only: GitHub's summary does not say who reacted).
- **Markdown preview** for `.md` files, with the changed words highlighted and the two versions kept side by side (a file
  over 3000 lines opens as code, as its preview takes seconds on a phone: Preview shows it). Three modes, as IntelliJ's
  Markdown editor has them: **Code**, **Code and Preview** (the code in one column, editable, and the new version
  rendered beside it as you type, its changes marked, following the code as it scrolls; a click in it puts the caret
  there; the divider drags), and **Preview**, in the toolbar, the gear menu and Search Everywhere. A phone has Code and
  Preview only.
- **Quick edits**: edit the PR's files in place and commit them to its branch, with Amend and Undo; the arrows on each
  change revert it, or the lines selected in it, as in the IDE.
- **Branches**: open a branch with all its files, edit them or add new ones, and commit; a branch popup on the title
  bar, as in the IDE, opens, compares and makes branches.
- **Local folders**: open a folder of the device to edit its files, saved to it as you type, each edit against the file
  as first read; or compare two folders, as IntelliJ's Compare Directories does, and merge them: edit either side, apply
  a change (or some of its lines) from one side to the other, copy or delete files.
- **Search Everywhere** (double Shift) for files, actions, settings, commits and pull requests.
- **Go to Declaration** (⌘/Ctrl-click, ⌘B/Ctrl+B) in every language, and TypeScript's own declarations and hovers
  for TypeScript and JavaScript.
- **JetBrains keys** in the editors (or VS Code's), and comments in each language's own style.
- **Offline**: an installable app; download a repository's open pull requests and read them with no network.
- **Themes**: IntelliJ's own Dark (the default), Light and High Contrast, VS Code's Dark Modern and Light Modern, and
  the Material Theme UI variants (Darker, Oceanic, Palenight, Lighter and more), each with its own diff colors.

## Screenshots

| | |
| --- | --- |
| ![Markdown preview](docs/markdown.webp) Markdown preview | ![Timeline](docs/timeline.webp) Timeline |
| ![GLSL](docs/glsl.webp) GLSL (threepipe) | ![TSX](docs/tsx.webp) TSX (shader-flow-editor) |
| ![Rust](docs/rust.webp) Rust ([fd](https://github.com/sharkdp/fd)) | ![Go](docs/go.webp) Go ([glow](https://github.com/charmbracelet/glow)) |
| ![Python](docs/python.webp) Python ([click](https://github.com/pallets/click)) | ![C++](docs/cpp.webp) C++ ([fmt](https://github.com/fmtlib/fmt)) |
| ![Ruby](docs/ruby.webp) Ruby ([Sinatra](https://github.com/sinatra/sinatra)) | ![TypeScript](docs/typescript.webp) TypeScript ([VS Code](https://github.com/microsoft/vscode)) |
| ![Lua](docs/lua.webp) Lua ([lazy.nvim](https://github.com/folke/lazy.nvim)) | ![Material Lighter theme](docs/light.webp) Material Lighter theme |

<p align="center"><img src="docs/phone.webp" width="300" alt="jetdiff on a phone"></p>

## Use

The start page is IntelliJ's Welcome screen: a sidebar with the name, the version (and a link to the changelog), the
tabs and, at its foot, Sign in with GitHub or the token. **Projects** has the link field with Open, Open Folder…,
Compare Folders… and More Actions (Download for Offline, Import Offline Pack, the token), over a search field and the
lists IntelliJ shows as its recent projects, each with a colored badge: Recent (the pull requests, branches and
repositories opened here; a right-click, the ⋮ or the menu key offers Open in New Tab, Copy Link and Remove from Recent,
also ⌥⌫/Alt+Delete, with Undo), Your open pull requests (signed in), Available offline, and a snapshot's repositories.
The search filters them as you type; ↓ goes into the list, ↑↓ move, Enter opens. Beside the lists (under them on a
narrow screen), a panel says what jetdiff is, with a painting (public domain: Eugène Boudin's *Seascape with Open Sky* in a light theme, Martin Johnson Heade's *Point Judith, Rhode Island* in a dark one, both in the Cleveland Museum of Art's open access collection) and a screenshot. A first visit, with nothing to list,
gets a welcome instead: the painting, what jetdiff is, the link field, examples, Open Folder… and Compare Folders…,
and at its foot a screenshot.
**Customize** sets the theme and the editors' keymap, and has the offline downloads and packs; **Learn** has the
examples, the main keys, the line for an AI agent's instructions with Copy, and links. On a phone the sidebar folds into
a row of tabs over the page. Until the app's first view shows, the page shows a splash, as IntelliJ does while it
starts: a prompt, `> jetdiff`, with a blinking cursor (still where the system asks for less motion), light in a light
theme.

Open `?pr=owner/repo/123`, or paste any GitHub link on the start page: a repository, a branch or folder, a file, a pull
request, a commit or a compare (`owner/repo` and `owner/repo#123` too). Typing there, Tab (or →) takes the completion
shown, as a browser's address bar does: `https://github.com/`, then the repositories opened before. Links keep their
place:

| URL | Shows |
| --- | --- |
| `?pr=owner/repo/123` | a pull request |
| `?pr=owner/repo/123&file=src/a.ts` | a pull request, at a file |
| `?pr=owner/repo/123&file=src/a.ts&line=42` | a pull request, at a line of a file (of its new version; of a branch's or a repository's file too) |
| `?pr=owner/repo/123&commit=<sha>` | one commit of a pull request (`<sha1>..<sha2>` for a range) |
| `?pr=owner/repo/123&tabs=log,timeline&tab=timeline` | a pull request with the Log and Timeline tabs open, the Timeline in front |
| `?compare=owner/repo/main...feature` | a compare from where `feature` branched off `main`; with `..`, the two tips directly |
| `?branch=owner/repo/feature/x` | a branch, with all its files (the name is the rest of the path, slashes too) |
| `?branch=owner/repo/main&file=src/a.ts` | a branch, at a file (or a folder, open in the tree) |
| `?repo=owner/repo` | a repository: its default branch (also `jetdiff.com/owner/repo`, and `owner/repo` on the start page) |
| `jetdiff.com/owner/repo/pull/123` | a GitHub link with `github.com` replaced: pull requests (also `…/files/<sha1>..<sha2>`), commits, compares, and branches (`…/tree/<branch>[/<path>]`, `…/blob/<branch>/<path>`, and a file's `…/edit/`, `…/blame/`, `…/raw/` pages; raw.githubusercontent.com links too) |
| `?folder=name` | a folder opened in this tab (`&with=other`: compared with another); elsewhere, the start page asks for it again (Local folders) |

A GitHub tree or blob link does not say where the branch name ends and the path starts (`tree/feature/x/src`): as on
GitHub, the branch is the longest one the path starts with (one request: the branches that start with its first part),
and the link becomes `?branch=…&file=…`. It opens branches only, not tags or commits yet.

The URL follows the open tabs in place (a reload, or a shared link, opens them again; Back does not step through
them): `tabs` lists the tabs open besides the diff when they are not the default, the Log alone (`tabs=` with none),
and `tab` names the one in front when it is not the diff.

GitHub lists at most 3000 files of a pull request or a commit, and 300 of a compare, and at most 250 commits of a pull
request (jetdiff reads the first 300 of a compare): a note over the diff says when a list is cut short, when the commits
or GitHub's Viewed marks could not be read, and when the merge base could not be read (the diff is then against the
base branch's tip); it stays until closed. The Log says so of a commit's or a range's files, and the Timeline when it
shows only part of the conversation (its first 500 comments) or could not read its inline comments or reactions.

A request that GitHub does not answer for 30 seconds is given up: the changes, a file or the Timeline that waited on
it says so, with Retry. Errors say in plain words what went wrong, with what GitHub said under them; a link that opens
nothing (a malformed `?pr=`, `?commit=` or `?compare=`, or a path that is no GitHub link) says why on the start page,
and a `file=` that is not among the changes says so over the first file.

### Keys

F7 and Shift+F7 (or the arrows over the diff) move between differences, as in IntelliJ's diff: the caret goes to the
start of the difference's first line, in the editor you are in (or the other side, when the difference has no lines
on yours), which takes the focus (not on a touch screen), and the difference shows in the middle of the view (a `»` by its line number in the
side-by-side view). A step goes on from the difference last stepped to, from the caret once you move it, or from the
middle of the view once you scroll. Past a file's last difference, a tip at the caret says *Press again to go to the
next file*: pressing again, with nothing else in between, opens the next file at its first difference (Shift+F7, the
previous file at its last); on the last file it says *No more differences*. ⌃⇧→ and ⌃⇧← move between files on a Mac
(Alt+Shift+→ and Alt+Shift+←, or Alt+→ and Alt+←, elsewhere, as in IntelliJ), V marks a file viewed, double Shift opens
Search Everywhere (⌘/Ctrl+Shift+A its actions, ⌘/Ctrl+P its files), ⌘/Ctrl with + − 0 sizes the editor font, and
⌘S/Ctrl+S is Save All: in a local folder it saves the edits now; elsewhere the edits are kept as you type, and the keys
never open the browser's Save Page.

**Collapse Unchanged Fragments** (the button over the diff, also in the diff's gear menu and Search Everywhere) folds the
unchanged lines between changes, as IntelliJ's diff does: 4 lines stay around each change, and each fold shows as one
line with a wave across it, in both editors at the same place and joined over the divider (the unified view shows
Monaco's own bars of hidden lines instead). A click on a fold shows 4 more lines of context around it, a second click 8
more, a third all of it; the caret moved into a fold (Go to Line, Find, Go to Declaration) opens it. Editing, the folds
move with their lines, those opened staying open, and the lines around the caret are not folded away.

Where a side of a diff can be edited (a pull request's or a branch's file, a folder's file against its first
read, either side of two folders compared), each change has an arrow into that side, as in IntelliJ: » beside the left
line numbers, « beside the right ones, on the line the change starts at on the side it comes from. It replaces that
side's lines of the change with the other side's (*Revert* where the left side is the file before your edits, else
*Accept*); with Ctrl (or ⌘) held, the arrow of a changed block turns into *Append*, which puts the other side's lines
after this side's. The unified view has IntelliJ's Revert and Accept (✓) buttons in its gutter instead, with no Append. The keys do the same for the change the caret is in, or
the changes the selection touches: *Accept Left Side* (Revert) ⌃⌘→ on a Mac, Ctrl+Alt+R elsewhere, and *Accept Right
Side* ⌃⌘←, Ctrl+Alt+A, in either keymap; with lines selected inside a change, only those apply, as IntelliJ applies part
of a change (the left side's lines selected go in ahead of the right side's lines, and the lines selected on the side
applied to go out). Search Everywhere has them, with Append Left Side and Append Right Side. An apply is an edit like
any other: the editor's Undo (⌘Z, Ctrl+Z) takes it back.

The editors follow IntelliJ's keymap: its macOS keys on a Mac, its Windows/Linux keys elsewhere (the settings, the gear
in the title bar, switch to VS Code's keys). In the read-only sides the editing keys do nothing.

| Action | macOS | Windows/Linux |
| --- | --- | --- |
| Go to Declaration | ⌘B, ⌘-click | Ctrl+B, Ctrl+click |
| Back, Forward (through the places the caret was, as IntelliJ's: another file opened, a click to another line, Go to Declaration, Find and Find Next, Go to Line, the text's start or end, the matching brace; not arrow keys, typing or F7) | ⌘[, ⌘] | Ctrl+Alt+←, Ctrl+Alt+→ |
| Duplicate Line or Selection | ⌘D | Ctrl+D |
| Delete Line | ⌘⌫ | Ctrl+Y |
| Move Line Up, Down | ⌥⇧↑, ⌥⇧↓ | Alt+Shift+↑, Alt+Shift+↓ (also Ctrl+Shift+↑, ↓) |
| Extend, Shrink Selection | ⌥↑, ⌥↓ | Ctrl+W, Ctrl+Shift+W |
| Add Next Occurrence, Unselect It | ⌃G, ⌃⇧G | Alt+J, Alt+Shift+J |
| Select All Occurrences | ⌃⌘G | Ctrl+Alt+Shift+J |
| Comment with Line Comment | ⌘/ | Ctrl+/ |
| Comment with Block Comment | ⌘⌥/ | Ctrl+Shift+/ |
| Find, Replace | ⌘F, ⌘R | Ctrl+F, Ctrl+R |
| Find Next, Previous | ⌘G, ⌘⇧G | F3, Shift+F3 |
| Go to Line | ⌘L | Ctrl+G |
| Undo, Redo | ⌘Z, ⌘⇧Z | Ctrl+Z, Ctrl+Shift+Z |
| Join Lines | ⌃⇧J | Ctrl+Shift+J |
| Split Line | ⌘↩ | Ctrl+Enter |
| Start New Line, Before | ⇧↩, ⌘⌥↩ | Shift+Enter, Ctrl+Alt+Enter |
| Rename in File (all occurrences) | ⇧F6 | Shift+F6 |
| Move Caret to Matching Brace | ⌃M | Ctrl+Shift+M |
| Quick Documentation (TypeScript, JavaScript) | ⌃J, F1, or a pause on a name | Ctrl+Q, or a pause on a name |
| Accept Left Side (Revert), Accept Right Side | ⌃⌘→, ⌃⌘← | Ctrl+Alt+R, Ctrl+Alt+A |

With VS Code's keys, Go to Declaration is F12 or ⌘/Ctrl-click; the diff's Accept keys are IntelliJ's in both keymaps.

Go to Declaration in TypeScript and JavaScript asks TypeScript's language service, fed with the file and the files it
imports by relative paths (read from the repository at the same commit). Elsewhere, and when TypeScript finds nothing,
it looks for declarations of the name in the changed files, on both sides (`function x`, `class x`, `def x`, `fn x`, a
C type before `x(`…), and then with GitHub's code search in the repository, which needs GitHub access and allows about 10
searches a minute. One declaration opens; several are listed to choose from. A file outside the changes opens on its
own, read-only, with a link to it on GitHub; Back returns.

### Links from AI agents

To let an agent (Claude Code, Codex and others) link pull requests through jetdiff where that helps, add this line to
its instructions file (`CLAUDE.md`, `AGENTS.md`); the start page's Learn tab has it with a Copy button:

> When it helps the reader, link GitHub pull requests, commits and compares through jetdiff instead: the same URL with
> `github.com` replaced by `jetdiff.com` (for example https://jetdiff.com/owner/repo/pull/123), which opens it in an
> IDE-style diff.

### GitHub access

Public repositories work without signing in (GitHub allows 60 requests an hour then; when they run out, a message
offers to sign in). For private repositories, a
higher limit and commits, either **Sign in with GitHub** (on jetdiff.com: it sees the repositories where the jetdiff
app is installed, and its token renews itself; a repository it cannot see says whether the app is not installed on its
owner, or not given that repository, with a button to fix it), or paste a token in the settings (the gear in the title bar): a fine-grained token with *Contents:
read* and *Pull requests: read and write* (write is only for Viewed), and *Contents: read and write* to commit edits and make branches;
or a classic token with `repo`. The token stays in the browser's storage and is sent only to `api.github.com` (a
token from Sign in with GitHub goes to this site once more, at sign-out, which revokes it at GitHub). Sign out and
Remove token ask first, and can also remove the data saved on this device (saved pull requests, recents, Viewed marks,
commit options; not the settings) and, separately, the edits not pushed yet. What jetdiff keeps and where your code goes:
the [privacy policy](https://jetdiff.com/privacy).

### Branches

A branch opens with all its files in the Project tree (GitHub's tree of the branch, read at once; when GitHub lists it
only in part, a note says so and each folder is read as it opens). Its folders start closed; its README shows first. A
file shows on its own and is edited there, as in the editor; once edited, it shows against the branch's head, the keys
typed meanwhile going on there, side by side or unified as set. **New File…** (the tree's toolbar, its context menu,
or Search Everywhere) asks for a path under the folder selected (folders in it are made too) and opens the empty file to
edit; it commits as an added file. Commit and Push commits to the branch, as for a pull request, and the branch shows
at its new head. Opening a branch needs the network: offline, it opens only if it was opened on this device before.

Any branch can be edited: when GitHub says the account cannot push to the repository, the Commit tab says so and its
Commit and Push is off, and the edits stay on the device (to shelve, copy or download); without a token, edits stay on
the device and Commit asks for one. When GitHub refuses a push to a protected branch, the Commit
tab says so with GitHub's words, and the edits stay.

The **branch popup**, the branch chip in the title bar (of a pull request too: its head branch), or Branches… in Search
Everywhere, is the IDE's: a search field, New Branch… and Commit…, Recent (the branches opened here before), and the
branches of the repository (the first 1000), the default one first and starred, grouped by the part before a `/`. Each
has a submenu (→, or a click): Open, Compare with Current (the compare `branch...current`), Open Its Pull Request (when
it has one), New Branch from Here. New Branch… makes the branch at the current head, and takes the edits along when
asked (as a checkout does in the IDE), then opens it. The keys: ↑↓, Enter, → into a submenu, ← back, Escape.

### Local folders

**Open Folder…** (the start page, Search Everywhere, the project menu and the settings menu), or a folder dropped on the
page, shows a folder of the device as a branch shows: its files in the Project tree, folders closed and read as they open (Search Everywhere finds the
files of the folders read so far), its README first. Its `.git` is left out (a note says the folder is a git repository:
changes against the last commit are not built yet); `node_modules` and the files `.gitignore` names are not. A file
shows on its own and is edited there, as in the IDE: once edited, it shows against the file as it was when first read
in this tab, side by side or unified as set. Text and binary files, images, files not in UTF-8 or with mixed line endings
(read-only, said), and Go to Declaration (TypeScript's service, and the declarations in the files read) work as in a
branch. Nothing is uploaded: the files stay on the device.

Edits are saved to the folder as typing pauses (a second), when the file is left, when the page is hidden, and with
**Save All** (⌘S, Ctrl+S, or the Changes tab). The browser asks for permission to write at the first save; refused,
the edits stay in the tab, a message and the Changes tab say so, and only Save All asks again. A save that fails says why and keeps the edit,
and a file changed on the disk since it was read (by another program) is not overwritten: **Overwrite** writes it
anyway. The Changes tab (the Commit tool window of a branch) lists the files edited here: **Rollback** puts the checked
ones back as first read, on the disk too, and deletes a new file. **New File…** makes the file on the disk at once.
Reload reads the folders read so far, and the files with no edit, from the disk again. The Shelf is not there for a
folder yet. Leaving the page with an edit not saved asks first.

**Compare with Folder…** (from a folder), **Compare Folders…** on the start page (one folder, then the other: the
browser asks for each after a click), or two folders dropped on the page together (the first on the left), reads both folders whole, `.git` left out, with progress and Stop, and shows the
files that differ in the compare view, the first folder on the left: added, removed, and changed (sizes compared first,
then contents, a few files at a time). Each folder's edits count: a writable folder's are saved first, and a read-only
copy's are compared as they are in the tab. Files the same in both are not listed; a note gives their count. Reload
compares them again. A folder picked again, while it is open in this tab, is the same folder: its edits show in its own
view and in a compare alike.

The compare is a merge tool, as IntelliJ's two-sided diff and Compare Directories are: **both sides are edited**, each
saved to its own folder as a folder's edits are (as typing pauses, when the file is left, when the page is hidden, Save
All; the permission asked at the first save, a file changed on the disk not overwritten, with Overwrite), and the
**arrows** and the keys (Keys, above) apply a change, or the lines selected in it, either way. The list's context menu
(and Search Everywhere, for the file shown) **copies** a file to the right or to the left, over the file there or as a
new one, its folders made too, or every file under a folder; a text file goes as an edit of that side, saved at once,
which Rollback undoes, a binary one is written whole. A file only one side has can be **deleted** from it, after a
question, at once on the disk, as IntelliJ's Delete is offered for such files only. A file made the same by a copy or a
delete leaves the list, as IntelliJ hides equal files, and the note counts it; one made the same by edits stays until
Reload. The **Changes** tab lists both folders' edited files, each under its folder, with Rollback, and Save All or
Download.

Which browsers:

| Browser | A folder |
| --- | --- |
| Chrome and Edge on desktop, Chrome on Android | read and written in place (the File System Access API, `showDirectoryPicker`) |
| Firefox, Safari, and every browser on iPhone and iPad | a read-only copy, read whole when opened (`<input type="file" webkitdirectory>`): edits stay in the tab, and **Download** saves the checked files (one as it is, several as a .zip, two compared each under its folder); a pill and a note say so. A file is not deleted from a copy, nor a binary one copied to it. A browser that picks files, not a folder, makes them a folder of their own |

Nothing of a folder is stored: no folder handle (a list of recent folders would keep them, and is to be decided), no edit,
no Viewed mark. A folder's link (`?folder=name`) therefore opens it only in the tab that opened it, where Back and
Forward show it again as it was, edits too; after a reload, or from elsewhere, the start page says to open it again,
with Open Folder… (or Compare Folders…). Opening a folder needs no network, so it works offline.

### Edits

The right side (the pull request's head) is editable as it shows: type, or take a change back with its arrow (the
pencil over the diff turns editing off, for the files read-only). A Markdown file shows as set: Preview (Code, or Code and
Preview, to edit it); a file made with New File opens as code, or as Code and Preview. The Commit panel lists your edited files, each with the lines your
edit adds and removes; one opened from it shows your changes, the head against your version, as IntelliJ's commit diff
does (the file list shows the pull request's diff again). Commit and Push commits the edits
to the pull request's branch, with Amend and Undo. Amend keeps the amended commit's author and date, as `git commit
--amend` does; its committer is the one set in Commit Options, else the author set there, else the token's account.
Edits are kept on the device until committed, per repository and branch: a pull request's edits are its head
branch's (in the fork, for a pull request from one), and its view and the branch's view show and commit the same edits
(a file the pull request does not change, or a new file, shows among its files too). An edited file has a dot in the
tree and "edited here" over its diff. A file that is not valid UTF-8, or has both CRLF and LF line endings,
opens read-only (its label says why), as an edit would change the rest of the file too. In edit mode each change has an
arrow that reverts it (Keys, above), and the keys revert the change at the caret, or only the lines selected in it.

The **Shelf**, a tab next to Commit as in the IDE, keeps a branch's edits put aside, newest first: Shelve Changes in the Commit
tab moves the checked edits there, under a name (the commit message, else "Changes of" the date), and when the pull
request gets new commits that change an edited file, the edit goes there instead of on the new version (an older edit
replaced by a newer one too). A shelved file shows against its current version (the head's, with its edit if it has one), read-only.
Unshelve makes it an edit again, when the file did not change on GitHub since the edit and has no edit now (merging
them is not built yet: the button says why it is off); a file or a whole entry can also be copied, downloaded (several
files as a .zip) or deleted, with Undo.

### Offline

Once loaded, the app opens with no network, and every pull request opened before shows from the saved copy. To get a
whole repository ready, use *Download for offline* (settings → Offline, or the start page's Customize): it saves each open pull request with its
commits, file contents and conversation. Only the pull requests saved whole are listed as available offline: a full
storage stops the download and says so. Edits and Viewed marks made offline stay on the device. Saved data belongs
to the address the app was opened from.

A new version of the app downloads in the background, all of its files together; an open page keeps the version it
started with until it reloads, and says *jetdiff updated · Reload* once the new one is ready.

### Snapshots and offline packs

A snapshot is a set of recorded GitHub responses, for trying the app without a token or sharing a read-only copy.
Locally, recorded data opens from offline packs (.zip): record every open pull request of some repositories, make
packs of them, and import those on the page (drop them on it, or *Import Offline Pack* on the start page (Customize, or More Actions) or in the
Offline dialog):

```sh
npm start
npm run record -- http://localhost:3000/ --repos owner/a,owner/b demo     # into snap/demo/
npm run pack -- snap/demo packs/                                          # packs/owner-a.zip, packs/owner-b.zip
```

A link opens recorded data from an https site that serves it: `?snap=https://…/demo/&pr=owner/repo/123` a snapshot
folder (one pull request is enough: `npm run record -- http://localhost:3000/ owner/repo/123 demo`), and
`?packs=https://…/packs/` the packs a folder lists in its `packs.json`, downloaded and imported. Other values are
ignored. A snapshot or a pack of a private repository contains its code.

While a snapshot shows, a bar at the top says where its data comes from; Exit there goes back to live GitHub. A
`?snap=https://…` or `?packs=https://…` link to another site asks first, as that data does not come from GitHub. Imported
packs are a fallback for when GitHub cannot be reached: online, everything comes from GitHub; with no network, the
pull requests a pack holds open from it, under the same bar.

## In Claude (MCP App)

jetdiff is also an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview): added to Claude as a connector,
it lets Claude open any GitHub pull request, commit, compare, branch, folder, file or repository in jetdiff's viewer,
right in the conversation, or its own change before it commits it. Ask, for example, *"Open repalash/threepipe#193 in
jetdiff"*, *"Show me this PR's diff"* with a link, or *"Show me your change in jetdiff before you push"*.

**The review loop.** Claude opens its change in jetdiff (a patch, or whole files when they are small; a link when the
change is on public GitHub). You review it there and edit the new side: type, take back a change with the arrows on the
divider (or in the unified view's gutter), Undo. Then tap **Send to Claude** in the header, or just tell Claude in the
chat: Claude reads your edits as a patch (`jetdiff_get_edits`), applies them, and commits and pushes with its own
access. jetdiff saves and pushes nothing. If Claude changes more, it shows the follow-up in the same view
(`jetdiff_update`), as a diff from what you have.

**Add it to Claude** (any plan; on the Free plan, one custom connector):

1. Open [Customize → Connectors](https://claude.ai/customize/connectors), choose **Add**, then **Add custom connector**.
2. Enter the URL `https://jetdiff.com/mcp` (exactly so: Claude derives the origin it shows the app from the URL), and a
   name, `jetdiff`. For how people sign in, choose **Sign in now** (or **OAuth**, with Claude's OAuth client) to open
   private repositories too, or **No sign-in** for public ones only. **Add**, then **Connect** and sign in with GitHub
   (see Sign in with GitHub below).
3. In a chat, turn jetdiff on under **+ → Connectors**, and ask Claude to open a link. Claude asks before it calls the
   tool. The view's own tools (to read your edits, say) are offered only while it is open, and Claude may ask you to
   allow them separately, the first time it uses one. **Always allow** holds across jetdiff's updates: the tool, its
   view's address and the view's tools stay the same from one release to the next (since 0.9.0).

On a Team or Enterprise plan, an Owner adds it in **Organization settings → Connectors** (**Add**, then the custom
connector, type **Web**), and members connect it from their own connectors.

**What works.** Inline in the conversation, it is a card: the title, one line of details, the first four files with
their added and removed lines (and how many more), and two actions, **Show the diff**, which goes full screen (or, in a
chat with no full screen, shows the viewer in the card's place), and Open on jetdiff.com.
The viewer is drawn from jetdiff's own code, with one bar above the code as an IDE has: what is open on the left, as jetdiff.com's title bar says it (the repository, the number and title, a pull
request's state; the title alone for Claude's own change), and on the right the diff's tools, **Open on jetdiff.com**
(the same place, at the file shown, in a browser tab; Claude asks to confirm the link) and **Full screen** (Claude's
side panel or full screen); each file's header is one line. On a phone, the bar is two rows, and the title is in the
files' drawer. On a touch screen every button and row is at least 44px. The view's secondary text, links and buttons
are a little stronger than IntelliJ's colors, for WCAG AA contrast. Then the changed files, as a tree,
and IntelliJ's side-by-side viewer with its curved connectors (or the unified view), highlighted as on the site, with
Next and Previous Difference (F7 and Shift+F7, and pressed again at the last difference, into the next file),
Previous and Next File, and Collapse Unchanged Fragments. A branch, a folder, a file or a repository shows its files
(the Project tree) and each file on its own. It is in IntelliJ Dark or Light, as Claude is dark or light, and follows it.
On a phone, full screen is as jetdiff on a phone: the files in a drawer, the unified view. The tool takes a GitHub link
(`…/pull/123`, `…/commit/<sha>`, `…/compare/main...dev`, `…/tree/<branch>/<folder>`, `…/blob/<branch>/<file>#L10`, a
repository), `owner/repo#123`, `owner/repo` or a jetdiff link; or the agent's own change, as `patch` (a unified diff,
git's format: its hunks show at their lines, the lines it does not show folded) and/or `files` (`[{path, before?,
after?}]`: no `before` is a new file, no `after` a deleted one), with a `title`; and optionally a `path` and a `line` to
open a file at a line. The tool's description tells the model that what it sends costs output tokens: a link first, a
patch for a big change, whole files only for small ones. A link the tool cannot read, or that GitHub does not show, says
why, with Open on jetdiff.com. A host without MCP Apps (Claude Code, for one) gets the jetdiff link in the tool's
answer; for the agent's own change it shows nothing, and the answer says so.

The new side is editable, in a pull request or a branch too: typing, the arrows that take a change back (Revert), and
Undo (the toolbar's, or ⌘Z). The edits stay in the view while it is open. **Send to Claude** (Send to chat in another
host) appears once you have edited: it sends Claude a message, such as *"I edited 2 files in jetdiff (+5 −2)"*, with
the patch when the message stays under 8,000 characters, else pointing Claude to `jetdiff_get_edits`. Only your tap sends
it. Where the host takes it, the view also tells Claude's model which file and line you are at and what you selected.

While it is open, the view gives Claude four tools of its own (MCP Apps' app tools):

| Tool | What |
| --- | --- |
| `jetdiff_get_view` | what the view shows: its title and source, the files and their status, the file and line shown, the text you selected and its lines |
| `jetdiff_get_edits` | your edits as a unified diff against what Claude gave (or GitHub's new side), ready for `git apply`; "No edits: …" for none; and which of Claude's changes you took back |
| `jetdiff_show` | a file at a line, with lines selected |
| `jetdiff_update` | Claude's next version, as files or a patch applied to what you have: you see it as a diff from your text, your edits of those files taken in. It is refused while you have edits Claude has not read, unless Claude forces it. Not for a GitHub link |

Their results are text, in parts of at most 100,000 characters.

**Limits.**

- No saving and no commits from the view: Claude commits your edits, or jetdiff.com does (where you edit a pull request
  or a branch and commit). The edits live only while the view is open, and Undo goes back only as far as the file was
  last opened (issues/open/mcp-undo-history.md). The Log and the Timeline, Search Everywhere, Go to Declaration and the
  Markdown preview are on jetdiff.com, one click away (issues/open/mcp-view-more-of-jetdiff.md).
- Without signing in, GitHub is read from your browser, signed out: public repositories only, and GitHub allows 60
  requests an hour from your network (a pull request takes a few, and each file two). A private repository, or a
  used-up limit, says so and opens on jetdiff.com, where you can sign in; or sign in on the connector (below). The
  server returns only the link, so Claude does not see the code.
- Full screen and the side panel are not offered everywhere; without them, the viewer opens in the card's place, at
  most 600 pixels high. Where Claude's sandbox refuses web workers, the diff is
  computed on the page itself, which a very large file can make wait for a moment.
- A local folder does not open by itself in a chat, but Claude can pass its changed files or `git diff`
  (issues/open/mcp-local-folders.md). A patch alone shows only the lines its hunks have: the lines it does not show
  stay folded, unnumbered, and do not unfold; a selection across such a fold can still change them
  (issues/open/mcp-patch-unknown-lines.md). The view draws
  once Claude has finished writing the tool's input, not while it writes (issues/open/mcp-review-loop.md). The viewer is
  no offline app inside Claude.

**Sign in with GitHub.** To open private repositories in the chat, choose **Sign in now** (or **OAuth**) when you add
the connector at `https://jetdiff.com/mcp`, then **Connect**. jetdiff shows what Claude asks and what it will read;
**Allow** takes you to GitHub to sign in to jetdiff's GitHub app, and back to Claude. Signing in is optional: without
it, the connector works as before, with public repositories. Claude fixes a connector's sign-in settings when it is
added, so a connector added before 0.7.0 (without sign-in) has to be removed and added again to sign in.

- **What jetdiff reads:** with your GitHub access, only what you open in its viewer (pull requests, commits, compares,
  branches and files), from the repositories its GitHub app is installed on (install it on an organization or account
  from its GitHub page, github.com/apps/jetdiff-com). It only reads. Claude keeps its own GitHub tools for reading and
  pushing; it never sees what the viewer reads, nor your GitHub access: the view reads through a tool of the server's
  that only the view may call (`jetdiff_github_read`, GET only, to `api.github.com` only, the paths the viewer reads
  and no others, up to 10 MB an answer).
- **What jetdiff keeps:** nothing. Your GitHub access is sealed (AES-256-GCM, under a key only jetdiff's server has)
  into the token Claude holds for the connector; GitHub's access token lasts 8 hours, and Claude renews it with GitHub's
  refresh token, sealed the same way.
- **Revoke it** on GitHub: Settings, Applications, **Authorized GitHub Apps**, jetdiff-com, **Revoke**. The next read
  fails and Claude asks you to connect again. Removing the connector in Claude drops Claude's token.
- Only Claude's own apps may sign in (claude.ai, Desktop, mobile, Cowork, and Claude Code), by the client documents
  claude.ai publishes.

**Privacy and security.** What the connector sends and keeps: the [privacy policy](https://jetdiff.com/privacy). No page of jetdiff.com may be framed (`frame-ancestors 'none'`), and the view in the chat frames nothing:
Claude runs it in a sandbox of its own origin for this server, under the Content Security Policy its resource asks
for, which allows scripts, styles, fonts and images from jetdiff.com, connections to `api.github.com`, and nothing
else. The site's files (the app's modules, styles and libraries) may be read by a page of any site (CORS, without
credentials), as the view loads them from Claude's origin; they are the public files anyone can download. The view
keeps nothing of yours and sends GitHub no token; it opens links only through Claude, sends Claude a message only when
you tap Send, and answers its tools only to the chat. What Claude passes (files, a patch, a title) is shown as text, in
the editors and with the page's text, never as HTML. The MCP server keeps nothing
between requests and takes no credentials but its own sealed token, which it does not need (a token it did not seal,
for another address, of another kind or expired gets a 401 that sends Claude to renew it). It answers pages of any https site with CORS (no
credentials), and refuses a page served over plain http from elsewhere (how a DNS-rebinding page is served) and, on a
local server, any page that is not local.

**How it is made.** `https://jetdiff.com/mcp` is a stateless MCP server on the Worker (`worker/mcp.js`), Streamable HTTP
with JSON answers, for both eras of the protocol (the `initialize` handshake up to 2025-11-25, and 2026-07-28's
per-request metadata). Its one tool, `open_in_jetdiff`, is read-only and names its MCP App, a `ui://` page
(`ui://jetdiff/viewer.html`, `mcp/app.html`) that the chat renders in its sandbox. The tool's definition, the page and
the view's tools carry no version, so Claude's Always allow, which is tied to them, holds across releases. The agent's change reaches the page as the tool's input, which
the chat passes to it; the server only checks it (at most 500,000 characters and 300 files: about the most a model
writes in one call, and a few milliseconds of the Worker's CPU time to read and check) and answers what it holds, not
the content again. Its metadata asks for jetdiff's origin in `resourceDomains` (the
origin of the server it is read from, so a deployment at another host serves its own files) and `api.github.com` in
`connectDomains`. The chat writes the page into a document of its own origin, so its URLs are absolute (the Worker
writes the server's origin into it). The page is a small bootstrap that stays the same: it loads `mcp/boot.js` from
the site, which the build writes the libraries' versioned paths into, and which adds the import map, the fonts and
styles, and the shell, `mcp/shell.js` (with `mcp/shell.css`). The site's files are served with `Cache-Control:
public, max-age=0, must-revalidate` and an ETag, so a page Claude has kept loads the current release. The shell speaks
the MCP Apps protocol (the tool's result, the theme, the display mode and size, links), shows the outline while it loads
and what went wrong, and loads the viewer, `js/mcp-app.js`, which draws with jetdiff's own modules (`github.js`,
`tree.js`, `sbs.js`, `apply.js`, `editor.js`, the themes). Unified diffs, read and written, are `js/patch.js`'s (Myers'
line diff, as git's); the view's tools are `js/mcp-tools.js`, which the page answers `tools/list` and `tools/call` from
(it declares `tools: {listChanged: true}`; a link's view has no `jetdiff_update`). Monaco's worker, which a page may not start from another origin, starts
from a blob of the page's own where the sandbox allows that; where it does not, Monaco runs the worker's code on the
page.

GitHub sign-in (`worker/oauth.js`) follows the MCP authorization spec: the Worker is the authorization server of the
MCP server (`SIGN_IN_PATHS`: `/mcp`), chained to the GitHub App that Sign in with GitHub uses. The server has
its protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource/mcp`, the authorization server
its metadata at `/.well-known/oauth-authorization-server` (Client ID Metadata Documents, public clients, PKCE S256, the
issuer in every answer), and the flow runs at `/oauth/authorize` (the consent page), `/oauth/callback` (GitHub's
redirect), `/oauth/token` and `/oauth/revoke`. Nothing is stored: every token (the consent form's request, GitHub's
state, the code, the access and refresh tokens) is sealed with a key derived per kind from the Worker secret
`MCP_TOKEN_KEY`, its audience in the authenticated data. The code holds GitHub's code and the refresh token GitHub's
refresh token, which GitHub takes once.

To try it locally, run the
[ext-apps basic-host](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/basic-host) (on ports 8080
and 8081) with `SERVERS='["http://127.0.0.1:3000/mcp"]'`, and `npm start`.

## Develop

```sh
npm install
npm start        # http://localhost:3000/, on all interfaces
npm test         # Playwright, against a recorded pull request in tests/fixture
```

AGENTS.md describes the layout and the conventions. `npm start` and the tests run the site as jetdiff.com serves it:
`wrangler dev` runs the Worker and Cloudflare's static asset server locally (in workerd), on the build in `dist/`, which
it makes on start and again when a file of the site changes (`build` in `wrangler.jsonc`). There is no bundler: the
build copies the app's files as they are, and the libraries from `node_modules` to `vendor/<name>/<version>/`, a scope
as a folder (`vendor/fontsource/inter/5.3.0/`), as the asset server answers a path with an `@` with a redirect. The
service worker keeps the release it installed, so with `npm start` a change shows after the next reload brings the new
release in (or with *Update on reload* in the browser's developer tools). After changing a library's version, run
`npm run vendor`: it writes the versions into `index.html` (the import map and the font stylesheets) and the import
map's hash into the Content Security Policy (`worker/headers.js`); the build (and so `npm start`) refuses to run until
they match `node_modules`. Dependabot proposes updates weekly, of releases at least a week old
(`.github/dependabot.yml`), and `.github/workflows/vendor.yml` runs `npm run vendor` on its pull requests.
The themes are generated, not edited by hand. `js/ide-themes.js` holds IntelliJ's and VS Code's, read by
`npm run ide-themes` from their sources at the versions pinned in `tools/ide-themes.mjs` (IntelliJ IDEA's
[intellij-community](https://github.com/JetBrains/intellij-community), [VS Code](https://github.com/microsoft/vscode)):
IntelliJ's UI themes give the page's colors, the editor color schemes they name the code's and the diff's, with the
code's attributes turned into TextMate rules for Shiki as IntelliJ's own TextMate support maps them; VS Code's themes
are TextMate themes already, with VS Code's default colors (its diff editor's among them) for what they leave out.
`js/themes.js` holds the Material variants, from [Material Theme UI Lite](https://github.com/AtomMaterialUI/material-theme-ui-lite):

```sh
git clone https://github.com/AtomMaterialUI/material-theme-ui-lite /tmp/mtui
git -C /tmp/mtui checkout 177403842fdea09d38e0c30a9f2d4e655456ef3d
npm run themes -- /tmp/mtui
```

## Deploy

[jetdiff.com](https://jetdiff.com) is a Cloudflare Worker with static assets (`wrangler.jsonc`, `worker/index.js`):
`npm run build` copies the files the site serves into `dist/` (the libraries into `dist/vendor/`, about 700 files and
24 MiB in all, and `sw.js` with a release id: a hash of the app's files and its security headers), and `npm run deploy`
builds and deploys them with wrangler (a dev dependency, the one `npm start` runs). GitHub Actions deploys `main` after
the tests pass (`.github/workflows/ci.yml`), with the repository secrets `CLOUDFLARE_API_TOKEN` (an account token with
*Individual Workers Editor* on the jetdiff Worker only) and `CLOUDFLARE_ACCOUNT_ID`, and optionally `APP_CLIENT_SECRET`
to update the GitHub App's client secret. The domains are attached to the Worker in the Cloudflare dashboard, so the
token needs no zone or DNS rights. The Worker runs first on
each request for request logs, the `www` redirect, the MCP server (`/mcp`, In Claude above), and the security headers,
with a Content Security Policy on the pages and CORS on the files (`worker/headers.js`), but for the
libraries' (`vendor/`): those are static asset requests, which are not metered, and
get the same headers from `dist/_headers`.
Any static host works too: serve `dist/` after `npm run build`, with `404.html` for missing paths and, for the
policy, the headers of `worker/headers.js` (the MCP server needs the Worker).

Sign in with GitHub needs the Worker and a GitHub App (`worker/auth.js`): create the app with the callback URL
`https://<your domain>/auth/callback`, *Expire user authorization tokens* on, no webhook, and the repository
permissions *Contents: read and write*, *Pull requests: read and write* and *Metadata: read*. Its client ID and URL name
go in `wrangler.jsonc` (`GITHUB_CLIENT_ID`, `GITHUB_APP_SLUG`; jetdiff.com uses
[jetdiff-com](https://github.com/apps/jetdiff-com)), and its client secret in the Worker's secret `GITHUB_CLIENT_SECRET`.
Without them the site offers token pasting only.

## Privacy

jetdiff runs in your browser and stores nothing about you on its server; the [privacy policy](https://jetdiff.com/privacy)
(`privacy.html`) says what stays in the browser, what goes to GitHub, what the server logs, and what the connector in
Claude sends. Questions: palash@shaders.app.

## License

MIT, see LICENSE. The theme colors come from IntelliJ IDEA Community (Apache 2.0), VS Code (MIT) and Material Theme UI
Lite (MIT), and the JetBrains keymap from the IntelliJ IDEA Keybindings extension for VS Code (MIT), see NOTICE.
