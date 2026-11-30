# Branches offline

Download for offline saves pull requests, and offline packs hold pull requests: a branch opens offline only from the
service worker's copies, when it was opened on this device before (and only the files opened then show). The Offline
dialog could download a branch (its tree and its files' contents at the head), and a pack could hold branches.

Reading every file is a request each (thousands for a big repository, and 60 an hour without a token). GitHub gives a
whole ref as one archive (`/repos/{owner}/{repo}/zipball/{ref}`, which redirects to codeload.github.com): check first
whether a page may fetch it (CORS on the redirect, and the CSP's connect-src), then unzip it with fflate.
