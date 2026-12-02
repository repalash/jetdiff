# Go to Declaration tests fail now and then in a full run

Two tests of Go to Declaration each failed once in a full run, and passed in the runs before and after, and alone (five
to twenty times in a row, four workers at once): tests/declaration.spec.js's "several declarations show a list to
choose from" (`toHaveText` on the list), and tests/folder.spec.js's "Go to Declaration finds a TypeScript declaration
in a folder not read yet" (`toContainText` on the file's header: the declaration's file did not open in time). Their
cause is not known yet: they may wait on TypeScript's worker, which the full suite's load slows down (as
undo-test-races-under-load.md).

2026-12-02: the folder test failed again once in a full run (with 0.3.1), then passed 8 times alone in a row and in the next full run (224 passed).
