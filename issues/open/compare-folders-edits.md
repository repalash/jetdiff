# Compare with Folder: the edits, and acting on a difference

Compare with Folder reads both folders as they are on the disk (local-folders.md). In a writable folder the edits are
saved first, so they are in it; in a read-only copy (Firefox, Safari) they are not: the compare shows the copy as it was
read. It could read the edited files from the tab instead.

The compare view is read-only. IntelliJ's Compare Directories also copies a file from one side to the other, deletes
one, edits the right side in the diff, and filters the list (show the same files, only one side's, by name); and its
compare can ignore line endings or whitespace when it decides that two files differ. None of that is built.
