# A fold of unchanged lines says where it is in the code

IntelliJ writes, on the line of a collapsed fold (FoldingModelSupport.getLineSeparatorDescription,
DiffLineSeparatorRenderer.drawWithDescription), the breadcrumbs of the code at the fold's end, `class Viewer >
render()`, in an inlay-hint box over the wave, when they differ from those at its start. The side-by-side viewer draws
the wave alone (js/folding.js, js/sbs.js `_drawFolds`).

The breadcrumbs need the code's structure: TypeScript's language service has it for TypeScript and JavaScript
(js/typescript.js, its navigation tree); other languages have none in jetdiff yet (the declaration patterns of
js/declarations.js could give the enclosing function or class).
