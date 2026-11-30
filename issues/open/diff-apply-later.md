# Applying a difference: what IntelliJ has that jetdiff's arrows do not yet

- IntelliJ's editors have Accept and Append in their context menu (Monaco's is off in jetdiff's diff views).
- The unified view shows the left side's lines as Monaco's view zones, which cannot be selected: lines selected there
  are the right side's only, so taking some of the left side's lines into the right side needs the side-by-side view.
- An added or a deleted file shows as one editor, with no divider: no arrows (Rollback, or Copy in a compare, does it).
- Undo of an apply lives in the file's model: once another file opens, it is gone (as for typing).
- Apply All Non-Conflicting Changes and Resolve Simple Conflicts are IntelliJ's three-way merge (three-way-merge.md).
- IntelliJ's Append Left Side and Append Right Side have no keys in its keymaps; jetdiff has none either.
