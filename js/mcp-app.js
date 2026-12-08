// jetdiff's viewer inside a chat: what the MCP App's page (mcp/app.html, the ui:// page of the open_in_jetdiff tool)
// draws in the chat's own sandbox, with no frame of jetdiff.com. The page loads this module and the libraries from this
// site (its resourceDomains) and talks to the chat. What it shows is a GitHub link, read from the browser (its
// connectDomains), or the files or patch the chat's agent passed to the tool; it draws them with jetdiff's own modules:
// the changed files (tree.js), the side-by-side viewer (sbs.js) or Monaco's unified diff, and a branch's files on their
// own. The new side is editable, with the arrows of a change (apply.js) and Undo; the edits stay in the editors, for the
// agent to read with the view's tools (js/mcp-tools.js) and commit itself. Nothing is saved or pushed from here; the Log,
// the Timeline, sign-in and the offline app stay on jetdiff.com, which a button opens at the same place (for a link).
//
// Inline, the chat caps the view's height and scrolls past it (on a phone, on a vertical swipe), so the view is a card
// there: what is open, its files, and the diff in full screen (or in the card's place, where the chat has no full screen).
import {getCommitTree, getFileContent, getRepo, getTreeFiles, GitHubError, loadChangeSet, paramsToTarget, resolveBranchSpec, setTransport, targetToParams} from './github.js'
import {labelForTarget} from './targets.js'
import {applyTheme, applyThemeCss, ensureLanguage, fullWidthSelection, HOVER, languageForPath, loadMonaco, themeById} from './editor.js'
import {SideBySideViewer} from './sbs.js'
import {FileTree} from './tree.js'
import {fileIcon, icons, isImagePath} from './icons.js'
import {caretLine, caretPoint, centredTop, changeFrom, normalizeChanges, StepOrigin} from './steps.js'
import {changeEdit, DiffArrows, pushEdits} from './apply.js'
import {applyHunks, carryKnown, countLines, fileDiff, parsePatch, sidesOf, takenBack, textLines} from './patch.js'
import {installTooltips, pointTip} from './tooltip.js'
import {baseName, esc, plural, shortSha} from './util.js'

const FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
// jetdiff's phone layout (style.css's breakpoint): the files in a drawer, the unified view, a smaller font
const narrow = matchMedia('(max-width: 760px)')
const fontSize = () => (narrow.matches ? 12 : 13)
const lineHeight = () => Math.round(fontSize() * 1.54)
const MAC = /Mac|iPhone|iPad/.test(navigator.platform)
// Previous and Next File, as on jetdiff.com: ⌃⇧←/→ on a Mac, Alt+Shift+←/→ elsewhere
const isFileKey = (e) => (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.metaKey && (MAC ? e.ctrlKey && e.shiftKey && !e.altKey : e.altKey && !e.ctrlKey)
// IntelliJ's own theme for the chat's
const THEMES = {dark: 'intellij-dark', light: 'intellij-light'}
// Monaco's time for one diff (past it, a coarser diff), and how much longer before there is no answer at all
const DIFF_TIME = 20000, DIFF_GRACE = 10000
// the files a card lists (MCP Apps' guidelines: a card shows a few data points); past that, 4 and "and n more", as a row
// for one more file would take the room of the file itself
const CARD_FILES = 5
const STATE_LABELS = {open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed'}
// what the arrows into the new side say: it takes back the agent's or the commit's change
const APPLY_TITLES = {R: 'Revert', L: 'Accept'}
// a change's bands follow an edit this long after the user stops typing
const EDIT_DIFF_MS = 300

/** An error the page shows as it says: a title, what happened, and maybe what to do. */
export class ViewError extends Error {
    constructor(title, message, {hint = '', retry = false} = {}) {
        super(message)
        this.title = title
        this.hint = hint
        this.retry = retry
    }
}

/**
 * What went wrong, for the page's notice: {title, text, hint, retry}. `label` names what was opened; `sign` the
 * connector's GitHub sign-in: {in} (the view reads GitHub through jetdiff's server), {can} (the connector takes one, not
 * made), `app` the GitHub app's slug.
 */
export function describeError(e, label = 'this', sign = {}) {
    if (e instanceof ViewError) return {title: e.title, text: e.message, hint: e.hint, retry: e.retry}
    if (e instanceof GitHubError) {
        if (e.retryAt || /rate limit/i.test(e.message)) {
            const at = e.retryAt ? new Date(e.retryAt).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : ''
            const again = at ? `: again from ${at}` : ''
            if (sign.in) return {title: 'GitHub\'s limit for this hour is used up', text: `GitHub allows your sign-in 5,000 requests an hour${again}.`, retry: true}
            return {title: 'GitHub\'s limit for this hour is used up',
                text: `Inside the chat, jetdiff reads GitHub without signing in, which GitHub allows 60 times an hour from your network${again}.`,
                hint: sign.can ? 'Sign in to GitHub in this chat\'s jetdiff connector settings for a much higher limit.' : 'On jetdiff.com you can sign in with GitHub, which has a much higher limit.', retry: true}
        }
        if (e.status === 404 || e.status === 403) {
            const said = e.message.replace(/: sign in or add a GitHub token$/, '')
            if (sign.in) {
                return {title: `jetdiff cannot read ${label}`,
                    text: `${said}. jetdiff reads GitHub here with your GitHub sign-in, which reaches the repositories its GitHub app is installed on.`,
                    hint: `Install jetdiff's GitHub app on the repository's owner${sign.app ? `: github.com/apps/${sign.app}` : ''}.`}
            }
            return {title: `jetdiff cannot read ${label}`,
                text: `${said}. Inside the chat, jetdiff reads GitHub without signing in, so it shows public repositories only.`,
                hint: sign.can ? 'Sign in to GitHub in this chat\'s jetdiff connector settings to open private repositories here, or open it on jetdiff.com.'
                    : 'jetdiff.com opens private repositories once you sign in there.'}
        }
        if (e.network) return {title: 'GitHub could not be reached', text: 'Check the network connection, then try again.', retry: true}
        if (e.stalled) return {title: 'GitHub did not answer', text: e.message + '.', retry: true}
        return {title: `jetdiff could not open ${label}`, text: e.message + (e.detail ? ` (${e.detail})` : ''), retry: true}
    }
    return {title: `jetdiff could not open ${label}`, text: e?.message || String(e), retry: true}
}

/** A Blob as a data: URL (the chat's sandbox allows data: images, maybe not blob: ones). */
const dataUrl = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
})

const API = 'https://api.github.com'

/**
 * github.js's requests through `read(path, accept)`, the page's call of the server's GitHub tool ({status, headers, body}
 * with the body in base64): a Response each. What fails on the way is a network error to github.js.
 */
function serverTransport(read) {
    return async (url, {method, accept}) => {
        if (method !== 'GET' || !url.startsWith(API + '/')) throw new TypeError('jetdiff reads GitHub through its server with GET only')
        const r = await read(url.slice(API.length), accept)
        const bytes = Uint8Array.from(atob(r.body || ''), (c) => c.charCodeAt(0))
        return new Response(r.status === 204 || r.status === 304 ? null : bytes, {status: r.status, headers: r.headers || {}})
    }
}

const kb = (c) => (c?.size != null ? `${(c.size / 1024).toFixed(1)} KB` : '')
const dirName = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
const stat = (f) => f.additions == null && f.deletions == null ? ''
    : `<span class="mv-stat"><b class="mv-add">+${f.additions ?? '?'}</b> <b class="mv-del">−${f.deletions ?? '?'}</b></span>`

/**
 * The 1-based line at content offset `y` of `ed`, less a half (the step origin of a view scrolled there), as main.js
 * finds it for the unified view.
 */
function lineAt(ed, y) {
    let lo = 1, hi = ed.getModel().getLineCount()
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (ed.getTopForLineNumber(mid, true) <= y) lo = mid
        else hi = mid - 1
    }
    return lo - 0.5
}

/**
 * The viewer in `root`, for the jetdiff link `url` (the tool's result), or the `content` the agent passed ({title, files:
 * [{path, before?, after?}], patch, path, line}). `theme`: 'dark' or 'light'; `layout`: 'card', 'inline' or 'full'.
 * `host`: what the page does for it: openLink(url), fullscreen() (a promise of whether the chat went full screen),
 * info({title, label, state, kind}) for the page's header, where(url) (where the viewer is, for Open on jetdiff.com),
 * cardHeight(px), edited({files, additions, deletions}) when the user's edits change, and context(text): where the user
 * is, in a line. `github(path, accept)`: GitHub read through jetdiff's server with the connector's sign-in (a link's
 * private repository); `sign`: that sign-in, for what the view says ({in, can, app}, describeError).
 */
export function mountViewer(root, {url, content, theme = 'dark', layout = 'inline', host, github, sign, bar}) {
    return new Viewer(root, {url, content, theme, layout, host, github, sign, bar})
}

export {listTools, callTool} from './mcp-tools.js'

