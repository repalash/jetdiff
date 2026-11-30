# A branch has no Log

The branch view reads no commits (`cs.commits` is empty): no Log tab, and the side title has no commit menu. The IDE
shows a branch's history in its Log. `GET /repos/o/r/commits?sha=<branch>` (100 a page) would give the Log its
commits, and a commit would open as the commit view does.
