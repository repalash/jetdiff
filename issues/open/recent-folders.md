# Recent folders

A folder opens only in the tab that opened it: a reload, or its link elsewhere, goes to the start page, which says to
open it again (local-folders.md). A Recent folders list (start page, project menu) would keep each folder's
`FileSystemDirectoryHandle` in IndexedDB (handles can be stored there, not in localStorage) and open it with one click;
the browser asks for permission again for a stored handle (`requestPermission`, after a click). A reload of
`?folder=name` could then offer that folder at once.

A storage change: decide first (what is kept, how many, and that Remove data saved on this device removes them too).
Only where `showDirectoryPicker` is: a read-only copy has no handle to keep.