class Viewer {
    constructor(root, {url, content, theme, layout, host, github, sign = {}, bar}) {
        this.sign = sign
        if (github) setTransport(serverTransport(github))
        if (content) {
            this.content = content
            this.site = null
            this.params = new URLSearchParams()
            this.target = null
            this.label = content.title || 'the changes'
        } else {
            const link = new URL(url)
            this.site = link
            this.params = link.searchParams
            this.target = paramsToTarget(this.params)
            this.label = this.target ? labelForTarget(this.target) : 'this link'
        }
        // what the user's edits are against: the files as the agent gave them ({before, after, known?, prevPath?} by
        // path; known: the lines a patch showed of each side), or as GitHub had them where they were opened
        this.given = new Map()
        // the user's text of a file, where it is not what was given
        this.edits = new Map()
        // the edits as the agent last read them (jetdiff_get_edits), for jetdiff_update
        this.editsRead = new Map()
        this.host = host
        this.theme = theme
        this.layout = layout
        this.cs = null
        this.order = []
        this.index = -1
        this.fileId = 0
        this.models = []
        this.retired = [] // models replaced, kept while an editor still shows them (_retire)
        this.view = narrow.matches ? 'unified' : 'sbs'
        this.collapse = false
        this.stepTip = null
        this.uniCur = -1
        this.root = root
        root.innerHTML = this._html()
        // the toolbar goes into the page's header bar (`bar`), beside what is open, so the code starts higher
        this.bar = bar
        bar?.replaceChildren(root.querySelector('.toolbar'))
        this.$ = (sel) => root.querySelector(sel) || bar?.querySelector(sel)
        this._wire()
        applyThemeCss(themeById(THEMES[theme]))
        this.setLayout(layout)
    }

    _html() {
        return `
            <div class="mv-card" hidden>
                <div class="mv-card-head"><div class="mv-card-title"></div><div class="mv-card-meta"></div></div>
                <div class="mv-card-files"></div>
                <div class="mv-card-actions">
                    <button type="button" class="btn btn-primary mv-card-open">${icons.sideBySide}<span>Show the diff</span></button>
                </div>
            </div>
            <div class="mv-ide main" hidden>
                <aside class="side mv-side">
                    <div class="side-head">
                        <span class="side-title no-menu"><span class="mv-side-title">Changes</span></span>
                        <div class="seg mv-side-seg" hidden>
                            <button type="button" class="tb-btn tb-text mv-seg-changes" title="The files the pull request changes">Changes</button>
                            <button type="button" class="tb-btn tb-text mv-seg-project" title="All the files of the pull request's branch">Project</button>
                        </div>
                        <span class="spacer"></span>
                        <button type="button" class="tb-btn only-mobile mv-drawer-close" title="Close">${icons.close}</button>
                    </div>
                    <div class="side-tools">
                        <button type="button" class="tb-btn mv-expand" title="Expand All">${icons.expand}</button>
                        <button type="button" class="tb-btn mv-collapse-all" title="Collapse All">${icons.collapse}</button>
                        <span class="spacer"></span>
                    </div>
                    <div class="mv-side-what"></div>
                    <div class="tree mv-tree"></div>
                </aside>
                <div class="scrim only-mobile mv-scrim"></div>
                <section class="content">
                    <div class="toolbar">
                        <button type="button" class="tb-btn only-mobile mv-drawer" title="Changed files">${icons.menu}</button>
                        <button type="button" class="tb-btn mv-prev-diff" title="Previous Difference (Shift+F7)">${icons.up}</button>
                        <button type="button" class="tb-btn mv-next-diff" title="Next Difference (F7)">${icons.down}</button>
                        <button type="button" class="tb-btn mv-prev-file" title="Previous File">${icons.left}</button>
                        <span class="file-pos mv-pos"></span>
                        <button type="button" class="tb-btn mv-next-file" title="Next File">${icons.right}</button>
                        <span class="spacer"></span>
                        <span class="diff-count mv-diff-count"></span>
                        <div class="seg mv-modes">
                            <button type="button" class="tb-btn mv-sbs-btn" title="Side-by-side viewer">${icons.sideBySide}</button>
                            <button type="button" class="tb-btn mv-uni-btn" title="Unified viewer">${icons.unified}</button>
                        </div>
                        <button type="button" class="tb-btn mv-undo" title="Undo" disabled>${icons.undo}</button>
                        <button type="button" class="tb-btn mv-fold" title="Collapse Unchanged Fragments">${icons.collapse}</button>
                        <button type="button" class="tb-btn mv-github" title="Open on GitHub">${icons.github}</button>
                    </div>
                    <div class="viewer mv-viewer" data-hl="words">
                        <div class="view mv-view-sbs"></div>
                        <div class="view mv-view-uni"><div class="uni-head"><span class="mv-uni-l"></span><span class="mv-uni-r"></span></div><div class="uni-ed mv-uni-ed"></div></div>
                        <div class="view mv-view-file"><div class="sbs-head file-head"><span class="sbs-head-left mv-file-head"></span></div><div class="file-ed mv-file-ed"></div></div>
                        <div class="view view-msg mv-view-msg"></div>
                        <div class="loading-bar mv-loading"></div>
                    </div>
                </section>
            </div>`
    }

    _wire() {
        const $ = this.$, on = (sel, fn) => $(sel).addEventListener('click', fn)
        this.tree = new FileTree($('.mv-tree'), {
            onSelect: (path) => {
                const i = this.order.findIndex((f) => f.path === path)
                if (i >= 0) this.openFile(i)
                this._drawer(false)
            },
            onOpenDir: (dir) => this._readDir(dir),
        })
        on('.mv-card-open', () => this._goFull())
        $('.mv-card-files').addEventListener('click', (e) => {
            const row = e.target.closest('[data-file], .mv-card-more')
            if (row) this._goFull(row.dataset.file)
        })
        on('.mv-drawer', () => this._drawer(true))
        on('.mv-drawer-close', () => this._drawer(false))
        on('.mv-scrim', () => this._drawer(false))
        on('.mv-seg-changes', () => this.setProjectView(false))
        on('.mv-seg-project', () => this.setProjectView(true))
        on('.mv-expand', () => this.tree.collapseAll(false))
        on('.mv-collapse-all', () => this.tree.collapseAll(true))
        on('.mv-prev-diff', () => this.step(-1))
        on('.mv-next-diff', () => this.step(1))
        on('.mv-prev-file', () => this.stepFile(-1))
        on('.mv-next-file', () => this.stepFile(1))
        on('.mv-sbs-btn', () => this.setView('sbs'))
        on('.mv-uni-btn', () => this.setView('unified'))
        on('.mv-fold', () => this.setCollapse(!this.collapse))
        on('.mv-undo', () => this._undo())
        on('.mv-github', () => this.cs && this.host.openLink(this._githubUrl()))
        this.onKey = (e) => this._key(e)
        window.addEventListener('keydown', this.onKey, true)
        // the card's height goes to the chat, which sizes the view to it
        this.cardObs = new ResizeObserver(() => {
            const card = $('.mv-card')
            if (!card.hidden && this.cs) this.host.cardHeight?.(Math.ceil(card.getBoundingClientRect().height))
        })
        this.cardObs.observe($('.mv-card'))
        installTooltips()
    }

    // ---- loading

    /** Reads what the link names, or the agent's content, and shows it; rejects with what went wrong (describeError). */
    load() {
        this.loadError = null
        this.ready = this._load().catch((e) => {
            this.loadError = describeError(e, this.label, this.sign).text
            throw e
        })
        return this.ready
    }

