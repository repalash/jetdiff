# Material themes from a pinned version

`tools/ide-themes.mjs` fetches its sources at pinned versions and records them in the generated file;
`tools/material-themes.mjs` reads a checkout given to it, and `js/themes.js` does not say which commit it came from (the
README pins 177403842fdea09d38e0c30a9f2d4e655456ef3d, which reproduces it exactly). It could fetch its files at a pinned
commit the same way, and write it in the header.
