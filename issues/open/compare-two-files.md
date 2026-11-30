# Compare two files

A drop opens a folder, or compares two (main.js, the drop handler); dropped files that are no offline pack only get a
message. IntelliJ compares two files (Compare Files, or two files selected); dropping two files, or a Compare Files… next
to Compare Folders…, could show their diff, either side editable and saved where the browser hands out file handles
(getAsFileSystemHandle on a file, showOpenFilePicker), else downloaded. A single file dropped could open on its own.