    async _load() {
        let cs, path
        if (this.content) {
            cs = this._contentSet(this.content)
            path = this.content.path?.replace(/^\.?\//, '')
        } else {
            if (!this.target || this.target.type === 'folder') {
                throw new ViewError('This link opens nothing', 'jetdiff opens a GitHub pull request, commit, compare, branch, folder, file or repository here.')
            }
            this.ctl?.abort()
            const {signal} = this.ctl = new AbortController()
            ;({cs, path} = await this._changeSet(this.target, signal))
        }
        this.cs = cs
        this.project = !!cs.branch
        // a pull request's Project tree (its head branch's files, setProjectView), once read
        this.projectView = false
        this.headTree = null
        this._setFiles()
        this.lazyDirs = new Map((cs.lazyDirs || []).map((d) => [d.path, d.sha]))
        const asked = this.params.get('file') || path
        this.askedFile = asked && (this.order.some((f) => f.path === asked) ? asked : null)
        this.askedDir = !this.askedFile && path && this.tree.hasDir(path) ? path : null
        const line = this.askedFile && (+this.params.get('line') || +this.content?.line) || 0
        this.askedAt = line ? {line} : null
        this.host.info?.(this._info())
        this._card()
        this.$('.mv-github').hidden = !!this.content
        this.$('.mv-side-title').textContent = this.project ? 'Project' : 'Changes'
        this.$('.mv-side-seg').hidden = !this._prOnly()
        this.$('.mv-side-title').parentElement.hidden = this._prOnly()
        this._sideSeg()
        const info = this._info()
        this.$('.mv-side-what').innerHTML = `${info.ref ? `<span class="ref">${esc(info.ref)}</span> ` : ''}${esc(info.title)}`
        this.$('.mv-modes').hidden = this.project
        this.$('.mv-fold').hidden = this.project
        this.$('.mv-prev-diff').hidden = this.project
        this.$('.mv-next-diff').hidden = this.project
        this.$('.mv-diff-count').hidden = this.project
        this.ideShown = false
        if (this.layout !== 'card') await this._showIde()
    }

    /**
     * The agent's files and patch as a change set: a file of `files` as given, one of the patch with the lines its hunks
     * show and the rest of it empty on both sides, folded (Collapse Unchanged Fragments starts on).
     */
    _contentSet(content) {
        const files = new Map()
        if (content.patch) {
            let parsed
            try {
                parsed = parsePatch(content.patch)
            } catch (e) {
                throw new ViewError('The patch cannot be read', e.message)
            }
            for (const p of parsed) {
                const s = sidesOf(p)
                files.set(p.path, {path: p.path, prevPath: p.prevPath !== p.path ? p.prevPath : undefined, status: p.status, before: s.before, after: s.after, known: s.known, more: s.more})
            }
            if (parsed.some((p) => p.hunks.length)) this.collapse = true
        }
        for (const f of content.files || []) {
            const before = typeof f.before === 'string' ? f.before : null, after = typeof f.after === 'string' ? f.after : null
            files.set(f.path, {path: f.path, status: before === null ? 'added' : after === null ? 'removed' : 'modified', before, after})
        }
        for (const f of files.values()) this.given.set(f.path, {before: f.before, after: f.after, known: f.known, more: f.more, prevPath: f.prevPath})
        return {title: content.title || plural(files.size, 'changed file'), content: true, files: [...files.values()].map((f) => this._fileEntry(f.path, f.status, f.prevPath))}
    }

    /** A file the agent gave, for the tree and the order: with its counts. */
    _fileEntry(path, status, prevPath) {
        const g = this.given.get(path)
        return {path, prevPath, status, ...countLines(g.before, g.after)}
    }

    /**
     * The change set's files into the tree and the order: in a pull request's Project tree, its head's files, those it
     * changes as it lists them; in its changes, a file it does not change but the user edited (from the Project tree) too.
     */
    _setFiles() {
        const cs = this.cs
        if (this.projectView) {
            const changed = new Map(cs.files.map((f) => [f.path, f]))
            const files = this.headTree.files.map((f) => changed.get(f.path) || f)
            this.tree.setFiles(files, {project: true, lazy: [...this.lazyDirs.keys()], label: `${cs.owner}/${cs.repo}`, marks: false})
        } else {
            const listed = new Set(cs.files.map((f) => f.path))
            const extra = this._prOnly() ? [...this.edits.keys()].filter((path) => !listed.has(path)).map((path) => ({path, status: 'modified'})) : []
            this.tree.setFiles([...cs.files, ...extra], {project: this.project, lazy: (cs.lazyDirs || []).map((d) => d.path), label: this.project ? `${cs.owner}/${cs.repo}` : '', marks: false})
        }
        this.order = this.tree.order
    }

    /** A pull request's own changes (not one of its commits, a branch or a compare): it has a Project tree too. */
    _prOnly() {
        return !!this.cs?.pr && !this.cs.commit && !this.cs.range
    }

    /** A file the change set lists among its changes. */
    _listed(path) {
        return this.cs.files.some((f) => f.path === path)
    }

    /** A file the steps go through: in the Project tree, those the pull request changes and those the user edited. */
    _inChanges(f) {
        return !this.projectView || !!f.status || this.edits.has(f.path)
    }

    /** The file a step from the open one goes to in direction `dir` (an index of the order), or -1. */
    _fileStep(dir) {
        for (let i = this.index + dir; i >= 0 && i < this.order.length; i += dir) if (this._inChanges(this.order[i])) return i
        return -1
    }

    _sideSeg() {
        this.$('.mv-seg-changes').classList.toggle('on', !this.projectView)
        this.$('.mv-seg-project').classList.toggle('on', !!this.projectView)
    }

    /**
     * A pull request's Project tree (`on`: its head branch's files, those it changes marked; a file it does not change
     * opens on its own, editable, and its edits join the others) or its changes, as IntelliJ's Project and Changes views.
     */
    async setProjectView(on) {
        if (!this._prOnly() || on === !!this.projectView) return
        const cs = this.cs
        if (on && !this.headTree) {
            this._loading(true)
            try {
                this.headTree = await getCommitTree(cs.owner, cs.repo, cs.headSha)
                this.lazyDirs = new Map((this.headTree.lazyDirs || []).map((d) => [d.path, d.sha]))
            } catch (e) {
                this._loading(false)
                return this._fileError(null, e)
            }
            this._loading(false)
            if (this.cs !== cs) return
        }
        this.projectView = on
        const open = this.order[this.index]?.path
        this._setFiles()
        this.index = open ? this.order.findIndex((f) => f.path === open) : -1
        if (open && this.index >= 0) this.tree.select(open)
        this.$('.mv-side-title').textContent = on ? 'Project' : 'Changes'
        this._sideSeg()
        this._toolbar()
        // back in the changes, from a file they do not list: their first
        if (this.index < 0 && !on && this.order.length) this.openFile(0)
    }

    /** The change set of a target: a repository, or a GitHub tree or blob path, is its branch first ({cs, path?}). */
    async _changeSet(t, signal) {
        if (t.type !== 'branch' || t.branch) return {cs: await loadChangeSet(t, {signal})}
        const r = t.kind === 'repo' ? {branch: (await getRepo(t.owner, t.repo, {signal})).default_branch}
            : await resolveBranchSpec(t.owner, t.repo, t.spec)
        if (!r) throw new ViewError('This link opens nothing', `${t.owner}/${t.repo} has no branch that ${t.spec} starts with: jetdiff opens a branch from a GitHub ${t.kind} link (not a tag or a commit yet).`)
        return {cs: await loadChangeSet({type: 'branch', owner: t.owner, repo: t.repo, branch: r.branch}, {signal}), path: r.path}
    }

    /**
     * What the page's header says, as jetdiff.com's title bar: the project (the repository; none for the agent's content),
     * the reference (#123, a commit's SHA), the title and the state: {project, projectTitle, ref, title, state,
     * stateLabel, kind}.
     */
    _info() {
        if (this.content) return {project: '', projectTitle: '', ref: '', title: this.cs.title, state: null, stateLabel: '', kind: 'changes'}
        const cs = this.cs, pr = cs.pr
        const state = pr ? (pr.merged_at ? 'merged' : pr.draft && pr.state === 'open' ? 'draft' : pr.state) : null
        const ref = pr ? `#${pr.number}` : cs.commit ? shortSha(cs.headSha) : ''
        return {project: cs.repo, projectTitle: `${cs.owner}/${cs.repo}`, ref, title: cs.branch ? cs.branch.name : cs.title || this.label,
            state, stateLabel: STATE_LABELS[state] || '', kind: cs.branch ? 'branch' : this.target.type}
    }

    // ---- the card (inline)

    _card() {
        const cs = this.cs, $ = this.$
        // the header names the agent's content by its title: the card has its details only
        $('.mv-card-title').textContent = cs.content ? '' : cs.title || this.label
        $('.mv-card-title').hidden = !!cs.content
        const adds = cs.files.reduce((s, f) => s + (f.additions || 0), 0), dels = cs.files.reduce((s, f) => s + (f.deletions || 0), 0)
        const counted = cs.files.some((f) => f.additions != null)
        // the header has the number or the SHA (the reference): the card says who
        const what = cs.content ? '' : cs.pr ? (cs.pr.user?.login ? `by ${esc(cs.pr.user.login)}` : '')
            : cs.branch ? ''
                : cs.commit ? (cs.commit.author?.name ? `by ${esc(cs.commit.author.name)}` : '')
                    : esc(`${shortSha(cs.baseSha)}…${shortSha(cs.headSha)}`)
        const files = `${plural(cs.files.length, 'file')}${this.project ? '' : ' changed'}`
        $('.mv-card-meta').innerHTML = `${what ? `<span>${what}</span>` : ''}<span>${files}</span>${counted && !this.project ? `<span>${stat({additions: adds, deletions: dels})}</span>` : ''}`
        // the file the link names first, then the tree's order
        const shown = this.askedFile ? [this.order.find((f) => f.path === this.askedFile), ...this.order.filter((f) => f.path !== this.askedFile)] : this.order
        const listed = shown.length > CARD_FILES ? CARD_FILES - 1 : shown.length
        const rows = shown.slice(0, listed).map((f) => `
            <button type="button" class="mv-card-file st-${esc(f.status || 'none')}" data-file="${esc(f.path)}" title="${esc(f.path)}">
                ${fileIcon(f.path)}<span class="mv-name">${esc(baseName(f.path))}</span><span class="mv-dir">${esc(dirName(f.path))}</span>${this.project ? '' : stat(f)}
            </button>`)
        const more = shown.length - listed
        if (more > 0) rows.push(`<button type="button" class="mv-card-more">and ${plural(more, 'more file')}</button>`)
        $('.mv-card-files').innerHTML = rows.join('') || '<div class="mv-card-empty">No files</div>'
        $('.mv-card-open').lastElementChild.textContent = this.project ? 'Show the files' : 'Show the diff'
    }

    /** The card's button or a file of it: full screen where the chat has it, else the viewer here. */
    async _goFull(path) {
        if (path) this.askedFile = path
        if (!await this.host.fullscreen()) this.host.expandInline?.()
    }

    // ---- layout

    /** 'card', 'inline' or 'full' (the page decides from the chat's display mode and size). */
    setLayout(layout) {
        this.layout = layout
        const card = layout === 'card'
        this.$('.mv-card').hidden = !card
        this.$('.mv-ide').hidden = card
        if (!card) this._drawer(false)
        if (card && this.projectView) this.setProjectView(false)
        if (card || !this.cs) return
        if (!this.ideShown) this._showIde().catch((e) => this._fileError(null, e))
        // back from the card, where another file was tapped
        else if (this.askedFile && this.order[this.index]?.path !== this.askedFile) this.openFile(this.order.findIndex((f) => f.path === this.askedFile), 0, this.askedAt)
    }

    _drawer(open) {
        document.body.classList.toggle('drawer-open', open && narrow.matches)
    }

    async _showIde() {
        this.ideShown = true
        if (!this.monaco) {
            this._loading(true)
            this.monaco = await loadMonaco()
            await applyTheme(this.monaco, themeById(THEMES[this.theme]))
        }
        this._toolbar()
        if (this.askedDir) {
            this.tree.selectDir(this.askedDir)
            this._drawer(true)
        }
        let i = this.askedFile ? this.order.findIndex((f) => f.path === this.askedFile) : -1
        // a branch opens on its README, as GitHub shows a repository; a change set on its first file with a new side (a
        // deleted file shows only what went), else its first
        if (i < 0 && !this.askedDir) i = this.project ? this.order.findIndex((f) => /^readme(\.md)?$/i.test(f.path)) : Math.max(0, this.order.findIndex((f) => f.status !== 'removed'))
        if (i >= 0 && this.order[i]) await this.openFile(i, 0, this.askedAt)
        else this._message(this.order.length ? `Choose a file${narrow.matches ? '' : ' in the tree'}` : 'No files', this.order.length ? `<button type="button" class="btn mv-choose">${icons.menu}Files</button>` : '')
    }

    // ---- files

    /**
     * Shows file `i` of the order; `land`: -1 at its last difference; `at`: {line, startLine?, side?, select?} a line
     * of a side ('RIGHT' the new version, the default; 'LEFT' the old) to show, `select` it and the lines from
     * `startLine`, or a line of the new version.
     */
    async openFile(i, land = 0, at = null) {
        if (typeof at === 'number') at = at ? {line: at} : null
        const f = this.order[i]
        if (!f || !this.monaco) {
            if (f) this.askedFile = f.path
            return
        }
        this._disarm()
        this.index = i
        this.askedFile = f.path
        this.askedAt = null
        this.tree.select(f.path)
        this._toolbar()
        if (this.site) this.host.where?.(this._siteUrl(f.path))
        const id = ++this.fileId
        this.fileCtl?.abort()
        const {signal} = this.fileCtl = new AbortController()
        this._loading(true)
        const cs = this.cs, {owner, repo} = cs
        const read = (ref, path) => getFileContent(owner, repo, ref, path, {signal})
        // a file the pull request does not change, from its Project tree: on its own, as a branch's, against its head
        const unchanged = !this.project && !this.content && this._prOnly() && !this._listed(f.path)
        try {
            // the agent's text, else GitHub's, which the edits are against from then on
            const given = this.given.get(f.path)
            const [orig, mod] = given ? [{text: given.before ?? ''}, {text: given.after ?? ''}] : await Promise.all([
                this.project || unchanged || f.status === 'added' || !cs.baseSha ? {text: ''} : read(cs.baseSha, f.prevPath || f.path),
                f.status === 'removed' ? {text: ''} : read(cs.headSha, f.path),
            ])
            if (id !== this.fileId) return
            if (unchanged && !given) orig.text = mod.text
            if (orig.binary || mod.binary) return await this._binary(f, orig, mod, id)
            if (!given) this.given.set(f.path, {before: this.project || f.status === 'added' ? null : orig.text, after: f.status === 'removed' ? null : mod.text, prevPath: f.prevPath})
            if (this.edits.has(f.path)) mod.text = this.edits.get(f.path)
            if (this.project || (unchanged && this.projectView)) await this._showFile(f, mod, id, at)
            else await this._showDiff(f, orig, mod, id, land, at)
            if (id === this.fileId) this._tellContext()
        } catch (e) {
            if (id !== this.fileId || e?.name === 'AbortError') return
            this._fileError(f, e)
        }
        if (id === this.fileId) {
            this._loading(false)
            this._toolbar()
        }
    }

    _fileError(f, e) {
        this._loading(false)
        const d = describeError(e, f ? f.path : this.label, this.sign)
        this._message(esc(d.title), `<div class="dim small">${esc(d.text)}</div>${d.retry ? '<button type="button" class="btn mv-retry">Try again</button>' : ''}`)
    }

    async _binary(f, orig, mod, id) {
        const cs = this.cs
        if (isImagePath(f.path)) {
            const fig = async (c, label) => c?.blob
                ? `<figure><figcaption>${label} <span class="dim">${kb(c)}</span></figcaption><div class="img-box"><img src="${await dataUrl(c.blob)}" alt=""></div></figure>`
                : `<figure><figcaption>${label}</figcaption><div class="img-box empty dim">none</div></figure>`
            const sides = this.project ? [await fig(mod, esc(f.path))]
                : [await fig(orig.binary ? orig : null, shortSha(cs.baseSha) || '∅'), await fig(mod.binary ? mod : null, shortSha(cs.headSha))]
            if (id === this.fileId) this._message(`<div class="img-diff">${sides.join('')}</div>`)
        } else {
            this._message(`Binary file<div class="dim small">${this.project ? kb(mod) : `${kb(orig) || '∅'} → ${kb(mod) || '∅'}`}</div>`)
        }
        this._loading(false)
    }

    /** A pair of models for a file, highlighted; the models before go once the new ones show. */
    async _models(f, orig, mod) {
        const monaco = this.monaco
        const lang = await ensureLanguage(monaco, languageForPath(f.path, mod.text || orig.text))
        const uri = (side) => monaco.Uri.parse(`jd-${side}://${this.fileId}/${f.path.split('/').map(encodeURIComponent).join('/')}`)
        this.retired.push(...this.models)
        this.models = [monaco.editor.createModel(orig.text, lang, uri('a')), monaco.editor.createModel(mod.text, lang, uri('b'))]
        const [original, modified] = this.models, id = this.fileId
        modified.onDidChangeContent(() => this._edited(f, modified, () => id !== this.fileId || modified.isDisposed() ? null : original))
        return this.models
    }

    /** Whether the user may edit file `f`'s new side: it has one (a deleted file has not). */
    _editable(f) {
        return f.status !== 'removed'
    }

    /**
     * An edit of file `f`'s new side (`model`): kept as the user's text, or forgotten when it is what was given again.
     * A moment later (an applied change at once) the page hears the totals, and the side-by-side viewer's bands follow,
     * while `original()` is the file still shown.
     */
    _edited(f, model, original) {
        const text = model.getValue()
        if (text === this.given.get(f.path)?.after) this.edits.delete(f.path)
        else this.edits.set(f.path, text)
        this._toolbar()
        clearTimeout(this.editTimer)
        this.editTimer = setTimeout(async () => {
            this.host.edited?.(this.editTotals())
            const left = original()
            if (!left || this.shown !== 'sbs' || !this.sbs || this.sbs.right.getModel() !== model) return
            const changes = await this._diff(left, model)
            if (changes && original() && this.sbs.right.getModel() === model) {
                this.sbs.updateChanges(changes)
                this._toolbar()
            }
        }, this.applying ? 0 : EDIT_DIFF_MS)
    }

    /** The user's edits in all: {files, additions, deletions} against what was given. */
    editTotals() {
        let additions = 0, deletions = 0
        for (const [path, text] of this.edits) {
            const c = countLines(this.given.get(path)?.after ?? '', text)
            additions += c.additions
            deletions += c.deletions
        }
        return {files: this.edits.size, additions, deletions}
    }

    /** Applies change `i` of the view shown to the side `to` (an arrow; `append`: after its lines), as one step of Undo. */
    _apply(i, to, append) {
        const uni = this.shown === 'unified'
        const eds = uni ? {L: this.unified.getOriginalEditor(), R: this.unified.getModifiedEditor()} : {L: this.sbs.left, R: this.sbs.right}
        const changes = uni ? normalizeChanges(this.unified.getLineChanges()) : this.sbs.changes
        if (!changes[i]) return
        const edit = changeEdit(this.monaco, changes[i], to, {L: eds.L.getModel(), R: eds.R.getModel()}, {append})
        this.applying = true
        try {
            pushEdits(eds[to], [edit])
        } finally {
            this.applying = false
        }
    }

    /** The editor of the new side of the file shown, if it may be edited. */
    _newSide() {
        const f = this.order[this.index]
        if (!f || !this._editable(f)) return null
        return this.shown === 'sbs' ? this.sbs?.right : this.shown === 'unified' ? this.unified?.getModifiedEditor() : this.shown === 'file' ? this.fileEd : null
    }

    _undo() {
        const ed = this._newSide()
        if (!ed?.getModel()?.canUndo()) return
        ed.focus()
        ed.trigger('jetdiff', 'undo', null)
    }

    /**
     * The file's headers, each one line: {left, right} for the two sides, `one` for the unified view (both commits and the
     * path). The path is cut from its start where it does not fit (the page's CSS), so the file's name stays.
     */
    _labels(f) {
        const cs = this.cs, added = f.status === 'added', lock = this._editable(f) ? '' : icons.lock
        const path = (p) => `<span class="path"><bdi>${esc(p)}</bdi></span>`
        const tags = (f.prevPath ? path(f.path) : '') + (added ? '<span class="tag tag-add">new file</span>' : '')
        if (cs.content) {
            return {
                left: `${icons.lock}<span class="dim">Before</span>${path(f.prevPath || f.path)}`,
                right: `${lock}<span class="dim">${f.status === 'removed' ? 'Deleted' : 'After'}</span>${tags}`,
            }
        }
        const base = `<span class="sha">${added ? '∅' : shortSha(cs.baseSha) || '∅'}</span>`
        const head = f.status === 'removed' ? '<span class="sha">Deleted</span>'
            : `<span class="sha"${cs.pr && !cs.commit && !cs.range ? ' title="Head of the pull request"' : ''}>${shortSha(cs.headSha)}</span>`
        return {
            left: `${icons.lock}${base}${path(f.prevPath || f.path)}`,
            right: `${lock}${head}${tags}`,
            one: `${lock}${base}<span class="to">→</span>${head}${path(f.prevPath || f.path)}${tags}`,
        }
    }

    async _showDiff(f, orig, mod, id, land, at) {
        try {
            await this._showModels(f, orig, mod, id, land, at)
        } finally {
            this._retire()
        }
    }

    /**
     * Disposes the models replaced that no editor shows any more. A model disposed while an editor still shows it (the
     * view waits for the new file's diff before it swaps) leaves that editor without one, under its scroll and layout
     * events.
     */
    _retire() {
        const de = this.unified?.getModel()
        const shown = new Set([this.sbs?.left.getModel(), this.sbs?.right.getModel(), de?.original, de?.modified])
        this.retired = this.retired.filter((m) => {
            if (shown.has(m)) return true
            m.dispose()
            return false
        })
    }

    async _showModels(f, orig, mod, id, land, at) {
        const [original, modified] = await this._models(f, orig, mod)
        if (id !== this.fileId) return
        const labels = this._labels(f)
        const editable = this._editable(f)
        const unknown = this._unknownLines(f, mod.text)
        // an added or deleted file is one editor of its own lines in either view, as the side-by-side viewer shows it
        // (Monaco's unified diff of it against an empty side would show that side's one empty line as a change)
        if (this.view === 'sbs' || f.status === 'added' || f.status === 'removed') {
            const lines = (m) => m.getLineCount() - (m.getLineCount() > 1 && m.getLineContent(m.getLineCount()) === '' ? 1 : 0)
            const changes = f.status === 'added' && !this.edits.has(f.path) ? [{originalStartLineNumber: 0, originalEndLineNumber: 0, modifiedStartLineNumber: 1, modifiedEndLineNumber: lines(modified)}]
                : f.status === 'removed' ? [{originalStartLineNumber: 1, originalEndLineNumber: lines(original), modifiedStartLineNumber: 0, modifiedEndLineNumber: 0}]
                    : await this._diff(original, modified)
            if (id !== this.fileId) return
            if (!changes) return this._tooLarge(f)
            this._show('sbs')
            const sbs = this._sbs()
            if (this.unified) this._setDiffModels(this.unified, null)
            sbs.setUnknownLines(unknown)
            sbs.setModels(original, modified, changes, labels)
            sbs.setEditable(editable, false, APPLY_TITLES)
            if (at) this._place(at)
            else if (changes.length) sbs.goTo(land < 0 ? changes.length - 1 : 0)
        } else {
            this._show('unified')
            // the agent's content: one line, the file's path (its sides are the change, not commits)
            const content = this.cs.content
            // one line: the path (and, for a link, the two commits)
            this.$('.mv-uni-l').innerHTML = content ? `<span class="path"><bdi>${esc(f.path)}</bdi></span>${f.prevPath ? `<span class="dim">renamed from ${esc(f.prevPath)}</span>` : ''}` : labels.one
            this.$('.mv-uni-r').innerHTML = ''
            this.$('.mv-uni-r').hidden = true
            const de = this._unified()
            de.updateOptions({readOnly: !editable, domReadOnly: !editable, hideUnchangedRegions: this._hideUnchanged(!unknown)})
            this.uniEditable = editable
            this.uniOrigin.from = 'scroll'
            const updated = this._waitForDiff(de)
            this._setDiffModels(de, {original, modified})
            if (!await updated) return id === this.fileId && this._tooLarge(f)
            if (id !== this.fileId) return
            this._uniUnknown(unknown)
            const n = de.getLineChanges()?.length
            if (at) this._place(at)
            else if (n) this._uniGoTo(land < 0 ? n - 1 : 0)
        }
    }

    /** Monaco's folds of unchanged lines in the unified view, as Collapse Unchanged Fragments says, where `may`. */
    _hideUnchanged(may = !this.uniUnknown) {
        return {enabled: this.collapse && may, contextLineCount: 4, minimumLineCount: 2, revealLineCount: 20}
    }

    /**
     * The lines of file `f` not known, with `text` its new side now: a file of a patch shows only the lines of its
     * hunks, the rest empty. {ranges: [{L, R}], title} (0-based half-open, as UnchangedFolds.installFixed folds them),
     * the runs of each side paired in order (between hunks, a patch's sides have as many lines unchanged); null for a
     * file known whole. The lines past the last hunk count too, where the file likely goes on (sidesOf's `more`).
     */
    _unknownLines(f, text) {
        const g = this.given.get(f.path)
        if (!g?.known) return null
        // past the last hunk, Monaco's empty line after the last line break, where the file likely goes on
        const runs = (t, known) => {
            const out = [], n = textLines(t).length + (g.more && t.endsWith('\n') ? 1 : 0)
            let s = -1
            for (let i = 0; i <= n; i++) {
                const unknown = i < n && !known.has(i)
                if (unknown && s < 0) s = i
                else if (!unknown && s >= 0) {
                    out.push([s, i])
                    s = -1
                }
            }
            return out
        }
        const L = g.before === null ? [] : runs(g.before, g.known.before)
        const R = g.after === null ? [] : runs(text, text === g.after ? g.known.after : carryKnown(g.after, g.known.after, text))
        const ranges = Array.from({length: Math.max(L.length, R.length)}, (_, i) => ({L: L[i] || null, R: R[i] || null}))
        return ranges.length ? {ranges, title: 'Lines the patch does not show'} : null
    }

    /**
     * The unified view's lines not known (`unknown`, of the new side), hidden for good, a fold's wave in their place, as
     * the side-by-side viewer folds them (Monaco's own folds of unchanged lines are off for such a file).
     */
    _uniUnknown(unknown) {
        const ed = this.unified.getModifiedEditor(), {Range} = this.monaco
        const ranges = (unknown?.ranges || []).filter((r) => r.R)
        this.uniUnknown = !!ranges.length
        ed.setHiddenAreas(ranges.map((r) => new Range(r.R[0] + 1, 1, r.R[1], 1)), 'jd-unknown')
        // the old side's too: the unified view numbers its lines from the original editor's
        this.unified.getOriginalEditor().setHiddenAreas((unknown?.ranges || []).filter((r) => r.L).map((r) => new Range(r.L[0] + 1, 1, r.L[1], 1)), 'jd-unknown')
        ed.changeViewZones((acc) => {
            for (const z of this.uniZones || []) acc.removeZone(z)
            this.uniZones = ranges.map((r) => {
                const node = document.createElement('div'), margin = document.createElement('div')
                node.className = margin.className = 'sbs-fold fixed'
                margin.classList.add('sbs-fold-margin')
                node.title = margin.title = unknown.title
                return acc.addZone({afterLineNumber: r.R[0], heightInLines: 1, showInHiddenAreas: true, domNode: node, marginDomNode: margin})
            })
        })
    }

    _tooLarge(f) {
        this._message(`The diff of ${esc(f.path)} is too large to compute<div class="dim small">No result in ${(DIFF_TIME + DIFF_GRACE) / 1000} s</div>`)
    }

    /**
     * The editor of side `side` ('LEFT' or 'RIGHT') in the view shown, and the line of it that line `line` of that side
     * is at: the unified view shows the old side's changed lines in zones, so its old lines go to the new side's.
     */
    _sideAt(side, line) {
        if (this.shown === 'sbs') return {ed: side === 'LEFT' ? this.sbs.left : this.sbs.right, line}
        if (this.shown === 'file') return {ed: this.fileEd, line}
        if (this.shown !== 'unified') return {ed: null, line}
        const ed = this.unified.getModifiedEditor()
        if (side !== 'LEFT') return {ed, line}
        let shift = 0
        for (const c of normalizeChanges(this.unified.getLineChanges())) {
            if (line - 1 < c.l0) break
            if (line - 1 < c.l1) return {ed, line: Math.max(1, c.r0 + 1), inChange: true}
            shift = c.r1 - c.l1
        }
        return {ed, line: line + shift}
    }

    /** Shows the line or lines `at` names ({line, startLine?, side?, select?}): selected, or the caret on it. */
    _place(at) {
        const side = at.side === 'LEFT' ? 'LEFT' : 'RIGHT'
        const end = this._sideAt(side, at.line), start = this._sideAt(side, at.startLine || at.line)
        const ed = end.ed
        if (!ed?.getModel()) return
        const n = ed.getModel().getLineCount(), clamp = (l) => Math.max(1, Math.min(l, n))
        const a = clamp(start.line), b = clamp(end.line)
        if (at.select) {
            ed.setSelection(new this.monaco.Selection(a, 1, b, ed.getModel().getLineMaxColumn(b)))
            ed.revealLinesInCenter(a, b)
        } else {
            ed.setPosition({lineNumber: b, column: 1})
            ed.revealLineInCenter(b)
        }
    }

    async _showFile(f, c, id, at) {
        const monaco = this.monaco
        const lang = await ensureLanguage(monaco, languageForPath(f.path, c.text))
        if (id !== this.fileId) return
        const ed = this._fileEditor()
        const before = ed.getModel()
        const model = monaco.editor.createModel(c.text, lang, monaco.Uri.parse(`jd-f://${id}/${f.path.split('/').map(encodeURIComponent).join('/')}`))
        ed.setModel(model)
        before?.dispose()
        model.onDidChangeContent(() => this._edited(f, model, () => null))
        const editable = this._editable(f)
        ed.updateOptions({readOnly: !editable, domReadOnly: !editable})
        const cs = this.cs
        this.$('.mv-file-head').innerHTML = `${editable ? '' : icons.lock}<span class="sha">${shortSha(cs.headSha)}</span><span class="path"><bdi>${esc(f.path)}</bdi></span><span class="dim">${esc(cs.branch ? cs.branch.name : cs.pr.head.ref)}</span>`
            + (cs.branch ? '' : '<span class="tag tag-note">not changed</span>')
        this._show('file')
        if (at) this._place(at)
        else ed.setScrollPosition({scrollTop: 0, scrollLeft: 0})
    }

    /** A folder of a branch that GitHub listed in part: read as it opens. */
    async _readDir(dir) {
        const sha = this.lazyDirs.get(dir)
        try {
            const {files, dirs} = await getTreeFiles(this.cs.owner, this.cs.repo, sha, dir)
            for (const d of dirs) this.lazyDirs.set(d.path, d.sha)
            this.lazyDirs.delete(dir)
            if (this.projectView) {
                this.headTree.files = [...this.headTree.files, ...files]
                this._setFiles()
            } else {
                this.cs.files = [...this.cs.files, ...files]
                this.tree.setFiles(this.cs.files, {project: true, lazy: [...this.lazyDirs.keys()], label: `${this.cs.owner}/${this.cs.repo}`})
                this.order = this.tree.order
            }
            this.index = this.order.findIndex((f) => f.path === this.askedFile)
            this._toolbar()
        } catch {
            this.tree.folderFailed(dir)
        }
    }

    // ---- the views

    _show(view) {
        this.shown = view
        for (const v of ['sbs', 'uni', 'file', 'msg']) this.$(`.mv-view-${v}`).classList.toggle('active', v === {unified: 'uni'}[view] || v === view)
    }

    _message(html, actions = '') {
        this._show('msg')
        this.$('.mv-view-msg').innerHTML = `<div class="msg">${html}${actions ? `<div class="err-actions mv-msg-actions">${actions}</div>` : ''}</div>`
        this.$('.mv-retry')?.addEventListener('click', () => this.openFile(this.index))
        this.$('.mv-choose')?.addEventListener('click', () => this._drawer(true))
        this._toolbar()
    }

    _loading(on) {
        this.$('.mv-loading').classList.toggle('on', on)
    }

    _editorOptions() {
        return {
            readOnly: true, domReadOnly: true, automaticLayout: true, minimap: {enabled: false}, scrollBeyondLastLine: false,
            renderLineHighlight: 'none', roundedSelection: false, folding: false, stickyScroll: {enabled: false}, fontFamily: FONT, quickSuggestions: false,
            fontLigatures: false, fontSize: fontSize(), lineHeight: lineHeight(), contextmenu: false, hover: HOVER,
            occurrencesHighlight: 'off', selectionHighlight: false, matchBrackets: 'never', guides: {indentation: false},
            unicodeHighlight: {ambiguousCharacters: false, invisibleCharacters: false}, renderValidationDecorations: 'off',
            scrollbar: {useShadows: false, verticalScrollbarSize: 12, horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false},
        }
    }

    _sbs() {
        if (!this.sbs) {
            this.sbs = new SideBySideViewer(this.$('.mv-view-sbs'), this.monaco, {fontSize: fontSize(), lineHeight: lineHeight(), fontFamily: FONT})
            this.sbs.onMove = () => this._toolbar()
            this.sbs.onApply = (i, to, append) => this._apply(i, to, append)
            this.sbs.setOptions({collapse: this.collapse})
            for (const ed of [this.sbs.left, this.sbs.right]) this._follow(ed)
        }
        return this.sbs
    }

    /** The user's place in `ed` goes to the chat, as it moves. */
    _follow(ed) {
        ed.onDidChangeCursorSelection(() => this._tellContext())
        ed.onDidFocusEditorText(() => { this.lastEd = ed })
    }

    _unified() {
        if (!this.unified) {
            const de = this.unified = this.monaco.editor.createDiffEditor(this.$('.mv-uni-ed'), {
                ...this._editorOptions(),
                renderSideBySide: false, useInlineViewWhenSpaceIsLimited: false, enableSplitViewResizing: false, originalEditable: false,
                renderIndicators: true, renderMarginRevertIcon: false, renderGutterMenu: false, lineDecorationsWidth: 14,
                renderOverviewRuler: !narrow.matches, maxComputationTime: DIFF_TIME,
                // IntelliJ's context and fewest lines folded, as the side-by-side viewer folds them (folding.js)
                hideUnchangedRegions: this._hideUnchanged(),
            })
            // the unified view's Revert arrows (main.js's), into the new side when it may be edited
            this.uniArrows = new DiffArrows(this.monaco, de, (i, to, append) => this._apply(i, to, append))
            de.getModifiedEditor().onDidScrollChange(() => this._toolbar())
            de.onDidUpdateDiff(() => {
                this.uniArrows.update(normalizeChanges(de.getLineChanges()), {targets: {L: false, R: !!this.uniEditable}, titles: APPLY_TITLES, inline: true})
                this._toolbar()
            })
            this.uniOrigin = new StepOrigin(this.monaco, [de.getOriginalEditor(), de.getModifiedEditor()], () => this._toolbar())
            fullWidthSelection(this.monaco, de.getModifiedEditor())
            this._follow(de.getModifiedEditor())
        }
        return this.unified
    }

    _fileEditor() {
        if (!this.fileEd) {
            this.fileEd = this.monaco.editor.create(this.$('.mv-file-ed'), {...this._editorOptions(), lineNumbers: 'on', lineDecorationsWidth: 14})
            this._follow(this.fileEd)
        }
        return this.fileEd
    }

    /**
     * Shows a pair of models in a diff editor (null for none) through a view model of its own, disposed when the next pair
     * shows (main.js setDiffModels: Monaco 0.52 never disposes the view model setModel makes).
     */
    _setDiffModels(de, models) {
        const vm = models && de.createViewModel(models)
        de.setModel(vm)
        de._jdModel?.dispose()
        de._jdModel = vm
    }

    /** Resolves true on the diff editor's next diff (not the empty one a new pair starts with), false when none came in time. */
    _waitForDiff(de) {
        return new Promise((resolve) => {
            const d = de.onDidUpdateDiff(() => {
                if (!de.getLineChanges()) return
                d.dispose()
                clearTimeout(t)
                resolve(true)
            })
            const t = setTimeout(() => { d.dispose(); resolve(false) }, DIFF_TIME + DIFF_GRACE)
        })
    }

    /**
     * Line changes from Monaco's diff (VS Code's), from a diff editor never shown; null when it gave no answer. One at a
     * time: a file opened while an edit's diff runs waits for it.
     */
    _diff(original, modified) {
        return (this.diffing = (this.diffing || Promise.resolve()).catch(() => null).then(() => this._diffNow(original, modified)))
    }

    async _diffNow(original, modified) {
        if (original.isDisposed() || modified.isDisposed()) return null
        if (!this.differ) {
            const el = document.createElement('div')
            el.style.cssText = 'position:absolute;left:-10000px;top:0;width:800px;height:400px;visibility:hidden'
            document.body.appendChild(el)
            this.differ = this.monaco.editor.createDiffEditor(el, {readOnly: true, renderSideBySide: true, maxComputationTime: DIFF_TIME, automaticLayout: false})
        }
        const updated = this._waitForDiff(this.differ)
        this._setDiffModels(this.differ, {original, modified})
        const ok = await updated
        const changes = ok ? this.differ.getLineChanges() || [] : null
        this._setDiffModels(this.differ, null)
        return changes
    }

    /** The side-by-side viewer or the unified one; the file shown again in it, at the same difference. */
    setView(view) {
        if (view === this.view) return
        this.view = view
        this._reopen()
    }

    setCollapse(on) {
        this.collapse = on
        this.sbs?.setOptions({collapse: on})
        this.unified?.updateOptions({hideUnchangedRegions: this._hideUnchanged()})
        this._toolbar()
    }

    _reopen() {
        if (this.index >= 0 && this.monaco) this.openFile(this.index, 0, this._caretLine())
        else this._toolbar()
    }

    /** The line of the new version the user is at, to show the file again there. */
    _caretLine() {
        const ed = this.shown === 'sbs' ? this.sbs?.right : this.shown === 'unified' ? this.unified?.getModifiedEditor() : this.shown === 'file' ? this.fileEd : null
        return ed?.getModel() ? ed.getPosition()?.lineNumber || 0 : 0
    }

    /** The chat's theme changed: IntelliJ's of the same kind, the file highlighted again in it. */
    async setTheme(kind) {
        if (kind === this.theme || !THEMES[kind]) return
        this.theme = kind
        const theme = themeById(THEMES[kind])
        applyThemeCss(theme)
        if (!this.monaco) return
        await applyTheme(this.monaco, theme)
        this.sbs?.draw()
        // the models keep the old theme's tokens until shown again
        if (this.index >= 0) this.openFile(this.index, 0, this._caretLine())
    }

    // ---- steps

    _uniChanges() { return normalizeChanges(this.unified?.getLineChanges()) }

    _uniStepIndex(dir) {
        const changes = this._uniChanges()
        if (!changes.length) return -1
        const {from, editor} = this.uniOrigin
        const de = this.unified
        let i
        if (from === 'step') i = this.uniCur + dir
        else if (from === 'caret' && editor.getModel()) i = changeFrom(changes, editor === de.getOriginalEditor() ? 'L' : 'R', editor.getPosition().lineNumber - 1, dir)
        else {
            const ed = de.getModifiedEditor(), top = ed.getScrollTop()
            // the diff editor can have its pair while its new side's editor has none yet (a scroll on the way in)
            if (!ed.getModel()) return -1
            i = changeFrom(changes, 'R', top < 1 && dir > 0 ? -1 : lineAt(ed, top + ed.getLayoutInfo().height / 2), dir)
        }
        return i >= 0 && i < changes.length ? i : -1
    }

    _uniGoTo(i) {
        const c = this._uniChanges()[i]
        if (!c) return
        const ed = this.unified.getModifiedEditor()
        this.uniCur = i
        this.uniOrigin.step(() => {
            ed.setPosition({lineNumber: caretLine(ed, c, 'R'), column: 1})
            ed.setScrollPosition({scrollTop: centredTop(ed, c, 'R', lineHeight()), scrollLeft: 0})
        })
        this._toolbar()
    }

    _diffInfo() {
        if (this.shown === 'sbs' && this.sbs) {
            const v = this.sbs
            return {count: v.count, prev: v.canStep(-1), next: v.canStep(1)}
        }
        if (this.shown === 'unified' && this.unified?.getModel()) {
            return {count: this.unified.getLineChanges()?.length || 0, prev: this._uniStepIndex(-1) >= 0, next: this._uniStepIndex(1) >= 0}
        }
        return {count: 0, prev: false, next: false}
    }

    /** Next (1) or previous (-1) difference; past the last, a tip, and a press again goes on into the next file, as in the IDE. */
    step(dir) {
        if (this.project || this.$('.mv-loading').classList.contains('on')) return
        const again = this.stepTip?.dir === dir
        this._disarm()
        if (again) return this.stepFile(dir, true)
        let moved = false
        if (this.shown === 'sbs') moved = this.sbs.step(dir, false)
        else if (this.shown === 'unified') {
            const i = this._uniStepIndex(dir)
            moved = i >= 0
            if (moved) this._uniGoTo(i)
        }
        if (!moved) {
            const more = this._fileStep(dir) >= 0
            const ed = this.shown === 'sbs' ? this.sbs.caretEditor : this.shown === 'unified' ? this.unified.getModifiedEditor() : null
            const btn = this.$(dir > 0 ? '.mv-next-diff' : '.mv-prev-diff').getBoundingClientRect()
            const {x, y} = ed?.getModel() ? caretPoint(ed) : {x: btn.left + btn.width / 2, y: btn.bottom}
            this.stepTip = {dir: more ? dir : 0, hide: pointTip(x, y, more ? `Press again to go to the ${dir > 0 ? 'next' : 'previous'} file` : 'No more differences')}
        }
        this._toolbar()
    }

    _disarm() {
        this.stepTip?.hide()
        this.stepTip = null
    }

    /** The next (1) or previous (-1) file; `land` from a step: at its first difference going on, its last going back. */
    stepFile(dir, land = false) {
        const i = this._fileStep(dir)
        if (i >= 0) this.openFile(i, land ? dir : 0)
    }

    _key(e) {
        // Save: the edits are kept as typed, and the agent applies them; not the browser's Save Page
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') return e.preventDefault()
        if (this.layout === 'card' || !this.cs) return
        if (e.key === 'F7') {
            e.preventDefault()
            if (!(e.repeat && this.stepTip)) this.step(e.shiftKey ? -1 : 1)
        } else if (isFileKey(e)) {
            e.preventDefault()
            this.stepFile(e.key === 'ArrowRight' ? 1 : -1)
        } else if (e.key === 'Escape') {
            this._drawer(false)
        } else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) this._disarm()
    }

