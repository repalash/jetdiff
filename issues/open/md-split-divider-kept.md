# Code and Preview: keep the divider where it was dragged

Code and Preview's divider (main.js `setMdSplit`) starts at half and keeps a drag only while the page is open: keeping it
across pages is a new storage key (AGENTS.md: ask first). IntelliJ keeps it (TextEditorWithPreview's
`splitterProportionKey`), as jetdiff keeps the side panel's width (`sideWidth`).
