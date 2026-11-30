# Open a local folder, and compare two folders

Asked for on r/Jetbrains: edit local files, and compare two folders as IntelliJ's Compare Directories does. Decided:
build both as one feature, after branch editing.

- **Open Folder**: the folder's tree in the file tree, a file opens in the editor and saves to disk; an edited file shows
  against the file as it was on disk when opened, as a pull request's changes do. Edits not saved can go to the Shelf.
- **Compare with Folder…**: a second folder, and the files that differ between the two in the compare view.

The File System Access API (`showDirectoryPicker`) reads and writes a folder in Chrome and Edge on desktop and in recent
Chrome on Android; Firefox and Safari (every browser on iPhone) do not have it, and can open a folder read-only through
`<input type="file" webkitdirectory>`: view and compare, with Download in place of Save there.

Open: a Recent folders list stores folder handles in IndexedDB (a storage change: ask first); the browser asks for
permission again for a stored handle.

Done (`tests/folder.spec.js`):
- `js/folder.js`: a `LocalFolder` reads a folder per folder through its directory handle (`.git` left out, the root's
  saying it is a git repository), or holds the files of a webkitdirectory input (a read-only copy; a browser that picks
  files, not a folder, makes them one). It keeps, in the tab only, the edits, the files made, each file as first read
  and what it last read or wrote on the disk; `save` writes the unsaved ones one save at a time (`createWritable`,
  folders made for a new file, a rolled-back new file removed), asking `requestPermission({mode: 'readwrite'})` first,
  and refuses to overwrite a file that changed on the disk since (`force` writes anyway). Text and binary files decode
  as GitHub's do (`decodeContent`, shared with `getFileContent`); a file over 100 MB is not opened. `compareFolders`
  walks both folders and lists the added, removed and modified files (sizes, then bytes).
- A folder is a change set (`cs.folder`, `cs.local` {base, head}: what `contentOf` reads) shown as a branch is: the
  Project tree with lazy folders, a file on its own (its Markdown rendered, its relative images and links read from the
  folder), the pencil on by default. A file edited on its own opens against its first read where the caret was, the
  keys typed meanwhile kept (the file view stays over the diff until it is ready). The edits are `state.edits` (the
  folder's own Map, so Back and Forward keep them) under the key `folder`, which `flushEdits` never stores.
- Saving: a second after typing pauses, when the file or the view is left, when the page is hidden, and Save All
  (⌘S/Ctrl+S, Search Everywhere, the Changes tab); a failure is told once until it changes, with Overwrite for a file
  changed on the disk; after a refused permission, autosave stops until Save All. The Commit tool window is the Changes
  tab there: Rollback (to the first read, on the disk too; a new file deleted), Save All or Download (one file, or a .zip
  of the checked files with fflate), and what could not be saved; no Shelf, no commit. New File… makes the file on the
  disk at once, and finds a file of a folder not read yet. Reload reads the folders read so far, and the files with no
  edit, again. Leaving the page with edits not saved (not downloaded, in a read-only copy) asks first.
- Compare with Folder… (the folder's project menu and Search Everywhere) and Compare Folders… on the start page (two
  picks, a dialog between them for the second click), with progress and Stop: the files that differ in the compare view,
  read-only, no Viewed marks (they would be stored), a note with the count of the same files; Reload compares again.
- URLs: `?folder=name` and `?folder=a&with=b` (`paramsToTarget`), the views kept by name in the tab; a link to one the
  tab does not have (a reload, another tab) goes to the start page, which says to open it again with the button to do
  so. No folder is a recent. Nothing is stored. GitHub-only parts (Timeline, Log, Viewed, branch popup, pull requests,
  Open on GitHub, code search) are hidden; Go to Declaration searches the files read, and TypeScript's service reads
  the imports from the folder (`addRoot` takes `read` and `list`), opening a file of a folder not read yet in the tree.
- The start page: Open Folder… and Compare Folders…, with a line saying which mode this browser has; the folder view: a
  Read-only pill and a note for a read-only copy, a note on saving and on reading per folder, and the git note.
- Tested in Chromium: the picker stubbed to hand out folders of the Origin Private File System; the read-only mode
  with `showDirectoryPicker` removed and a real folder through the input; offline with the service worker; a phone.

Later, each its own issue: recent-folders.md, folder-shelf.md, folder-delete-and-rename.md, folder-changes-on-disk.md,
compare-folders-edits.md, compare-folders-large.md, folder-empty-folders.md, folder-undo-across-the-first-edit.md,
folders-in-firefox-and-safari.md; and local-git-repository.md, as before.