    _toolbar() {
        const $ = this.$, d = this._diffInfo(), loading = $('.mv-loading').classList.contains('on')
        const first = this._fileStep(-1) < 0, last = this._fileStep(1) < 0
        $('.mv-prev-diff').disabled = !d.prev && first
        $('.mv-next-diff').disabled = !d.next && last
        $('.mv-prev-file').disabled = first
        $('.mv-next-file').disabled = last
        const steps = this.projectView ? this.order.filter((f) => this._inChanges(f)) : this.order, at = steps.indexOf(this.order[this.index])
        $('.mv-pos').textContent = steps.length && at >= 0 ? `${at + 1}/${steps.length}` : ''
        $('.mv-diff-count').textContent = loading || !['sbs', 'unified'].includes(this.shown) ? '' : d.count === 0 ? 'No differences' : plural(d.count, 'difference')
        $('.mv-sbs-btn').classList.toggle('on', this.view === 'sbs')
        $('.mv-uni-btn').classList.toggle('on', this.view === 'unified')
        $('.mv-fold').classList.toggle('on', this.collapse)
        $('.mv-undo').disabled = !this._newSide()?.getModel()?.canUndo()
    }

    // ---- the agent's view of it (js/mcp-tools.js)

    /** The editor the user is in, of the view shown: the one they last typed or clicked in, else the new side. */
    _userEditor() {
        const eds = this.shown === 'sbs' && this.sbs ? [this.sbs.right, this.sbs.left] : this.shown === 'unified' && this.unified ? [this.unified.getModifiedEditor()]
            : this.shown === 'file' && this.fileEd ? [this.fileEd] : []
        const ed = eds.includes(this.lastEd) ? this.lastEd : eds[0]
        return ed?.getModel() ? ed : null
    }

