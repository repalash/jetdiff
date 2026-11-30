# Submodules and symbolic links in a branch

The Project tree leaves submodules out (a tree entry of type `commit`: another repository's commit). A symbolic link
shows as a file whose text is its target, read-only (*read-only: symbolic link*), since a commit would make it a file.
The IDE shows a submodule as a folder, and follows a link.
