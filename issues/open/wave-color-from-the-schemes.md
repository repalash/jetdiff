# The wave's colour from the themes' schemes

The wave across a fold of unchanged lines is IntelliJ's DIFF_SEPARATOR_WAVE. Material's schemes have none of their own,
so IntelliJ takes their parent schemes': Darcula's #555555 and Default's #d0d0d0, which js/editor.js `applyThemeCss`
has as they are. tools/material-themes.mjs could read the key from each scheme, falling back to its parent's, and write
it into js/themes.js with the other editor colours.