    /** Where the user is in the file shown: {path, side, line, selection?: {startLine, endLine, text}}, or null. */
    where() {
        const f = this.order[this.index], ed = this._userEditor()
        if (!f || !ed || this.layout === 'card') return null
        const sel = ed.getSelection()
        const out = {path: f.path, side: this.sbs && ed === this.sbs.left ? 'LEFT' : 'RIGHT', line: sel.positionLineNumber}
        if (!sel.isEmpty()) out.selection = {startLine: sel.startLineNumber, endLine: sel.endLineNumber, text: ed.getModel().getValueInRange(sel)}
        return out
    }

    /** Tells the chat where the user is (host.context), a moment after they stop moving, when that changed. */
    _tellContext() {
        if (!this.host.context) return
        clearTimeout(this.contextTimer)
        this.contextTimer = setTimeout(() => {
            const w = this.where()
            if (!w) return
            const lines = w.selection ? `lines ${w.selection.startLine}–${w.selection.endLine} selected` : `line ${w.line}`
            let text = `In jetdiff, the user is at ${w.path}, ${lines} of the ${w.side === 'LEFT' ? 'old' : 'new'} side.`
            if (w.selection) text += `\n\n${w.selection.text.length > 2000 ? w.selection.text.slice(0, 2000) + '\n[cut: the rest with jetdiff_get_view]' : w.selection.text}`
            if (text === this.contextSent) return
            this.contextSent = text
            this.host.context(text)
        }, 500)
    }

