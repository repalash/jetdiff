# The step test's caret box can be gone under load

`tests/steps.spec.js` "a step puts the caret at column 1 of the change, focused, in the middle of the view (sbs)" failed
once in a full run (`Cannot read properties of null (reading 'y')`, at its `boundingBox()` of the caret or of the line
`changed 90`), and passed 40 times out of 40 on its own: the caret, or the line, had been drawn again between the
`toBeVisible()` and the `boundingBox()`. The test could read both boxes in one `evaluate`, or poll until both are there.
