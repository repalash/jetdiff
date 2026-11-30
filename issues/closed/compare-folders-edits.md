# Compare with Folder: the edits, and acting on a difference

Compare with Folder read both folders as they are on the disk (local-folders.md). In a writable folder the edits were
saved first, so they were in it; in a read-only copy (Firefox, Safari) they were not: the compare showed the copy as it
was read. The compare view was read-only. IntelliJ's Compare Directories also copies a file from one side to the other,
deletes one, edits either side in the diff, and filters the list; its diff viewer applies a change from one side to
the other.

A user's case: "we use sshfs mounts and JetBrains 'Compare with' to do our merging and deployment. I can move a whole
file, a single line, or edit the result on either side. As a code reviewer this lets me fix some changes, or take part
of the input, instead of sending the whole thing back to the programmer."

Done (`tests/folder.spec.js`, `tests/apply.spec.js`), as IntelliJ does it (jetbrains.com/help/idea: Compare files, Diff
viewer for files, Diff viewer for folders; its source: SimpleDiffViewer, SimpleDiffChangeUi, DocumentTracker,
PartialLocalLineStatusTracker, the keymaps):
- Applying a difference, for every diff with a side that can be edited, not only a compare (`js/apply.js`): an arrow
  (», «) on each change into each editable side (a pull request's or a branch's head in edit mode, a folder's file
  against its first read, both sides of two writable folders or copies compared); none in a read-only view. The
  side-by-side viewer draws them on its divider, at the change's top on the side it applies from, with IntelliJ's tip
  (Revert where the left side is the file before the edits, else Accept, with the key); the unified and aligned views
  (Monaco's diff editor) have them in the glyph margin (the line decorations hold its + and −), the unified view both
  in its one editor. Ctrl (or ⌘) held turns a modified change's arrow into Append, as IntelliJ's Ctrl-click: the other
  side's lines after this side's. The keys are IntelliJ's Accept Left Side and Accept Right Side (Diff.ApplyLeftSide,
  ApplyRightSide: ⌃⌘→ and ⌃⌘← in its macOS keymap, Ctrl+Alt+R and Ctrl+Alt+A in its default one), in both keymaps, on
  the change the caret is in or the changes the selection touches (ReplaceSelectedChangesAction); Search Everywhere has
  Revert or Accept Left Side, Accept Right Side, Append Left Side and Append Right Side. Lines selected inside a change
  apply alone, as IntelliJ applies a partly included change (`RangeExclusionState.Partial`, `partiallyApplyBlocks`): the
  side the selection is in picks lines; picked lines of the source go in, picked lines of the target go out, the left
  side's lines ahead of the right side's. Every apply is one `pushEditOperations` on the target editor, so its Undo
  reverts it, and the edit goes the way of any other (onEdited: the Commit tab, a folder's autosave). An apply waits for
  the changes to be computed again after an edit, and an arrow clicked meanwhile applies its change if it is still there.
- Both sides of a compare are edited: the left one is the left folder's edits, the right one the right folder's (the
  head's, `state.edits`), each saved to its folder with the folder machinery (autosave, leaving the file, the page hidden,
  Save All, the permission at the first save, a refusal said, a file changed on the disk not overwritten with Overwrite
  in the toast and the Changes tab). A folder picked again while open in this tab is the same LocalFolder
  (`isSameEntry`): its edits show in its folder view and in a compare.
- The compare's list: Copy to Right, Copy to Left (a file, or every file under a folder row) and Delete from the side
  that alone has a file (as IntelliJ offers Delete), from the context menu and, for the file shown, Search Everywhere. A
  copied text file is an edit of that side (a new file there is `added`: Rollback deletes it), saved at once with the disk
  check; a binary file is written whole. A file made the same by a copy or a delete leaves the list, and the note counts
  the files the same; Rollback of a copy lists the file again.
- Read-only copies: either side's edits stay in the tab; the compare reads each folder's edits as its files
  (`compareFolders`), Download saves the checked files (several as a .zip, each under its folder).
- The Changes tab of a compare lists both folders' edited files, each under its folder, with Rollback and Save All or
  Download, and what could not be saved, per folder.
- `compareFolders` compares the files of the same size four at a time (sshfs waits on the network).

Left, each its own issue: compare-synchronize-actions.md, compare-folders-filters.md, compare-copy-binary.md,
diff-apply-later.md, divider-arrow-and-step-marker.md; compare-folders-large.md stays open.