    /** What the view shows: {title, source, kind, files, filesMore, shown, place}. */
    async viewState() {
        await this.ready
        const files = this.order.slice(0, 300).map((f) => ({path: f.path, ...this.project ? {} : {status: f.status}, ...f.prevPath ? {prevPath: f.prevPath} : {},
            ...this.edits.has(f.path) ? {edited: true} : {}}))
        const kind = this._info().kind
        return {title: this.cs.title || this.label, source: this.content ? 'the content you gave open_in_jetdiff' : this.site.href, kind: kind === 'pr' ? 'pull request' : kind,
            files, filesMore: Math.max(0, this.order.length - files.length), edits: this.editTotals(),
            shown: this.layout === 'card' ? null : this.order[this.index]?.path || null, place: this.where()}
    }

    /** Shows file `path` at `line` ({line, startLine?, side?}: lines from `startLine` selected); on the card, once opened. */
    async show({path, line, startLine, side}) {
        await this.ready
        const i = this.order.findIndex((f) => f.path === path)
        if (i < 0) throw new Error(`${path} is not in the view; its files are ${this.order.slice(0, 20).map((f) => f.path).join(', ')}${this.order.length > 20 ? ', …' : ''}`)
        const at = line ? {line, startLine, side, select: !!startLine} : null
        this.askedFile = path
        this.askedAt = at
        if (this.layout === 'card') {
            this._card()
            return 'card'
        }
        if (!this.monaco || !this.ideShown) return 'later'
        if (i === this.index && this.shown !== 'msg' && !this.$('.mv-loading').classList.contains('on')) {
            this.askedAt = null
            if (at) this._place(at)
        } else await this.openFile(i, 0, at)
        return 'shown'
    }

