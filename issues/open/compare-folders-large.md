# Compare with Folder on big folders

`compareFolders` (js/folder.js) lists both folders whole, `node_modules` and build output too (only `.git` is left
out), asking each file for its size one at a time, then reads the pairs of files of the same size whole into memory, four
pairs at a time, to compare their bytes. That is fine for a project's sources; a folder of a few hundred thousand files,
or of big files, takes long and much memory (Stop works throughout). Ideas: read the pairs in chunks (`File.slice`) and
stop at the first difference, ask for the sizes of a folder's files several at a time (over sshfs each waits on the
network), skip what `.gitignore` names when asked to, and say how many bytes are left.
