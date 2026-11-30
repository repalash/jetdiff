# A modified block's color when the words are not highlighted

IntelliJ paints a changed block in its diff type's "ignored" color (its color mixed 60% into the editor background,
`TextDiffTypeFactory.getIgnoredColor`) only when the block has inner fragments, the changed words, which it paints in
the full color (`SimpleDiffChangeUi`). With Highlighting Differences set to lines (no inner fragments), IntelliJ paints
the block in the full color. jetdiff's `--d-mod` is the ignored color whatever the setting, so with lines the block is
lighter than IntelliJ's. The IntelliJ themes have both colors (`diff.modified`, `diff.modifiedWord`).
