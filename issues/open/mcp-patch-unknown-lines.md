# MCP App: edits where a patch showed no lines

An agent's change given as a patch alone shows only the lines of its hunks; the view puts each at its line number and
leaves the lines between them empty, folded (js/patch.js `sidesOf`). The user can unfold them and type there. Such an
edit is against an empty line that is not empty in the real file, so the patch jetdiff_get_edits gives cannot apply
there (its context comes only from the lines the patch showed, `known`, so the other edits still apply).

Also, an edit on the last line a hunk showed has no context after it: git apply and patch take such a hunk for the end of
the file, so jetdiff_get_edits then says to use `git apply --unidiff-zero`.

Either keep the unknown lines read-only (Monaco has no read-only ranges: a decoration and an edit filter that refuses
changes there), or ask the agent for the lines around an edit (an app tool cannot ask the agent; the view would show a
note to send the whole file).
