# The MCP App's phone card test fails on CI now and then: "Cannot read properties of null (reading 'getLineCount')"

`tests/mcp-app.spec.js` "inline on a phone, a card: … Show the diff goes full screen, unified, the files in a drawer"
failed on CI at 1dd7a16 and 0b0eb94 (both tries each time), with two page errors "Cannot read properties of null
(reading 'getLineCount')", and passed at 9274da8, 7ff637d, dc7a183, 1b4d139 and on a rerun of 1dd7a16. It never failed
locally: repeated, with every CPU loaded, two workers as CI runs them.

The errors are Monaco's rethrow of an error from a listener (its message holds the original's stack, frames cut), so
which code read a null model was not known. Since 1b4d139 the tests' fixture keeps each page error's stack: the next
failure on CI names the frames. Candidates: a model-less editor under a scroll or layout event of the view (lineAt and
steps.js read `ed.getModel().getLineCount()` unguarded), in the unified view the card's full screen switches to.

0.6.3 made the view dispose replaced models only once no editor shows them (`_retire`); it failed once after that, so
that was not the cause.

Fixed in 0.8.2. With the one header bar, the test failed every time locally (3 of 3), which showed the source: on the
way into a file in the unified view, a scroll of the new side's editor ran the toolbar's step check (`_uniStepIndex`)
while that editor had no model yet, and `lineAt` read its line count. The check now gives no step for an editor without
a model, and the test passes every time (3 of 3, then the full suite).
