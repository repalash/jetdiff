# The branch file apply test failed once under load

`tests/apply.spec.js` "a branch file in edit mode: an arrow reverts a change, and selected lines of it alone" failed once
in a full run (2026-12-02, with the navigation history change), then passed alone four times, 116 times in a repeated run
of apply, declaration and folder tests, and in the next full run. The failure's message was not kept: run it with
`--repeat-each 20` under a full suite's load to catch it, and find what it waits on too early (probably the editor
switching from the file on its own to the diff after the first edit, as other edit-mode tests have raced).
