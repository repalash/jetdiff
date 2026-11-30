# A git-safety test fails under load

`tests/git-safety.spec.js`, "Undo while the commit waits for GitHub keeps the restored edits", fails about one run in
six when many run at once (`--repeat-each=24 --workers=8`; the same before branch editing): the test makes GitHub show
the commit's push 2.5 s after the Undo, and a loaded machine lets the Undo's own reload read the pull request inside
that window, so the page loads the commit (`atCommit` is not empty). The test, not the app: it should hold the fake
pull request's head until the Undo's reload has read it, not wait a fixed time.
