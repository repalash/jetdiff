# Go to Declaration in a branch

In a branch, the "changed files" Go to Declaration searches are all the branch's files: it reads the 30 nearest files
of the language (`maxSearched`), then asks GitHub's code search, which searches the default branch only, so in another
branch it can find a declaration that is not there, or miss one. With the whole tree known, the files whose names match
the word (a class `Viewer` in `Viewer.ts`) could be read first.
