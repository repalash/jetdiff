# Language colors IntelliJ's themes leave out

`tools/ide-themes.mjs` reads the language attributes that plugins add to IntelliJ's bundled schemes through
`additionalTextAttributes` (XML, YAML), not those an `additionalTextAttributesProvider` adds (Markdown, Python), nor
those of IntelliJ IDEA Ultimate's languages (CSS, most of JavaScript's, which the expUI schemes partly hold). Their
scopes get IntelliJ's broader TextMate rule or the fallback of `tools/scheme-scopes.mjs` instead: a Markdown heading,
for one, is underlined (IntelliJ's TextMate rule for `markup.heading`) in the keyword color (the fallback of
`MARKDOWN_HEADER_LEVEL_1`), where IntelliJ's Markdown support colors it its own way. To read the providers' files too.