    /**
     * The user's edits: {patch (a unified diff against what was given), files, additions, deletions, takenBack: [{path,
     * line, endLine}] (the given changes they took back: lines of the given new side)}. `read`: the agent has them now.
     */
    async editsReport({read = true} = {}) {
        await this.ready
        const parts = [], back = []
        let loose = false
        const order = [...this.edits.keys()].sort((a, b) => this.order.findIndex((f) => f.path === a) - this.order.findIndex((f) => f.path === b))
        for (const path of order) {
            const text = this.edits.get(path), g = this.given.get(path)
            const part = fileDiff(path, g.after, text, {known: g.known?.after})
            parts.push(part)
            // a hunk with no context after it, where the lines after it are not known (a patch did not show them): git
            // apply and patch take one for the end of the file, unless told otherwise
            if (g.known && part) {
                const n = textLines(g.after).length
                for (const h of parsePatch(part)[0].hunks) {
                    const lines = h.lines.filter((l) => l[0] !== '\\')
                    if (lines.at(-1)?.[0] !== ' ' && h.oldStart - (h.oldLines ? 1 : 0) + h.oldLines < n) loose = true
                }
            }
            if (g.before === null) {
                if (!text) back.push({path, line: 1, endLine: textLines(g.after).length})
            } else for (const c of takenBack(g.before, g.after, text)) back.push({path, line: c.b0 + 1, endLine: c.b1})
        }
        if (read) this.editsRead = new Map(this.edits)
        return {patch: parts.join(''), ...this.editTotals(), takenBack: back, loose}
    }

