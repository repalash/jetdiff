# The Shelf for a local folder

A folder's Changes tab has no Shelf (local-folders.md): the Shelf is stored per branch in `jd.edits`, and nothing of a
folder is stored. Shelving a folder's edits would put the files back as first read (on the disk too) and keep the
edits aside: in the tab only, which a reload loses, or stored by folder name (a storage change, and two folders can
share a name). Decide where the shelved edits live first.
