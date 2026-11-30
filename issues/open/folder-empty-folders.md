# An empty folder leaves a local folder's tree once opened

The Project tree is built from the files' paths, with the folders not read yet added as empty, lazy folders
(js/tree.js). A folder of a local folder that turns out to have no files (nor folders with files) vanishes from the tree
once opened and read, so New File… cannot be aimed at it by selecting it. A branch has no empty folders (git keeps
none); a local folder does. The tree could keep the folders read as folders of their own.
