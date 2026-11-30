# Delete, rename and move a local folder's files

A folder's Project tree makes files (New File…) but does not delete, rename or move them, nor make or delete folders, as
the IDE's Project view does (its context menu: Delete, Refactor → Rename, Move). `FileSystemHandle.move()` renames
and moves in Chrome; `removeEntry` deletes (`recursive` for a folder). A deleted file would show as an edit against its
first read (removed), and Rollback would write it back. The same is left out of branches (branch-editing-later.md).
