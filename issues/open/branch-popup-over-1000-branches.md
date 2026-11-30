# The branch popup lists the first 1000 branches

`listBranches` reads 10 pages of 100 (`BRANCH_PAGES`); past them the popup says GitHub has more, and its search finds
only those read. GitHub has no branch search, but `git/matching-refs/heads/<prefix>` lists the branches that start with
a prefix: the search could ask it for what is typed, when the list was cut.
