# jetdiff: guidelines for agents

jetdiff shows code changes (GitHub pull requests, commits, compares; a local folder's edits, two folders compared) in
an IDE-style side-by-side diff, on any device, online or offline. It is a static web app with no bundler: the app's files in this repository are served as
they are, and the build only copies them, with the libraries from `node_modules`, into `dist/`.

## Stack

- Vanilla ES modules in `js/`, `style.css`, `index.html`; `sw.js` is the service worker (the offline app, updated a
  whole release at a time: `js/update.js` tells the page a new one is ready)
- Libraries from npm at exact versions (package-lock.json), served by the site itself from `vendor/<name>/<version>/`
  (a scope as a folder, `vendor/fontsource/inter/5.3.0/`: no `@`, which Cloudflare's asset server redirects):
  Monaco 0.52 (its AMD build), Shiki with its JavaScript regex engine, markdown-it, DOMPurify, fflate for offline
  packs, and the Inter and JetBrains Mono fonts (@fontsource). The ES modules import each other by name through the
  import map in `index.html`. Nothing loads from a CDN.
- A Content Security Policy on every page (`worker/headers.js`, sent by the Worker): no inline scripts but the import
  map, allowed by its hash
- wrangler (a dev dependency) for `npm start`, the tests and the deploy: `wrangler dev` runs the Worker and Cloudflare's
  static asset server locally, on the build in `dist/`
- GitHub REST and GraphQL from the browser, with the user's token (stored in `localStorage`)
- Playwright for tests (`tests/`), against a recorded fixture of a public pull request

## Layout

| Path | What |
| --- | --- |
| `js/main.js` | the app: start page (IntelliJ's Welcome screen: Projects with your repositories, Customize, Learn, Claude; the tab in `?tab=`), toolbar, panels (a pull request's Changes and Project, `&side=project`), settings, edits and commits, branches (the branch popup, New Branch, New File), local folders (their views, saving, Compare with Folder: both sides edited, the list's copy and delete), applying a difference (the arrows' and the keys' targets), offline UI |
| `js/github.js`, `js/targets.js` | GitHub API, snapshots and packs as a data source (or, in the MCP App's view signed in on its connector, through the server's GitHub tool: `setTransport`); the target URLs (`?folder=` too), parsed in `js/targets.js`, which the Worker imports too (no browser API there) |
| `js/folder.js` | local folders as a data source: the File System Access API (read and write) or a webkitdirectory input (a read-only copy), the edits' saving, and two folders compared |
| `js/sbs.js` | the side-by-side viewer (two editors, connectors, the apply arrows and the folds' waves in the gutter) |
| `js/folding.js` | Collapse Unchanged Fragments in the side-by-side viewer, as IntelliJ's FoldingModelSupport: the folds (Monaco's hidden areas, a view zone in place of each), their lines through edits, the line ↔ y mapping the divider and synced scrolling use; and the folds for good of lines not known (a patch's sides, in the MCP App) |
| `js/apply.js` | applying a difference to the other side, as IntelliJ's diff does: the edit of a change (replace, append, the lines selected), the changes a selection is in, the arrows of Monaco's diff editor (the unified and aligned views) |
| `js/steps.js` | Next and Previous Difference: where a step goes on from, the caret, centring (the side-by-side and unified views share it) |
| `js/editor.js` | Monaco and Shiki loading, themes, languages (and their comment syntax) |
| `js/keymap.js` | the editors' keymaps: JetBrains (ported from an MIT-licensed VS Code extension, see its header) and VS Code |
| `js/goto.js`, `js/declarations.js` | Go to Declaration: ⌘/Ctrl-hover and click, Choose Declaration; the per-language declaration patterns |
| `js/typescript.js` | TypeScript and JavaScript: Monaco's TypeScript language service in its own worker, for declarations and hovers |
| `js/markdown.js` | Markdown rendering and the rich Markdown diff |
| `js/tree.js`, `js/log.js`, `js/palette.js` | the file tree (a change set's, or a branch's or a folder's Project tree, read per folder when GitHub lists it in part, or as a folder's open; only the rows in view are drawn), the commit log, Search Everywhere |
| `js/offline.js`, `sw.js` | Download for offline, pack import, the service worker |
| `js/ide-themes.js`, `js/themes.js` | the themes, generated: IntelliJ's and VS Code's by `tools/ide-themes.mjs` (from their sources at pinned versions), Material Theme UI's by `tools/material-themes.mjs` (both with `tools/scheme-scopes.mjs`, IntelliJ scheme attributes to TextMate scopes); do not edit by hand |
| `404.html`, `js/redirect.js` | turns a GitHub-style path (`/owner/repo/pull/1`) into the app's URL |
| `mcp-apps.html` | jetdiff in AI apps for people (jetdiff.com/mcp-apps, a static page under the Content Security Policy, indexed): how to add it in Claude, ChatGPT, VS Code, Cursor, Goose, Codex, the testing tools and the apps without views, examples, the review loop, limits; a browser opening `/mcp` is sent here (`worker/mcp.js`), and `/claude` to its Claude part (`worker/index.js`) |
| `privacy.html` | the privacy policy (jetdiff.com/privacy, a static page under the Content Security Policy): what the app keeps in the browser, what goes to GitHub, what the Worker logs, Sign in with GitHub, the connector |
| `worker/`, `wrangler.jsonc` | the Cloudflare Worker that serves the site (static assets in `dist/`; the libraries skip it, with their headers in `dist/_headers`), its security headers (`worker/headers.js`: no page may be framed; the site's files readable by any page, for the MCP App), Sign in with GitHub (`worker/auth.js`) and the MCP server at `/mcp` (`worker/mcp.js`: stateless Streamable HTTP, both eras of MCP, the `open_in_jetdiff` tool (a GitHub link, or the agent's files or patch, checked here with its limits) and its MCP App's `ui://` resource), and GitHub sign-in on the connector, optional (`worker/oauth.js`: the MCP authorization server chained to the GitHub App, its metadata, consent page and token endpoint, every token sealed with `MCP_TOKEN_KEY`, nothing stored, Claude's clients only; `worker/github-read.js`: the view's app-only GitHub tool, GET of the paths github.js reads only) |
| `mcp/app.html`, `js/mcp-app.js`, `js/mcp-tools.js` | the MCP App, drawn in the chat's own sandbox (no frame of the site): the page a chat (Claude) renders for the tool (`mcp/app.html`, `ui://jetdiff/viewer.html`: a bootstrap that stays the same from one release to the next, read by the Worker, not served, the Worker writes the server's origin into it), which loads `mcp/boot.js` from the site (the build writes the libraries' paths into it: it adds the import map, the fonts and styles), and the shell, `mcp/shell.js` and `mcp/shell.css`: the MCP Apps protocol (the agent's content from the tool's input, the view's tools answered, `ui/message` on Send, the model's context), the header, one bar (what is open, the viewer's toolbar moved into it, Send, Open on jetdiff.com, Full screen; two rows on a phone), the outline while it loads, notices; the viewer it loads from the site (`js/mcp-app.js`: jetdiff's own modules, a card inline (Show the diff goes full screen), the tree and the side-by-side or unified diff elsewhere, IntelliJ Dark or Light from the chat's theme; the new side editable, with the arrows and Undo, the edits kept against what was given); and the view's tools for the agent (`js/mcp-tools.js`: jetdiff_get_view, jetdiff_get_edits, jetdiff_show, jetdiff_update; text results in parts) |
| `js/patch.js` | unified diffs, git's format: Myers' line diff, a file's diff (its context limited to the lines known, for a patch's sides), reading a patch, the sides a patch shows, applying hunks, the changes an edit takes back; the Worker imports it too |
| `tools/site.mjs` | what the site serves: the app's files, the libraries copied from `node_modules`, the import map, `sw.js` with its release, `js/version.js` with `package.json`'s version (the start page shows it), `js/theme-boot.js` with the light themes (index.html's splash, drawn before the app runs), and `mcp/boot.js` with the libraries' paths |
| `tools/` | also the build, the snapshot recorder, the pack maker, the theme generator |
| `tests/` | Playwright tests; `tests/fixture/` is a recorded pull request (repalash/threepipe#193); local folders (`folder.spec.js`) are folders of the Origin Private File System, handed out by a stubbed `showDirectoryPicker`; `apply.spec.js` is the arrows and keys in a pull request and a branch; `collapse.spec.js` the folds of unchanged lines; `mcp.spec.js` the MCP server's protocol, `mcp-app.spec.js` the MCP App in a strict chat of the tests' own (`mcp-host.js`: a sandbox proxy under the Content Security Policy the resource asks for, no frames or workers; it calls the view's tools and answers its messages), `mcp-edit.spec.js` the agent's content, the user's edits (their patch applied with git apply), the view's tools and Send; `mcp-auth.spec.js` the connector's GitHub sign-in as Claude runs it, against a fake GitHub (`fake-github.mjs`, which the config starts; `oauth-env.js` has the tests' key and clients) |
| `docs/` | the README screenshots |
| `.github/` | CI (tests, then deploy from `main`), Dependabot's weekly updates, and `vendor.yml`, which runs `npm run vendor` on Dependabot's pull requests |
| `CHANGELOG.md` | what each deployed version changed (the version is `package.json`'s) |
| `issues/open`, `issues/closed` | the backlog: one file per issue |

## Commands

| Command | What |
| --- | --- |
| `npm start` | `wrangler dev` on port 3000, all interfaces: the Worker and the asset server on `dist/`, built again when a file changes |
| `npm test` | the Playwright tests, on `wrangler dev` without sign-in at `TEST_PORT` (default 4173; the update tests use the next two ports too); must pass before a commit |
| `npm run build` | copy the served files and the libraries into `dist/` (fails past the Worker's limits) |
| `npm run vendor` | after changing a library's version: write the versions into `index.html` and the import map's hash into `worker/headers.js` (`npm run vendor -- --check` only checks, as CI does) |
| `npm run deploy` | build and deploy the Worker (wrangler, needs Cloudflare access) |
| `npm run record -- <page url> <owner/repo/number> [name]` | record a snapshot into `snap/` |
| `npm run pack -- snap/<name> <out dir>` | make offline packs from a snapshot |
| `npm run ide-themes` | regenerate `js/ide-themes.js` (fetches IntelliJ's and VS Code's sources at the versions it pins) |
| `npm run themes -- <material-theme-ui-lite checkout>` | regenerate `js/themes.js` |

## Rules

- Find the source of a problem and fix it there; no workarounds stacked on workarounds.
- Read how the app already does something before adding to it, and follow that pattern.
- Comments explain a non-obvious why, briefly; no comments that restate the code.
- Ask before changing what is stored (storage keys, cache names, the snapshot and pack formats). jetdiff has no users
  yet: no migrations, fallbacks or compatibility code for older data or versions; ask if one seems needed.
- Verify before claiming something works: run it, and add a test when a behaviour is worth keeping.
- Every bug or idea found and not fixed goes into `issues/open` as its own file.
- Keep the README and the issue files true when the code changes.
- Git: commit directly to `main`; no pull requests or branches unless asked.
- Every push to `main` deploys: one that changes what the site does raises `package.json`'s version (`npm version
  <x.y.z> --no-git-tag-version`: a feature the minor number, a fix the patch number) and adds the version's entry, with
  the date, at the top of `CHANGELOG.md`, in plain words for the people who use jetdiff.
- New files the site serves go into `FILES` in `tools/site.mjs` (and `build.watch_dir` in `wrangler.jsonc`) and, for
  offline use, its `SHELL_FILES`, at the URL the asset server answers with no redirect (`./` for index.html). A new library
  goes into `package.json` at an exact version, and into `MODULES` (or `PREFIXES`) in `tools/site.mjs`; then `npm run
  vendor`.
- No inline scripts or event handler attributes: the Content Security Policy blocks them. The exception is the MCP
  App's page (`mcp/app.html`), which a chat's sandbox runs under the policy its resource asks for: inline, with every
  URL absolute (the chat writes it into a document of its own origin).
- Claude ties a user's Always allow to the MCP tools' definitions: changing `open_in_jetdiff`'s or the view's tools'
  (`js/mcp-tools.js`) name, title, description, schema or annotations, or the view's `ui://` address, makes every user
  approve them again. Do it rarely, a few changes together; keep versions and anything that changes per release out of
  them and out of `mcp/app.html` (what changes goes into the files it loads from the site).
- When what jetdiff stores, logs or sends changes (the browser's storage, the Worker's log, the sign-in, the connector,
  a new host or service), update `privacy.html` and its date: the Claude directory listing links it.
- Snapshots and packs of private repositories hold their code: never commit them (`snap/` and `packs/` are ignored).
