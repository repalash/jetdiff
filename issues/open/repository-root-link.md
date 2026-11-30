# A repository's own link opens nothing

`jetdiff.com/owner/repo` (GitHub's repository page with the host swapped) says it is no pull request, commit, compare
or branch. It could open the default branch, as GitHub shows it (`getRepo` has `default_branch`), with `?branch=`.
