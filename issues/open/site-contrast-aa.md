# jetdiff.com's secondary text and links are under WCAG AA contrast

The themes' colors are IntelliJ's, generated (js/ide-themes.js). In IntelliJ Dark, the secondary text (`--fg-dim`,
`#6f737a`) is 2.9:1 on the panels and 3.5:1 on the editor, the accent as text (`#3574f0`: the file count, links,
SHAs) 3.2:1, white on the primary button 4.3:1, the red 4.5:1; in IntelliJ Light, 3.5, 4.0, 4.3 and 4.4:1. AA asks for
4.5:1 for text. The MCP App's view now uses slightly stronger ones (mcp/shell.css: `--fg-dim`, `--link`, `--danger`,
`--btn`, from 4.6 to 6:1), as Anthropic's directory reviews it against MCP Apps' design guidelines. jetdiff.com still
shows IntelliJ's: decide whether the site follows the view (a high-contrast option, or the same adjustments), or stays
IntelliJ's exactly, as its look is the point.