    /**
     * The agent's new version of files of its content ({title?, files?: [{path, after?}], patch?, force?}), shown as
     * the change from what the user has of them (their edits included) to it: the user's text becomes the old side, the
     * agent's the new one, and their edits of those files are taken in. Refused, {refused: [paths]}, when the user edited
     * those files since the agent last read the edits, unless `force`. Else {files: [{path, status, additions, deletions}]}.
     */
    async update({title, files = [], patch, force = false}) {
        await this.ready
        if (!this.content) throw new Error('This view shows a GitHub link: jetdiff_update changes content you gave. Call open_in_jetdiff with files or a patch for a new view.')
        const current = (path) => this.edits.has(path) ? this.edits.get(path) : this.given.has(path) ? this.given.get(path).after : undefined
        const missing = (path) => new Error(`${path} is not in the view (its files: ${this.order.slice(0, 20).map((f) => f.path).join(', ')}${this.order.length > 20 ? ', …' : ''}); a new file comes as one with no old side`)
        const next = new Map()
        if (patch) {
            let parsed
            try {
                parsed = parsePatch(patch)
            } catch (e) {
                throw new Error(`The patch cannot be read: ${e.message}`)
            }
            for (const p of parsed) {
                const from = p.status === 'added' ? null : current(p.prevPath)
                if (from === undefined) throw missing(p.prevPath)
                if (from === null && p.status !== 'added') throw new Error(`${p.prevPath} is deleted in the view: the patch cannot change it`)
                let after = null
                try {
                    if (p.status !== 'removed') after = applyHunks(from ?? '', p, {wild: !!this.given.get(p.prevPath)?.known})
                } catch (e) {
                    throw new Error(`${e.message}. A patch applies to the file as the user has it now, their edits included (jetdiff_get_edits).`)
                }
                next.set(p.path, {from: p.status === 'added' ? p.path : p.prevPath, before: from, after})
            }
        }
        for (const f of files) {
            const before = current(f.path) ?? null, after = typeof f.after === 'string' ? f.after : null
            if (before === null && after === null) throw missing(f.path)
            next.set(f.path, {from: f.path, before, after})
        }
        if (!next.size) throw new Error('Nothing to update: give files or a patch.')
        const refused = [...next.values()].map((n) => n.from).filter((p) => this.edits.has(p) && this.edits.get(p) !== this.editsRead.get(p))
        if (refused.length && !force) return {refused}
        for (const [path, n] of next) {
            const g = this.given.get(n.from)
            let known
            if (g?.known && n.before !== null) {
                const before = carryKnown(g.after ?? '', g.known.after, n.before)
                known = {before, after: n.after === null ? new Set() : carryKnown(n.before, before, n.after)}
            }
            for (const p of new Set([n.from, path])) {
                this.given.delete(p)
                this.edits.delete(p)
                this.editsRead.delete(p)
            }
            this.given.set(path, {before: n.before, after: n.after, known, more: known && g.more, prevPath: n.from !== path ? n.from : undefined})
        }
        const status = (g) => g.before === null ? 'added' : g.after === null ? 'removed' : g.prevPath ? 'renamed' : 'modified'
        const gone = new Set([...next.values()].map((n) => n.from))
        const entries = [...next.keys()].map((p) => this._fileEntry(p, status(this.given.get(p)), this.given.get(p).prevPath))
        this.cs.files = [...this.cs.files.filter((f) => !next.has(f.path) && !gone.has(f.path)), ...entries]
        if (title) this.content.title = this.cs.title = title
        const shown = this.order[this.index]?.path
        this._setFiles()
        this.host.info?.(this._info())
        this.host.edited?.(this.editTotals())
        const open = next.has(shown) ? shown : this.order.find((f) => next.has(f.path))?.path
        this.index = this.order.findIndex((f) => f.path === shown)
        this.askedFile = open
        this.askedAt = null
        this._card()
        if (this.layout !== 'card' && this.monaco && this.ideShown) await this.openFile(this.order.findIndex((f) => f.path === open))
        else this._toolbar()
        return {files: entries.map((f) => ({path: f.path, status: f.status, additions: f.additions, deletions: f.deletions}))}
    }

    /**
     * The message for the chat's agent about the user's edits, under `limit` characters: what they edited, and the diff
     * when it fits (the edits then count as read), else where to read it. Null with no edits.
     */
    async editsMessage(limit = 8000) {
        const r = await this.editsReport({read: false})
        if (!r.files) return null
        const names = [...this.edits.keys()].map((p) => baseName(p))
        const whose = this.content ? 'your changes' : 'the changes'
        const n = r.takenBack.length
        const head = `I edited ${plural(r.files, 'file')}${this.content ? '' : ` of ${this.label}`} in jetdiff (+${r.additions} −${r.deletions})`
            + `${n ? `, and took back ${n === 1 ? `one of ${whose}` : `${n} of ${whose}`}` : ''}.`
        const fence = '`'.repeat(Math.max(3, ...(r.patch.match(/`{3,}/g) || []).map((s) => s.length + 1)))
        const full = `${head}\n\n${fence}diff\n${r.patch}${fence}`
        if (full.length <= limit) {
            this.editsRead = new Map(this.edits)
            return full
        }
        return `${head} The diff is too long for this message (${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}): read it with the jetdiff_get_edits tool.`
    }

    // ---- links

    /** This place on jetdiff.com: the link's target, at the file shown. */
    _siteUrl(path) {
        const p = targetToParams(this.target)
        if (path) p.set('file', path)
        return `${this.site.origin}/?${p.toString().replace(/%2F/gi, '/')}`
    }

    _githubUrl() {
        const cs = this.cs, f = this.order[this.index]
        const segs = (s) => s.split('/').map(encodeURIComponent).join('/')
        if (cs.branch && f) return `https://github.com/${cs.owner}/${cs.repo}/blob/${segs(cs.branch.name)}/${segs(f.path)}`
        return /^https:\/\/github\.com\//.test(cs.htmlUrl || '') ? cs.htmlUrl : `https://github.com/${cs.owner}/${cs.repo}`
    }

    dispose() {
        setTransport(null)
        this.ctl?.abort()
        this.fileCtl?.abort()
        window.removeEventListener('keydown', this.onKey, true)
        clearTimeout(this.editTimer)
        clearTimeout(this.contextTimer)
        this.cardObs.disconnect()
        this.sbs?.dispose()
        this.unified?.dispose()
        this.differ?.dispose()
        this.fileEd?.dispose()
        for (const m of [...this.models, ...this.retired]) m.dispose()
        this.root.innerHTML = ''
        this.bar?.replaceChildren()
    }
}
