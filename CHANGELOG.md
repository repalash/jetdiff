# Changelog

What changed in each version of jetdiff deployed to [jetdiff.com](https://jetdiff.com). The version is
`package.json`'s; a new feature raises the minor number, a fix the patch number (0.x while jetdiff is young).

## 0.12.2 — 2026-12-08

- No analytics: jetdiff.com runs no analytics script, and the privacy policy says so.

## 0.12.1 — 2026-12-08

- .NET files are highlighted: MSBuild projects (`.csproj`, `.fsproj`, `.vbproj`, `.props`, `.targets`), XAML, resources,
  NuGet specs and `*.config` as XML; Visual Basic; Razor (`.razor`, `.cshtml`); and F#. A `.fs` file is F#, or GLSL
  when it reads as a fragment shader.

## 0.12.0 — 2026-12-08

- The start page lists your repositories too, when you are signed in or have a token: the ones you pushed to last, with
  their default branch and whether they are private or a fork. One opens with all its files, and the search finds them.
- A pull request has a Project view beside Changes, as in IntelliJ: all the files of its branch, the ones it changes in
  their colors. Open any file, edit it, and it commits with your other edits to the pull request's branch. Next File
  stays within the changes, and a link keeps the view. In Claude too, in the files' panel.
- The start page's Claude tab is the **MCP** tab: the address to copy, Claude's steps, and links to the steps for
  ChatGPT, VS Code, Cursor, Goose and Codex.

## 0.11.1 — 2026-12-08

- [jetdiff.com/mcp-apps](https://jetdiff.com/mcp-apps): how to add jetdiff in every app that shows its view in the chat
  (Claude, ChatGPT, VS Code, Cursor, Goose, Codex), in Postman and MCPJam to try it, and in apps without in-chat views,
  where it answers with a link. jetdiff.com/claude goes to its Claude part.

## 0.11.0 — 2026-12-08

- A page on jetdiff in Claude, at [jetdiff.com/claude](https://jetdiff.com/claude): how to add jetdiff to Claude as a
  connector, what to ask, what you see, how to review and edit Claude's change, and the limits.
- The start page has a Claude tab with the steps and the connector's URL to copy (a link to it: jetdiff.com/?tab=claude).
  The start page's tabs are kept in its address, so a link opens the tab.
- Opening jetdiff.com/mcp in a browser goes to that page.

## 0.10.2 — 2026-12-08

- jetdiff in Claude: the tool's description says what it opens today, public repositories (a private one opens on
  jetdiff.com). Claude asks once more to allow jetdiff after this update.

## 0.10.1 — 2026-12-08

- A privacy policy at [jetdiff.com/privacy](https://jetdiff.com/privacy): what stays in your browser, what goes to
  GitHub, what jetdiff's server logs, and what the connector in Claude sends. The start page's Learn tab links it.
- jetdiff in Claude: on a touch screen every button and row is at least 44px; the card lists up to five files (or four
  and how many more) and has two actions, Show the diff and Open on jetdiff.com; the secondary text, links and buttons are easier to
  read (WCAG AA contrast), in the dark and the light theme.

## 0.10.0 — 2026-12-08

- Markdown files have a third mode, **Code and Preview**, as in IntelliJ: the code on the left, editable, and the rendered
  file on the right, updated as you type, with the changes marked, and scrolling along with the code. Click in the
  preview to put the caret there; drag the divider to make either side wider. The toolbar's three buttons (Code, Code and
  Preview, Preview) use IntelliJ's icons, and the gear menu and Search Everywhere have the three modes too. The mode you
  pick is kept; on a phone, Code and Preview shows as Preview.

## 0.9.1 — 2026-12-08

- More GitHub links open: a file's Edit, Blame, Raw and Delete pages (`…/edit/main/README.md`) and raw.githubusercontent.com
  links open the file, and New File's page (`…/new/main/docs`) the folder, on jetdiff.com and in Claude.

## 0.9.0 — 2026-12-08

- jetdiff in Claude keeps your **Always allow**. Until now, each update of jetdiff made Claude ask again. After this
  update, Claude asks once more: set Always allow again, and from then on it sticks through jetdiff's updates.
- jetdiff in Claude opens as a card in the conversation on a computer too, as on a phone: the title, the changed files
  with their added and removed lines, and **Show the diff**, which opens the diff full screen (or in the card's place,
  where Claude has no full screen).
- When you have changed nothing in the view and Claude asks for your edits, it is told so in plain words.

## 0.8.2 — 2026-12-08

- jetdiff in Claude shows more code: one bar above it instead of three, with what is open on the left and the diff's
  tools on the right (Open on jetdiff.com is an icon there), and each file's header on one line, its path shortened from
  the start so the file's name stays. The code now starts 65px from the top instead of 103 (130 in a narrow side panel).
  On a phone, the bar is two rows and the title moves into the files' drawer.
- jetdiff in Claude no longer risks an error when a file opens in the unified view.

## 0.8.1 — 2026-12-05

- The Commit panel shows your changes: a file opened from its list shows the pull request's head against your version
  (what you changed, as IntelliJ's commit diff shows it), not the whole pull request's diff, and the list counts the
  lines of your edit, not the pull request's. The file list shows the pull request's diff again.

## 0.8.0 — 2026-12-05

- No more Edit button to press first: a pull request's files can be edited as they show, as a folder's are. A branch's
  file is edited where it shows, then shows against the branch's head with what you typed. The pencil now turns editing
  off, for files read-only. A Markdown file shows its preview as set (Code to edit it); a new file opens as code.
- ⌘S (Ctrl+S) no longer opens the browser's Save Page dialog: your edits are kept as you type (a folder's are saved).
- Text selected on a changed line shows: the selection is drawn over the green, blue or red of a change, as in
  IntelliJ, and over the words highlighted in it.
- jetdiff in Claude: ⌘S does not open the Save Page dialog there either.

## 0.7.0 — 2026-12-05

- jetdiff in Claude can open private repositories, once you sign in with GitHub on the connector: add
  `https://jetdiff.com/mcp` with "Sign in now", press Connect, allow jetdiff, and sign in on GitHub. jetdiff then reads,
  with your GitHub access, only what you open in its viewer, and keeps nothing: Claude does not see what the viewer
  reads. Revoke it any time on GitHub (Settings, Applications, Authorized GitHub Apps). Signing in is optional: without
  it, everything works as before. A connector you added earlier has to be removed and added again to sign in, as
  Claude fixes a connector's sign-in settings when it is added.

## 0.6.3 — 2026-12-05

- jetdiff in Claude: switching files on a slow device no longer risks an error while the next file's diff is worked out
  (the file before was let go while it still showed).

## 0.6.2 — 2026-12-05

- An added or a deleted file shows as one editor of its own lines, at full width, in both the side-by-side and the
  unified view: no empty line marked as added or removed after its last line, and a deleted file no longer takes half
  the width.

## 0.6.1 — 2026-12-05

- jetdiff in Claude looks more like jetdiff.com: the header names what is open as the site's title bar does (the
  repository, the pull request's number and title, its state; just the title for Claude's own change), with no cut-off
  name. The number of files shows once, in the tree. On a phone, the card's header is what is open and the card has
  the details, and the diff starts closer to the top.
- A change given as a patch no longer shows the lines it does not have as empty numbered lines: they stay folded, with
  no numbers, in both views.
- A deleted file shows only its removed lines, and an added file only its added ones, in the unified view too (no
  empty line marked as a change). The viewer opens on the first file that has new content rather than on a deleted
  one.
- Send to Claude is the size of jetdiff's other buttons, and the toolbar and file headers have the site's colors.

## 0.6.0 — 2026-12-05

- In Claude, jetdiff is where you review Claude's own changes before they are committed: Claude can open its change in
  jetdiff (as a patch, or as whole files when they are small), not only a link to GitHub. A patch shows its changes at
  their lines, with the unchanged parts between them folded.
- You can edit the new side in the conversation: type, take a change back with the arrows, Undo. Nothing is saved or
  pushed from jetdiff: tap **Send to Claude** (or just tell Claude), and Claude reads your edits as a patch, applies
  them, and commits and pushes itself. If Claude changes more, you see the follow-up as a diff from what you have.
- While jetdiff is open, Claude can see what it shows and what you selected, open a file at a line, and read your edits.
  Claude may ask you to allow these the first time.

## 0.5.0 — 2026-12-05

- jetdiff in Claude draws its viewer right in the conversation, instead of showing jetdiff.com inside it, which Claude
  allows only for some organizations: it now shows wherever Claude shows apps. It has what Claude opened, with its title
  and state, the changed files and IntelliJ's side-by-side diff (or the unified one), F7 from difference to difference
  and on into the next file, and Collapse Unchanged Fragments, in IntelliJ Dark or Light as Claude is dark or light. On
  a phone it is a card with the files, and the diff opens full screen. It is read-only and reads public repositories:
  editing, the Log and the Timeline, and private repositories are one click away on jetdiff.com.

## 0.4.0 — 2026-12-05

- jetdiff in Claude: add `https://jetdiff.com/mcp` as a custom connector, and Claude can open a GitHub pull request,
  commit, compare, branch, folder, file or repository in jetdiff right in the conversation, at a file and a line if
  asked. It follows Claude's light or dark theme, goes full screen, and opens the same place on jetdiff.com. Where
  Claude does not show other sites in a chat, it offers the link instead. The README's "In Claude" section has the
  steps and the limits (a private repository needs a GitHub token added in the viewer).
- A link can name a line of its file: `&line=42` after `&file=`.

## 0.3.1 — 2026-12-02

- Back and Forward also remember where you were before Find (⌘F) jumped to a match, before each Find Next (Enter, F3,
  ⌘G), Go to Line, the start or end of the file, and the matching brace, as IntelliJ does. The letters of a search
  typed into Find are not places.

## 0.3.0 — 2026-12-02

- Back and Forward (⌘[ and ⌘] on a Mac, Ctrl+Alt+← and → elsewhere) go through the places you were, as IntelliJ's
  Navigate Back does: the file and the line you left when you opened another file, clicked to another line, or went to
  a declaration (arrow keys and typing are not places). They work with the focus anywhere, not only in an editor.

## 0.2.5 — 2026-12-01

- The start page's "Finding … on GitHub" message goes as soon as the branch is found, not seconds after it opened.

## 0.2.4 — 2026-12-01

- A link to a file, a folder or a repository (`…/blob/…`, `…/tree/…`, `owner/repo`) no longer sits on a blank-looking
  splash while GitHub is slow to say which branch it names: the splash says what it is waiting for (in the app, the
  loading bar runs; on the start page, a message says it).

## 0.2.3 — 2026-12-01

- The start page's picture is a painting of the sky in place of the illustration: Eugène Boudin's *Seascape with Open
  Sky* (1860) in a light theme, Martin Johnson Heade's moonlit *Point Judith, Rhode Island* (1867–68) in a dark one,
  both public domain, from the Cleveland Museum of Art.

## 0.2.2 — 2026-12-01

- The start page's illustration, sharp, in a light and a dark version that follow the theme.

## 0.2.1 — 2026-12-01

- The start page says what jetdiff is to returning visitors too: beside the recent list (under it on a narrow screen),
  a short description, the illustration and a screenshot.

## 0.2.0 — 2026-12-01

**Start page**
- A new start page, laid out as IntelliJ's Welcome screen: a sidebar with jetdiff's name, its version and a link to
  this changelog, the tabs Projects, Customize and Learn, and Sign in with GitHub at its foot.
- Projects lists what you opened before, your open pull requests (signed in) and what is saved for offline, each with
  a colored badge as IntelliJ's recent projects, under a search field: type to filter, ↓ and Enter to open.
- A recent's menu (right-click or ⋮): Open in New Tab, Copy Link, Remove from Recent (Alt+Delete), with Undo.
- A first visit gets a short welcome: an illustration, the link field, examples, Open Folder… and Compare Folders…,
  and a screenshot of jetdiff at its foot.
- Customize sets the theme and the editor keys, and holds Download for Offline and Import Offline Pack; Learn has the
  examples, the main keys and the line for your AI agent.
- One set of buttons across the page: a main action, a plain button, and links for the rest.
- On a phone the sidebar becomes a row of tabs over the page.
- While the app starts, a plain splash: a `> jetdiff` prompt with a blinking cursor, light in a light theme.

## 0.1.0 — 2026-12-01

The first versioned release: what jetdiff does today.

**GitHub**
- Pull requests, commits, compares, branches and whole repositories (their default branch), from any github.com link,
  `owner/repo`, `owner/repo#123`, or the same URL with `jetdiff.com` in place of `github.com`.
- A tree of the changed files, whole files with highlighting, the commits and their log, the conversation (Timeline),
  Viewed marks, Search Everywhere (Double Shift), Go to Declaration (TypeScript's own service for TypeScript and
  JavaScript), Next and Previous Difference (F7), JetBrains and VS Code keymaps.
- Edits on a pull request or any branch, committed and pushed with Amend and Undo; New Branch, New File, the branch
  popup; the Shelf; a branch you cannot push to says so.
- Sign in with GitHub or a token; a repository GitHub does not show says why (not signed in, the app not installed on
  its owner or not given the repository), with a button to fix it.
- Big pull requests: thousands of files, 19,000-line files, a stalled or lost network said in plain words.

**Diff viewer**
- IntelliJ's side-by-side viewer and a unified one; word-level highlighting; Markdown as a rendered diff.
- Arrows on each change into the side being edited (IntelliJ's icons and keys): Revert or Accept a block, or only the
  lines selected in it; Append with Ctrl or ⌘; Undo.
- Collapse Unchanged Fragments in both views, as IntelliJ folds them.
- Themes: IntelliJ Dark (the default), Light and High Contrast; VS Code Dark Modern and Light Modern; Material Theme UI.

**This device**
- Open Folder: edit a folder's files, saved to it as you type (Chrome, Edge), or a read-only copy whose edits are
  downloaded (Firefox, Safari, iPhone).
- Compare Folders, as a merge tool: both sides edited and saved, files copied or deleted from the list.
- Folders dropped on the page open, two are compared.
- Offline: the app works with no network once opened; pull requests saved for offline, and offline packs.

**Start page**
- GitHub and This device sections; the link field completes `https://github.com/` and repositories opened before.
