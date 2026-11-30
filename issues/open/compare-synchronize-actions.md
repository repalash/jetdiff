# Compare Folders: IntelliJ's actions per file, and keys in the list

jetdiff's compare copies and deletes a file at once from the list's context menu (compare-folders-edits.md). IntelliJ's
Compare Directories gives each row an action instead (the * column: copy to the right, copy to the left, delete, do
nothing; Set Copy to Right, Set Copy to Left, Set Delete, Set Do Nothing, Set Default, Mirror to Right or Left), set by
a click on it, Space or the context menu, and applies them with Synchronize Selected (Enter) and Synchronize All
(Ctrl+Enter), with Warn When Delete. Those keys need a list that takes the focus and keys, which jetdiff's tree does not
yet (project-tree-keys-and-clicks.md). Also left out: deleting a file both sides have (IntelliJ does not offer it
either), deleting the files under a folder row, and Swap Sides.
