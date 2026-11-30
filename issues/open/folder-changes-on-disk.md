# A local folder's files changed by another program

jetdiff does not watch a folder: a file changed on the disk by another program shows as first read until Reload (which
reads again the files with no edit), and an edited one is noticed only at its next save, which refuses to overwrite it
and offers Overwrite (local-folders.md). The IDE reloads a file with no edit at once, and for an edited one offers
Load File System Changes, Keep Memory Changes or Show Difference. Possible: `FileSystemObserver` (Chrome 129+) to
notice changes, and the three-way merge (three-way-merge.md) for an edited file; at least a Show Difference of the
disk's version against the edit, and Reload from Disk for one file.
