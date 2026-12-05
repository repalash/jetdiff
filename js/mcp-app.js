// jetdiff's viewer inside a chat: what the MCP App's page (mcp/app.html, the ui:// page of the open_in_jetdiff tool)
// draws in the chat's own sandbox, with no frame of jetdiff.com. The page loads this module and the libraries from this
// site (its resourceDomains) and talks to the chat; this module reads GitHub from the browser (its connectDomains) and
// draws the rest with jetdiff's own modules: the changed files (tree.js), the side-by-side viewer (sbs.js) or Monaco's
// unified diff, and a branch's files on their own. Read-only: editing, the Log, the Timeline, sign-in and the offline app
// stay on jetdiff.com, which a button opens at the same place.
//
// Inline on a phone, the chat scrolls on a vertical swipe and caps the view's height, so the view is a card there: what
// the link opened, its files, and the diff in full screen. Elsewhere it is the viewer itself.
import {getFileContent, getRepo, getTreeFiles, GitHubError, loadChangeSet, paramsToTarget, resolveBranchSpec, targetToParams} from './github.js'
import {labelForTarget} from './targets.js'
import {applyTheme, applyThemeCss, ensureLanguage, fullWidthSelection, HOVER, languageForPath, loadMonaco, themeById} from './editor.js'
import {SideBySideViewer} from './sbs.js'
import {FileTree} from './tree.js'
import {fileIcon, icons, isImagePath} from './icons.js'
import {caretLine, caretPoint, centredTop, changeFrom, normalizeChanges, StepOrigin} from './steps.js'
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
// the files a card lists before "and n more"
const CARD_FILES = 5
const STATE_LABELS = {open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed'}

/** An error the page shows as it says: a title, what happened, and maybe what to do. */
export class ViewError extends Error {
    constructor(title, message, {hint = '', retry = false} = {}) {
        super(message)
        this.title = title
        this.hint = hint
        this.retry = retry
    }
}

/** What went wrong, for the page's notice: {title, text, hint, retry}. `label` names what was opened. */
export function describeError(e, label = 'this') {
    if (e instanceof ViewError) return {title: e.title, text: e.message, hint: e.hint, retry: e.retry}
    if (e instanceof GitHubError) {
        if (e.retryAt || /rate limit/i.test(e.message)) {
            const at = e.retryAt ? new Date(e.retryAt).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : ''
            return {title: 'GitHub\'s limit for this hour is used up',
                text: `Inside the chat, jetdiff reads GitHub without signing in, which GitHub allows 60 times an hour from your network${at ? `: again from ${at}` : ''}.`,
                hint: 'On jetdiff.com you can sign in with GitHub, which has a much higher limit.', retry: true}
        }
        if (e.status === 404 || e.status === 403) {
            return {title: `jetdiff cannot read ${label}`,
                text: `${e.message.replace(/: sign in or add a GitHub token$/, '')}. Inside the chat, jetdiff reads GitHub without signing in, so it shows public repositories only.`,
                hint: 'jetdiff.com opens private repositories once you sign in there.'}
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
 * The viewer in `root`, for the jetdiff link `url` (the tool's result). `theme`: 'dark' or 'light'; `layout`: 'card',
 * 'inline' or 'full'. `host`: what the page does for it: openLink(url), fullscreen() (a promise of whether the chat went
 * full screen), info({title, label, state, kind}) for the page's header, where(url) (where the viewer is, for Open on
 * jetdiff.com) and cardHeight(px).
 */
export function mountViewer(root, {url, theme = 'dark', layout = 'inline', host}) {
    return new Viewer(root, {url, theme, layout, host})
}

class Viewer {
    constructor(root, {url, theme, layout, host}) {
        const link = new URL(url)
        this.site = link
        this.params = link.searchParams
        this.target = paramsToTarget(this.params)
        this.label = this.target ? labelForTarget(this.target) : 'this link'
        this.host = host
        this.theme = theme
        this.layout = layout
        this.cs = null
        this.order = []
        this.index = -1
        this.fileId = 0
        this.models = []
        this.view = narrow.matches ? 'unified' : 'sbs'
        this.collapse = false
        this.stepTip = null
        this.uniCur = -1
        this.root = root
        root.innerHTML = this._html()
        this.$ = (sel) => root.querySelector(sel)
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
                        <span class="spacer"></span>
                        <button type="button" class="tb-btn only-mobile mv-drawer-close" title="Close">${icons.close}</button>
                    </div>
                    <div class="side-tools">
                        <button type="button" class="tb-btn mv-expand" title="Expand All">${icons.expand}</button>
                        <button type="button" class="tb-btn mv-collapse-all" title="Collapse All">${icons.collapse}</button>
                        <span class="spacer"></span>
                        <span class="viewed-count mv-count"></span>
                    </div>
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
        on('.mv-expand', () => this.tree.collapseAll(false))
        on('.mv-collapse-all', () => this.tree.collapseAll(true))
        on('.mv-prev-diff', () => this.step(-1))
        on('.mv-next-diff', () => this.step(1))
        on('.mv-prev-file', () => this.stepFile(-1))
        on('.mv-next-file', () => this.stepFile(1))
        on('.mv-sbs-btn', () => this.setView('sbs'))
        on('.mv-uni-btn', () => this.setView('unified'))
        on('.mv-fold', () => this.setCollapse(!this.collapse))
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

    /** Reads what the link names and shows it; rejects with what went wrong (describeError). */
    async load() {
        if (!this.target || this.target.type === 'folder') {
            throw new ViewError('This link opens nothing', 'jetdiff opens a GitHub pull request, commit, compare, branch, folder, file or repository here.')
        }
        this.ctl?.abort()
        const {signal} = this.ctl = new AbortController()
        const {cs, path} = await this._changeSet(this.target, signal)
        this.cs = cs
        this.project = !!cs.branch
        this.tree.setFiles(cs.files, {project: this.project, lazy: (cs.lazyDirs || []).map((d) => d.path), label: this.project ? `${cs.owner}/${cs.repo}` : '', marks: false})
        this.order = this.tree.order
        this.lazyDirs = new Map((cs.lazyDirs || []).map((d) => [d.path, d.sha]))
        const asked = this.params.get('file') || path
        this.askedFile = asked && (this.order.some((f) => f.path === asked) ? asked : null)
        this.askedDir = !this.askedFile && path && this.tree.hasDir(path) ? path : null
        this.askedLine = this.askedFile && +this.params.get('line') || 0
        this.host.info?.(this._info())
        this._card()
        this.$('.mv-side-title').textContent = this.project ? 'Project' : 'Changes'
        this.$('.mv-count').textContent = this.project ? '' : plural(cs.files.length, 'file')
        this.$('.mv-modes').hidden = this.project
        this.$('.mv-fold').hidden = this.project
        this.$('.mv-prev-diff').hidden = this.project
        this.$('.mv-next-diff').hidden = this.project
        this.$('.mv-diff-count').hidden = this.project
        this.ideShown = false
        if (this.layout !== 'card') await this._showIde()
    }

    /** The change set of a target: a repository, or a GitHub tree or blob path, is its branch first ({cs, path?}). */
    async _changeSet(t, signal) {
        if (t.type !== 'branch' || t.branch) return {cs: await loadChangeSet(t, {signal})}
        const r = t.kind === 'repo' ? {branch: (await getRepo(t.owner, t.repo, {signal})).default_branch}
            : await resolveBranchSpec(t.owner, t.repo, t.spec)
        if (!r) throw new ViewError('This link opens nothing', `${t.owner}/${t.repo} has no branch that ${t.spec} starts with: jetdiff opens a branch from a GitHub ${t.kind} link (not a tag or a commit yet).`)
        return {cs: await loadChangeSet({type: 'branch', owner: t.owner, repo: t.repo, branch: r.branch}, {signal}), path: r.path}
    }

    /** What the page's header says: {title, label, state, kind}. */
    _info() {
        const cs = this.cs, pr = cs.pr
        const state = pr ? (pr.merged_at ? 'merged' : pr.draft && pr.state === 'open' ? 'draft' : pr.state) : null
        const label = cs.branch ? `${cs.owner}/${cs.repo}:${cs.branch.name}` : this.label
        return {title: cs.title || label, label, state, stateLabel: STATE_LABELS[state] || '', kind: cs.branch ? 'branch' : this.target.type}
    }

    // ---- the card (inline on a phone)

    _card() {
        const cs = this.cs, $ = this.$
        $('.mv-card-title').textContent = cs.title || this.label
        const adds = cs.files.reduce((s, f) => s + (f.additions || 0), 0), dels = cs.files.reduce((s, f) => s + (f.deletions || 0), 0)
        const counted = cs.files.some((f) => f.additions != null)
        const what = cs.pr ? `#${cs.pr.number}${cs.pr.user?.login ? ` by ${esc(cs.pr.user.login)}` : ''}`
            : cs.branch ? `${icons.branch}${esc(cs.branch.name)}`
                : cs.commit ? `<span class="mv-sha">${shortSha(cs.headSha)}</span>${cs.commit.author?.name ? ` by ${esc(cs.commit.author.name)}` : ''}`
                    : esc(`${shortSha(cs.baseSha)}…${shortSha(cs.headSha)}`)
        const files = `${plural(cs.files.length, 'file')}${this.project ? '' : ' changed'}`
        $('.mv-card-meta').innerHTML = `<span>${what}</span><span>${files}</span>${counted && !this.project ? `<span>${stat({additions: adds, deletions: dels})}</span>` : ''}`
        // the file the link names first, then the tree's order
        const shown = this.askedFile ? [this.order.find((f) => f.path === this.askedFile), ...this.order.filter((f) => f.path !== this.askedFile)] : this.order
        const rows = shown.slice(0, CARD_FILES).map((f) => `
            <button type="button" class="mv-card-file st-${esc(f.status || 'none')}" data-file="${esc(f.path)}" title="${esc(f.path)}">
                ${fileIcon(f.path)}<span class="mv-name">${esc(baseName(f.path))}</span><span class="mv-dir">${esc(dirName(f.path))}</span>${this.project ? '' : stat(f)}
            </button>`)
        const more = shown.length - CARD_FILES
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
        if (card || !this.cs) return
        if (!this.ideShown) this._showIde().catch((e) => this._fileError(null, e))
        // back from the card, where another file was tapped
        else if (this.askedFile && this.order[this.index]?.path !== this.askedFile) this.openFile(this.order.findIndex((f) => f.path === this.askedFile))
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
        // a branch opens on its README, as GitHub shows a repository; a change set on its first file
        if (i < 0 && !this.askedDir) i = this.project ? this.order.findIndex((f) => /^readme(\.md)?$/i.test(f.path)) : 0
        if (i >= 0 && this.order[i]) await this.openFile(i, 0, this.askedLine)
        else this._message(this.order.length ? `Choose a file${narrow.matches ? '' : ' in the tree'}` : 'No files', this.order.length ? `<button type="button" class="btn mv-choose">${icons.menu}Files</button>` : '')
    }

    // ---- files

    /** Shows file `i` of the order; `land`: -1 at its last difference; `line`: at that line of the new version. */
    async openFile(i, land = 0, line = 0) {
        const f = this.order[i]
        if (!f || !this.monaco) {
            if (f) this.askedFile = f.path
            return
        }
        this._disarm()
        this.index = i
        this.askedFile = f.path
        this.tree.select(f.path)
        this._toolbar()
        this.host.where?.(this._siteUrl(f.path))
        const id = ++this.fileId
        this.fileCtl?.abort()
        const {signal} = this.fileCtl = new AbortController()
        this._loading(true)
        const cs = this.cs, {owner, repo} = cs
        const read = (ref, path) => getFileContent(owner, repo, ref, path, {signal})
        try {
            const [orig, mod] = await Promise.all([
                this.project || f.status === 'added' || !cs.baseSha ? {text: ''} : read(cs.baseSha, f.prevPath || f.path),
                f.status === 'removed' ? {text: ''} : read(cs.headSha, f.path),
            ])
            if (id !== this.fileId) return
            if (orig.binary || mod.binary) return await this._binary(f, orig, mod, id)
            if (this.project) await this._showFile(f, mod, id, line)
            else await this._showDiff(f, orig, mod, id, land, line)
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
        const d = describeError(e, f ? f.path : this.label)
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
        const lang = await ensureLanguage(monaco, languageForPath(f.path))
        const uri = (side) => monaco.Uri.parse(`jd-${side}://${this.fileId}/${f.path.split('/').map(encodeURIComponent).join('/')}`)
        const old = this.models
        this.models = [monaco.editor.createModel(orig.text, lang, uri('a')), monaco.editor.createModel(mod.text, lang, uri('b'))]
        setTimeout(() => old.forEach((m) => m.dispose()), 0)
        return this.models
    }

    _labels(f) {
        const cs = this.cs, added = f.status === 'added'
        return {
            left: `${icons.lock}<span class="sha">${added ? '∅' : shortSha(cs.baseSha) || '∅'}</span><span class="path">${esc(f.prevPath || f.path)}</span>`,
            right: `${icons.lock}<span class="sha">${f.status === 'removed' ? 'Deleted' : shortSha(cs.headSha)}</span>`
                + (cs.pr && !cs.commit && !cs.range ? '<span class="dim">Head of the pull request</span>' : '')
                + (f.prevPath ? `<span class="path">${esc(f.path)}</span>` : '')
                + (added ? '<span class="tag tag-add">new file</span>' : ''),
        }
    }

    async _showDiff(f, orig, mod, id, land, line) {
        const [original, modified] = await this._models(f, orig, mod)
        if (id !== this.fileId) return
        const labels = this._labels(f)
        if (this.view === 'sbs') {
            const changes = f.status === 'added' ? [{originalStartLineNumber: 0, originalEndLineNumber: 0, modifiedStartLineNumber: 1, modifiedEndLineNumber: modified.getLineCount()}]
                : f.status === 'removed' ? [{originalStartLineNumber: 1, originalEndLineNumber: original.getLineCount(), modifiedStartLineNumber: 0, modifiedEndLineNumber: 0}]
                    : await this._diff(original, modified)
            if (id !== this.fileId) return
            if (!changes) return this._tooLarge(f)
            this._show('sbs')
            const sbs = this._sbs()
            if (this.unified) this._setDiffModels(this.unified, null)
            sbs.setModels(original, modified, changes, labels)
            if (line) this._reveal(sbs.right, line)
            else if (changes.length) sbs.goTo(land < 0 ? changes.length - 1 : 0)
        } else {
            this._show('unified')
            this.$('.mv-uni-l').innerHTML = labels.left
            this.$('.mv-uni-r').innerHTML = labels.right
            const de = this._unified()
            this.uniOrigin.from = 'scroll'
            const updated = this._waitForDiff(de)
            this._setDiffModels(de, {original, modified})
            if (!await updated) return id === this.fileId && this._tooLarge(f)
            if (id !== this.fileId) return
            const n = de.getLineChanges()?.length
            if (line) this._reveal(de.getModifiedEditor(), line)
            else if (n) this._uniGoTo(land < 0 ? n - 1 : 0)
        }
    }

    _tooLarge(f) {
        this._message(`The diff of ${esc(f.path)} is too large to compute<div class="dim small">No result in ${(DIFF_TIME + DIFF_GRACE) / 1000} s</div>`)
    }

    _reveal(ed, line) {
        const n = Math.min(line, ed.getModel().getLineCount())
        ed.setPosition({lineNumber: n, column: 1})
        ed.revealLineInCenter(n)
    }

    async _showFile(f, c, id, line) {
        const monaco = this.monaco
        const lang = await ensureLanguage(monaco, languageForPath(f.path))
        if (id !== this.fileId) return
        const ed = this._fileEditor()
        const before = ed.getModel()
        ed.setModel(monaco.editor.createModel(c.text, lang, monaco.Uri.parse(`jd-f://${id}/${f.path.split('/').map(encodeURIComponent).join('/')}`)))
        before?.dispose()
        this.$('.mv-file-head').innerHTML = `${icons.lock}<span class="sha">${shortSha(this.cs.headSha)}</span><span class="path">${esc(f.path)}</span><span class="dim">${esc(this.cs.branch.name)}</span>`
        this._show('file')
        if (line) this._reveal(ed, line)
        else ed.setScrollPosition({scrollTop: 0, scrollLeft: 0})
    }

    /** A folder of a branch that GitHub listed in part: read as it opens. */
    async _readDir(dir) {
        const sha = this.lazyDirs.get(dir)
        try {
            const {files, dirs} = await getTreeFiles(this.cs.owner, this.cs.repo, sha, dir)
            for (const d of dirs) this.lazyDirs.set(d.path, d.sha)
            this.lazyDirs.delete(dir)
            this.cs.files = [...this.cs.files, ...files]
            this.tree.setFiles(this.cs.files, {project: true, lazy: [...this.lazyDirs.keys()], label: `${this.cs.owner}/${this.cs.repo}`})
            this.order = this.tree.order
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
            renderLineHighlight: 'none', roundedSelection: false, folding: false, stickyScroll: {enabled: false}, fontFamily: FONT,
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
            this.sbs.setOptions({collapse: this.collapse})
        }
        return this.sbs
    }

    _unified() {
        if (!this.unified) {
            const de = this.unified = this.monaco.editor.createDiffEditor(this.$('.mv-uni-ed'), {
                ...this._editorOptions(),
                renderSideBySide: false, useInlineViewWhenSpaceIsLimited: false, enableSplitViewResizing: false, originalEditable: false,
                renderIndicators: true, renderMarginRevertIcon: false, renderGutterMenu: false, lineDecorationsWidth: 14,
                renderOverviewRuler: !narrow.matches, maxComputationTime: DIFF_TIME,
                // IntelliJ's context and fewest lines folded, as the side-by-side viewer folds them (folding.js)
                hideUnchangedRegions: {enabled: this.collapse, contextLineCount: 4, minimumLineCount: 2, revealLineCount: 20},
            })
            de.getModifiedEditor().onDidScrollChange(() => this._toolbar())
            de.onDidUpdateDiff(() => this._toolbar())
            this.uniOrigin = new StepOrigin(this.monaco, [de.getOriginalEditor(), de.getModifiedEditor()], () => this._toolbar())
            fullWidthSelection(this.monaco, de.getModifiedEditor())
        }
        return this.unified
    }

    _fileEditor() {
        this.fileEd ??= this.monaco.editor.create(this.$('.mv-file-ed'), {...this._editorOptions(), lineNumbers: 'on', lineDecorationsWidth: 14})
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

    /** Line changes from Monaco's diff (VS Code's), from a diff editor never shown; null when it gave no answer. */
    async _diff(original, modified) {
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
        this.unified?.updateOptions({hideUnchangedRegions: {enabled: on, contextLineCount: 4, minimumLineCount: 2, revealLineCount: 20}})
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
            const more = dir > 0 ? this.index < this.order.length - 1 : this.index > 0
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
        const i = this.index + dir
        if (i < 0 || i >= this.order.length) return
        this.openFile(i, land ? dir : 0)
    }

    _key(e) {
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
        const first = this.index <= 0, last = this.index >= this.order.length - 1
        $('.mv-prev-diff').disabled = !d.prev && first
        $('.mv-next-diff').disabled = !d.next && last
        $('.mv-prev-file').disabled = first
        $('.mv-next-file').disabled = last
        $('.mv-pos').textContent = this.order.length && this.index >= 0 ? `${this.index + 1}/${this.order.length}` : ''
        $('.mv-diff-count').textContent = loading || !['sbs', 'unified'].includes(this.shown) ? '' : d.count === 0 ? 'No differences' : plural(d.count, 'difference')
        $('.mv-sbs-btn').classList.toggle('on', this.view === 'sbs')
        $('.mv-uni-btn').classList.toggle('on', this.view === 'unified')
        $('.mv-fold').classList.toggle('on', this.collapse)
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
        this.ctl?.abort()
        this.fileCtl?.abort()
        window.removeEventListener('keydown', this.onKey, true)
        this.cardObs.disconnect()
        this.sbs?.dispose()
        this.unified?.dispose()
        this.differ?.dispose()
        this.fileEd?.dispose()
        this.models.forEach((m) => m.dispose())
        this.root.innerHTML = ''
    }
}
