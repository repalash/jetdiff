# A repository's own link opens nothing

`jetdiff.com/owner/repo` (GitHub's repository page with the host swapped) says it is no pull request, commit, compare
or branch. It could open the default branch, as GitHub shows it (`getRepo` has `default_branch`), with `?branch=`.

Done: `jetdiff.com/owner/repo`, a github.com repository URL and `owner/repo` on the start page open the default branch
(`?repo=`, which becomes `?branch=` once the repository is read).
