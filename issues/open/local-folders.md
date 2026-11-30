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
