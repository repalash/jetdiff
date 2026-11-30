# The unified view's old line numbers of inserted lines show the removed color

In the unified view (Monaco's diff editor, inline), the column of the old side's line numbers is painted in the
removed lines' color beside inserted lines too, a block that only inserts lines included (CloudAuth.ts of the fixture,
lines 25+ to 50+): the gutter reads as if those lines were removed. VS Code's own inline diff paints the whole gutter of
an inserted line in `diffEditorGutter.insertedLineBackground`. It shows in every theme, most in the ones whose removed
color is a strong red (VS Code's).

To do: find which decoration paints that column (jetdiff's, or Monaco's `diffEditorGutter.removedLineBackground`), and
paint it as VS Code does.
