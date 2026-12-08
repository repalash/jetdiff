# Touch: the gutter's arrows and folds are smaller than 44px

On a touch screen, the MCP App's view gives its buttons, the tree's rows and the card's rows 44px (mcp/shell.css), as
MCP Apps' design guidelines ask. What is drawn in the editors is not: the arrows that take a change back (sbs.js's
divider, the unified view's gutter, apply.js) and a fold's wave of unchanged lines (folding.js) are a line high (about
20px). A larger hit area around them, on `pointer: coarse` only, would meet the guideline without changing how they
look; jetdiff.com's phone layout has the same.
