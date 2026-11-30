# VS Code's 2026 themes

VS Code's default themes are now Dark 2026 and Light 2026 (`ThemeSettingDefaults` in `workbenchThemeService.ts`,
1.148.0); jetdiff has Dark Modern and Light Modern, which they include and restyle (UI colors, their own diff colors, a
few token rules). `tools/ide-themes.mjs` would read them as it reads the Modern ones (`2026-dark.json`,
`2026-light.json`). Whether to add them, or have them replace the Modern ones, is to decide; the Modern ones have the
higher text contrast (Dark 2026's foreground is #bfbfbf, Dark Modern's #cccccc).
