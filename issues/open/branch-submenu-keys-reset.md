# A branch's submenu forgets the key selection when its pull request is found

The branch popup's submenu (`branchMenu` in js/main.js) shows at once with "Looking for its pull request…", then again
when `findPullRequest` answers. The second `openMenu` marks the first item again, so an ↓ pressed in between is lost.
Seen as a failure of `tests/branch.spec.js`, "the branch popup by keys…", once in a full run under load (it passes
alone, five runs of five). The menu could keep the marked item (by its label) when it is shown again.
