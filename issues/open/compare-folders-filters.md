# Compare Folders: filters, and the list following the edits

IntelliJ's Compare Directories filters its list: Show New Files on Left Side, on Right Side, Show Difference, Show Equal
Files, and a name filter (`*.txt|.xml&!build/*`); and it compares by binary content, by text (ignoring the charset and
the line separators), by size, or by size and timestamp. jetdiff lists the files that differ by their bytes only, and
never the equal ones.

A file made the same by a copy or a delete leaves the list at once; one made the same by edits (an apply of every change,
or typing) stays until Reload, as the list is not compared again as you type. IntelliJ refreshes its list on Refresh too.
