# Compare Folders: files the project ignores

A compare of two copies of a real project listed 92,145 files, most of them what git ignores: `.claude/worktrees` (30,196
files), `.turbo/cache`, `.DS_Store`. IntelliJ leaves out what its project excludes and what its ignored-files setting
names (`.DS_Store` among them by default). jetdiff could read each folder's `.gitignore` files (and `.git/info/exclude`)
and leave out what they match, with a way to show them, and the name filter in compare-folders-filters.md. A folder
read whole (a read-only copy) hands over every file, ignored or not: the filter would apply after.
