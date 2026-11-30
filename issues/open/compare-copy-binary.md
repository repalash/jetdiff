# Compare Folders: copying a binary file

A copied text file goes as an edit of the other side: the save checks that the file on the disk is what this tab read,
and Rollback undoes the copy. A binary file (an image, a .zip) is written whole at once, over the file there, with no
check of the disk and nothing to undo it (LocalFolder.writeBytes). A text file copied over a binary one is refused by
the save's check ("was made on the disk meanwhile"), as the tab keeps no text of the binary file: Overwrite writes it.
Copying a binary file to a read-only copy is refused (its edits are texts, downloaded).
