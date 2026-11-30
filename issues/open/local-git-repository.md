# A local folder that is a git repository

Later, after local folders (issues/closed/local-folders.md, which leave `.git` out and say the folder is a git
repository): when the folder opened has a `.git`, show its changes against the last commit (and the index), and perhaps
commit. That needs git's objects read in the browser: loose objects inflate with
fflate, but packfiles and their deltas, the index and refs make it a library's job (isomorphic-git, say).
