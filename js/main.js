import {
    accountIdentity, answerSnapshot, authConfig, branchHead, commitFiles, createBranch, findPullRequest, getCommitTree, getFileContent, getGitCommit, getPullHead, getRepo, getTimeline, getTreeFiles, getViewer, isBranchName, listMyRepositories,
    listBranches, moveBranch, getToken, signedIn, signIn, signOut, takeSignInToken, getViewedStates, GitHubError, loadChangeSet, resolveBranchSpec,
    httpsUrl, otherSite, PACK_ANSWER, paramsToTarget, RATE_LIMITED, parseTarget, listPullRequests, searchCode, searchMyPullRequests, setFileViewed, setSnapshot, setToken, snapshotInfo, snapshotName, snapshotRepos,
    snapshotToAsk, targetParamsError, targetToParams, TIMELINE_MAX,
} from './github.js'
import {
    applyTheme, applyThemeCss, DEFAULT_THEME, ensureLanguage, fullWidthSelection, HOVER, languageForPath, languageName, loadMonaco,
    MONACO_THEME, themeById, THEMES, diffFill,
} from './editor.js'
import {labelForTarget} from './targets.js'
import {SideBySideViewer} from './sbs.js'
import {FileTree} from './tree.js'
import {fileIcon, icons, isImagePath} from './icons.js'
import {formatWhen, LogView} from './log.js'
import {onDoubleShift, Palette} from './palette.js'
import {installTooltips, pointTip} from './tooltip.js'
import {caretLine, caretPoint, centredTop, changeFrom, normalizeChanges, StepOrigin} from './steps.js'
import {onAppUpdate} from './update.js'
import {VERSION} from './version.js'
import {appOffline, clearOffline, downloadRepo, hasSavedData, importPack, offlineRepos, removeRepo, storageUse} from './offline.js'
import {hiddenChanges, highlightBlocks, renderMarkdown, repoResolvers, richSource, sanitize} from './markdown.js'
import {APPLY_LEFT, APPLY_RIGHT, BACK, DECLARATION, DEFAULT_KEYMAP, FORWARD, isAppKey, keyLabel, KEYMAPS, MAC, registerAppCommands, setKeymap, shortcut} from './keymap.js'
import {attachGoTo, chooseDeclaration, choosing, nameAt} from './goto.js'
import {familyOf, findDeclarations} from './declarations.js'
import {addRoot, dropRoot, registerHover, TS_LANGUAGES, tsDefinitions} from './typescript.js'
import {canWriteFolders, compareFolders, droppedItems, pickFolder} from './folder.js'
import {changeEdit, DiffArrows, other, pushEdits, selectedChanges} from './apply.js'
import {baseName, esc, firstLine, githubUrl, plural, shortSha as short} from './util.js'
import {countLines} from './patch.js'

const $ = (s, el = document) => el.querySelector(s)
const cap = (s) => s[0].toUpperCase() + s.slice(1)
const filesLabel = (paths) => paths.length === 1 ? paths[0] : paths.length + ' files'
const repoName = (r) => `${r.owner}/${r.repo}`
/** A path in a URL: each part encoded, the slashes kept. */
const urlPath = (p) => p.split('/').map(encodeURIComponent).join('/')
const dirName = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
const prKey = (t, n = t.number) => `${t.owner}/${t.repo}#${n}`
/** What keeps the open tabs from one load to the next: a pull request, a branch or a folder. */
const viewKey = (t) => t.type === 'branch' ? `${t.owner}/${t.repo}:${t.branch}` : t.type === 'folder' ? `folder:${t.name}\0${t.with || ''}` : prKey(t)
const prHref = (r, n) => `?pr=${r.owner}/${r.repo}/${n}`
const prState = (pr) => pr.merged_at ? 'merged' : pr.draft ? 'draft' : pr.state
/** A PR's full changes, not one of its commits or a range of them. */
const fullPr = (cs) => !!cs?.pr && !cs.commit && !cs.range
/** A branch with all its files (`cs.branch`), not changes. */
const isBranch = (cs) => !!cs?.branch
/** A local folder with all its files (`cs.folder`, a LocalFolder), not changes. */
const isFolder = (cs) => !!cs?.folder
/** All the files of a branch or a folder, in the Project tree. */
const isProject = (cs) => isBranch(cs) || isFolder(cs)
/** The tree shows all the files: a branch's or a folder's, or a pull request's head branch's (its Project tree). */
const projectTree = (cs) => isProject(cs) || (state.projectView && !!cs?.project)
/** Where the Project tree's files and the folders still to read are: the change set, or a pull request's `project`. */
const treeSource = (cs) => (isProject(cs) ? cs : state.projectView ? cs?.project : null)
/** A file the pull request (or the change set) lists among its changes. */
const listed = (path) => !!state.cs && (state.cs.listedPaths ??= new Set(state.cs.files.map((f) => f.path))).has(path)
/**
 * A file the steps go through (Next File, F7 past the last difference): every file, but in a pull request's Project tree,
 * the files it changes and those edited here, as Changes lists them.
 */
const inChanges = (f) => !state.projectView || !!f.status || state.edits.has(f.path) || listed(f.path)

/** The file a step from the open one goes to in direction `dir` (state.order's index), or -1. */
function fileStep(dir) {
    for (let i = state.index + dir; i >= 0 && i < state.order.length; i += dir) if (inChanges(state.order[i])) return i
    return -1
}
const projectName = (cs) => cs.branch ? cs.branch.name : cs.folder.name
/**
 * A local folder or two compared, with no GitHub: `cs.local` {base, head}, each {read(path), names(dir)}. Their edits
 * are the folders' own (editFolders), kept in this tab.
 */
const isLocal = (cs) => !!cs?.local
/** Two folders compared (`cs.folders` {left, right}): each side is edited, and saved, in its own folder. */
const isCompare = (cs) => !!cs?.folders
// a folder view's edits: its LocalFolder keeps them in this tab, never stored
const FOLDER_EDITS = 'folder'
/** Edits show, and commit, on a PR's full changes and on a branch. */
const editsShown = (cs) => fullPr(cs) || isBranch(cs)
/**
 * The branch the view's edits go to: {owner, repo, branch}, a PR's head (in another repository for a fork) or the branch
 * shown; null for a commit or a compare, or a PR whose head repository is gone.
 */
function editWhereOf(cs) {
    if (cs?.branch) return {owner: cs.owner, repo: cs.repo, branch: cs.branch.name}
    const head = cs?.pr?.head
    return head?.repo ? {owner: head.repo.owner.login, repo: head.repo.name, branch: head.ref} : null
}
// a file git writes back as it was read (not a symbolic link)
const REGULAR = new Set(['100644', '100755'])
/** Edits are stored per branch, shared by every view of it: 'owner/repo:branch'. */
const editKeyOf = (w) => `${w.owner}/${w.repo}:${w.branch}`
const whereName = (w) => `${w.owner}/${w.repo}`
const subject = (c) => firstLine(c.commit.message)
const commitAuthor = (c) => c.author?.login || c.commit.author?.name || ''
const commitDate = (c) => c.commit.author?.date || c.commit.committer?.date
const selectedCommit = (t) => t.commit || (t.type === 'commit' ? t.sha : null)
const FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
// Previous and Next File: IntelliJ's Compare Previous/Next File, ⌃⇧←/→ on a Mac and Alt+Shift+←/→ elsewhere, where Alt+←/→
// (its Previous/Next Tab) step files too; ⌥←/→ moves by word on a Mac
const FILE_KEYS = MAC ? [keyLabel('ctrl+shift+left'), keyLabel('ctrl+shift+right')] : [keyLabel('alt+shift+left'), keyLabel('alt+shift+right')]
const isFileKey = (e) => (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.metaKey
    && (MAC ? e.ctrlKey && e.shiftKey && !e.altKey : e.altKey && !e.ctrlKey)

// everything works without storage (private windows, sandboxed pages)
const store = {
    raw(key) {
        try { return localStorage.getItem('jd.' + key) } catch { return null }
    },
    /** False when the value was not kept: too large, or no storage. */
    setRaw(key, v) {
        try { localStorage.setItem('jd.' + key, v); return true } catch { return false }
    },
    get(key, def) {
        const v = store.raw(key)
        if (v === null) return def
        try { return JSON.parse(v) } catch { return def }
    },
    set(key, v) {
        return store.setRaw(key, JSON.stringify(v))
    },
}

const mobileQuery = window.matchMedia('(max-width: 760px)')
// Markdown files as IntelliJ's Editor only, Editor and Preview, Preview only: the code, the code and its preview, the preview
const MD_MODES = ['code', 'split', 'preview']
const oneOf = (v, values, def) => (values.includes(v) ? v : def)
// a step to a difference focuses its editor, so the keys go on from there; not on a touch screen, where it could bring up
// the keyboard
const stepFocusQuery = window.matchMedia('(hover: hover)')
const settings = {
    view: store.get('view', null), // null: side-by-side on wide screens, unified on phones
    theme: store.get('theme', DEFAULT_THEME),
    align: store.get('align', false),
    syncScroll: store.get('syncScroll', true),
    ignore: store.get('ignore', 'none'), // 'none' | 'trim' | 'all'
    highlight: store.get('highlight', 'words'), // 'words' | 'lines' | 'none'
    collapseUnchanged: store.get('collapseUnchanged', false),
    wordWrap: store.get('wordWrap', false),
    mdMode: oneOf(store.get('mdMode', 'preview'), MD_MODES, 'preview'), // how Markdown files show (MD_MODES)
    fontSize: store.get('fontSize', null),
    keymap: store.get('keymap', DEFAULT_KEYMAP), // the editors' keys: 'jetbrains' | 'vscode' (keymap.js)
}
/** The viewer chosen: the toolbar's, the gear menu's. */
const chosenView = () => settings.view || (mobileQuery.matches ? 'unified' : 'sbs')
// Code and Preview shows the code in one column: the unified view
const viewMode = () => (state.mdSplit ? 'unified' : chosenView())
/** 'sbs': the IDE-style side-by-side viewer; 'monaco': Monaco's diff editor (unified, or aligned side-by-side). */
const renderer = () => viewMode() === 'sbs' && !settings.align ? 'sbs' : 'monaco'
// an added or deleted file is the side-by-side viewer's one editor in either view: Monaco's diff of it against an empty
// side would show that side's one empty line as a change
const sbsFor = (f) => renderer() === 'sbs' || f.status === 'added' || f.status === 'removed'
const fontSize = () => settings.fontSize || (mobileQuery.matches ? 12 : 13)
const lineHeight = () => Math.round(fontSize() * 1.54)

function setSetting(k, v) {
    settings[k] = v
    store.set(k, v)
}

const SETTING_EFFECTS = {
    align: () => applyView(),
    syncScroll: () => state.sbs?.setOptions({syncScroll: settings.syncScroll}),
    ignore: () => reopenFile(true),
    highlight: () => applyHighlight(),
    collapseUnchanged: () => {
        applyMonacoOptions()
        state.sbs?.setOptions({collapse: settings.collapseUnchanged})
        renderViewButtons()
    },
    wordWrap: () => applyMonacoOptions(),
}

/** Sets a diff setting (toggles it without `v`) and applies it to the open file. */
function changeSetting(k, v = !settings[k]) {
    setSetting(k, v)
    SETTING_EFFECTS[k]()
}

function toastEl(className) {
    const el = document.createElement('div')
    el.className = className
    $('#toasts').appendChild(el)
    return el
}

function toast(message, kind = 'info', ms = 4000, action = null) {
    const el = toastEl(`toast toast-${kind}`)
    el.textContent = message
    if (action) {
        const b = document.createElement('button')
        b.className = 'toast-action'
        b.textContent = action.label
        b.onclick = () => { el.remove(); action.run() }
        el.appendChild(b)
    }
    const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 400) }
    setTimeout(close, ms)
    // what closes it early (what it waited for came)
    return close
}

/**
 * A menu's item: '-', {html} (a heading), or {label (HTML), action, checked?, disabled?, hint?, keepOpen?, match?: more text
 * a search finds it by, sub?: it opens a submenu (→), indent?: it is in the group of the heading above}.
 */
function menuItemHtml(it, i) {
    if (it === '-') return '<div class="menu-sep"></div>'
    if (it.html) return `<div class="menu-html">${it.html}</div>`
    return `<button class="menu-item${it.checked ? ' checked' : ''}${it.sub ? ' has-sub' : ''}${it.indent ? ' menu-in' : ''}" data-i="${i}"${it.match ? ` data-match="${esc(it.match.toLowerCase())}"` : ''} ${it.disabled ? 'disabled' : ''}>
                <span class="menu-check">${it.checked ? icons.check : ''}</span>
                <span class="menu-label">${it.label}</span>${it.hint ? `<span class="menu-hint">${esc(it.hint)}</span>` : ''}${it.sub ? `<span class="menu-arrow">${icons.chevronRight}</span>` : ''}</button>`
}

// the keys of the menu shown, when it takes them (openMenu's `keys`)
let menuKeys = null

/**
 * Shows the menu under `anchor`. `search`: a search field's placeholder (`query` fills it); `keys`: ↑↓ move, Enter
 * chooses, → opens a submenu, ← runs `onBack`, Escape closes. `again`: the menu shown, shown anew (what it waited for
 * came), keeping the item the keys are on.
 */
function openMenu(anchor, items, {align = 'left', search = null, query = '', keys = false, onBack = null, again = false} = {}) {
    const menu = $('#menu')
    const was = again && !menu.hidden ? menu.querySelector('.menu-item.kbd .menu-label')?.innerHTML : null
    const searchHtml = search
        ? `<label class="menu-search">${icons.search}<input placeholder="${esc(search)}" spellcheck="false" autocomplete="off"></label>` : ''
    menu.innerHTML = searchHtml + items.map(menuItemHtml).join('')
    menu.hidden = false
    if (menuKeys) document.removeEventListener('keydown', menuKeys, true)
    menuKeys = null
    const r = anchor.getBoundingClientRect()
    const mw = Math.min(menu.offsetWidth, window.innerWidth - 16)
    const x = align === 'right' ? r.right - mw : r.left
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - mw - 8)) + 'px'
    menu.style.top = Math.min(r.bottom + 4, window.innerHeight - 60) + 'px'
    menu.style.maxHeight = (window.innerHeight - r.bottom - 16) + 'px'
    const shown = () => [...menu.querySelectorAll('.menu-item')].filter((b) => !b.hidden && !b.disabled)
    const mark = (b) => {
        for (const x of menu.querySelectorAll('.menu-item.kbd')) x.classList.remove('kbd')
        b?.classList.add('kbd')
        b?.scrollIntoView({block: 'nearest'})
    }
    const input = $('.menu-search input', menu)
    if (input) {
        input.value = query
        input.oninput = () => {
            const q = input.value.trim().toLowerCase()
            for (const b of menu.querySelectorAll('.menu-item')) b.hidden = !!q && !`${b.dataset.match || ''} ${b.textContent.toLowerCase()}`.includes(q)
            // a heading, or a separator, with none of its items left goes too
            for (const h of menu.querySelectorAll('.menu-html, .menu-sep')) {
                let any = false
                for (let el = h.nextElementSibling; el && !el.matches('.menu-html, .menu-sep'); el = el.nextElementSibling) any ||= el.matches('.menu-item') && !el.hidden
                h.hidden = !!q && !any
            }
            if (keys) mark(shown()[0])
        }
        if (query) input.oninput()
        if (!mobileQuery.matches) input.focus()
    }
    if (keys) {
        if (!input) {
            // the keys go to the menu, not to an editor that had the focus
            menu.tabIndex = -1
            menu.focus({preventScroll: true})
        }
        if (!mobileQuery.matches || was) mark(shown().find((b) => was && $('.menu-label', b).innerHTML === was) || shown()[0])
        menu.onpointermove = (e) => { const b = e.target.closest('.menu-item'); if (b && !b.disabled && !b.classList.contains('kbd')) mark(b) }
        menuKeys = (e) => {
            if (menu.hidden || $('#dialog').open) return
            const list = shown(), cur = list.indexOf(menu.querySelector('.menu-item.kbd'))
            const atStart = !input || (input.selectionStart === 0 && input.selectionEnd === 0)
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                const down = e.key === 'ArrowDown'
                if (list.length) mark(list[cur < 0 ? (down ? 0 : list.length - 1) : (cur + (down ? 1 : -1) + list.length) % list.length])
            } else if (e.key === 'Enter') (list[cur] || list[0])?.click()
            else if (e.key === 'ArrowRight' && list[cur]?.classList.contains('has-sub')) list[cur].click()
            else if (e.key === 'ArrowLeft' && onBack && atStart) onBack()
            else if (e.key === 'Escape') closeMenu()
            else return
            e.preventDefault()
            e.stopPropagation()
        }
        document.addEventListener('keydown', menuKeys, true)
    }
    menu.onclick = (e) => {
        const b = e.target.closest('.menu-item')
        if (!b) return
        const it = items[+b.dataset.i]
        if (!it.keepOpen) closeMenu()
        it.action?.()
    }
    setTimeout(() => document.addEventListener('pointerdown', outside, true))
    function outside(e) {
        if (menu.contains(e.target)) return
        document.removeEventListener('pointerdown', outside, true)
        closeMenu()
    }
}

function closeMenu() {
    $('#menu').hidden = true
    if (menuKeys) document.removeEventListener('keydown', menuKeys, true)
    menuKeys = null
}

function openDialog(html, {focus, cancel}) {
    const dlg = $('#dialog')
    dlg.innerHTML = html
    dlg.showModal()
    $(focus, dlg).focus()
    $(cancel, dlg).onclick = () => dlg.close()
    return dlg
}

function showError(el, message) {
    el.textContent = message
    el.hidden = false
}

/** An error in one line: its message in plain words, and what GitHub said (GitHubError's detail). */
const errorText = (e) => e.detail ? `${e.message} (${e.detail})` : e.message

/**
 * What a load that failed shows where the view waits on it: `title` (HTML), the error ({message, detail?}) and Retry
 * (with `retry`; a string names the button instead).
 */
const failureHtml = (title, e, retry = true) => `${title}<div class="small">${esc(e.message)}</div>
    ${e.detail ? `<div class="dim small err-detail">${esc(e.detail)}</div>` : ''}
    ${retry || e.action ? `<div class="err-actions">${actionHtml(e.action)}${retry
        ? `<button type="button" class="btn btn-small retry">${typeof retry === 'string' ? retry : `${icons.refresh} Retry`}</button>` : ''}</div>` : ''}`

/** An error's fix as a button (GitHubError's `action`): a GitHub page, Sign in with GitHub, or the token dialog. */
function actionHtml(action) {
    if (!action) return ''
    if (action.signIn || action.token) return `<button type="button" class="btn btn-small btn-primary err-fix" data-fix="${action.signIn ? 'signin' : 'token'}">${action.signIn ? icons.github : icons.lock} ${esc(action.label)}</button>`
    return /^https:\/\/github\.com\//.test(action.href || '') ? `<a class="btn btn-small btn-primary" href="${esc(action.href)}" target="_blank" rel="noopener">${icons.github} ${esc(action.label)}</a>` : ''
}
// wherever an error shows its fix
document.addEventListener('click', (e) => {
    const fix = e.target.closest?.('.err-fix')?.dataset.fix
    if (fix === 'signin') signIn()
    else if (fix === 'token') tokenDialog()
})

/** Makes the Retry button in `el` run `fn`. */
function onRetry(el, fn) {
    const b = el.querySelector('.retry')
    if (b) b.onclick = fn
}

function tokenDialog() {
    const has = !!getToken()
    const viaApp = signedIn()
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>GitHub access</h2>
            <p>Needed for private repositories, to commit edits and to sync the <b>Viewed</b> checkboxes with GitHub. The
            token is kept in this browser's storage only and sent only to <code>api.github.com</code>.</p>
            <div id="tok-app" class="tok-app" hidden>
                ${viaApp ? `<p>${icons.check} Signed in with GitHub. The token renews itself.</p>`
                    : '<button type="button" id="tok-signin" class="btn btn-primary">Sign in with GitHub</button>'}
                <p class="dim small">Sign-in sees the repositories where the jetdiff app is
                <a id="tok-install" target="_blank" rel="noopener">installed</a>. Or paste a token instead:</p>
            </div>
            <p class="dim">Create a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained token</a>
            with <i>Contents: read</i> and <i>Pull requests: read and write</i> (write is only for Viewed) on the repositories you review,
            or a <a href="https://github.com/settings/tokens/new?scopes=repo&description=jetdiff" target="_blank" rel="noopener">classic token</a> with <code>repo</code>.</p>
            <input type="password" id="tok" placeholder="${has ? 'A token is saved. Paste a new one to replace it' : 'github_pat_… or ghp_…'}" autocomplete="off" spellcheck="false">
            <div class="dlg-actions">
                ${has ? `<button type="button" id="tok-clear" class="btn btn-ghost">${viaApp ? 'Sign out' : 'Remove token'}</button>` : ''}
                <span class="spacer"></span>
                <button type="button" id="tok-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary">Save</button>
            </div>
        </form>`, {focus: '#tok', cancel: '#tok-cancel'})
    authConfig().then((cfg) => {
        if (!cfg) return
        $('#tok-app', dlg).hidden = false
        $('#tok-install', dlg).href = `https://github.com/apps/${cfg.appSlug}/installations/new`
        const go = $('#tok-signin', dlg)
        if (go) go.onclick = signIn
    })
    const clear = $('#tok-clear', dlg)
    if (clear) clear.onclick = () => { dlg.close(); signOutDialog(viaApp) }
    $('form', dlg).onsubmit = (e) => {
        e.preventDefault()
        const v = $('#tok', dlg).value.trim()
        if (v) { setToken(v); toast('Token saved') }
        dlg.close()
        if (v) reloadTarget()
    }
}

/** The stored edits not committed yet, of every branch: carried, waiting for their head, and shelved. */
function storedEditCount() {
    flushEdits()
    return Object.values(editStore()).reduce((n, e) => n + Object.keys(e?.files || {}).length + (e?.pending?.length || 0)
        + (e?.shelf || []).reduce((m, s) => m + s.files.length, 0), 0)
}

// what GitHub data and its traces this device keeps (not the settings, nor the edits)
const DATA_KEYS = ['recent', 'offline', 'identity', 'snap', 'packsFrom']

/** Removes the GitHub data saved on this device: the saved responses and contents, and the jd.* data keys. */
async function removeDeviceData() {
    await clearOffline()
    try {
        for (const k of DATA_KEYS) localStorage.removeItem('jd.' + k)
        // the Viewed marks and their queue
        for (const k of Object.keys(localStorage)) if (k.startsWith('jd.viewed.')) localStorage.removeItem(k)
    } catch { /* no storage */ }
    renderRecordedBar()
}

/** Removes every edit not committed yet, of every branch. */
function removeEdits() {
    clearTimeout(saveTimer)
    try { localStorage.removeItem('jd.edits') } catch { /* no storage */ }
    // a folder's edits are not stored: they stay
    if (isLocal(state.cs)) return
    state.edits = new Map()
    state.added = new Set()
    state.editsBase = new Map()
    renderEdits()
}

/** Sign out, or remove a pasted token: asks first, and offers to remove what this device keeps. */
function signOutDialog(viaApp) {
    const edits = storedEditCount()
    const what = viaApp ? 'Sign out' : 'Remove token'
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>${what}</h2>
            <p class="dim">${viaApp ? 'Signs out of GitHub here, and revokes the token at GitHub.' : 'Removes the token from this browser.'}</p>
            <label class="cmt-amend"><input type="checkbox" id="so-data" checked><span>Also remove data saved on this device</span></label>
            <p class="dim small">The pull requests saved for offline use and opened before, recent pull requests, Viewed marks and
            commit options. Settings such as the theme stay.</p>
            ${edits ? `<label class="cmt-amend"><input type="checkbox" id="so-edits"><span>Also remove my unpushed edits, the shelved ones too (${plural(edits, 'file')})</span></label>` : ''}
            <div class="dlg-actions">
                <span class="spacer"></span>
                <button type="button" id="so-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary" id="so-go">${what}</button>
            </div>
        </form>`, {focus: '#so-go', cancel: '#so-cancel'})
    $('form', dlg).onsubmit = async (e) => {
        e.preventDefault()
        const data = $('#so-data', dlg).checked, dropEdits = !!$('#so-edits', dlg)?.checked
        $('#so-go', dlg).disabled = true
        await signOut()
        if (data) await removeDeviceData()
        if (dropEdits) removeEdits()
        dlg.close()
        toast(viaApp ? 'Signed out' : 'Token removed')
        if (state.target) reloadTarget()
        else showLanding()
    }
}

function recents() { return store.get('recent', []) }
function addRecent(target, title) {
    const key = targetToParams(target).toString()
    const list = recents().filter((r) => r.key !== key)
    list.unshift({key, title, label: labelForTarget(target), at: Date.now()})
    store.set('recent', list.slice(0, 15))
}

const TITLE = 'jetdiff · Code changes in an IDE-style side-by-side diff'
const REPO_URL = 'https://github.com/repalash/jetdiff'
const CHANGELOG_URL = `${REPO_URL}/blob/main/CHANGELOG.md`
// for the agent's instructions file (CLAUDE.md, AGENTS.md): links it writes open here too
const AGENT_LINE = 'When it helps the reader, link GitHub pull requests, commits and compares through jetdiff instead: the same URL ' +
    'with `github.com` replaced by `jetdiff.com` (for example https://jetdiff.com/owner/repo/pull/123), which opens it in an IDE-style diff.'
const EXAMPLES = [
    ['repalash/threepipe/203', 'TypeScript, GLSL'],
    ['microsoft/vscode/350405', 'TypeScript, a big repository'],
    ['charmbracelet/glow/922', 'Go'],
    ['tokio-rs/tokio/8826', 'Rust'],
]

const GITHUB = 'https://github.com/'

/**
 * Inline completion in the start page's link field, as a browser's address bar does: what is typed is completed to
 * https://github.com/ (or github.com/), and past it to the repositories of `recent`, the rest selected; typing goes on over
 * it, and Tab or → takes it.
 */
function completeLinks(input, recent) {
    const repos = [...new Set(recent.map((r) => paramsToTarget(new URLSearchParams(r.key))).filter((t) => t?.owner).map((t) => `${t.owner}/${t.repo}`))]
    const completion = (typed) => {
        const low = typed.toLowerCase()
        for (const base of [GITHUB, 'github.com/']) {
            if (base.startsWith(low)) return base
            if (!low.startsWith(base)) continue
            const repo = repos.find((r) => (base + r).toLowerCase().startsWith(low) && (base + r).length > typed.length)
            return repo ? base + repo : null
        }
        return null
    }
    input.addEventListener('input', (e) => {
        // only typing: a deletion or a paste is left as it is
        if (e.inputType !== 'insertText' || input.selectionEnd !== input.value.length) return
        const typed = input.value, full = completion(typed)
        if (!full || full.length === typed.length) return
        input.value = typed + full.slice(typed.length)
        input.setSelectionRange(typed.length, full.length)
    })
    input.addEventListener('keydown', (e) => {
        const completed = input.selectionStart < input.selectionEnd && input.selectionEnd === input.value.length
        if (!completed || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['Tab', 'ArrowRight', 'End'].includes(e.key)) return
        e.preventDefault()
        input.setSelectionRange(input.value.length, input.value.length)
    })
}

// ---- The start page: IntelliJ's Welcome screen (TabbedWelcomeScreen): a sidebar with the name, the version and the
// tabs, and the tab shown beside it; the Projects tab lists the recents (ProjectsTab), or welcomes a first visit
// (EmptyStateProjectsPanel)

// the MCP tab's id is `claude`, its first address (?tab=claude), which links already carry; ?tab=mcp opens it too
const LAND_TABS = [['projects', 'Projects'], ['customize', 'Customize'], ['learn', 'Learn'], ['claude', 'MCP']]
// the tab shown (kept in the URL, as ?tab=, but the Projects tab), and the groups of the Projects tab collapsed, while the page is open
let landTab = 'projects'
const landCollapsed = new Set()
// what came late (the snapshot, your pull requests) fills the page it was asked for only
let landRenders = 0

/** AvatarUtils.initials, as IntelliJ letters a project's badge: "MyProject" → MP, "my-project" → MP, "threepipe" → T. */
function initials(text) {
    const camel = [...(text.replace(/^[^\p{L}]+/u, '').match(/^[\p{L}\p{N}]*/u)[0])]
        .filter((c, i) => i === 0 || c !== c.toLowerCase()).slice(0, 2).join('').toUpperCase()
    if (camel.length === 2) return camel
    for (const sep of [' ', ',', '-', '_', '.', /[`'"]/]) {
        const words = text.trim().split(sep).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
        if (words.length >= 2) return (words[0][0] + words.at(-1)[0]).toUpperCase()
    }
    return camel
}

// String.hashCode, as IntelliJ picks a project's badge color from ProjectIconPalette's nine (RecentProjectIconHelper)
const javaHash = (s) => [...Array(s.length).keys()].reduce((h, i) => (Math.imul(31, h) + s.charCodeAt(i)) | 0, 0)

/** A project's colored badge: its name's initials, its color by `seed` (a repository, a folder). */
const badgeHtml = (name, seed) => `<span class="land-badge" data-c="${Math.abs(javaHash(seed) % 9)}" aria-hidden="true">${esc(initials(name) || '?')}</span>`

/**
 * A row of the Projects tab: {href, label, title?, draft?, name, seed, recent?} (`label` the target, as owner/repo#123;
 * `name` and `seed` its badge's; `recent` the key of a recent, which the row's menu removes).
 */
function landItemHtml(it) {
    const label = `<span class="li-label">${esc(it.label)}${it.meta ? ` <span class="li-meta">${it.meta}</span>` : ''}</span>`
    const title = it.title ? `<span class="li-title">${esc(it.title)}${it.draft ? ' <span class="li-status">draft</span>' : ''}</span>` : ''
    return `<li class="land-item"${it.recent ? ` data-recent="${esc(it.recent)}"` : ''} data-match="${esc(`${it.label} ${it.title || ''}`.toLowerCase())}">
        <a class="land-open" href="${esc(it.href)}">${badgeHtml(it.name, it.seed)}<span class="land-text">${title}${label}</span></a>
        <button type="button" class="tb-btn land-item-more" tabindex="-1" aria-label="Actions for ${esc(it.label)}" aria-haspopup="menu">${icons.more}</button></li>`
}

/** A repository of yours: it opens its Project tree; its default branch, and whether it is private or a fork, beside it. */
const repoItem = (r) => ({href: `?repo=${r.owner}/${r.repo}`, label: `${r.owner}/${r.repo}`, title: r.repo, name: r.repo, seed: `${r.owner}/${r.repo}`,
    meta: [`${icons.branch}${esc(r.branch || '')}`, r.private && 'private', r.fork && 'fork'].filter(Boolean).map((x) => `<span class="li-tag">${x}</span>`).join('')})

const prItem = (r, number, title, extra = {}) => ({href: prHref(r, number), label: prKey(r, number), title, name: r.repo, seed: repoName(r), ...extra})

function recentItem(r) {
    const t = paramsToTarget(new URLSearchParams(r.key))
    const name = t?.repo || t?.name || r.label
    return {href: '?' + r.key, label: r.label, title: r.title, name, seed: t?.owner ? repoName(t) : name, recent: r.key}
}

/** A group of rows, as IntelliJ's recent projects groups: its name, collapsed with a click. */
function landGroupHtml(id, name, rows, count = null) {
    const open = !landCollapsed.has(id)
    return `<section class="land-group" data-group="${esc(id)}">
        <h3><button type="button" class="land-group-head" aria-expanded="${open}">${open ? icons.chevronDown : icons.chevronRight}<span>${name}</span>${count === null ? '' : ` <span class="dim">${count}</span>`}</button></h3>
        <ul class="land-list"${open ? '' : ' hidden'}>${rows}</ul></section>`
}

const landNote = (text) => `<li class="land-note dim small">${text}</li>`

/** The link field, Open, and what it opens: the Welcome screen's Get from VCS. */
const openFormHtml = () => `
    <form id="open-form" class="land-form">
        <label class="sr-only" for="open-input">A GitHub link, or owner/repo</label>
        <input id="open-input" placeholder="A GitHub link, or owner/repo" autocomplete="off" spellcheck="false" autofocus>
        <button class="btn btn-primary" type="submit">Open</button>
    </form>`

const folderModeText = () => canWriteFolders()
    ? 'Edits are saved to the folder as you type. You can also drop folders on this page (two to compare them). Nothing is uploaded: the browser may call it an upload, but the files stay on this device.'
    : 'This browser opens folders read-only (it cannot write to one, as in Firefox, Safari and on iPhone): edit them here and download your edits. You can also drop folders on this page (two to compare them). Nothing is uploaded: the browser calls it an upload, but the files stay on this device.'

const shotHtml = (lazy = false) => `
    <picture class="land-shot">
        <source media="(max-width: 600px)" srcset="./docs/phone.webp" width="1170" height="1992">
        <img src="./docs/hero.webp" alt="A pull request in jetdiff: the changed files and a side-by-side diff" width="1920" height="1146"${lazy ? ' loading="lazy"' : ''}>
    </picture>`

const exampleHtml = ([pr, lang], withLang) => {
    const [owner, repo, number] = pr.split('/')
    return `<a class="land-example" href="${esc(prHref({owner, repo}, number))}" title="${esc(lang)}">${esc(prKey({owner, repo}, number))}${withLang ? ` <span class="dim">${esc(lang)}</span>` : ''}</a>`
}

// The start page's picture, a painting in the public domain for each kind of theme
const ART = {
    light: 'Eugène Boudin, Seascape with Open Sky, 1860 (Cleveland Museum of Art, public domain)',
    dark: 'Martin Johnson Heade, Point Judith, Rhode Island, 1867–68 (Cleveland Museum of Art, public domain)',
}

/** The start page's picture, in the version for the theme's kind (style.css shows the one; the other is not loaded). */
const artHtml = () => Object.entries(ART).map(([kind, credit]) =>
    `<img class="land-art art-${kind}" src="./docs/welcome-${kind}.webp" alt="${esc(credit)}" title="${esc(credit)}" width="1200" height="675" loading="lazy">`).join('')

/** The Projects tab of a first visit: what jetdiff is, its three ways in, and how it looks. */
const emptyProjectsHtml = () => `
    <div class="land-empty">
        ${artHtml()}
        <h2 class="land-welcome">Welcome to jetdiff</h2>
        <p class="land-help">Review GitHub pull requests, commits and branches in an IDE-style side-by-side diff.</p>
        <p class="land-help">Or open a folder of this device to edit it, or compare and merge two. Online or offline.</p>
        ${openFormHtml()}
        <p class="land-hint">Any github.com link (a repository, a branch, a file, a pull request, a commit, a compare), or
        <code>owner/repo</code>, <code>owner/repo#123</code>. Tab completes <code>https://github.com/</code>.</p>
        <p class="land-examples"><span>Try</span> ${EXAMPLES.map((e) => exampleHtml(e, false)).join('<span aria-hidden="true">·</span>')}</p>
        <div class="land-ways">
            <button class="btn" id="land-folder">${icons.folder} Open Folder…</button>
            <button class="btn" id="land-compare">${icons.sideBySide} Compare Folders…</button>
            <button type="button" class="land-link" id="land-more" aria-haspopup="menu">More Actions ${icons.chevronDown}</button>
        </div>
        <p class="land-hint" id="land-folder-mode">${folderModeText()}</p>
        <p class="land-hint">Also in your AI apps (Claude, ChatGPT, VS Code, Cursor): <a class="land-link" href="./mcp-apps">add jetdiff as an MCP app</a>.</p>
        <figure class="land-figure">${shotHtml()}<figcaption>A pull request in jetdiff</figcaption></figure>
    </div>`

/**
 * What jetdiff is, beside the lists of a returning visit: jetdiff.com is the site's front page too, so whoever lands on
 * it with recents (or from a shared link) still learns what it does. Beside the lists on a wide screen, under them on a
 * narrow one.
 */
const aboutHtml = () => `
    <aside class="land-about" aria-labelledby="land-about-title">
        ${artHtml()}
        <h2 class="land-about-title" id="land-about-title">Code changes in an IDE-style side-by-side diff</h2>
        <p class="land-help">GitHub pull requests, commits, compares, branches and whole repositories: a tree of the changes,
        whole files with highlighting, the commits and the conversation, and edits committed back.</p>
        <p class="land-help">Or folders of this device: edit them, or compare and merge two. Online or offline, on any device.</p>
        <p class="land-help">And in your AI apps (Claude, ChatGPT, VS Code, Cursor): <a class="land-link" href="./mcp-apps">add jetdiff
        as an MCP app</a>, and the AI shows pull requests and its own changes in jetdiff's diff, in the chat.</p>
        <figure class="land-figure">${shotHtml(true)}<figcaption>A pull request in jetdiff</figcaption></figure>
    </aside>`

/** The Projects tab with projects: the link field and the actions over a search field and the lists (ProjectsTab). */
const projectsHtml = () => `
    <div class="land-projects">
        <div class="land-head">
            ${openFormHtml()}
            <div class="land-actions">
                <button class="btn" id="land-folder" title="${esc(folderModeText())}">${icons.folder} Open Folder…</button>
                <button class="btn" id="land-compare">${icons.sideBySide} Compare Folders…</button>
                <button type="button" class="tb-btn" id="land-more" aria-haspopup="menu" aria-label="More actions" title="More actions">${icons.more}</button>
            </div>
        </div>
        <label class="land-search">${icons.search}<span class="sr-only">Search projects</span>
            <input id="land-search" type="search" placeholder="Search projects" autocomplete="off" spellcheck="false" aria-controls="land-lists"></label>
        <div class="land-lists" id="land-lists"></div>
        <p class="land-nothing dim" id="land-nothing" hidden>Nothing matches</p>
    </div>
    ${aboutHtml()}`

const customizeHtml = () => {
    const option = (v, label, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(label)}</option>`
    const groups = [...new Set(THEMES.map((t) => t.group))]
    return `
    <div class="land-customize">
        <h2 class="sr-only">Customize</h2>
        <section><h3>Color Theme</h3>
            <div class="land-field"><label for="land-theme">Theme:</label><select id="land-theme">${groups.map((g) =>
                `<optgroup label="${esc(g)}">${THEMES.filter((t) => t.group === g).map((t) => option(t.id, t.title, t.id === settings.theme)).join('')}</optgroup>`).join('')}</select></div>
        </section>
        <section><h3>Keymap</h3>
            <div class="land-field"><label for="land-keymap">Editor keys:</label><select id="land-keymap">${Object.entries(KEYMAPS).map(([k, name]) =>
                option(k, name, k === settings.keymap)).join('')}</select></div>
            <p class="land-hint">The keys in the editors; the diff's keys (F7, Double Shift) are IntelliJ's in both.</p>
        </section>
        <section><h3>Offline</h3>
            <p class="land-hint">Pull requests opened here open again with no network. Download a repository's open pull requests
            ahead, or import an offline pack: a .zip of recorded pull requests (you can also drop it on this page).</p>
            <div class="land-row">
                <button class="btn" id="land-offline">${icons.download} Download for Offline…</button>
                <button class="btn" id="land-pack">Import Offline Pack…</button>
            </div>
        </section>
    </div>`
}

const learnHtml = () => `
    <div class="land-learn">
        <h2 class="sr-only">Learn</h2>
        <p class="land-lead">jetdiff shows code changes as IntelliJ's diff does: a tree of the changed files, and whole files
        side by side with the changes joined between them. Commits, the conversation and edits committed back are a tab
        away; folders of this device open too, and everything works offline once opened.</p>
        <section><h3>Try an example</h3>
            <p class="land-list-plain">${EXAMPLES.map((e) => exampleHtml(e, true)).join('')}</p>
        </section>
        <section><h3>Keys</h3>
            <dl class="land-keys">
                <dt>Double Shift</dt><dd>Search Everywhere: files, actions, settings, commits</dd>
                <dt>F7, Shift+F7</dt><dd>Next and previous difference</dd>
                <dt>${MAC ? '⌘B, ⌘-click' : 'Ctrl+B, Ctrl+click'}</dt><dd>Go to Declaration</dd>
                <dt>V</dt><dd>Mark the file viewed</dd>
            </dl>
            <a class="land-link" href="${REPO_URL}#keys" target="_blank" rel="noopener">All the keys ${icons.external}</a>
        </section>
        <section><h3>For your AI agent</h3>
            <p class="land-hint">Add this line to <code>CLAUDE.md</code> or <code>AGENTS.md</code>: the pull requests your agent
            links open here.</p>
            <div class="land-agent">
                <p class="land-agent-line" id="land-agent-line">${esc(AGENT_LINE)}</p>
                <button class="btn btn-small" id="land-agent-copy">${icons.copy} Copy</button>
            </div>
        </section>
        <section><h3>About</h3>
            <p class="land-links">
                <a class="land-link" href="${CHANGELOG_URL}" target="_blank" rel="noopener">What's new in ${esc(VERSION)} ${icons.external}</a>
                <a class="land-link" href="${REPO_URL}" target="_blank" rel="noopener">Source code (MIT) ${icons.external}</a>
                <a class="land-link" href="${REPO_URL}/issues" target="_blank" rel="noopener">Report an issue ${icons.external}</a>
                <a class="land-link" href="./mcp-apps">jetdiff in your AI apps</a>
                <a class="land-link" href="./privacy">Privacy</a>
            </p>
        </section>
        ${shotHtml(true)}
    </div>`

/** The connector's address: this server's own (jetdiff.com's, or a local one's) */
const mcpUrl = () => `${location.origin}/mcp`

/** The MCP tab: jetdiff in the AI apps that show MCP Apps, how to add it in short; the page /mcp-apps has the rest. */
const claudeHtml = () => `
    <div class="land-learn land-claude">
        <h2 class="sr-only">MCP</h2>
        <p class="land-lead">Add jetdiff to an AI app that shows MCP Apps, and it shows GitHub pull requests, commits and
        branches, or the AI's own change, in jetdiff's diff, right in the chat. You can edit that change there and send
        your edits back.</p>
        <section><h3>The address</h3>
            <p class="land-hint">Every app takes the same one, with no sign-in:</p>
            <div class="land-agent">
                <p class="land-agent-line" id="land-mcp-url">${esc(mcpUrl())}</p>
                <button class="btn btn-small" id="land-mcp-copy">${icons.copy} Copy</button>
            </div>
        </section>
        <section><h3>Add it to Claude</h3>
            <ol class="land-steps">
                <li>Open <a class="land-link" href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">Customize → Connectors ${icons.external}</a>,
                choose <b>Add</b>, then <b>Add custom connector</b>.</li>
                <li>Enter the address and the name <b>jetdiff</b>, with <b>No sign-in</b>, then <b>Add</b>.</li>
                <li>In a chat, turn jetdiff on under <b>+ → Connectors</b>, and ask: <i>“Open repalash/threepipe#193 in jetdiff”</i>.</li>
            </ol>
        </section>
        <section><h3>In other apps</h3>
            <p class="land-links">
                <a class="land-link" href="./mcp-apps#chatgpt">ChatGPT</a>
                <a class="land-link" href="./mcp-apps#vscode">VS Code (Copilot)</a>
                <a class="land-link" href="./mcp-apps#cursor">Cursor</a>
                <a class="land-link" href="./mcp-apps#goose">Goose</a>
                <a class="land-link" href="./mcp-apps#codex">Codex</a>
                <a class="land-link" href="./mcp-apps#link-only">Claude Code and other apps without views</a>
            </p>
        </section>
        <a class="land-link" href="./mcp-apps">More: each app's steps, what you see, the review loop, limits</a>
    </div>`

/** The sidebar's foot: who GitHub sees (IntelliJ's account at the foot of its Welcome screen), and the footer. */
function accountHtml() {
    const who = signedIn() ? `${icons.github} Signed in with GitHub` : getToken() ? `${icons.lock} GitHub token saved` : ''
    return `
        ${who ? `<div class="land-who">${who}</div>` : `<button class="btn land-wide" id="land-signin" hidden>${icons.github} Sign in with GitHub</button>`}
        <button type="button" class="land-link" id="land-token">${signedIn() ? 'Sign out or use a token…' : getToken() ? 'Change or remove the token…' : 'Or add a token…'}</button>
        <p class="land-foot">Your token stays in this browser and goes only to GitHub.
        Open source (MIT) on <a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>.
        <a href="./mcp-apps">In AI apps</a> · <a href="./privacy">Privacy</a></p>`
}

/**
 * The start page; `error` {title, message, detail?, action?}: why a link did not open, with Retry running `retry` when
 * given.
 */
function showLanding(error = null, retry = null) {
    document.title = TITLE
    $('#app').hidden = true
    const el = $('#landing')
    el.hidden = false
    const tabParam = new URLSearchParams(location.search).get('tab'), asked = tabParam === 'mcp' ? 'claude' : tabParam
    if (error) landTab = 'projects'
    else if (LAND_TABS.some(([id]) => id === asked)) landTab = asked
    const render = ++landRenders
    const current = () => render === landRenders && !el.hidden
    const rec = recents()
    // what the Projects tab lists; `snap` and `mine` come later
    const data = {rec, offline: offlineRepos(), snap: [], mine: getToken() ? {loading: true} : null, repos: getToken() ? {loading: true} : null}
    const hasProjects = () => data.rec.length || data.offline.length || data.snap.length || data.mine || data.repos
    el.innerHTML = `
        <div class="land">
            <div class="land-side">
                <header class="land-brand">
                    <img src="./icons/icon.svg" alt="" width="28" height="28">
                    <div><h1>jetdiff</h1>
                    <div class="land-version" id="land-version">${esc(VERSION)} · <a href="${CHANGELOG_URL}" target="_blank" rel="noopener">Changelog</a></div></div>
                </header>
                <nav class="land-tabs" role="tablist" aria-label="Welcome">${LAND_TABS.map(([id, name]) =>
                    `<button type="button" role="tab" class="land-tab" id="land-tab-${id}" aria-controls="land-${id}" aria-selected="${id === landTab}"
                        tabindex="${id === landTab ? 0 : -1}">${name}</button>`).join('')}</nav>
                <div class="land-account">${accountHtml()}</div>
            </div>
            <main class="land-main">
                <section class="land-panel" role="tabpanel" id="land-projects" aria-labelledby="land-tab-projects"${landTab === 'projects' ? '' : ' hidden'}>
                    ${error ? `<div class="land-error" id="land-error" role="alert">${failureHtml(`<b>${esc(error.title)}</b>`, error, !!retry && (error.retryLabel || true))}</div>` : ''}
                    <div id="land-snap"></div>
                    <div id="land-body"></div>
                </section>
                <section class="land-panel" role="tabpanel" id="land-customize" aria-labelledby="land-tab-customize"${landTab === 'customize' ? '' : ' hidden'}>${customizeHtml()}</section>
                <section class="land-panel" role="tabpanel" id="land-learn" aria-labelledby="land-tab-learn"${landTab === 'learn' ? '' : ' hidden'}>${learnHtml()}</section>
                <section class="land-panel" role="tabpanel" id="land-claude" aria-labelledby="land-tab-claude"${landTab === 'claude' ? '' : ' hidden'}>${claudeHtml()}</section>
            </main>
        </div>`

    const tabs = [...el.querySelectorAll('.land-tab')]
    const selectTab = (tab, focus = false) => {
        landTab = tab.id.slice('land-tab-'.length)
        for (const t of tabs) {
            const on = t === tab
            t.setAttribute('aria-selected', on)
            t.tabIndex = on ? 0 : -1
            $('#' + t.getAttribute('aria-controls')).hidden = !on
        }
        if (focus) tab.focus()
        // in place, as the app's tabs are kept (setTab): a link to the page opens the tab
        const p = new URLSearchParams(location.search)
        if (landTab === 'projects') p.delete('tab')
        else p.set('tab', landTab)
        history.replaceState(history.state, '', p.size ? '?' + p : location.pathname)
    }
    for (const t of tabs) t.onclick = () => selectTab(t)
    $('.land-tabs', el).onkeydown = (e) => {
        const i = tabs.indexOf(document.activeElement)
        const to = {ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1}[e.key]
        if (i < 0 || to === undefined) return
        e.preventDefault()
        selectTab(tabs[(to + tabs.length) % tabs.length], true)
    }

    // the Projects tab: a first visit's welcome, or the lists; drawn again when what it lists comes
    let shownEmpty = null
    const renderBody = () => {
        const empty = !hasProjects()
        if (empty !== shownEmpty) {
            const typed = $('#open-input')?.value
            const focused = document.activeElement?.id === 'open-input'
            $('#land-body').innerHTML = empty ? emptyProjectsHtml() : projectsHtml()
            $('#land-projects').classList.toggle('land-first', empty)
            shownEmpty = empty
            wireBody()
            if (typed) $('#open-input').value = typed
            if (focused) $('#open-input').focus()
        }
        if (!empty) renderLists()
    }
    const renderLists = () => {
        const focused = document.activeElement?.closest?.('.land-open')?.getAttribute('href')
        const groups = []
        if (data.rec.length) groups.push(landGroupHtml('recent', 'Recent', data.rec.map((r) => landItemHtml(recentItem(r))).join('')))
        if (data.mine) {
            const m = data.mine
            groups.push(landGroupHtml('mine', 'Your open pull requests', m.loading ? landNote('Loading…') : m.error ? landNote(`Could not list your pull requests: ${esc(m.error)}`)
                : m.prs.length ? m.prs.map((p) => landItemHtml(prItem(p, p.number, p.title, {draft: p.draft}))).join('') : landNote('None')))
        }
        if (data.repos) {
            const r = data.repos
            groups.push(landGroupHtml('repos', 'Your repositories', r.loading ? landNote('Loading…') : r.error ? landNote(`Could not list your repositories: ${esc(r.error)}`)
                : r.list.length ? r.list.map((x) => landItemHtml(repoItem(x))).join('') : landNote('None'), r.list?.length ?? null))
        }
        if (data.offline.length) {
            groups.push(landGroupHtml('offline', `${icons.download} Available offline`, data.offline.map((r) =>
                r.prs.map((p) => landItemHtml(prItem(r, p.number, p.title))).join('')).join('')))
        }
        for (const r of data.snap) {
            groups.push(landGroupHtml('snap:' + repoName(r), esc(repoName(r)), r.prs.map((p) => landItemHtml(prItem(r, p.number, p.title))).join(''), r.prs.length))
        }
        $('#land-lists').innerHTML = groups.join('')
        filterLists()
        if (focused) el.querySelector(`.land-open[href="${CSS.escape(focused)}"]`)?.focus()
    }
    const filterLists = () => {
        const words = ($('#land-search')?.value || '').toLowerCase().split(/\s+/).filter(Boolean)
        let any = false
        for (const g of el.querySelectorAll('.land-group')) {
            let shown = 0
            for (const li of g.querySelectorAll('.land-item')) {
                li.hidden = !words.every((w) => li.dataset.match.includes(w))
                if (!li.hidden) shown++
            }
            // a search looks into collapsed groups too, and hides the groups with nothing that matches
            g.hidden = !!words.length && !shown
            $('.land-list', g).hidden = words.length ? false : landCollapsed.has(g.dataset.group)
            any ||= !g.hidden
        }
        $('#land-nothing').hidden = any
    }
    const visibleRows = () => [...el.querySelectorAll('.land-item')].filter((li) => li.offsetParent).map((li) => $('.land-open', li))

    const removeRecent = (key) => {
        const list = recents(), at = list.findIndex((r) => r.key === key)
        if (at < 0) return
        const [gone] = list.splice(at, 1)
        store.set('recent', list)
        data.rec = list
        renderBody()
        toast(`Removed ${gone.label} from Recent`, 'info', 6000, {label: 'Undo', run: () => {
            const now = recents().filter((r) => r.key !== key)
            now.splice(at, 0, gone)
            store.set('recent', now)
            data.rec = now
            renderBody()
        }})
    }
    // a row's actions (IntelliJ's WelcomeScreenRecentProjectActionGroup): its ⋮, a right-click, the menu key
    const rowMenu = (li, anchor) => {
        const href = $('.land-open', li).href
        openMenu(anchor, [
            {label: 'Open', action: () => go($('.land-open', li).getAttribute('href'))},
            {label: `${icons.external} Open in New Tab`, action: () => window.open(href, '_blank', 'noopener')},
            {label: `${icons.copy} Copy Link`, action: async () => {
                try { await navigator.clipboard.writeText(href); toast('Link copied') } catch { toast(href, 'info', 8000) }
            }},
            ...li.dataset.recent ? ['-', {label: `${icons.close} Remove from Recent`, hint: MAC ? '⌥⌫' : 'Alt+Delete', action: () => removeRecent(li.dataset.recent)}] : [],
        ], {align: 'right', keys: true})
    }
    const moreMenu = (anchor) => openMenu(anchor, [
        {label: `${icons.download} Download for Offline…`, action: () => offlineDialog()},
        {label: 'Import Offline Pack…', action: () => pickPack()},
        '-',
        {label: `${icons.lock} ${getToken() ? 'GitHub Access…' : 'Add a GitHub Token…'}`, action: tokenDialog},
    ], {keys: true})

    function wireBody() {
        $('#open-form').onsubmit = (e) => {
            e.preventDefault()
            const t = parseTarget($('#open-input').value)
            if (!t) return toast('Paste a GitHub link: a repository, branch, file, pull request, commit or compare', 'error')
            navigate(t)
        }
        completeLinks($('#open-input'), rec)
        $('#land-folder').onclick = () => openFolderDialog()
        $('#land-compare').onclick = () => compareFoldersDialog()
        $('#land-more').onclick = (e) => moreMenu(e.currentTarget)
        const search = $('#land-search')
        if (!search) return
        search.oninput = filterLists
        search.onkeydown = (e) => {
            const rows = visibleRows()
            if (e.key === 'ArrowDown' && rows.length) { e.preventDefault(); rows[0].focus() }
            // IntelliJ's search opens the project it found
            else if (e.key === 'Enter' && search.value.trim() && rows.length) { e.preventDefault(); rows[0].click() }
        }
        const lists = $('#land-lists')
        lists.onclick = (e) => {
            const head = e.target.closest('.land-group-head')
            const more = e.target.closest('.land-item-more')
            if (head) {
                const id = head.closest('.land-group').dataset.group
                if (landCollapsed.has(id)) landCollapsed.delete(id)
                else landCollapsed.add(id)
                renderLists()
                $(`.land-group[data-group="${CSS.escape(id)}"] .land-group-head`, lists)?.focus()
            } else if (more) rowMenu(more.closest('.land-item'), more)
        }
        lists.oncontextmenu = (e) => {
            const li = e.target.closest('.land-item')
            if (!li) return
            e.preventDefault()
            rowMenu(li, $('.land-item-more', li))
        }
        lists.onkeydown = (e) => {
            const row = e.target.closest('.land-open')
            if (!row) return
            const rows = visibleRows(), i = rows.indexOf(row)
            const to = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1}[e.key]
            if (to !== undefined) {
                e.preventDefault()
                if (to < 0) search.focus()
                else rows[Math.min(to, rows.length - 1)].focus()
            } else if ((e.key === 'Delete' || e.key === 'Backspace') && e.altKey && row.parentElement.dataset.recent) {
                e.preventDefault()
                removeRecent(row.parentElement.dataset.recent)
            } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                e.preventDefault()
                rowMenu(row.parentElement, $('.land-item-more', row.parentElement))
            }
        }
    }
    renderBody()
    if (retry) onRetry($('#land-error'), retry)

    $('#land-token').onclick = tokenDialog
    if (!getToken()) authConfig().then((cfg) => {
        const go = $('#land-signin')
        if (!go) return
        // without Sign in with GitHub, the token is the way in
        if (!cfg) return void Object.assign($('#land-token'), {className: 'btn land-wide', innerHTML: `${icons.lock} Add a GitHub Token…`})
        go.hidden = false
        go.onclick = signIn
    })
    $('#land-theme').onchange = (e) => setThemeId(e.target.value)
    $('#land-keymap').onchange = (e) => setKeymapSetting(e.target.value)
    $('#land-offline').onclick = () => offlineDialog()
    $('#land-pack').onclick = () => pickPack()
    $('#land-mcp-copy').onclick = async () => {
        try {
            await navigator.clipboard.writeText(mcpUrl())
            toast('Copied: paste it into Claude\'s Add custom connector')
        } catch {
            getSelection().selectAllChildren($('#land-mcp-url'))
            toast('Select and copy the highlighted URL', 'error')
        }
    }
    $('#land-agent-copy').onclick = async () => {
        try {
            await navigator.clipboard.writeText(AGENT_LINE)
            toast('Copied: paste it into CLAUDE.md or AGENTS.md')
        } catch {
            // no clipboard access (an insecure origin, a refused permission): select it to copy by hand
            getSelection().selectAllChildren($('#land-agent-line'))
            toast('Select and copy the highlighted line', 'error')
        }
    }
    snapshotRepos().then((repos) => {
        if (!repos?.length || !current()) return
        const n = repos.reduce((a, r) => a + r.prs.length, 0)
        const saved = new Set(offlineRepos().map(repoName))
        const all = repos.every((r) => saved.has(repoName(r)))
        const status = all ? `${icons.check} On this device: they open with no network.`
            : 'Download them once on this device (online), then they open with no network.'
        $('#land-snap').innerHTML = `
            <div class="land-snap">
                <div class="land-snap-text"><b>${n} pull requests</b> from ${repos.map((r) => esc(repoName(r))).join(' and ')}, recorded for reading offline.
                <div class="dim small">${status}</div></div>
                <button class="btn ${all ? '' : 'btn-primary'}" id="land-snap-go">${icons.download} ${all ? 'Update the download' : 'Download everything for offline'}</button>
            </div>`
        $('#land-snap-go').onclick = () => offlineDialog({all: repos})
        data.snap = repos
        renderBody()
    })
    if (data.mine) {
        searchMyPullRequests().then((prs) => { data.mine = {prs} }).catch((e) => {
            data.mine = !navigator.onLine || e.status === 503 ? null : {error: errorText(e)}
        }).then(() => { if (current()) renderBody() })
    }
    if (data.repos) {
        listMyRepositories().then((list) => { data.repos = {list} }).catch((e) => {
            data.repos = !navigator.onLine || e.status === 503 ? null : {error: errorText(e)}
        }).then(() => { if (current()) renderBody() })
    }
}

const state = {
    target: null,
    cs: null, // the loaded change set
    order: [], // files in tree order
    index: -1,
    tab: 'changes', // the active tab: 'changes' (the diff), 'log' or 'timeline'
    openTabs: new Set(['log']), // the tabs open besides the diff, for the pull request shown
    viewed: new Set(),
    viewedRemote: null, // {id} when Viewed syncs with GitHub
    monaco: null,
    sbs: null,
    unified: null,
    differ: null,
    models: [],
    loadId: 0,
    fileLoadId: 0,
    tree: null,
    edits: new Map(), // path -> edited text of the branch's head, not committed yet (empty off a PR's full changes)
    added: new Set(), // the paths of the edits that are new files
    where: null, // the branch of the view shown, whose Shelf shows (editWhereOf)
    editWhere: null, // the branch whose edits show, null when not on a PR's full changes; kept while a load attaches the next
    editKey: null, // its key in storage (editKeyOf)
    editHead: null, // the head commit the edits were made on
    editsBase: new Map(), // the edits as this tab last read or wrote them in storage: the others are its own changes
    editsUnsaved: false, // storage refused the last write of the edits
    ready: false, // the change set and its edits are shown (Commit is off while a load attaches the edits)
    commitGen: 0, // a commit or an undo: a newer one cancels the reload an older one waits for
    headMessage: null, // {sha, text}: the head commit's message, for Amend
    cmtExcluded: new Set(), // edited files unchecked in the Commit panel
    commitTab: 'commit', // the Commit tool window's tab shown last: 'commit' or 'shelf'
    shelfSel: null, // the Shelf's selection: {id, path} (path null for a whole entry)
    shelfCollapsed: new Set(), // the ids of the Shelf's entries collapsed
    shelfShown: null, // the shelved file shown against its current version: {id, path}
    shelfModels: null, // its two models, disposed when the next file shows
    editing: true, // edit mode: the right side (the PR head) is editable as it shows; the pencil turns it off
    inFolder: false, // a folder shows, whose files are edited as they show
    editingElsewhere: true, // edit mode as it was before a folder showed
    editableFile: false,
    pristine: null, // the open file's text at the head
    editableLeft: false, // the left side of the file shown is editable too (two folders compared)
    leftPristine: null, // its text as read
    back: [], // the places Navigate Back goes to (rememberPlace), and Forward again
    forward: [],
    outside: null, // the file shown outside the changes (Go to Declaration): its location, with its language
    notes: [], // what the change set shown leaves out or could not read (changeSetNotices)
    mdHeld: false, // the open file is Markdown too long to preview, shown as code
    mdShown: new Set(), // the long Markdown files Preview was asked to show anyway
    mdSplit: false, // the open Markdown file shows as Code and Preview: the code in one column, its preview beside it
    projectView: false, // a pull request shows its head branch's Project tree (`cs.project`) in place of its changes
    mdSide: null, // that preview (showMdSide)
    codeFor: null, // the file just made here (New File), which opens as code to type in, whatever Preview says
    vsHead: false, // files opened from the commit panel: an edited file of a pull request shows your changes (openFileAt)
    shownVsHead: false, // the file shown is shown so
    headTexts: new Map(), // path -> the text at the head of files opened, for the commit panel's counts of your edits
}

const currentFile = () => state.order[state.index]

function go(url) {
    history.pushState(null, '', url)
    route()
}

function navigate(target, file) {
    const p = targetToParams(target)
    if (file) p.set('file', file)
    // the tabs belong to the pull request: another one opens with its own
    if (viewKey(target) === state.lastPr) withTabs(p)
    go('?' + p.toString())
}

const navigateHere = (target) => navigate(target, currentFile()?.path)

const prTarget = (number) => ({type: 'pr', owner: state.target.owner, repo: state.target.repo, number})

function reloadTarget() {
    if (isFolder(state.cs)) return reloadFolder()
    if (isCompare(state.cs)) return runCompare(state.cs.folders.left, state.cs.folders.right)
    if (state.target) route(true)
}

/** The page's URL without the parameter `name`, in place. */
function dropParam(name) {
    const p = new URLSearchParams(location.search)
    p.delete(name)
    history.replaceState(null, '', p.size ? '?' + p : location.pathname)
}

/** Asks before showing another site's recorded data; `open` runs on Open, `cancel` on Cancel or Escape. */
function askRecorded(host, open, cancel) {
    let answered = false
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>Open recorded pull requests from ${esc(host)}?</h2>
            <p class="dim">This data comes from that site, not from GitHub.</p>
            <div class="dlg-actions"><span class="spacer"></span>
                <button type="button" id="rec-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary" id="rec-open">Open</button></div>
        </form>`, {focus: '#rec-cancel', cancel: '#rec-cancel'})
    $('form', dlg).onsubmit = (e) => {
        e.preventDefault()
        answered = true
        dlg.close()
        open()
    }
    dlg.addEventListener('close', () => { if (!answered) { answered = true; cancel() } }, {once: true})
}

async function route(force = false) {
    const params = new URLSearchParams(location.search)
    const ask = snapshotToAsk()
    if (ask) {
        return askRecorded(new URL(ask).host, () => { answerSnapshot(true); renderRecordedBar(); route(true) },
            () => { answerSnapshot(false); dropParam('snap'); route(true) })
    }
    renderRecordedBar()
    const packs = params.get('packs')
    if (httpsUrl(packs) && !state.packsLoading) {
        // a link imported before opens with no question (and no download)
        if (!otherSite(packs) || store.raw('packsFrom') === packsBase(packs)) return loadPacksFrom(packs)
        return askRecorded(new URL(packs).host, () => loadPacksFrom(packs), () => { dropParam('packs'); route(true) })
    }
    const target = paramsToTarget(params)
    if (!target) {
        state.cs = null
        state.key = null
        state.packAnswered = false
        renderRecordedBar()
        // a GitHub-style path that is no GitHub link comes from 404.html (redirect.js): said once
        let path = params.get('path')
        if (path) dropParam('path')
        // only a path is said back: a link made up to show other words there shows none
        if (!/^\/\S{0,200}$/.test(path || '')) path = null
        const why = path ?`${location.host}${path} is not a pull request, commit, compare or branch: a GitHub link with github.com replaced by ${location.host} opens one, as in ${location.host}/owner/repo/pull/123`
            : targetParamsError(params)
        return showLanding(why ? {title: 'This link opens nothing', message: why} : null)
    }
    if (target.spec || target.kind === 'repo') return openSpec(target)
    if (target.type === 'folder' && !localChangeSet(target)) {
        // what a folder's link names is not open in this tab (a reload, or a link from elsewhere): asked for again
        history.replaceState(null, '', location.pathname)
        state.cs = null
        state.key = null
        const two = !!target.with
        return showLanding({title: two ? `Compare ${target.name} with ${target.with} again` : `Open ${target.name} again`,
            message: `A page cannot open a folder of this device by itself, after a reload or from a link: ${two ? 'Compare Folders… asks for the two' : 'Open Folder… asks for it'} again.`,
            retryLabel: two ? `${icons.sideBySide} Compare Folders…` : `${icons.folder} Open Folder…`}, two ? compareFoldersDialog : openFolderDialog)
    }
    const file = params.get('file')
    const line = file && linkLine(params)
    const key = targetToParams(target).toString()
    if (!force && state.cs && state.key === key) {
        if (file && file !== currentFile()?.path) await selectFile(file, false)
        if (line) revealLinkLine(file, line)
        return
    }
    state.key = key
    await openTarget(target, file, line)
}

/** The line a link names in its file (`&line=`, as the MCP server writes it), or null. */
function linkLine(params) {
    const n = +params.get('line')
    return Number.isInteger(n) && n >= 1 ? n : null
}

/**
 * Shows a link's line in the file it names, once open: the new version's line (the old one's in a deleted file), as
 * GitHub's links name a line; a Markdown preview has no lines to go to.
 */
function revealLinkLine(path, line) {
    const f = currentFile()
    if (f?.path !== path) return
    const old = f.status === 'removed'
    const ed = isShown('file') ? state.fileEd : isShown('sbs') ? (old ? state.sbs.left : state.sbs.right)
        : isShown('unified') ? (old && viewMode() === 'sbs' ? state.unified.getOriginalEditor() : state.unified.getModifiedEditor()) : null
    if (ed?.getModel()) reveal(ed, Math.min(line, ed.getModel().getLineCount()), 1)
}

/**
 * A GitHub tree or blob path (`target.spec`): the branch it names opens, at the path, in place of the link; a repository
 * (`kind` 'repo'), its default branch.
 */
async function openSpec(target) {
    // GitHub is asked which branch the link names before anything opens: the wait shows where the user is
    const finding = target.kind === 'repo' ? `Finding ${repoName(target)}'s default branch on GitHub…` : `Finding the branch of ${target.spec} in ${repoName(target)} on GitHub…`
    const splash = $('#splash-status')
    if (!$('#app').hidden) setLoading(true)
    const closeFinding = !$('#landing').hidden ? toast(finding, 'info', 30000) : null
    if ($('#app').hidden && $('#landing').hidden && splash) splash.textContent = finding
    let r
    try {
        r = target.kind === 'repo' ? {branch: (await getRepo(target.owner, target.repo)).default_branch}
            : await resolveBranchSpec(target.owner, target.repo, target.spec)
    } catch (e) {
        closeFinding?.()
        // a sign-in's own reason (installHint) says more
        if (target.kind === 'repo' && e.status === 404 && !e.action) {
            return showLanding({title: `Could not open ${repoName(target)}`, message: `GitHub has no repository ${repoName(target)}, or it is private${
                getToken() ? ' and the token has no access to it' : ': sign in or add a GitHub token'}`, detail: e.detail})
        }
        return showLanding({title: `Could not open ${labelForTarget(target)}`, message: e.message || String(e), detail: e.detail, action: e.action}, () => route(true))
    }
    closeFinding?.()
    if (!r) {
        return showLanding({title: 'This link opens nothing', message: `${repoName(target)} has no branch that ${target.spec} starts with: `
            + `jetdiff opens a branch from a GitHub ${target.kind} link (not a tag or a commit yet)`})
    }
    const p = targetToParams({type: 'branch', owner: target.owner, repo: target.repo, branch: r.branch})
    // the link's own file= (a repository's), and its line=, go along
    const asked = new URLSearchParams(location.search)
    const file = r.path || asked.get('file')
    if (file) p.set('file', file)
    if (file && linkLine(asked)) p.set('line', asked.get('line'))
    history.replaceState(null, '', '?' + p)
    return route(true)
}

async function openTarget(target, file, line = null) {
    // a folder left behind keeps its edits in this tab: what was typed last goes to its disk now
    if (isLocal(state.cs)) saveFolder()
    const id = ++state.loadId
    // what the load before still asks GitHub for is not needed any more
    state.loadCtl?.abort()
    const {signal} = state.loadCtl = new AbortController()
    // the change set shown before is gone: a file of it still loading must not show, and no step or mark acts on it
    state.fileLoadId++
    state.fileCtl?.abort()
    state.cs = null
    state.where = null
    state.order = []
    state.index = -1
    state.shelfShown = null
    // the places Back goes to are another change set's
    if (!state.target || viewKey(state.target) !== viewKey(target)) {
        state.back = []
        state.forward = []
    }
    state.target = target
    state.ready = false
    state.notes = []
    state.mdShown = new Set()
    state.headTexts = new Map()
    state.offlineCopy = false
    state.packAnswered = false
    renderOffline()
    renderRecordedBar()
    renderCommitPanel(false)
    // a file whose check could not read GitHub is checked again
    for (const [k, v] of shelfChecks) if (v === 'error') shelfChecks.delete(k)
    renderShelf()
    $('#landing').hidden = true
    $('#app').hidden = false
    buildShell()
    renderNotes()
    setLoading(true)
    $('#title').textContent = labelForTarget(target)
    // another pull request's conversation goes, and its load stops
    if (state.timelineKey && state.timelineKey !== (target.type === 'pr' ? prKey(target) : null)) {
        state.timelineKey = null
        state.timelineCtl?.abort()
        $('#timeline-host').innerHTML = ''
    }
    state.tree.clear()
    $('#tree').innerHTML = `<div class="tree-msg dim">Loading ${target.type === 'branch' || (target.type === 'folder' && !target.with) ? 'files' : 'changes'}…</div>`
    showMessage('')
    let cs
    try {
        ;[cs] = await Promise.all([target.type === 'folder' ? localChangeSet(target) : loadChangeSet(target, {signal}), ensureMonaco()])
    } catch (e) {
        if (id !== state.loadId) return
        setLoading(false)
        console.error(e)
        // a branch is not downloaded for offline use: the service worker has it only if it was opened before
        const offline = target.type === 'branch' && (e.network || e.stalled || e.status === 503)
            ? ' Offline, a branch opens only if it was opened on this device before: Download for offline saves pull requests, not branches.' : ''
        return showLanding({title: `Could not open ${labelForTarget(target)}`, message: (e.message || String(e)) + offline, detail: e.detail, action: e.action}, reloadTarget)
    }
    if (id !== state.loadId) return
    // the change set is shown with its edits only: until then, a commit would put edits made on the previous head
    // onto this one
    const where = editWhereOf(cs)
    const key = isLocal(cs) ? FOLDER_EDITS : where && editsShown(cs) ? editKeyOf(where) : null
    if (isLocal(cs)) flushEdits()
    // a folder's edits are its own Map, shared with the view: Back and Forward find them as they were; two compared
    // show the right one's as the head's (the left one's: editFolders)
    const head = cs.folder || cs.folders?.right
    const attached = head ? {edits: head.edits, added: head.added} : await attachEdits(where, key, cs.headSha, id, signal)
    if (!attached) return
    state.cs = cs
    state.where = where
    state.editWhere = key ? where : null
    state.editKey = key
    state.editHead = key ? cs.headSha : null
    state.edits = attached.edits
    state.added = attached.added
    state.editsBase = new Map(attached.edits)
    state.ready = true
    if (key && key !== FOLDER_EDITS && $('#cmt-amend')?.checked) loadHeadMessage().then(() => renderCommitPanel(false))
    // a folder's files are edited as they show, as in the IDE; the pencil elsewhere stays as it was set there
    if (isLocal(cs) !== state.inFolder) {
        state.inFolder = isLocal(cs)
        if (state.inFolder) state.editingElsewhere = state.editing
        state.editing = state.inFolder || !!state.editingElsewhere
    }
    const pk = viewKey(target)
    let tab = state.tab
    if (state.lastPr !== pk) {
        state.lastPr = pk
        state.cmtExcluded = new Set()
        tab = tabsFromUrl()
    }
    // a pull request's Project tree, as the URL keeps it (side=project)
    state.projectView = false
    if (fullPr(cs) && new URLSearchParams(location.search).get('side') === 'project') {
        await readProject(cs)
        if (id !== state.loadId) return
        state.projectView = !!cs.project
    }
    setTreeFiles()
    renderEdits()
    changeSetNotices(cs)
    // a folder cannot open again from a link: it is no recent
    if (!isLocal(cs)) addRecent(target, isBranch(cs) ? cs.branch.subject : cs.title)
    document.title = isBranch(cs) ? `${cs.branch.name} · ${repoName(target)}` : isLocal(cs) ? `${cs.title} · jetdiff` : `${cs.title} · ${labelForTarget(target)}`
    renderHeader()
    if (tab === 'timeline' && !$('#tab-timeline').hidden) openTimeline()
    else setTab(tab === 'log' && !$('#tab-log').hidden ? 'log' : 'changes')
    if (isProject(cs)) {
        state.viewed = new Set()
        renderViewed()
        if (file) {
            await openPath(file)
            return line && revealLinkLine(file, line)
        }
        // as GitHub shows a repository: its README
        const readme = state.order.findIndex((f) => /^readme(\.|$)/i.test(f.path))
        return readme >= 0 ? openFileAt(readme, false) : showNoFile()
    }
    // two folders compared have no Viewed marks: they would be stored
    if (isLocal(cs)) {
        state.viewed = new Set()
        renderViewed()
    } else loadViewed(signal)
    if (!state.order.length) {
        setLoading(false)
        updateToolbar()
        return showMessage(isCompare(cs) ? noDifferences(cs) : 'No changed files')
    }
    if (state.projectView && file && !listed(file)) {
        await openPath(file)
        return line && revealLinkLine(file, line)
    }
    const start = file ? state.order.findIndex((f) => f.path === file) : state.order.findIndex(inChanges)
    if (start < 0) addNote(`${file} is not among the changed files: the first one shows instead.`)
    // at a link's line, not at the first difference
    await openFileAt(start >= 0 ? start : 0, false, start >= 0 && !!line)
    if (start >= 0 && line) revealLinkLine(file, line)
}

/**
 * The files the tree shows: the change set's, and the files edited here that it does not list (a new file; a file a pull
 * request does not change; in a branch, a file of a folder not read yet).
 */
function viewFiles() {
    const cs = state.cs
    // a pull request's Project tree: its head's files, those it changes as it lists them (their status marks them)
    let files = cs.files
    if (state.projectView && cs.project) {
        const changed = new Map(cs.files.map((f) => [f.path, f]))
        files = cs.project.files.map((f) => changed.get(f.path) || f)
    }
    // a compare lists the files that differ: one made the same by a copy is not listed again for its edit
    if (!state.editKey || isCompare(cs)) return {files, extra: []}
    const shown = new Set(files.map((f) => f.path))
    const extra = [...state.edits.keys()].filter((p) => !shown.has(p)).sort().map((path) => {
        const created = state.added.has(path)
        return {path, status: created ? 'added' : projectTree(cs) ? '' : 'modified', additions: null, deletions: null, created}
    })
    return {files: extra.length ? [...files, ...extra] : files, extra}
}

const extraKey = (extra) => extra.map((f) => `${f.status}:${f.path}`).join('\n')

/** Shows the view's files in the tree; the file open stays, or goes when it is not among them any more. */
function setTreeFiles() {
    const cs = state.cs
    const open = currentFile()?.path
    const {files, extra} = viewFiles()
    state.treeExtra = extraKey(extra)
    state.tree.setFiles(files, projectTree(cs) ? {project: true, lazy: (treeSource(cs).lazyDirs || []).map((d) => d.path), label: cs.repo} : {marks: !isLocal(cs)})
    state.order = state.tree.order
    state.index = open ? state.order.findIndex((f) => f.path === open) : -1
    if (!open || state.index >= 0 || state.shelfShown) return
    if (!isProject(cs) && state.order.length) openFileAt(0, false)
    else showNoFile()
}

/** What shows with no file open: in a branch, where to find one; else no changed files. */
function showNoFile() {
    state.fileLoadId++
    state.index = -1
    state.editableFile = false
    state.editableLeft = false
    state.plain = false
    setLoading(false)
    applyEditable()
    const name = isProject(state.cs) && projectName(state.cs)
    $('#file-pos').textContent = ''
    $('#st-lang').innerHTML = ''
    $('#st-stat').innerHTML = ''
    if (name) $('#tab-label').textContent = name
    showMessage(name ? `Choose a file of <b>${esc(name)}</b> in the Project tree${canEditPr() ? `, or make one with New File (${icons.newFile})` : ''}`
        : isCompare(state.cs) ? noDifferences(state.cs) : 'No changed files')
}

/** Opens a file of the branch by its path, reading the folders above it not read yet; a folder opens in the tree. */
async function openPath(path, push = false) {
    const cs = state.cs
    for (;;) {
        const i = state.order.findIndex((f) => f.path === path)
        if (i >= 0) return openFileAt(i, push)
        const d = treeSource(cs)?.lazyDirs?.find((x) => path === x.path || path.startsWith(x.path + '/'))
        if (!d || !await loadFolder(d.path) || state.cs !== cs) break
    }
    if (state.cs !== cs) return
    if (state.tree.hasDir(path)) state.tree.selectDir(path)
    else addNote(`${path} is not in ${isProject(cs) ? projectName(cs) : cs.pr ? cs.pr.head.ref : 'these files'}: no file or folder has this path.`)
    showNoFile()
}

/** Reads the folder `path` of a local folder, or of a branch whose tree GitHub listed in part; true once it is in the tree. */
async function loadFolder(path) {
    const cs = state.cs, src = treeSource(cs), d = src?.lazyDirs?.find((x) => x.path === path)
    if (!d) return false
    try {
        const {files, dirs} = isFolder(cs) ? await listFolder(cs.folder, path) : await getTreeFiles(cs.owner, cs.repo, d.sha, path)
        if (state.cs !== cs) return false
        src.files.push(...files)
        src.lazyDirs = [...src.lazyDirs.filter((x) => x !== d), ...dirs]
        src.readDirs?.add(path)
        setTreeFiles()
        return true
    } catch (e) {
        if (state.cs !== cs) return false
        state.tree.folderFailed(path)
        toast(`Could not read the folder ${path}: ${errorText(e)}`, 'error', 8000)
        return false
    }
}

/** What the change set leaves out or could not read: notes over the view, until closed or the next load. */
function changeSetNotices(cs) {
    const base = cs.pr?.base.ref
    const n = cs.incomplete, c = cs.commitsIncomplete
    state.notes = [
        ...cs.notes || [],
        cs.branch && cs.lazyDirs && `${cs.branch.name} has too many files for GitHub to list at once: its folders are read as they open, and Search Everywhere finds the files of the folders read so far.`,
        cs.noMergeBase && `GitHub did not give the merge base: the diff is against the tip of ${base}, not where the pull request branched off, so it can show changes made on ${base} since.`,
        n && (n.total ? `Showing ${n.shown} of ${n.total} changed files: GitHub lists at most ${n.limit}.`
            : `The list of files may be incomplete: GitHub lists at most ${n.limit}.`),
        cs.commitsError && `The commits of the pull request could not be read (${cs.commitsError}): the Log and the commit list are empty. Reload to try again.`,
        c && (cs.pr ? `Showing ${c.shown} of ${c.total} commits: GitHub lists at most ${c.limit} of a pull request.`
            : `Showing the first ${c.shown} of ${c.total} commits: the Log reads at most ${c.limit}.`),
    ].filter(Boolean)
    renderNotes()
}

/** Adds a note over the view, for the change set shown. */
function addNote(text) {
    state.notes.push(text)
    renderNotes()
}

function renderNotes() {
    const el = $('#notes')
    el.hidden = !state.notes.length
    el.innerHTML = state.notes.map((t, i) => `<div class="note" role="status">${icons.info}<span class="note-text">${esc(t)}</span>
        <button class="tb-btn note-x" data-i="${i}" title="Close">${icons.close}</button></div>`).join('')
}

async function ensureMonaco() {
    if (!state.monaco) {
        const monaco = await loadMonaco()
        await applyTheme(monaco, themeById(settings.theme))
        registerAppCommands(monaco, {[DECLARATION]: () => goToDeclaration(), [BACK]: () => goBack(-1), [FORWARD]: () => goBack(1),
            [APPLY_LEFT]: () => applyDiff('R'), [APPLY_RIGHT]: () => applyDiff('L')})
        setKeymap(monaco, settings.keymap)
        state.monaco = monaco
    }
    return state.monaco
}

let shellBuilt = false
function buildShell() {
    if (shellBuilt) return
    shellBuilt = true
    const app = $('#app')
    app.innerHTML = `
        <header class="titlebar">
            <button class="tb-btn only-mobile" id="btn-drawer" title="Changed files">${icons.menu}</button>
            <a class="proj" id="proj" href="./" title="Open another pull request"><span class="proj-badge" id="proj-badge"></span><span class="proj-name" id="proj-name"></span></a>
            <button class="branch" id="branch" hidden></button>
            <span class="tb-title" id="title"></span>
            <span class="state-pill" id="state-pill"></span>
            <span class="spacer"></span>
            <button class="offline-pill" id="offline-pill" title="Showing saved copies: no network" hidden>${icons.download}<span>Offline</span></button>
            <button class="tb-btn" id="btn-search" title="Search Everywhere (Double Shift)">${icons.search}</button>
            <a class="tb-btn" id="btn-github" target="_blank" rel="noopener" title="Open the pull request on GitHub">${icons.github}</a>
            <button class="tb-btn" id="btn-app" title="Settings: theme, editor font, GitHub token">${icons.gear}</button>
        </header>
        <div class="main">
            <nav class="strip hide-mobile">
                <button class="strip-btn" id="strip-commit" title="Commit and Shelf (edits made here)">${icons.commit}<i class="strip-badge" id="strip-badge" hidden></i></button>
                <button class="strip-btn active" id="strip-changes" title="Changes">${icons.changes}</button>
                <button class="strip-btn" id="strip-project" title="Project: all the files of the pull request's branch" hidden>${icons.folder}</button>
                <button class="strip-btn" id="strip-prs" title="Pull requests of the repository">${icons.pr}</button>
            </nav>
            <aside class="side" id="side">
                <div class="side-head">
                    <button class="side-title" id="side-title" title="Choose a commit"><span id="side-title-text">Changes</span>${icons.chevronDown}</button>
                    <div class="side-tabs" id="side-tabs" hidden>
                        <button class="side-tab" id="stab-commit">Commit</button>
                        <button class="side-tab" id="stab-shelf" title="Edits put aside: shelved here, or kept when the file changed on GitHub">Shelf<span class="side-tab-n" id="stab-shelf-n"></span></button>
                    </div>
                    <button class="tb-btn only-mobile" id="btn-drawer-close" title="Close">${icons.close}</button>
                </div>
                <div class="pr-head" id="pr-head" hidden>
                    <div class="pr-title" id="pr-title"></div>
                    <div class="pr-links"><button class="pr-link" id="pr-timeline">View Timeline</button><a class="pr-link" id="pr-link" target="_blank" rel="noopener">Open PR on GitHub</a></div>
                    <div class="pr-from"><span>Changes from</span>
                        <button class="pr-commits" id="pr-commits"></button><button class="pr-clear" id="pr-clear" title="Show all commits" hidden>${icons.close}</button>
                        <span class="pr-branch" id="pr-branch"></span>
                    </div>
                </div>
                <div class="side-tools">
                    <button class="tb-btn" id="btn-expand" title="Expand All">${icons.expand}</button>
                    <button class="tb-btn" id="btn-collapse" title="Collapse All">${icons.collapse}</button>
                    <button class="tb-btn" id="btn-reload" title="Reload">${icons.refresh}</button>
                    <button class="tb-btn" id="btn-new-file" title="New File… in the folder selected" hidden>${icons.newFile}</button>
                    <div class="seg side-seg" id="side-seg" hidden>
                        <button class="tb-btn tb-text" id="seg-changes">Changes</button>
                        <button class="tb-btn tb-text" id="seg-project">Project</button>
                    </div>
                    <span class="spacer"></span>
                    <span class="viewed-count" id="viewed-count" title="Files marked as viewed"></span>
                </div>
                <div class="tree" id="tree"></div>
                <div class="prl" id="prl" hidden>
                    <div class="prl-tools">
                        <label class="log-search">${icons.search}<input id="prl-search" placeholder="Search pull requests" spellcheck="false" autocomplete="off"></label>
                    </div>
                    <div class="prl-filters"><button class="prl-state" id="prl-state"></button><span class="spacer"></span><button class="tb-btn" id="prl-reload" title="Reload">${icons.refresh}</button></div>
                    <div class="prl-list" id="prl-list"></div>
                </div>
                <div class="cmt" id="cmt" hidden>
                    <div class="side-tools">
                        <button class="tb-btn" id="cmt-rollback" title="Rollback: discard the edits of the checked files">${icons.undo}</button>
                        <button class="tb-btn" id="cmt-shelve" title="Shelve Changes: move the edits of the checked files to the Shelf">${icons.shelf}</button>
                        <button class="tb-btn" id="cmt-expand" title="Expand All">${icons.expand}</button>
                        <button class="tb-btn" id="cmt-collapse" title="Collapse All">${icons.collapse}</button>
                    </div>
                    <div class="tree" id="cmt-tree"></div>
                    <div class="cmt-bottom">
                        <button class="cmt-shelf" id="cmt-shelf" title="Show the Shelf" hidden></button>
                        <div class="cmt-opts">
                            <label class="cmt-amend" title="Replace the last commit of the branch (a force push)"><input type="checkbox" id="cmt-amend"><span>Amend last commit</span></label>
                            <span class="spacer"></span><span class="cmt-count" id="cmt-count"></span>
                        </div>
                        <textarea id="cmt-msg" placeholder="Commit Message" spellcheck="true"></textarea>
                        <button class="cmt-who" id="cmt-who" title="Commit Options: author and committer"></button>
                        <div class="cmt-local" id="cmt-local" hidden><span class="cmt-local-text" id="cmt-local-text"></span>
                            <button class="btn btn-primary" id="cmt-save"></button></div>
                        <div class="cmt-err" id="cmt-err" hidden></div>
                        <div class="cmt-note dim" id="cmt-note" hidden></div>
                        <div class="cmt-actions">
                            <button class="btn btn-primary" id="cmt-go">Commit and Push</button>
                            <span class="cmt-to dim" id="cmt-to"></span>
                            <button class="tb-btn cmt-gear" id="cmt-options" title="Commit Options: author and committer">${icons.gear}</button>
                        </div>
                    </div>
                </div>
                <div class="shelf" id="shelf" hidden>
                    <div class="side-tools">
                        <button class="tb-btn" id="sh-unshelve">${icons.unshelve}</button>
                        <button class="tb-btn" id="sh-copy">${icons.copy}</button>
                        <button class="tb-btn" id="sh-download">${icons.download}</button>
                        <button class="tb-btn" id="sh-delete">${icons.trash}</button>
                    </div>
                    <div class="tree" id="shelf-list"></div>
                </div>
            </aside>
            <div class="splitter hide-mobile" id="splitter"></div>
            <div class="scrim only-mobile" id="scrim"></div>
            <section class="content">
                <div class="tabs">
                    <button class="tab" id="tab-log" title="Commits">${icons.log}<span>Log</span><i class="tab-x" data-close="log" title="Close">${icons.close}</i></button>
                    <button class="tab active" id="tab-changes">${icons.changes}<span id="tab-label">Changes</span></button>
                    <button class="tab" id="tab-timeline" hidden>${icons.comment}<span>Timeline</span><i class="tab-x" data-close="timeline" title="Close">${icons.close}</i></button>
                </div>
                <div class="notes" id="notes" hidden></div>
                <div class="log-host" id="log-host" hidden></div>
                <div class="timeline-host" id="timeline-host" hidden></div>
                <div class="toolbar" id="toolbar">
                    <button class="tb-btn" id="btn-prev-diff" title="Previous Difference (Shift+F7)">${icons.up}</button>
                    <button class="tb-btn" id="btn-next-diff" title="Next Difference (F7)">${icons.down}</button>
                    <button class="tb-btn hide-mobile" id="btn-open-file" title="Open the file on GitHub: the new or the old version, or its diff">${icons.external}</button>
                    <button class="tb-btn" id="btn-prev-file" title="Previous File (${FILE_KEYS[0]})">${icons.left}</button>
                    <span class="file-pos" id="file-pos"></span>
                    <button class="tb-btn" id="btn-next-file" title="Next File (${FILE_KEYS[1]})">${icons.right}</button>
                    <span class="spacer"></span>
                    <button class="btn btn-primary btn-commit" id="btn-commit" title="Commit the edits to the branch" hidden>${icons.commit}<span></span></button>
                    <button class="tb-btn" id="btn-edit" hidden>${icons.pencil}</button>
                    <label class="viewed-toggle" title="Mark the file as viewed (V)"><input type="checkbox" id="chk-viewed"><span>Viewed</span></label>
                    <span class="diff-count" id="diff-count"></span>
                    <div class="seg seg-md" id="seg-md" hidden>
                        <button class="tb-btn" id="btn-md-code" title="Code">${icons.mdCode}</button>
                        <button class="tb-btn" id="btn-md-split" title="Code and Preview">${icons.mdSplit}</button>
                        <button class="tb-btn" id="btn-md-preview" title="Preview">${icons.mdPreview}</button>
                    </div>
                    <div class="seg" id="seg-view">
                        <button class="tb-btn" id="btn-sbs" title="Side-by-side viewer">${icons.sideBySide}</button>
                        <button class="tb-btn" id="btn-unified" title="Unified viewer">${icons.unified}</button>
                    </div>
                    <button class="tb-btn hide-mobile" id="btn-collapse-unchanged" title="Collapse Unchanged Fragments">${icons.collapse}</button>
                    <button class="tb-btn" id="btn-settings" title="Diff settings">${icons.gear}</button>
                </div>
                <div class="viewer" id="viewer" data-hl="${settings.highlight}">
                    <div class="view" id="view-sbs"></div>
                    <div class="view" id="view-unified">
                        <div class="uni-head" id="uni-head"><span id="uni-left"></span><span id="uni-right"></span></div>
                        <div class="uni-ed" id="uni-ed"></div>
                    </div>
                    <div class="view view-md" id="view-md"></div>
                    <div class="view" id="view-file"></div>
                    <div class="view view-msg" id="view-msg"></div>
                    <div class="md-split-div" id="md-split-div" title="Drag to resize; double-click for half and half"></div>
                    <div class="md-side" id="md-side"></div>
                    <div class="loading-bar" id="loading-bar"></div>
                </div>
            </section>
        </div>
        <footer class="statusbar hide-mobile">
            <span class="st-group" data-tab="changes"><span id="st-lang" class="st-item"></span><span class="spacer"></span><span id="st-stat"></span><span id="st-pos"></span></span>
            <span class="st-group" data-tab="log" hidden><span class="st-item" id="st-log-n"></span><span class="spacer"></span><span class="st-item" id="st-log-sel"></span></span>
            <span class="st-group" data-tab="timeline" hidden><span class="st-item" id="st-tl"></span><span class="spacer"></span><span class="st-item" id="st-tl-n"></span></span>
        </footer>`

    state.tree = new FileTree($('#tree'), {
        // on a phone the drawer covers the diff, so a click brings the diff to the front
        onSelect: (path) => { state.vsHead = false; selectFile(path); if (mobileQuery.matches) { setTab('changes'); closeDrawer() } },
        onOpen: () => setTab('changes'),
        onToggleViewed: (path) => { const f = state.order.find((x) => x.path === path); if (f) toggleViewed(f, !state.viewed.has(path)) },
        onOpenDir: (path) => loadFolder(path),
        onContext: (e, at) => treeMenu(e, at),
    })
    $('#btn-new-file').onclick = () => newFileDialog()
    $('#branch').onclick = (e) => branchPopup(e.currentTarget)
    $('#pr-commits').onclick = (e) => commitMenu(e.currentTarget)
    $('#notes').onclick = (e) => {
        const x = e.target.closest('.note-x')
        if (!x) return
        state.notes.splice(+x.dataset.i, 1)
        renderNotes()
    }
    $('#pr-clear').onclick = () => navigateHere({...state.target, commit: undefined})
    $('#strip-prs').onclick = () => setSidePanel(state.sidePanel === 'prs' ? 'changes' : 'prs')
    // a folder has no Shelf
    $('#strip-commit').onclick = () => setSidePanel(commitWindow() ? 'changes' : isLocal(state.cs) ? 'commit' : state.commitTab)
    $('#stab-commit').onclick = () => setSidePanel('commit')
    $('#stab-shelf').onclick = () => setSidePanel('shelf')
    $('#shelf-list').onclick = (e) => onShelfClick(e)
    $('#sh-unshelve').onclick = (e) => shelfAction(e.currentTarget, unshelveSelected)
    $('#sh-copy').onclick = (e) => shelfAction(e.currentTarget, copySelected)
    $('#sh-download').onclick = (e) => shelfAction(e.currentTarget, downloadSelected)
    $('#sh-delete').onclick = (e) => shelfAction(e.currentTarget, deleteSelected)
    state.cmtTree = new FileTree($('#cmt-tree'), {
        checks: true,
        rootLabel: 'Changes',
        onSelect: (path) => { state.vsHead = true; selectFile(state.cmtPaths?.get(path) ?? path); setTab('changes'); if (mobileQuery.matches) closeDrawer() },
        onToggleViewed: (path) => { state.cmtExcluded.has(path) ? state.cmtExcluded.delete(path) : state.cmtExcluded.add(path); renderCommitPanel() },
    })
    $('#cmt-expand').onclick = () => state.cmtTree.collapseAll(false)
    $('#cmt-collapse').onclick = () => state.cmtTree.collapseAll(true)
    $('#cmt-rollback').onclick = () => rollbackChecked()
    $('#cmt-shelve').onclick = () => shelveDialog()
    $('#cmt-amend').onchange = () => onAmendToggle()
    $('#cmt-msg').oninput = () => renderCommitPanel(false)
    $('#cmt-msg').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doCommit() } }
    $('#cmt-go').onclick = () => doCommit()
    $('#cmt-save').onclick = () => editFolders()[0]?.folder.writable ? saveAll() : downloadEdits(checkedLocal())
    $('#cmt-err').onclick = (e) => {
        const b = e.target.closest('[data-overwrite]')
        const folder = b && editFolders().find((x) => x.side === b.dataset.side)?.folder
        if (folder) saveFolder([b.dataset.overwrite], {force: true, asked: true, folder})
    }
    $('#cmt-options').onclick = () => commitOptionsDialog()
    $('#cmt-shelf').onclick = () => setSidePanel('shelf')
    $('#cmt-who').onclick = () => commitOptionsDialog()
    $('#prl-state').onclick = (e) => openMenu(e.currentTarget, ['open', 'closed', 'merged', 'all'].map((v) => ({
        label: cap(v), checked: state.prlState === v, action: () => { state.prlState = v; loadPrList() },
    })))
    $('#prl-reload').onclick = () => loadPrList()
    let prlTimer
    $('#prl-search').oninput = () => { clearTimeout(prlTimer); prlTimer = setTimeout(loadPrList, 450) }
    $('#prl-list').onclick = (e) => {
        const a = e.target.closest('.prl-item')
        if (!a) return
        e.preventDefault()
        setSidePanel('changes')
        closeDrawer()
        navigate(prTarget(+a.dataset.n))
    }
    $('#btn-prev-diff').onclick = () => stepDiff(-1)
    $('#btn-next-diff').onclick = () => stepDiff(1)
    $('#btn-prev-file').onclick = () => stepFile(-1)
    $('#btn-next-file').onclick = () => stepFile(1)
    $('#btn-sbs').onclick = () => setView('sbs')
    $('#btn-unified').onclick = () => setView('unified')
    $('#btn-settings').onclick = (e) => settingsMenu(e.currentTarget)
    $('#btn-collapse-unchanged').onclick = () => changeSetting('collapseUnchanged')
    $('#btn-open-file').onclick = (e) => openMenu(e.currentTarget, openOnGitHubItems())
    $('#btn-app').onclick = (e) => appMenu(e.currentTarget)
    $('#offline-pill').onclick = () => offlineDialog()
    renderOffline()
    $('#btn-expand').onclick = () => state.tree.collapseAll(false)
    $('#btn-collapse').onclick = () => state.tree.collapseAll(true)
    $('#btn-reload').onclick = () => reloadTarget()
    $('#btn-edit').onclick = () => setEditing(!state.editing)
    $('#btn-commit').onclick = () => openCommitPanel()
    $('#tab-log').onclick = (e) => e.target.closest('.tab-x') ? closeTab('log') : setTab('log')
    $('#tab-changes').onclick = () => setTab('changes')
    // a Timeline opened from the URL loads when it is first shown
    $('#tab-timeline').onclick = (e) => e.target.closest('.tab-x') ? closeTab('timeline') : openTimeline()
    $('#pr-timeline').onclick = () => openTimeline()
    $('#timeline-host').onclick = (e) => {
        const li = e.target.closest('.tl-commits li[data-sha]')
        if (li) return openCommitSpec(li.dataset.sha)
        const p = e.target.closest('.tl-path')
        if (p) { setTab('changes'); selectFile(p.dataset.path) }
    }
    // a link to another file of a folder, in its Markdown
    for (const id of ['#view-md', '#md-side']) $(id).addEventListener('click', (e) => {
        const a = e.target.closest('a[data-local]')
        if (!a) return
        e.preventDefault()
        selectFile(a.dataset.local)
    })
    for (const mode of MD_MODES) $(`#btn-md-${mode}`).onclick = () => setMdMode(mode)
    $('#md-side').addEventListener('click', (e) => mdSideClick(e))
    setupMdSplit()
    $('#side-title').onclick = (e) => state.sidePanel !== 'prs' && commitMenu(e.currentTarget)
    $('#chk-viewed').onchange = (e) => toggleViewed(currentFile(), e.target.checked)
    $('#btn-drawer').onclick = openDrawer
    $('#btn-drawer-close').onclick = closeDrawer
    $('#scrim').onclick = closeDrawer
    $('#strip-project').onclick = () => { setSidePanel('changes'); setProjectView(true) }
    $('#seg-changes').onclick = () => setProjectView(false)
    $('#seg-project').onclick = () => setProjectView(true)
    $('#strip-changes').onclick = () => {
        if (state.projectView && fullPr(state.cs)) { setSidePanel('changes'); return setProjectView(false) }
        if (state.sidePanel && state.sidePanel !== 'changes') return setSidePanel('changes')
        document.body.classList.toggle('side-hidden')
    }
    $('#proj').onclick = (e) => { e.preventDefault(); projectMenu(e.currentTarget) }
    setupSplitter()
    setupPalette()
    window.addEventListener('keydown', onKey, true)
    // any action but pressing it again (or a modifier, as in Shift+F7) ends what a step past the last difference offered
    window.addEventListener('keydown', (e) => { if (e.key !== 'F7' && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) disarmStep() }, true)
    window.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#btn-prev-diff, #btn-next-diff')) disarmStep() }, true)
    window.addEventListener('wheel', disarmStep, {capture: true, passive: true})
    window.addEventListener('resize', disarmStep)
    mobileQuery.addEventListener('change', () => {
        // a phone has no Code and Preview: Preview there
        if (!settings.view || (settings.mdMode === 'split' && isMarkdown(currentFile()?.path || ''))) applyView()
        applyFont()
    })
}

/** Drags splitter `sp`: `begin()` gives {move(dx), end()}, dx the pointer's way from where it went down. */
function onDrag(sp, begin) {
    sp.addEventListener('pointerdown', (e) => {
        sp.setPointerCapture(e.pointerId)
        const {move, end} = begin()
        const mv = (ev) => move(ev.clientX - e.clientX)
        const up = () => {
            sp.removeEventListener('pointermove', mv)
            sp.removeEventListener('pointerup', up)
            end?.()
        }
        sp.addEventListener('pointermove', mv)
        sp.addEventListener('pointerup', up)
    })
}

function setupSplitter() {
    const side = $('#side')
    side.style.width = store.get('sideWidth', 300) + 'px'
    onDrag($('#splitter'), () => {
        const startW = side.offsetWidth
        return {
            move: (dx) => { side.style.width = Math.max(180, Math.min(700, startW + dx)) + 'px' },
            end: () => store.set('sideWidth', side.offsetWidth),
        }
    })
}

// Code and Preview's divider, at half by default, as IntelliJ's; not kept past the page
let mdSplitAt = 0.5
const setMdSplit = (at) => {
    mdSplitAt = Math.max(0.2, Math.min(0.8, at))
    $('#viewer').style.setProperty('--md-split', String(mdSplitAt))
}

function setupMdSplit() {
    const div = $('#md-split-div')
    setMdSplit(mdSplitAt)
    onDrag(div, () => {
        const start = mdSplitAt, w = $('#viewer').clientWidth
        return {move: (dx) => setMdSplit(start + dx / w)}
    })
    div.addEventListener('dblclick', () => setMdSplit(0.5))
}

/** The Commit tool window shows (its Commit or Shelf tab), as in the IDE. */
const commitWindow = () => state.sidePanel === 'commit' || state.sidePanel === 'shelf'

function setSidePanel(which) {
    state.sidePanel = which
    if (which !== 'commit' && state.vsHead) {
        state.vsHead = false
        if (state.shownVsHead) reopenFile(true)
    }
    const prs = which === 'prs', cmt = which === 'commit', shelf = which === 'shelf', other = prs || cmt || shelf
    if (cmt || shelf) state.commitTab = which
    document.body.classList.remove('side-hidden')
    $('#strip-prs').classList.toggle('active', prs)
    $('#strip-commit').classList.toggle('active', cmt || shelf)
    $('#prl').hidden = !prs
    $('#cmt').hidden = !cmt
    $('#shelf').hidden = !shelf
    for (const id of ['#tree', '#side > .side-tools']) $(id).hidden = other
    renderSideHead()
    if (prs) loadPrList()
    if (cmt) renderCommitPanel()
    renderShelf()
}

/**
 * A pull request's head branch's files (its Project tree, as IntelliJ's Project view), read once: `cs.project`
 * {files, lazyDirs?, readDirs}; on a failure, a note and the changes only.
 */
async function readProject(cs) {
    if (cs.project) return
    try {
        const {files, lazyDirs} = await getCommitTree(cs.owner, cs.repo, cs.headSha)
        cs.project = {files, ...lazyDirs && {lazyDirs}, readDirs: new Set([''])}
    } catch (e) {
        if (state.cs === cs) toast(`Could not read the files of ${cs.pr.head.ref}: ${errorText(e)}`, 'error', 8000)
    }
}

/**
 * Shows a pull request's Project tree (`on`: its head branch's files, those it changes marked, any file opened from it
 * and edited as a branch's is) or its changes; the URL keeps it (side=project).
 */
async function setProjectView(on) {
    const cs = state.cs
    if (!fullPr(cs) || on === state.projectView) return
    if (on) {
        await readProject(cs)
        if (state.cs !== cs || !cs.project) return
    }
    state.projectView = on
    setTreeFiles()
    const f = currentFile()
    if (f) {
        state.tree.select(f.path)
        $('#file-pos').textContent = filePos(state.index)
    }
    renderSideHead()
    setSidePanel(state.sidePanel === 'prs' || commitWindow() ? 'changes' : state.sidePanel || 'changes')
    history.replaceState(history.state, '', '?' + withTabs(new URLSearchParams(location.search)))
    updateToolbar()
}

function renderSideHead() {
    const prs = state.sidePanel === 'prs', tool = commitWindow()
    $('#pr-head').hidden = prs || tool || !state.cs?.pr
    $('.side-head').classList.toggle('prs', prs || tool)
    $('#side-title').hidden = tool
    $('#side-tabs').hidden = !tool
    $('#stab-commit').classList.toggle('active', state.sidePanel === 'commit')
    $('#stab-shelf').classList.toggle('active', state.sidePanel === 'shelf')
    $('#side-title-text').textContent = prs ? `Pull Requests · ${state.target.repo}` : state.projectView ? 'Project' : state.sideTitle || 'Changes'
    const offer = fullPr(state.cs)
    $('#strip-changes').classList.toggle('active', !prs && !tool && !state.projectView)
    $('#strip-project').classList.toggle('active', !prs && !tool && state.projectView)
    $('#strip-project').hidden = !offer
    $('#side-seg').hidden = !offer
    $('#seg-changes').classList.toggle('on', !state.projectView)
    $('#seg-project').classList.toggle('on', state.projectView)
    $('#side-title').classList.toggle('no-menu', prs || !state.cs?.commits?.length)
}

async function loadPrList() {
    const t = state.target
    state.prlState ??= 'open'
    $('#prl-state').innerHTML = `${cap(state.prlState)} ${icons.chevronDown}`
    const id = (state.prlLoad = (state.prlLoad || 0) + 1)
    const list = $('#prl-list')
    list.innerHTML = '<div class="tree-msg dim">Loading…</div>'
    state.prlCtl?.abort()
    const {signal} = state.prlCtl = new AbortController()
    try {
        const prs = await listPullRequests(t.owner, t.repo, {state: state.prlState, text: $('#prl-search').value, signal})
        if (id !== state.prlLoad) return
        list.innerHTML = prs.map((p) => `
            <a class="prl-item${t.type === 'pr' && t.number === p.number ? ' sel' : ''}" data-n="${esc(p.number)}" href="${esc(prHref(t, p.number))}">
                <div class="prl-row"><span class="prl-title">${esc(p.title)}</span>${p.draft ? '<span class="prl-draft">DRAFT</span>' : ''}
                    <span class="prl-com" title="Comments">${icons.comment}${esc(p.comments)}</span></div>
                <div class="prl-meta">#${esc(p.number)} · created ${esc(dayOf(p.created))}, by ${esc(p.user || '')}${p.state !== 'open' ? ` · ${esc(p.state)}` : ''}</div>
            </a>`).join('') || '<div class="tree-msg dim">No pull requests</div>'
    } catch (e) {
        if (id === state.prlLoad) list.innerHTML = `<div class="tree-msg dim">${esc(errorText(e))}</div>`
    }
}

function dayOf(iso) {
    const d = new Date(iso), now = new Date()
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
    const days = Math.round((day(now) - day(d)) / 86400000)
    return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, {year: '2-digit', month: '2-digit', day: '2-digit'})
}

function openDrawer() { document.body.classList.add('drawer-open') }
function closeDrawer() { document.body.classList.remove('drawer-open') }

/** '3 commits', or '250 of 400 commits' when GitHub listed only some. */
const commitCount = (cs) => cs.commitsIncomplete ? `${cs.commits.length} of ${plural(cs.commitsIncomplete.total, 'commit')}` : plural(cs.commits?.length || 0, 'commit')

function renderHeader() {
    const {cs, target} = state
    const pr = cs.pr, br = cs.branch, local = isLocal(cs)
    const words = cs.repo.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(' ')
    $('#proj-badge').textContent = words.slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'R'
    $('#proj-name').textContent = cs.repo
    $('#proj').title = local ? `${cs.title}: open another folder or a pull request` : `${repoName(target)}: recent and other pull requests`
    document.body.classList.toggle('local-view', local)
    if (local) return renderLocalHeader()
    $('#strip-commit').title = 'Commit and Shelf (edits made here)'
    $('#stab-commit').textContent = 'Commit'
    const ref = pr ? pr.head.ref : br?.name
    $('#branch').hidden = !ref
    $('#branch').innerHTML = ref ? `${icons.branch}<span>${esc(ref)}</span>` : ''
    $('#branch').title = pr ? `${pr.head.label} → ${pr.base.label}` : br ? `${repoName(target)}:${br.name}${br.protected ? ' (protected)' : ''}` : ''
    $('#title').innerHTML = pr ? `<span class="dim">#${esc(pr.number)}</span> ${esc(cs.title)}`
        : br ? `<span class="dim">${short(cs.headSha)}</span> ${esc(br.subject)}` : esc(cs.title)
    $('#title').title = br ? `${br.name} is at ${short(cs.headSha)}: ${br.subject}` : cs.title
    const pill = $('#state-pill')
    if (pr) {
        const s = prState(pr)
        pill.textContent = cap(s)
        pill.className = `state-pill st-${s}`
    } else if (br?.protected) {
        pill.textContent = 'Protected'
        pill.className = 'state-pill st-protected'
        pill.title = 'A protected branch: its rules can refuse a push made here'
    } else pill.className = 'state-pill hidden'
    document.body.classList.toggle('branch-view', !!br)
    $('#strip-changes').title = br ? 'Project: the files of the branch' : 'Changes'
    $('#strip-changes').innerHTML = br ? icons.folder : icons.changes
    $('#btn-new-file').hidden = !br
    $('#btn-github').href = githubUrl(cs.htmlUrl) + (fullPr(cs) ? '/files' : '')
    $('#btn-github').title = br ? 'Open the branch on GitHub' : pr ? 'Open the pull request on GitHub' : 'Open on GitHub'
    const range = cs.range && `${short(cs.range[0])}..${short(cs.range[1])}`
    if (cs.commits?.length) {
        state.log ??= new LogView($('#log-host'), {onOpen: openCommitSpec, onSelect: (html) => { $('#st-log-sel').innerHTML = html }})
        $('#st-log-n').innerHTML = `${icons.log}${commitCount(cs)}${pr ? ` on ${esc(pr.head.ref)}` : ''}`
        state.log.setCommits(cs.commits, {owner: target.owner, repo: target.repo, selected: selectedCommit(target), headRef: pr?.head.ref,
            total: cs.commitsIncomplete?.total})
    }
    state.sideTitle = br ? 'Project' : range ? `Commits ${range}`
        : cs.commit ? `Commit ${short(cs.headSha)}` : `Changes Between ${short(cs.baseSha) || '∅'} and ${short(cs.headSha)}`
    $('#side').classList.toggle('is-pr', !!pr)
    renderSideHead()
    renderTabs()
    if (pr) {
        $('#pr-title').innerHTML = `${esc(pr.title)} <span class="dim">#${esc(pr.number)}</span>`
        $('#pr-link').href = githubUrl(pr.html_url)
        $('#pr-commits').innerHTML = (range || (cs.commit ? `commit ${short(cs.headSha)}` : cs.commitsError ? 'commits not read' : commitCount(cs))) + icons.chevronDown
        $('#pr-clear').hidden = !(cs.commit || cs.range)
        $('#pr-branch').innerHTML = `${icons.tag}<span>${esc(pr.head.ref)}</span>`
        $('#pr-branch').title = `${pr.head.label} → ${pr.base.label}`
    }
}

const OPEN_ANOTHER_ITEM = {label: `${icons.folder} Open Another Pull Request…`, action: openPrDialog}
const OPEN_FOLDER_ITEM = {label: `${icons.folder} Open Folder…`, action: () => openFolderDialog()}

function showPrList() {
    setSidePanel('prs')
    openDrawer()
}

function projectMenu(anchor) {
    const cur = state.target ? targetToParams(state.target).toString() : ''
    const rec = recents().filter((r) => r.key !== cur).slice(0, 8)
    const local = isLocal(state.cs)
    openMenu(anchor, [
        !local && {label: `${icons.pr} Pull Requests of ${esc(state.target.repo)}`, action: showPrList},
        OPEN_ANOTHER_ITEM,
        OPEN_FOLDER_ITEM,
        isFolder(state.cs) && {label: `${icons.sideBySide} Compare with Folder…`, action: () => compareWithFolder()},
        ...(rec.length ? ['-', {html: 'Recent'}] : []),
        ...rec.map((r) => ({label: `${esc(r.title || r.label)}<div class="menu-sub">${esc(r.label)}</div>`, action: () => go('?' + r.key)})),
        '-',
        {label: 'Start Page', action: () => go('./')},
    ].filter(Boolean))
}

// The branch popup, as the IDE's VCS branch popup: the current branch's actions, the branches opened here before, and every
// branch of the repository (grouped by the part before a /), each with its own submenu.

/** The branches read last: {key, at, promise, value once read}, read again after a minute, or after New Branch. */
let branchList = null

function branchesOf(w) {
    const key = whereName(w)
    if (!branchList || branchList.key !== key || Date.now() - branchList.at > 60000) {
        const promise = Promise.all([listBranches(w.owner, w.repo), getRepo(w.owner, w.repo)])
            .then(([{items, more}, info]) => ({items, more, def: info.default_branch}))
        const entry = branchList = {key, at: Date.now(), promise}
        promise.then((v) => { entry.value = v }, () => { if (branchList === entry) branchList = null })
    }
    return branchList.promise
}

const byName = (a, b) => a.localeCompare(b, undefined, {sensitivity: 'base', numeric: true})

async function branchPopup(anchor) {
    const w = state.where
    if (!w) return state.cs?.pr && toast('The repository of this pull request\'s branch is gone: it has no branches to list', 'info', 5000)
    const id = state.branchPopupId = (state.branchPopupId || 0) + 1
    const current = w.branch
    const query = () => $('#menu .menu-search input')?.value || ''
    const recent = recents().map((r) => paramsToTarget(new URLSearchParams(r.key)))
        .filter((t) => t?.type === 'branch' && t.owner === w.owner && t.repo === w.repo && t.branch !== current).map((t) => t.branch)
    const render = (list, error, again = false) => {
        const known = list && new Set(list.items.map((b) => b.name))
        const sha = new Map(list?.items.map((b) => [b.name, b.sha]))
        const item = (name, {indent = false, label = name} = {}) => ({
            label: `${list?.def === name ? `<span class="menu-star" title="The default branch">${icons.star}</span>` : ''}${esc(label)}`,
            match: name, checked: name === current, hint: name === current ? 'current' : '', sub: true, indent, keepOpen: true,
            action: () => branchMenu(anchor, name, sha.get(name) ?? (name === current ? shelfHead() : null)),
        })
        const items = [
            {label: `${icons.branch} New Branch…<div class="menu-sub">from ${esc(current)}</div>`, action: () => newBranchDialog(current, shelfHead())},
            state.editKey && !editBlocked() && {label: `${icons.commit} Commit…`, hint: state.edits.size ? plural(state.edits.size, 'file') : '', action: openCommitPanel},
        ].filter(Boolean)
        const rec = recent.filter((n) => !known || known.has(n)).slice(0, 5)
        if (rec.length) items.push('-', {html: 'Recent'}, ...rec.map((n) => item(n)))
        items.push('-', {html: `Branches${list?.more ? ` <span class="dim">(the first ${list.items.length}: GitHub has more, which open from their links)</span>` : ''}`})
        if (error) items.push({label: `Could not list the branches: ${esc(errorText(error))}`, disabled: true})
        else if (!list) items.push({label: 'Loading…', disabled: true})
        else {
            // the default branch first, then the names with no group, then each group
            const names = list.items.map((b) => b.name).sort((a, b) => (b === list.def) - (a === list.def) || byName(a, b))
            const groups = new Map()
            for (const n of names) {
                const g = n !== list.def && n.includes('/') ? n.slice(0, n.indexOf('/')) : ''
                if (!groups.has(g)) groups.set(g, [])
                groups.get(g).push(n)
            }
            items.push(...(groups.get('') || []).map((n) => item(n)))
            for (const [g, ns] of [...groups].filter(([g]) => g).sort(([a], [b]) => byName(a, b)))
                items.push({html: `${icons.folder}${esc(g)}`}, ...ns.map((n) => item(n, {indent: true, label: n.slice(g.length + 1)})))
        }
        openMenu(anchor, items, {search: 'Search branches', query: query(), keys: true, again})
    }
    const p = branchesOf(w)
    // a list read in the last minute shows at once
    let list = branchList?.value || null
    render(list)
    if (list) return
    try {
        list = await p
        if (id === state.branchPopupId && !$('#menu').hidden) render(list, null, true)
    } catch (e) {
        if (id === state.branchPopupId && !$('#menu').hidden) render(null, e, true)
    }
}

/** The submenu of a branch in the popup: Open, Compare with Current, Open Its Pull Request, New Branch from Here. */
function branchMenu(anchor, name, sha) {
    const w = state.where, current = w.branch
    const id = state.branchPopupId = (state.branchPopupId || 0) + 1
    const back = () => branchPopup(anchor)
    const items = (pr) => [
        {html: `${icons.branch}${esc(name)}`},
        {label: 'Open', hint: 'all its files', action: () => navigate({type: 'branch', owner: w.owner, repo: w.repo, branch: name})},
        {label: `Compare with Current${name === current ? '' : `<div class="menu-sub">${esc(name)}...${esc(current)}</div>`}`, disabled: name === current,
            action: () => navigate({type: 'compare', owner: w.owner, repo: w.repo, base: name, head: current})},
        pr === undefined ? {label: 'Looking for its pull request…', disabled: true}
            : pr && {label: `Open Its Pull Request <span class="dim">#${esc(pr.number)}${pr.state === 'open' ? '' : ` · ${esc(pr.state)}`}</span>`,
                action: () => navigate({type: 'pr', owner: pr.owner, repo: pr.repo, number: pr.number})},
        {label: 'New Branch from Here…', disabled: !sha, action: () => newBranchDialog(name, sha)},
        '-',
        {label: `${icons.left} All Branches`, keepOpen: true, action: back},
    ].filter(Boolean)
    openMenu(anchor, items(undefined), {keys: true, onBack: back})
    const show = (pr) => { if (id === state.branchPopupId && !$('#menu').hidden) openMenu(anchor, items(pr), {keys: true, onBack: back, again: true}) }
    findPullRequest(w.owner, w.repo, name).then(show, () => show(null))
}

/** New Branch: a branch made at `sha` (the head of `from`) in the repository shown, then opened. */
function newBranchDialog(from, sha) {
    const w = state.where
    if (!w || !sha) return
    // as the IDE's checkout does, the edits not committed go to the branch made from where they were made
    const take = from === w.branch && state.editKey && sha === state.editHead && state.edits.size
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>New Branch</h2>
            <p class="dim">From <b>${esc(from)}</b> at <code>${esc(short(sha))}</code> in ${esc(whereName(w))}. It opens once made.</p>
            <input id="nb-name" placeholder="feature/name" aria-label="Branch name" autocomplete="off" spellcheck="false">
            ${take ? `<label class="cmt-amend"><input type="checkbox" id="nb-take" checked><span>Take my edits to it (${plural(state.edits.size, 'file')})</span></label>` : ''}
            <div class="dlg-err" id="nb-err" hidden></div>
            <div class="dlg-actions"><span class="spacer"></span>
                <button type="button" id="nb-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary" id="nb-go">Create</button></div>
        </form>`, {focus: '#nb-name', cancel: '#nb-cancel'})
    const err = (m) => showError($('#nb-err', dlg), m)
    $('form', dlg).onsubmit = async (e) => {
        e.preventDefault()
        const name = $('#nb-name', dlg).value.trim()
        if (!isBranchName(name)) return err(name ? `${name} is not a name git takes for a branch: no spaces, ~ ^ : ? * [ \\ or .., no empty part, and no / or . at its start or end` : 'Type a name for the branch')
        const list = branchList?.key === whereName(w) && await branchList.promise.catch(() => null)
        if (list?.items.some((b) => b.name === name)) return err(`${whereName(w)} has a branch ${name} already`)
        if (!getToken()) return err('Making a branch needs a GitHub token with Contents: write (the gear in the title bar)')
        $('#nb-go', dlg).disabled = true
        try {
            await createBranch({owner: w.owner, repo: w.repo, name, sha})
        } catch (e) {
            $('#nb-go', dlg).disabled = false
            return err(errorText(e) + (e.status === 403 || e.status === 404 ? `. The token needs Contents: write on ${whereName(w)}.` : ''))
        }
        branchList = null
        if (take && $('#nb-take', dlg).checked) takeEdits({...w, branch: name}, sha)
        dlg.close()
        toast(`Made ${name} from ${from}`)
        navigate({type: 'branch', owner: w.owner, repo: w.repo, branch: name})
    }
}

/** Moves the edits shown (made on `head`) to the branch `to`, made at `head`. */
function takeEdits(to, head) {
    flushEdits()
    const files = Object.fromEntries(state.edits), added = [...state.added]
    if (!writeStoredEdits(editKeyOf(to), (e) => ({...e, head, files, added}))) return
    state.edits = new Map()
    state.added = new Set()
    renderEdits()
    flushEdits()
}

function openPrDialog() {
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>Open a pull request</h2>
            <p class="dim">A GitHub pull request, commit, compare or branch URL, or <code>owner/repo#123</code>.</p>
            <input id="op-url" placeholder="https://github.com/owner/repo/pull/123" autocomplete="off" spellcheck="false">
            <div class="dlg-err" id="op-err" hidden></div>
            <div class="dlg-actions"><span class="spacer"></span>
                <button type="button" id="op-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary">Open</button></div>
        </form>`, {focus: '#op-url', cancel: '#op-cancel'})
    $('form', dlg).onsubmit = (e) => {
        e.preventDefault()
        const t = parseTarget($('#op-url', dlg).value)
        if (!t) return showError($('#op-err', dlg), 'Not a pull request, commit, compare or branch link')
        dlg.close()
        navigate(t)
    }
}

function commitMenu(anchor) {
    const {cs, target} = state
    if (!cs?.commits?.length) return
    const sel = selectedCommit(target)
    const items = target.type !== 'pr' ? [] : [
        {label: `All commits (${cs.commits.length})`, checked: !target.commit, action: () => navigateHere({...target, commit: undefined})},
        {label: `${icons.log} Show Log`, action: showLog},
        '-',
    ]
    for (const c of cs.commits) {
        items.push({
            label: `${esc(subject(c))}<div class="menu-sub">${esc(commitAuthor(c))}, ${esc(formatWhen(commitDate(c)))} · <code>${short(c.sha)}</code></div>`,
            checked: !!sel && c.sha.startsWith(sel),
            action: () => navigateHere(target.type === 'pr' ? {...target, commit: c.sha} : {type: 'commit', owner: target.owner, repo: target.repo, sha: c.sha}),
        })
    }
    openMenu(anchor, items, {search: 'Search commits'})
}

function settingsMenu(anchor) {
    const option = (k, labels) => (v) => ({label: labels[v], checked: settings[k] === v, action: () => changeSetting(k, v)})
    const ignore = option('ignore', {none: 'None', trim: 'Trim whitespaces', all: 'Ignore whitespaces'})
    const hl = option('highlight', {lines: 'Lines', words: 'Words', none: 'None'})
    const toggle = (k, label, disabled = false) => ({label, checked: settings[k], disabled, action: () => changeSetting(k)})
    openMenu(anchor, [
        {label: 'Side-by-Side Viewer', checked: chosenView() === 'sbs', action: () => setView('sbs')},
        {label: 'Unified Viewer', checked: chosenView() === 'unified', action: () => setView('unified')},
        '-',
        toggle('align', 'Align Changes In Side-by-Side Diff'),
        toggle('syncScroll', 'Synchronize Scrolling', renderer() !== 'sbs'),
        '-',
        {html: 'Ignore Differences'},
        ignore('none'), ignore('trim'), ignore('all'),
        '-',
        {html: 'Highlighting Differences'},
        hl('lines'), hl('words'), hl('none'),
        '-',
        toggle('collapseUnchanged', 'Collapse Unchanged Fragments'),
        toggle('wordWrap', 'Soft-Wrap', renderer() !== 'monaco'),
        '-',
        {html: 'Markdown Files'},
        ...mdModes().map(([mode, label]) => ({label, checked: settings.mdMode === mode, action: () => setMdMode(mode)})),
        '-',
        ...openOnGitHubItems(),
    ], {align: 'right'})
}

function appMenu(anchor) {
    openMenu(anchor, [
        {html: 'Appearance'},
        {label: `Theme: ${esc(themeById(settings.theme).title)} ▸`, keepOpen: true, action: () => themeMenu(anchor)},
        '-',
        {html: `Editor font <span class="dim">(${fontSize()}px, code only)</span>`},
        {label: 'Increase Font Size', hint: `${MOD}=`, keepOpen: true, action: () => { changeFont(1); appMenu(anchor) }},
        {label: 'Decrease Font Size', hint: `${MOD}−`, keepOpen: true, action: () => { changeFont(-1); appMenu(anchor) }},
        {label: 'Reset Font Size', hint: `${MOD}0`, action: () => changeFont(0)},
        '-',
        {html: 'Keymap <span class="dim">(editor keys)</span>'},
        ...Object.entries(KEYMAPS).map(([k, name]) => ({label: name, checked: settings.keymap === k, action: () => setKeymapSetting(k)})),
        '-',
        {html: 'GitHub'},
        {label: `${icons.lock} ${signedIn() ? 'Signed in with GitHub…' : getToken() ? 'Token saved: change or remove…' : 'Sign In or Add a Token…'}`, action: tokenDialog},
        OPEN_ANOTHER_ITEM,
        OPEN_FOLDER_ITEM,
        {label: `${icons.download} Offline: Download and Saved Data…`, action: offlineDialog},
        '-',
        {label: `Double Shift: Search Everywhere · F7 / ⇧F7: differences · ${FILE_KEYS[1]} / ${FILE_KEYS[0]}: files · V: viewed · ${shortcut(settings.keymap, DECLARATION)}, ${MOD}click: declaration`, disabled: true},
    ], {align: 'right'})
}

function openOnGitHubItems() {
    const f = currentFile(), cs = state.cs, t = state.target
    if (!f || !cs || isLocal(cs)) return []
    const blob = (sha, path) => () => window.open(`https://github.com/${t.owner}/${t.repo}/blob/${urlPath(sha)}/${urlPath(path)}`, '_blank', 'noopener')
    if (isBranch(cs)) return f.created ? [] : [{label: `${icons.external} Open on GitHub <span class="dim">${esc(cs.branch.name)}</span>`, action: blob(cs.branch.name, f.path)}]
    const items = []
    if (f.status !== 'removed') {
        items.push({label: `${icons.external} Open New Version on GitHub <span class="dim">${short(cs.headSha)}</span>`, action: blob(cs.headSha, f.path)})
    }
    if (f.status !== 'added' && cs.baseSha) {
        items.push({label: `${icons.external} Open Old Version on GitHub <span class="dim">${short(cs.baseSha)}</span>`, action: blob(cs.baseSha, f.prevPath || f.path)})
    }
    items.push({label: `${icons.external} Show This File's Diff on GitHub`, action: async () => {
        // opened before the await: popup blockers allow a window only during the click
        const w = window.open('about:blank', '_blank')
        // GitHub's anchor for a file in a diff is the SHA-256 of its path
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(f.path))
        const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
        if (w) w.location = `${githubUrl(cs.htmlUrl)}${fullPr(cs) ? '/files' : ''}#diff-${hash}`
    }})
    return items
}

function setKeymapSetting(name) {
    setSetting('keymap', name)
    if (state.monaco) setKeymap(state.monaco, name)
    toast(`Keymap: ${KEYMAPS[name]}`, 'info', 1200)
}

/** Changes the editor's text size only; 0 resets it. */
function changeFont(delta) {
    setSetting('fontSize', delta === 0 ? null : Math.max(8, Math.min(24, fontSize() + delta)))
    applyFont()
    toast(`Editor font ${fontSize()}px`, 'info', 1200)
}

// by source, in the source's order; a source with several of both kinds (Material Theme UI) split into dark and light
function themeMenu(anchor) {
    const item = (t) => ({label: esc(t.name), checked: t.id === settings.theme, action: () => setThemeId(t.id)})
    const groups = [...new Set(THEMES.map((t) => t.group))].map((g) => THEMES.filter((t) => t.group === g))
    openMenu(anchor, groups.flatMap((themes, i) => {
        const g = esc(themes[0].group), dark = themes.filter((t) => t.dark), light = themes.filter((t) => !t.dark)
        const items = dark.length > 1 && light.length > 1
            ? [{html: `${g} <span class="dim">dark</span>`}, ...dark.map(item), {html: `${g} <span class="dim">light</span>`}, ...light.map(item)]
            : [{html: g}, ...themes.map(item)]
        return i ? ['-', ...items] : items
    }), {align: 'right'})
}

async function setThemeId(id) {
    const theme = themeById(id)
    setSetting('theme', theme.id)
    applyThemeCss(theme)
    if (state.monaco) {
        await applyTheme(state.monaco, theme)
        state.sbs?.draw()
        // the open file's models were tokenized with the old theme
        if (isShown('file') && !state.plain) {
            const at = state.fileEd.getPosition()
            showOutside({...state.outside, line: at.lineNumber, column: at.column})
        } else reopenFile(true)
    }
    toast(theme.title, 'info', 1200)
}

function applyHighlight() {
    $('#viewer').dataset.hl = settings.highlight
    state.sbs?.setOptions({highlight: settings.highlight})
}

// the tabs besides the diff, in their order
const TABS = ['log', 'timeline']

/** Shows the open tabs that the change set has: the Log where it has commits, the Timeline of a pull request. */
function renderTabs() {
    $('#tab-log').hidden = !state.cs?.commits?.length || !state.openTabs.has('log')
    $('#tab-timeline').hidden = !state.cs?.pr || !state.openTabs.has('timeline')
}

/** `p`, the page's parameters, with the open tabs where they are not the default (the Log), and the active one. */
function withTabs(p) {
    p.delete('tabs')
    p.delete('tab')
    p.delete('side')
    if (state.projectView) p.set('side', 'project')
    const open = TABS.filter((k) => !$('#tab-' + k).hidden).join(',')
    if (open !== (state.cs?.commits?.length ? 'log' : '')) p.set('tabs', open)
    if (state.tab !== 'changes') p.set('tab', state.tab)
    return p
}

/** The tabs the URL opens (`tabs=log,timeline`, the active one in `tab=`) as a pull request opens; returns the active one. */
function tabsFromUrl() {
    const p = new URLSearchParams(location.search)
    const tab = TABS.includes(p.get('tab')) ? p.get('tab') : 'changes'
    state.openTabs = new Set(p.has('tabs') ? p.get('tabs').split(',') : ['log'])
    if (tab !== 'changes') state.openTabs.add(tab)
    return tab
}

function closeTab(tab) {
    state.openTabs.delete(tab)
    renderTabs()
    setTab(state.tab === tab ? 'changes' : state.tab)
}

function showLog() {
    state.openTabs.add('log')
    renderTabs()
    setTab('log')
    closeDrawer()
}

/** Shows `tab`, and keeps the tabs in the page's URL (in place: tabs make no history entries). */
function setTab(tab) {
    state.tab = tab
    for (const k of ['log', 'changes', 'timeline']) $('#tab-' + k).classList.toggle('active', k === tab)
    $('#log-host').hidden = tab !== 'log'
    state.log?.setShown(tab === 'log')
    $('#timeline-host').hidden = tab !== 'timeline'
    $('#toolbar').hidden = tab !== 'changes'
    $('#viewer').hidden = tab !== 'changes'
    for (const g of document.querySelectorAll('.statusbar .st-group')) g.hidden = g.dataset.tab !== tab
    history.replaceState(null, '', '?' + withTabs(new URLSearchParams(location.search)))
}

/** Opens a commit, or an 'a..b' range, of the loaded changes, optionally at a file. */
function openCommitSpec(spec, file) {
    const t = state.target
    const [base, head] = spec.split('..')
    const next = t.type === 'pr' ? {...t, commit: spec}
        : spec.includes('..') ? {type: 'compare', owner: t.owner, repo: t.repo, base: base + '^', head}
            : {type: 'commit', owner: t.owner, repo: t.repo, sha: spec}
    setTab('changes')
    navigate(next, file)
}

// {path: version}: a mark holds the version of the file it was made on, so a file that changes after it (a new push)
// is not viewed any more, as on GitHub
const viewedKey = () => `viewed.${repoName(state.target)}/${state.target.type === 'pr' ? '#' + state.target.number : state.cs.headSha}`
/** Viewed marks made offline, sent to GitHub on the next load: {path: version when marked, false when unmarked}. */
const pendingKey = () => viewedKey() + '.pending'
/** The version of a file shown: its blob at the head (a two-dot compare lists none: its head then). */
const fileVersion = (f) => f.blobSha || state.cs.headSha
const fileAt = (path) => state.cs.files.find((f) => f.path === path)

/** The stored marks; a value of another shape is none. */
function viewedMarks() {
    const m = store.get(viewedKey(), null)
    return m?.constructor === Object ? m : {}
}

/** Stores the marks of `files` as `state.viewed` has them; the other files' marks stay. */
function storeViewed(files) {
    const marks = viewedMarks()
    for (const f of files) state.viewed.has(f.path) ? marks[f.path] = fileVersion(f) : delete marks[f.path]
    store.set(viewedKey(), marks)
}

async function loadViewed(signal) {
    state.viewedRemote = null
    state.viewedError = null
    const marks = viewedMarks()
    state.viewed = new Set(state.cs.files.filter((f) => marks[f.path] === fileVersion(f)).map((f) => f.path))
    renderViewed()
    const t = state.target
    if (t.type !== 'pr' || !getToken()) return
    const id = state.loadId
    try {
        const {id: prId, states} = await getViewedStates(t.owner, t.repo, t.number, {signal})
        if (id !== state.loadId) return
        state.viewedRemote = {id: prId}
        state.viewed = new Set([...states].filter(([, s]) => s === 'VIEWED').map(([p]) => p))
        const key = pendingKey()
        // a mark leaves the queue once GitHub has it, or once its file changed (GitHub has reset its state then); one
        // that fails is sent again on the next load
        for (const [path, v] of Object.entries(store.get(key, {}))) {
            const f = fullPr(state.cs) && fileAt(path)
            if (!states.has(path) || (states.get(path) === 'VIEWED') === !!v || (v && f && v !== fileVersion(f))) { dropPending(key, path, v); continue }
            v ? state.viewed.add(path) : state.viewed.delete(path)
            setFileViewed(prId, path, !!v).then(() => dropPending(key, path, v), () => {})
        }
        renderViewed()
    } catch (e) {
        if (id !== state.loadId) return
        console.warn('Viewed state from GitHub unavailable; keeping it in this browser', e)
        // offline, the marks wait for the network as the offline pill says
        if (e.status === 503 || !navigator.onLine) return
        state.viewedError = e.message
        renderViewed()
        addNote(`GitHub's Viewed marks could not be read (${e.message}): the marks shown are this browser's, and new ones stay here.`)
    }
}

/** Removes a queued Viewed mark, unless it was toggled again since. */
function dropPending(key, path, v) {
    const p = store.get(key, {})
    if (p[path] !== v) return
    delete p[path]
    store.set(key, p)
}

function renderViewed() {
    state.tree.setViewed(state.viewed)
    const total = state.cs?.files.length || 0
    const n = state.cs ? state.cs.files.filter((f) => state.viewed.has(f.path)).length : 0
    $('#viewed-count').innerHTML = total ? `${icons.eye}<span>${n} / ${total} viewed</span>` : ''
    $('#viewed-count').title = state.viewedRemote ? 'Viewed files (synced with GitHub)'
        : state.viewedError ? 'Viewed files (kept in this browser: GitHub\'s could not be read)' : 'Viewed files (kept in this browser; add a token to sync with GitHub)'
    const f = currentFile()
    $('#chk-viewed').checked = !!f && state.viewed.has(f.path)
}

async function toggleViewed(file, viewed) {
    if (!file) return
    viewed ? state.viewed.add(file.path) : state.viewed.delete(file.path)
    renderViewed()
    const mark = viewed && fileVersion(file)
    const pend = () => store.set(pendingKey(), {...store.get(pendingKey(), {}), [file.path]: mark})
    if (state.viewedRemote) {
        try {
            await setFileViewed(state.viewedRemote.id, file.path, viewed)
            // a mark still queued for this file would undo this one on the next load
            const queued = store.get(pendingKey(), {})[file.path]
            if (queued !== undefined && !!queued !== viewed) dropPending(pendingKey(), file.path, queued)
        } catch (e) {
            // a mark with no answer may have been saved: queued, it is set again (to the same) on the next load
            if (e.network || e.stalled || e.status === 503 || !navigator.onLine) {
                pend()
                storeViewed(state.cs.files)
                return
            }
            toast(`GitHub did not save Viewed: ${errorText(e)}`, 'error')
            viewed ? state.viewed.delete(file.path) : state.viewed.add(file.path)
            renderViewed()
        }
    } else {
        storeViewed([file])
        if (getToken() && state.target?.type === 'pr') pend()
    }
}

function selectFile(path, push = true) {
    const i = state.order.findIndex((f) => f.path === path)
    if (i >= 0) return openFileAt(i, push)
    if (projectTree(state.cs)) return openPath(path, push)
}

/** Opens the next (dir 1) or previous (-1) file; `land`: at its first difference (its last, going back), as a step does. */
function stepFile(dir, land = false) {
    const i = fileStep(dir)
    if (i >= 0) openFileAt(i, true, false, land ? dir : 0)
}

/** Shows the open file again (or the shelved file shown, against its current version). */
function reopenFile(keepScroll = true) {
    if (state.shelfShown) showShelved(state.shelfShown)
    else if (state.index >= 0) openFileAt(state.index, false, keepScroll)
}

/** A file's content at `ref`; `signal` stops waiting for it (fileLoad). */
async function contentOf(ref, path, signal) {
    if (!ref) return {text: ''}
    const local = state.cs?.local
    if (local) {
        if (!local[ref]) throw new Error(`${path} is not in the folders shown`)
        return local[ref].read(path)
    }
    return getFileContent(state.target.owner, state.target.repo, ref, path, {signal})
}

/**
 * A new file load's `signal`, for its requests; `joined()`, once it asked for them, stops the load before: what it
 * asked for and the new one too goes on.
 */
function fileLoad() {
    const before = state.fileCtl
    const ctl = state.fileCtl = new AbortController()
    return {signal: ctl.signal, joined: () => before?.abort()}
}

/** The line changes of a file; an added or removed file is one change. Null once `stale()` (a newer load started). */
async function fileChanges(f, original, modified, stale) {
    // the change ends at the last line with text: the empty line after a final line break is not one of the file's
    const lines = (m) => m.getLineCount() - (m.getLineCount() > 1 && m.getLineContent(m.getLineCount()) === '' ? 1 : 0)
    if (f.status === 'added') {
        return [{originalStartLineNumber: 0, originalEndLineNumber: 0, modifiedStartLineNumber: 1, modifiedEndLineNumber: lines(modified)}]
    }
    if (f.status === 'removed') {
        return [{originalStartLineNumber: 1, originalEndLineNumber: lines(original), modifiedStartLineNumber: 0, modifiedEndLineNumber: 0}]
    }
    return computeDiff(original, modified, stale)
}

/** A text's line endings: 'LF', 'CRLF', 'CR' or 'mixed'; null with no line break. */
function lineEndings(text) {
    const kinds = [/\r\n/.test(text) && 'CRLF', /(^|[^\r])\n/.test(text) && 'LF', /\r(?!\n)/.test(text) && 'CR'].filter(Boolean)
    return kinds.length > 1 ? 'mixed' : kinds[0] || null
}

/**
 * What a file's change is made of that its diff does not show: Monaco evens out line endings and keeps a byte-order
 * mark aside, so `eol` ([old, new]) and `bom` ('added' | 'removed') changes would show no difference. `whitespace`:
 * every changed line differs in whitespace only (the "Ignore whitespaces" setting would show no difference either).
 */
function hiddenChange(oldText, newText) {
    const hasBom = (t) => t.startsWith('\uFEFF')
    const eol = [lineEndings(oldText), lineEndings(newText)]
    const lines = (t) => t.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
    const a = lines(oldText), b = lines(newText)
    const bare = (l) => l.replace(/\s+/g, '')
    return {
        bom: hasBom(oldText) === hasBom(newText) ? null : hasBom(newText) ? 'added' : 'removed',
        eol: eol[0] && eol[1] && eol[0] !== eol[1] ? eol : null,
        whitespace: a.length === b.length && a.some((l, i) => l !== b[i]) && a.every((l, i) => bare(l) === bare(b[i])),
    }
}

/**
 * The tags of the open file's head that can change while it shows: its edit, and what the change is made of; with
 * `side` 'L', of the left side of two folders compared (its edit only).
 */
function headTagsHtml(f, side = 'R') {
    const t = state.fileText
    if (!f || t?.path !== f.path) return ''
    const cs = state.cs, folder = side === 'L' ? cs?.folders?.left : cs?.folder || cs?.folders?.right
    if (side === 'L' && !folder) return ''
    const edits = side === 'L' ? folder.edits : state.edits
    const edited = edits.has(f.path)
    let html = edited ? `<span class="tag tag-ed" title="${folder ? 'Edited here: not as it was first read' : 'Edited here and not committed yet'}">edited here</span>` : ''
    const failed = folder?.errors.get(f.path)
    if (failed) html += `<span class="tag tag-ro" title="${esc(failed.message)}">not saved</span>`
    if (side === 'L' || f.status === 'added' || f.status === 'removed') return html
    const c = hiddenChange(cs?.folders?.left.edits.get(f.path) ?? t.old, edited ? state.edits.get(f.path) : t.new)
    if (c.whitespace) html += '<span class="tag tag-note" title="Only spaces, tabs or indentation changed">whitespace only</span>'
    if (c.eol) html += `<span class="tag tag-note" title="The line separators changed: the diff does not show them">line endings changed: ${c.eol.join(' → ')}</span>`
    if (c.bom) html += `<span class="tag tag-note" title="The byte-order mark (U+FEFF) at the start of the file: the diff does not show it">byte-order mark ${c.bom}</span>`
    return html
}

function renderHeadTags() {
    const html = headTagsHtml(currentFile())
    for (const el of document.querySelectorAll('#viewer .head-tags')) el.innerHTML = html
    const left = headTagsHtml(currentFile(), 'L')
    for (const el of document.querySelectorAll('#viewer .head-tags-l')) el.innerHTML = left
}

/**
 * Shows file `i` at its first difference (`land` -1: at its last), or where it was with `keepScroll`. A `land` other than
 * 0 is a step from another file: the difference's editor gets the focus.
 */
/** Where file `i` is among the files the steps go through: '2/5 files', or, for a file outside the changes, none. */
function filePos(i) {
    if (!state.projectView) return `${i + 1}/${state.order.length} files`
    const steps = state.order.filter(inChanges), at = steps.indexOf(state.order[i])
    return at >= 0 ? `${at + 1}/${steps.length} files` : ''
}

async function openFileAt(i, push = true, keepScroll = false, land = 0) {
    if (!state.cs) return
    const f = state.order[i]
    if (!f) return
    disarmStep()
    if (f.path !== state.codeFor) state.codeFor = null
    // as in the IDE, leaving a file saves it, and Back goes to where it was left
    if (f.path !== currentFile()?.path) {
        if (isLocal(state.cs)) saveFolder()
        rememberPlace(currentPlace())
    }
    const id = ++state.fileLoadId
    state.shelfShown = null
    state.index = i
    state.tree.select(f.path)
    if (state.cmtTree?.root) state.cmtTree.select(f.path)
    if (push) {
        const p = targetToParams(state.target)
        p.set('file', f.path)
        history.replaceState(null, '', '?' + withTabs(p).toString())
    }
    const {cs} = state
    const br = cs.branch, project = isProject(cs)
    // opened from the commit panel, an edited file of a pull request shows your changes: its head against your version, as
    // IntelliJ's commit diff shows the local changes against HEAD (a branch's or a folder's edits show so anyway)
    const vsHead = state.vsHead && !project && !isLocal(cs) && state.edits.has(f.path)
    state.shownVsHead = vsHead
    // a file the pull request does not change, edited here (from its Project tree): against its head, which is its base too
    const atHead = vsHead || (!project && !isLocal(cs) && !f.created && !listed(f.path))
    const sf = vsHead ? {...f, status: f.created ? 'added' : 'modified', prevPath: undefined, additions: undefined, deletions: undefined} : f
    $('#tab-label').textContent = vsHead ? `Your Changes: ${baseName(f.path)}` : state.target.type === 'pr' ? `Diff for Pull Request #${state.target.number}` : project ? baseName(f.path) : `Changes: ${baseName(f.path)}`
    $('#tab-label').title = f.path
    $('#file-pos').textContent = filePos(i)
    // a file outside the pull request's changes has no Viewed mark
    $('#toolbar').classList.toggle('unlisted', state.projectView && !listed(f.path))
    $('#st-lang').innerHTML = `${fileIcon(f.path)}<span>${esc(languageName(languageForPath(f.path)))}</span>`
    $('#st-stat').innerHTML = project || isLocal(cs) || vsHead || !listed(f.path) ? '' : `<span class="add">+${esc(f.additions ?? '?')}</span> <span class="del">−${esc(f.deletions ?? '?')}</span>`

    renderViewed()
    state.editableFile = false
    state.editableLeft = false
    state.plain = false
    state.tooLarge = false
    state.fileFailed = false
    state.mdHeld = false
    endMdSplit()
    applyEditable()
    updateToolbar()
    setLoading(true)

    const origPath = sf.prevPath || f.path
    const {signal, joined} = fileLoad()
    // a file made here is at no commit yet
    const loads = [
        sf.status === 'added' ? {text: ''} : contentOf(atHead ? cs.headSha : cs.baseSha, origPath, signal),
        f.status === 'removed' || f.created ? {text: ''} : contentOf(cs.headSha, f.path, signal),
    ]
    joined()
    let orig, mod
    try {
        ;[orig, mod] = await Promise.all(loads)
    } catch (e) {
        if (id !== state.fileLoadId) return
        setLoading(false)
        state.fileFailed = true
        showMessage(failureHtml(`Could not load ${esc(f.path)}`, e))
        return onRetry($('#view-msg'), () => openFileAt(i, false, keepScroll, land))
    }
    if (id !== state.fileLoadId) return

    const added = sf.status === 'added'
    state.fileText = orig.binary || mod.binary ? null : {path: f.path, old: orig.text, new: mod.text}
    const editable = canEdit(f) && !mod.readOnly
    // two folders compared: the left side is edited too, as in the IDE, where it is a file
    const leftEditable = isCompare(cs) && canEditPr() && !added && !orig.readOnly && !isImagePath(f.path)
    const roTag = readOnlyTag(f, mod)
    const labels = isLocal(cs) ? localLabels(f, editable, roTag, {editable: leftEditable, roTag: orig.readOnly && !added ? readOnlyTag({...f, status: ''}, orig) : ''}) : vsHead ? {
        left: `${icons.lock}<span class="sha">${added ? '∅' : short(cs.headSha)}</span><span class="path">${esc(f.path)}</span>`
            + `<span class="dim">${added ? 'Not committed yet' : 'Head of the pull request'}</span>`,
        right: (editable ? '' : icons.lock) + '<span class="dim">Your version</span>' + (added ? '<span class="tag tag-add">new file</span>' : '')
            + roTag + `<span class="head-tags">${headTagsHtml(f)}</span>`,
    } : {
        left: `${icons.lock}<span class="sha">${added ? '∅' : short(atHead ? cs.headSha : cs.baseSha) || '∅'}</span><span class="path">${esc(origPath)}</span>`
            + (br && !added ? `<span class="dim">${esc(br.name)}</span>` : ''),
        right: br ? (editable ? '' : icons.lock) + '<span class="dim">Your version</span>' + (added ? '<span class="tag tag-add">new file</span>' : '')
                + roTag + `<span class="head-tags">${headTagsHtml(f)}</span>`
            : (added ? icons.lock : '')
            + `<span class="sha">${f.status === 'removed' ? 'Deleted' : short(cs.headSha)}</span>`
            + (fullPr(cs) ? '<span class="dim">Head of the pull request</span>' : '')
            + (f.prevPath ? `<span class="path">${esc(f.path)}</span>` : '')
            + (added ? '<span class="tag tag-add">new file</span>' : '')
            + roTag
            + `<span class="head-tags">${headTagsHtml(f)}</span>`,
    }

    if (orig.binary || mod.binary) {
        setLoading(false)
        return showBinary(f, orig, mod)
    }
    // a file of a branch or a folder with no edit shows on its own, as in the editor, and is edited there; once edited,
    // it shows as a diff (onPlainEdited)
    if ((project || (state.projectView && !listed(f.path))) && !f.created && !state.edits.has(f.path)) {
        state.editableFile = editable
        return showBranchFile(f, mod, id, keepScroll, roTag)
    }

    const monaco = state.monaco
    const lang = await ensureLanguage(monaco, languageForPath(f.path, mod.text || orig.text))
    if (id !== state.fileLoadId) return
    $('#st-lang').innerHTML = `${fileIcon(f.path)}<span>${esc(languageName(languageForPath(f.path)))}</span>`
    const old = [...state.models, ...state.shelfModels || []]
    state.shelfModels = null
    // a fresh URI per load: the previous models are disposed only after the new ones are shown
    const uri = (side) => monaco.Uri.parse(`jd-${side}://${id}/${f.path.split('/').map(encodeURIComponent).join('/')}`)
    // a file whose text cannot be written back as it was read stays as it is (mod.readOnly says why)
    state.editableFile = canEdit(f) && !mod.readOnly
    const edited = state.editableFile && state.edits.has(f.path)
    const original = monaco.editor.createModel(orig.text, lang, uri('a'))
    const modified = monaco.editor.createModel(mod.text, lang, uri('b'))
    // edits are compared with the model's own text: Monaco keeps a BOM aside and evens out mixed line endings; a new
    // file stays one, empty too
    state.pristine = f.created ? null : modelText(modified)
    if (state.pristine !== null && !isLocal(cs)) state.headTexts.set(f.path, state.pristine)
    if (edited) modified.setValue(state.edits.get(f.path))
    state.editableLeft = leftEditable
    if (leftEditable) {
        const {edits} = cs.folders.left
        state.leftPristine = modelText(original)
        if (edits.has(f.path)) original.setValue(edits.get(f.path))
        original.onDidChangeContent(() => onEdited(f, 'L', original, modified, id))
    }
    state.models = [original, modified]
    if (TS_LANGUAGES.has(languageForPath(f.path))) {
        if (cs.baseSha) addRoot(original.uri, tsSource(cs.baseSha))
        addRoot(modified.uri, tsSource(cs.headSha))
        registerHover(monaco, lang)
    }
    if (state.editableFile) modified.onDidChangeContent(() => onEdited(sf, 'R', original, modified, id))
    // a long Markdown file opens as code: Preview shows it (and keeps it shown until the next change set)
    const mode = mdModeOf(f)
    state.mdHeld = mode !== 'code' && !state.mdShown.has(f.path) && Math.max(original.getLineCount(), modified.getLineCount()) > MD_PREVIEW_LINES
    if (state.mdHeld) labels.right += `<span class="tag tag-note md-long" title="Its preview takes long to show: Preview shows it">too long to preview</span>`
    const preview = mode === 'preview' && !state.mdHeld
    state.mdSplit = mode === 'split' && !state.mdHeld
    // the unified view draws the deleted lines once, with the original's tokens as they are then (Monaco 0.52 means to
    // draw them again once it has tokenized the original, but misses it: issues/open/unified-deleted-lines-colors.md),
    // so a small original with deletions is tokenized up front. Monaco tokenizes the rest as it is shown: a big file's
    // deleted lines show without colors, as tokenizing 19,000 lines up front froze a phone for 40 s.
    if (!preview && !sbsFor(sf) && uniInline() && sf.deletions !== 0 && original.getLineCount() <= TOKENIZE_UP_FRONT)
        original.tokenization.forceTokenization(original.getLineCount())
    renderMdSeg(f, state.mdHeld ? 'code' : mode)
    const stale = () => id !== state.fileLoadId
    try {
        if (preview) {
            const changes = await fileChanges(sf, original, modified, stale)
            if (id !== state.fileLoadId) return
            if (state.unified) setDiffModels(state.unified, null)
            if (!await showMarkdownPreview(sf, original.getValue(), modified.getValue(), changes, labels, id, keepScroll, land)) return
        } else if (sbsFor(sf)) {
            const changes = await fileChanges(sf, original, modified, stale)
            if (id !== state.fileLoadId) return
            showView('sbs')
            if (state.unified) setDiffModels(state.unified, null)
            const sc = keepScroll && state.sbs ? state.sbs.right.getScrollTop() : 0
            ensureSbs().setModels(original, modified, changes, labels)
            if (changes.length && !keepScroll) state.sbs.goTo(land < 0 ? changes.length - 1 : 0, land !== 0 && stepFocusQuery.matches)
            else if (sc) state.sbs.right.setScrollTop(sc)
        } else {
            showView('unified')
            $('#uni-left').innerHTML = labels.left
            $('#uni-right').innerHTML = labels.right
            $('#uni-head').classList.toggle('aligned', viewMode() === 'sbs')
            const de = ensureUnified()
            de.updateOptions(monacoOptions())
            state.uniOrigin.from = 'scroll'
            const updated = waitForDiff(de)
            setDiffModels(de, {original, modified})
            if (!await updated) throw new DiffTooLarge()
            if (id !== state.fileLoadId) return
            const n = de.getLineChanges()?.length
            if (!keepScroll && n) uniGoTo(land < 0 ? n - 1 : 0, land !== 0 && stepFocusQuery.matches)
        }
    } catch (e) {
        if (!(e instanceof DiffTooLarge)) throw e
        if (id !== state.fileLoadId) return
        setLoading(false)
        state.tooLarge = true
        return showMessage(`The diff of ${esc(f.path)} is too large to compute<div class="dim small">No result in ${(DIFF_TIME + DIFF_GRACE) / 1000} s</div>`)
    } finally {
        old.forEach((m) => setTimeout(() => { dropRoot(monaco, m.uri); m.dispose() }, 0))
    }
    if (state.mdSplit) showMdSide(sf, original, modified, id)
    setLoading(false)
    applyEditable()
    updateToolbar()
    prefetch(i + 1, signal)
}

/** Why a file shows read-only, as a tag; '' when it can be edited, or nothing here can be. */
function readOnlyTag(f, c) {
    const tag = (why, title) => `<span class="tag tag-ro" title="${esc(title)}">read-only: ${esc(why)}</span>`
    if (c.readOnly && canEdit(f)) return tag(c.readOnly, 'An edit would change the rest of the file too')
    if (!isBranch(state.cs)) return ''
    if (f.mode && !REGULAR.has(f.mode)) return tag(f.mode === '120000' ? 'symbolic link' : 'not a regular file', 'A commit would replace it with a file')
    return ''
}

/**
 * A file of a branch or a folder with no edit, on its own (its Markdown rendered when Preview is on); a folder's is
 * edited there.
 */
async function showBranchFile(f, c, id, keepScroll, roTag) {
    const {cs, monaco} = state
    const t = state.target
    const lang = languageForPath(f.path, c.text)
    $('#st-lang').innerHTML = `${fileIcon(f.path)}<span>${esc(languageName(lang))}</span>`
    // a pull request's file it does not change (its Project tree): at its head, on its branch
    const ref = cs.branch ? cs.branch.name : cs.pr?.head.ref
    const blob = `https://github.com/${t.owner}/${t.repo}/blob/${cs.branch ? urlPath(cs.branch.name) : cs.headSha}/${urlPath(f.path)}`
    const head = cs.folder ? `<span class="sbs-head-left">${state.editableFile ? '' : icons.lock}<span class="path">${esc(f.path)}</span>`
            + `<span class="dim">${esc(cs.folder.name)}</span>${roTag}</span>`
        : `<span class="sbs-head-left">${state.editableFile ? '' : icons.lock}<span class="sha">${short(cs.headSha)}</span><span class="path">${esc(f.path)}</span>`
            + `<span class="dim">${esc(ref)}</span>${cs.branch ? '' : '<span class="tag tag-note">not changed in this pull request</span>'}${roTag}`
            + `<a class="file-gh" href="${esc(blob)}" target="_blank" rel="noopener" title="Open on GitHub">${icons.external}</a></span>`
    const old = [...state.models, ...state.shelfModels || []]
    state.models = []
    state.shelfModels = null
    try {
        state.plain = true
        const mode = mdModeOf(f)
        renderMdSeg(f, mode)
        if (mode === 'preview') {
            if (state.unified) setDiffModels(state.unified, null)
            await showMarkdownPreview(f, '', c.text, [], {right: head.replace('sbs-head-left', 'mdp-file')}, id, keepScroll, 0, true)
        } else {
            const monLang = await ensureLanguage(monaco, lang)
            if (id !== state.fileLoadId) return
            const ed = ensureFileEditor()
            const top = keepScroll && isShown('file') ? ed.getScrollTop() : 0
            const before = ed.getModel()
            const uri = monaco.Uri.from({scheme: 'jd-o', authority: String(++outsideId), path: '/' + f.path})
            const model = monaco.editor.createModel(c.text, monLang, uri)
            if (TS_LANGUAGES.has(lang)) {
                addRoot(uri, tsSource(cs.headSha))
                registerHover(monaco, monLang)
            }
            if (state.editableFile) {
                const pristine = modelText(model)
                model.onDidChangeContent(() => onPlainEdited(f, model, pristine))
            }
            ed.setModel(model)
            if (before) { dropRoot(monaco, before.uri); before.dispose() }
            state.outside = {path: f.path, side: 'head', ref: cs.headSha, lang}
            $('#file-head').innerHTML = head
            state.mdSplit = mode === 'split'
            showView('file')
            ed.setScrollTop(top)
            if (state.mdSplit) showMdSide(f, null, model, id)
        }
    } finally {
        old.forEach((m) => setTimeout(() => { dropRoot(monaco, m.uri); m.dispose() }, 0))
    }
    if (id !== state.fileLoadId) return
    setLoading(false)
    applyEditable()
    updateToolbar()
}

function isMarkdown(path) {
    return /\.(md|markdown|mdx)$/i.test(path)
}

/**
 * How file `f` shows, of MD_MODES: Markdown as set; files are edited as they show, so a file just made here (New File)
 * shows its code, not its preview alone. A phone has no room for Code and Preview: Preview there.
 */
function mdModeOf(f) {
    if (!isMarkdown(f.path) || state.mdFailed) return 'code'
    const mode = settings.mdMode === 'split' && mobileQuery.matches ? 'preview' : settings.mdMode
    return mode === 'preview' && state.codeFor === f.path ? 'code' : mode
}

const MD_ICONS = {code: icons.mdCode, split: icons.mdSplit, preview: icons.mdPreview}

/** The modes offered, [mode, label]: Code and Preview not on a phone. */
const mdModes = () => [['code', 'Code'], ['split', 'Code and Preview'], ['preview', 'Preview']].filter(([m]) => m !== 'split' || !mobileQuery.matches)

/** The toolbar's Markdown buttons: shown for a Markdown file, `shown` the mode it shows in. */
function renderMdSeg(f, shown) {
    $('#seg-md').hidden = !isMarkdown(f.path)
    for (const m of MD_MODES) $(`#btn-md-${m}`).classList.toggle('on', m === shown)
    $('#btn-md-split').hidden = mobileQuery.matches
}

/** Shows Markdown files as `mode`; asked for, a long file's preview shows, and one that failed is tried again. */
function setMdMode(mode) {
    const f = currentFile()
    if (f && mode !== 'code') {
        if (state.mdHeld) state.mdShown.add(f.path)
        if (mode === 'preview' && state.codeFor === f.path) state.codeFor = null
    }
    state.mdFailed = false
    setSetting('mdMode', mode)
    reopenFile(true)
}

/** Line sets of a diff: inserted / modified lines on the new side, deleted / modified on the old (1-based). */
function changedLines(lineChanges) {
    const r = {ins: new Set(), mod: new Set(), del: new Set(), modOld: new Set()}
    for (const c of lineChanges) {
        const hasO = c.originalEndLineNumber > 0, hasM = c.modifiedEndLineNumber > 0
        if (hasM) for (let l = c.modifiedStartLineNumber; l <= c.modifiedEndLineNumber; l++) (hasO ? r.mod : r.ins).add(l)
        if (hasO) for (let l = c.originalStartLineNumber; l <= c.originalEndLineNumber; l++) (hasM ? r.modOld : r.del).add(l)
    }
    return r
}

const sourceBlocks = (el) => [...el.querySelectorAll('[data-sl]')].map((e) => ({e, sl: +e.dataset.sl, el: +e.dataset.el}))

/** renderMarkdown's classify: a block of changed lines `mod` is changed, of `other` gets `cls`; `map` gives the source line of each rendered line. */
const classifyBlocks = (mod, other, cls, map) => (a, b) => {
    let r = ''
    for (let i = a; i < b; i++) {
        const l = map[i]
        if (!l) continue
        if (mod.has(l)) return 'md-mod'
        if (other.has(l)) r = cls
    }
    return r
}

/** Where the relative images and links of `f`'s Markdown go: its folder's files, or GitHub's at its side's commit. */
function mdResolvers(f, old) {
    const {cs, target: t} = state
    const ref = old ? cs.baseSha : cs.headSha, path = old ? f.prevPath || f.path : f.path
    return isLocal(cs) ? localResolvers(ref, path) : repoResolvers(t.owner, t.repo, ref, path)
}

// the object URLs of a folder's images in the Markdown preview: revoked when the next preview shows
const mdUrls = []
// what a relative URL in a folder's Markdown becomes, to be read from the folder (localMarkdown): never fetched
const LOCAL_URL = '/.jetdiff-local/'

/** `{link, image}` resolvers for the relative URLs of the Markdown file `path` of a folder (`ref`: its side). */
function localResolvers(ref, path) {
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
    const resolve = (u) => {
        if (!u || /^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(u)) return null
        return LOCAL_URL + ref + new URL(u, 'https://x/' + (u.startsWith('/') ? '' : dir)).pathname
    }
    return {link: resolve, image: resolve}
}

/** Makes the relative images and links of a folder's Markdown (localResolvers) its files; returns the object URLs made. */
async function localMarkdown(root) {
    const urls = []
    const target = (u) => {
        const [ref, ...rest] = u.slice(LOCAL_URL.length).split('/')
        let path
        try { path = rest.map(decodeURIComponent).join('/') } catch { path = rest.join('/') }
        return {ref, path}
    }
    await Promise.all([...root.querySelectorAll(`img[src^="${LOCAL_URL}"]`)].map(async (img) => {
        const {ref, path} = target(img.getAttribute('src'))
        img.removeAttribute('src')
        const c = await contentOf(ref, path).catch(() => null)
        const blob = c?.binary ? c.blob : c && /\.svg$/i.test(path) ? new Blob([c.text], {type: 'image/svg+xml'}) : null
        if (blob) img.src = urls[urls.push(URL.createObjectURL(blob)) - 1]
    }))
    for (const a of root.querySelectorAll(`a[href^="${LOCAL_URL}"]`)) {
        a.dataset.local = target(a.getAttribute('href')).path
        a.setAttribute('href', '#')
        a.removeAttribute('target')
    }
    return urls
}

/** False when the preview could not show (it then falls back to the code). `plain`: one version, rendered as it is. */
async function showMarkdownPreview(f, oldText, newText, lineChanges, labels, id, keepScroll, land, plain = false) {
    const {cs} = state
    const L = changedLines(lineChanges)
    const sides = plain ? ['new'] : f.status === 'removed' ? ['old'] : f.status !== 'added' && viewMode() === 'sbs' ? ['old', 'new'] : ['new']
    // a renamed, copied or changed file has removed text too
    const both = !plain && f.status !== 'added' && f.status !== 'removed'
    const unified = sides.length === 1 && both
    const scroll = keepScroll ? $('#view-md .mdp-pane:last-child .mdp-body')?.scrollTop : 0
    let html, hidden
    try {
        ;[hidden, ...html] = await Promise.all([both ? hiddenChanges(oldText, newText, lineChanges) : 0, ...sides.map((s) => {
            const old = s === 'old'
            const whole = plain || (old ? f.status === 'removed' : f.status === 'added')
            const src = whole ? {text: old ? oldText : newText, map: null} : richSource(oldText, newText, lineChanges, s, unified)
            return renderMarkdown(src.text, {
                marks: !whole,
                map: src.map,
                classify: whole ? null : old ? classifyBlocks(L.modOld, L.del, 'md-del', src.map) : classifyBlocks(L.mod, L.ins, 'md-ins', src.map),
                ...mdResolvers(f, old),
            })
        })])
    } catch (e) {
        console.error(e)
        toast(`The Markdown preview could not load (${e.message}); showing the code`, 'error')
        state.mdFailed = true
        if (id === state.fileLoadId) reopenFile(true)
        return false
    }
    if (id !== state.fileLoadId) return false
    const view = $('#view-md')
    const legend = plain ? '' : !both ? `<span class="mdp-legend">${f.status === 'added' ? 'New file' : 'Deleted file'}</span>`
        : '<span class="mdp-legend" title="Blocks: a bar and tint on the left. Words: highlighted inside the text.">'
            + '<i class="lg-ins"></i>added <i class="lg-mod"></i>changed <i class="lg-del"></i>removed'
            + (sides.length > 1 ? '' : ' (struck through)') + '</span>'
    const total = lineChanges.length
    const notShown = !hidden ? '' : `<button class="tag tag-note md-hidden" title="Link targets, image sources, HTML attributes, reference definitions and changes that render the same do not show in the preview: Code shows them">${
        hidden < total ? `${hidden} of ${total} changes` : total > 1 ? 'changes' : 'change'} not shown: see Code</button>`
    const tpl = document.createElement('template')
    tpl.innerHTML = `<div class="mdp${sides.length > 1 ? ' two' : ''}">${sides.map((s, i) => `
        ${i ? '<canvas class="mdp-div"></canvas>' : ''}<div class="mdp-pane mdp-${s}"><div class="mdp-head">${s === 'old' ? labels.left : labels.right}${i === sides.length - 1 ? notShown + legend : ''}</div>
            <div class="mdp-body"><article class="md">${html[i]}</article></div></div>`).join('')}</div>`
    // a folder's images are its files: read before the preview shows (a template loads none)
    const urls = isLocal(cs) ? await localMarkdown(tpl.content) : []
    if (id !== state.fileLoadId) {
        urls.forEach((u) => URL.revokeObjectURL(u))
        return false
    }
    view.replaceChildren(tpl.content)
    for (const u of mdUrls.splice(0, Infinity, ...urls)) URL.revokeObjectURL(u)
    showView('md')
    $('.md-hidden', view)?.addEventListener('click', () => setMdMode('code'))
    const main = $('.mdp-pane:last-child .mdp-body', view)
    state.mdMarks = plain ? [] : mdStops(main, lineChanges, f)
    state.mdCur = -1
    if (scroll) main.scrollTop = scroll
    else if (state.mdMarks.length && both) markCurrent(land < 0 ? state.mdMarks.length - 1 : 0, false)
    const bodies = [...view.querySelectorAll('.mdp-body')]
    state.mdRefresh = null
    state.mdObserver?.disconnect()
    if (bodies.length === 2) linkMarkdownPanes(view, bodies, lineChanges)
    for (const b of bodies) b.addEventListener('scroll', () => updateToolbar(), {passive: true})
    highlightBlocks(view).then(() => state.mdRefresh?.())
    return true
}

/** Old | new Markdown: connectors between the changed blocks, and scroll sync that keeps the changes side by side. */
function linkMarkdownPanes(view, [ob, nb], lineChanges) {
    const cv = $('.mdp-div', view)
    const ctx = cv.getContext('2d')
    const OB = sourceBlocks(ob), NB = sourceBlocks(nb)
    const top = (b) => b.e.getBoundingClientRect().top
    const bottom = (b) => b.e.getBoundingClientRect().bottom
    // a change's extent on one side, in the side's content coordinates: [top, bottom], or a point after line `from`
    const extent = (B, body, from, to, point) => {
        const base = body.getBoundingClientRect().top - body.scrollTop
        if (!point) {
            const hit = B.filter((b) => b.el >= from && b.sl <= to)
            if (!hit.length) return null
            return [Math.min(...hit.map(top)) - base, Math.max(...hit.map(bottom)) - base]
        }
        const prev = B.filter((b) => b.el <= from).pop(), next = B.find((b) => b.sl > from)
        const y = prev && next ? (bottom(prev) + top(next)) / 2 - base
            : prev ? bottom(prev) - base : next ? top(next) - base : 0
        return [y - 1, y + 1]
    }
    let links = []
    const measure = () => {
        links = []
        for (const c of lineChanges) {
            const hasO = c.originalEndLineNumber > 0, hasM = c.modifiedEndLineNumber > 0
            const o = extent(OB, ob, c.originalStartLineNumber, c.originalEndLineNumber, !hasO)
            const n = extent(NB, nb, c.modifiedStartLineNumber, c.modifiedEndLineNumber, !hasM)
            if (o && n) links.push({o, n, type: hasO && hasM ? 'modified' : hasM ? 'inserted' : 'deleted'})
        }
    }
    const draw = () => {
        const dpr = devicePixelRatio || 1
        const w = cv.clientWidth, h = cv.clientHeight
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr)
            cv.height = Math.round(h * dpr)
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, w, h)
        const cvTop = cv.getBoundingClientRect().top
        const oy = ob.getBoundingClientRect().top - cvTop - ob.scrollTop, ny = nb.getBoundingClientRect().top - cvTop - nb.scrollTop
        for (const l of links) {
            const a0 = l.o[0] + oy, a1 = l.o[1] + oy, b0 = l.n[0] + ny, b1 = l.n[1] + ny
            if (Math.max(a1, b1) < 0 || Math.min(a0, b0) > h) continue
            ctx.fillStyle = diffFill(ctx, l.type, 0, w)
            ctx.beginPath()
            ctx.moveTo(0, a0)
            ctx.bezierCurveTo(w / 2, a0, w / 2, b0, w, b0)
            ctx.lineTo(w, b1)
            ctx.bezierCurveTo(w / 2, b1, w / 2, a1, 0, a1)
            ctx.closePath()
            ctx.fill()
        }
    }
    // piecewise linear between the change extents, from side `from` (0: old, 1: new) to the other
    const mapY = (y, from) => {
        const p = [[0, 0], ...links.flatMap((l) => [[l.o[0], l.n[0]], [l.o[1], l.n[1]]]), [ob.scrollHeight, nb.scrollHeight]]
            .sort((a, b) => a[0] - b[0])
            .map((q) => (from === 0 ? q : [q[1], q[0]])).sort((a, b) => a[0] - b[0])
        for (let i = 1; i < p.length; i++) {
            if (y <= p[i][0]) {
                const [x0, y0] = p[i - 1], [x1, y1] = p[i]
                return x1 > x0 ? y0 + (y - x0) / (x1 - x0) * (y1 - y0) : y1
            }
        }
        return y
    }
    // the side scrolled by the user leads for a moment, so the side scrolled in reply does not scroll it back
    let lock = null, raf = 0
    const sides = [ob, nb]
    sides.forEach((b, i) => b.addEventListener('scroll', () => {
        if (settings.syncScroll && (!lock || lock === b)) {
            lock = b
            const ref = b.clientHeight / 2
            sides[1 - i].scrollTop = mapY(b.scrollTop + ref, i) - ref
            clearTimeout(lock.t)
            lock.t = setTimeout(() => { lock = null }, 80)
        }
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(draw)
    }, {passive: true}))
    const refresh = () => { if (cv.isConnected) { measure(); draw() } }
    state.mdObserver = new ResizeObserver(refresh)
    state.mdObserver.observe(cv)
    // images and highlighted code change the heights after rendering
    if (state.mdOnLoad) view.removeEventListener('load', state.mdOnLoad, true)
    state.mdOnLoad = refresh
    view.addEventListener('load', refresh, true)
    setTimeout(refresh, 400)
    refresh()
    state.mdRefresh = refresh
}

/** One stop per change, as the code view counts differences: the change's first block, or the block after a removal. */
function mdStops(main, lineChanges, f) {
    if (f.status === 'added' || f.status === 'removed') return [...main.querySelectorAll('.md > *')].slice(0, 1)
    const B = sourceBlocks(main)
    const stops = []
    for (const c of lineChanges) {
        const hasM = c.modifiedEndLineNumber > 0
        const b = hasM ? B.find((x) => x.el >= c.modifiedStartLineNumber && x.sl <= c.modifiedEndLineNumber)
            : B.find((x) => x.sl > c.modifiedStartLineNumber)
        const el = !hasM && b?.e.previousElementSibling?.classList.contains('md-delblock') ? b.e.previousElementSibling : b?.e
        if (el && !stops.includes(el)) stops.push(el)
    }
    return stops
}

function markCurrent(i, smooth = true) {
    state.mdCur = i
    const el = state.mdMarks[i]
    for (const m of state.mdMarks) m.classList.toggle('md-cur', m === el)
    // scroll the preview only (scrollIntoView would also move the page on a phone): the block in the middle, or near the
    // top when it is taller than the view
    const box = el?.closest('.mdp-body')
    if (box) {
        const r = el.getBoundingClientRect(), gap = 3 * lineHeight()
        const y = box.scrollTop + r.top - box.getBoundingClientRect().top
        const top = r.height > box.clientHeight - 2 * gap ? y - gap : y + (r.height - box.clientHeight) / 2
        box.scrollTo({top, behavior: smooth ? 'smooth' : 'auto'})
    }
    updateToolbar()
}

// Code and Preview, as IntelliJ's Editor and Preview: the code in one column (a changed file in the unified view, a
// branch's or a folder's file in its editor), the new version rendered beside it as one types, following the code's top line

function endMdSplit() {
    state.mdSplit = false
    const s = state.mdSide
    if (!s) return
    clearTimeout(s.timer)
    for (const d of s.subs) d.dispose()
    s.observer?.disconnect()
    state.mdSide = null
}

/**
 * The preview beside the code of `f`: `modified` its text (`original` the text it is compared with, none for a file on
 * its own), shown in the editor the code view just showed.
 */
function showMdSide(f, original, modified, id) {
    endMdSplit()
    state.mdSplit = true
    const removed = f.status === 'removed'
    const ed = isShown('unified') ? state.unified.getModifiedEditor() : isShown('sbs') ? (removed ? state.sbs.left : state.sbs.right) : state.fileEd
    const s = state.mdSide = {f, original, model: removed ? original : modified, ed, id, gen: 0, timer: 0, subs: [], observer: null}
    const pane = $('#md-side')
    if (pane.dataset.path !== f.path) {
        pane.dataset.path = f.path
        pane.innerHTML = '<div class="mdp-head"></div><div class="mdp-body"><article class="md"></article></div>'
    }
    s.subs.push(s.model.onDidChangeContent(() => {
        clearTimeout(s.timer)
        s.timer = setTimeout(() => renderMdSide(s, true), 300)
    }))
    s.subs.push(ed.onDidScrollChange((e) => { if (e.scrollTopChanged) syncMdSide(s) }))
    renderMdSide(s, false)
}

/** Renders the side preview of `s` (state.mdSide); `keep`: where it is scrolled, else at the code's top line. */
async function renderMdSide(s, keep) {
    const gen = ++s.gen
    const stale = () => state.mdSide !== s || gen !== s.gen || s.model.isDisposed() || s.id !== state.fileLoadId
    const {f, original, model} = s
    const whole = !original || f.status === 'added' || f.status === 'removed'
    let html, urls = []
    try {
        const changes = whole ? null : await fileChanges(f, original, model, stale).catch((e) => { if (e instanceof DiffTooLarge) return null; throw e })
        if (stale()) return
        const text = model.getValue()
        const src = changes ? richSource(original.getValue(), text, changes, 'new') : {text, map: null}
        const L = changes && changedLines(changes)
        html = await renderMarkdown(src.text, {marks: !!changes, map: src.map, classify: changes && classifyBlocks(L.mod, L.ins, 'md-ins', src.map), ...mdResolvers(f, f.status === 'removed')})
    } catch (e) {
        console.error(e)
        if (stale()) return
        toast(`The Markdown preview could not load (${e.message}); showing the code`, 'error')
        state.mdFailed = true
        return reopenFile(true)
    }
    if (stale()) return
    const tpl = document.createElement('template')
    tpl.innerHTML = html
    if (isLocal(state.cs)) urls = await localMarkdown(tpl.content)
    if (stale()) return urls.forEach((u) => URL.revokeObjectURL(u))
    const pane = $('#md-side'), body = $('.mdp-body', pane), top = body.scrollTop
    $('.mdp-head', pane).innerHTML = '<span>Preview</span>' + (whole ? '' : '<span class="mdp-legend" title="Blocks: a tint. Words: highlighted inside the text."><i class="lg-ins"></i>added <i class="lg-mod"></i>changed</span>')
    $('.md', pane).replaceChildren(tpl.content)
    for (const u of mdSideUrls.splice(0, Infinity, ...urls)) URL.revokeObjectURL(u)
    if (keep) body.scrollTop = top
    else syncMdSide(s)
    if (!s.observer) {
        // a new width wraps the text anew, and images and highlighted code change the heights: the code's line again
        s.observer = new ResizeObserver(() => syncMdSide(s))
        s.observer.observe(body)
    }
    highlightBlocks(pane)
}

// the object URLs of a folder's images in the side preview: revoked when it renders again
const mdSideUrls = []

/** Scrolls the side preview to the code's top line: the block rendered from it, as far into it as the line is. */
function syncMdSide(s) {
    if (state.mdSide !== s || !s.ed.getModel()) return
    const ed = s.ed, top = ed.getScrollTop(), n = ed.getModel().getLineCount()
    let lo = 1, hi = n
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (ed.getTopForLineNumber(mid, true) <= top) lo = mid
        else hi = mid - 1
    }
    const t0 = ed.getTopForLineNumber(lo), t1 = lo < n ? ed.getTopForLineNumber(lo + 1, true) : t0 + lineHeight()
    const line = lo + Math.max(0, Math.min(1, (top - t0) / Math.max(1, t1 - t0)))
    const body = $('#md-side .mdp-body')
    body.scrollTop = top < 1 ? 0 : previewY(body, line) - parseFloat(getComputedStyle(body).paddingTop)
}

/** The y, in `body`'s content, of source line `line` (1-based, fractional): in the block rendered from it, else between the blocks around it. */
function previewY(body, line) {
    const base = body.getBoundingClientRect().top - body.scrollTop
    let inside = null, before = null, after = null
    for (const b of sourceBlocks(body)) {
        if (b.sl <= line && line < b.el + 1) { if (!inside || b.el - b.sl <= inside.el - inside.sl) inside = b }
        else if (b.el + 1 <= line) { if (!before || b.el >= before.el) before = b }
        else if (!after || b.sl < after.sl) after = b
    }
    if (inside) {
        const r = inside.e.getBoundingClientRect()
        return r.top - base + (line - inside.sl) / (inside.el + 1 - inside.sl) * r.height
    }
    const y0 = before ? before.e.getBoundingClientRect().bottom - base : 0, l0 = before ? before.el + 1 : 1
    if (!after) return y0
    const y1 = after.e.getBoundingClientRect().top - base
    return after.sl > l0 ? y0 + (line - l0) / (after.sl - l0) * (y1 - y0) : y1
}

/** A click in the side preview puts the caret at the start of the block clicked, in the code. */
function mdSideClick(e) {
    const s = state.mdSide, b = e.target.closest('[data-sl]')
    if (!s || !b || e.target.closest('a, input') || getSelection().toString() || !s.ed.getModel()) return
    const lineNumber = Math.min(+b.dataset.sl, s.ed.getModel().getLineCount())
    s.ed.setPosition({lineNumber, column: 1})
    s.ed.revealLineInCenterIfOutsideViewport(lineNumber)
    s.ed.focus()
}

const reviewCount = (reviews) => reviews.filter((r) => r.state !== 'PENDING').length

async function openTimeline() {
    const {cs, target: t} = state
    if (!cs?.pr) return
    state.openTabs.add('timeline')
    renderTabs()
    setTab('timeline')
    closeDrawer()
    const pr = cs.pr
    const key = prKey(t, pr.number)
    const host = $('#timeline-host')
    if (state.timelineKey === key && host.childElementCount) return
    state.timelineKey = key
    host.innerHTML = '<div class="tl-loading dim">Loading the conversation…</div>'
    const {signal} = state.timelineCtl = new AbortController()
    try {
        const [data, desc] = await Promise.all([getTimeline(t.owner, t.repo, pr.number, {signal}), sanitize(pr.body_html || '')])
        if (state.timelineKey !== key) return
        host.innerHTML = await timelineHtml(cs, data, desc)
        host.scrollTop = 0
        $('#st-tl').innerHTML = `${icons.pr}#${pr.number} · ${prState(pr)} · ${esc(pr.user?.login || '')} → ${esc(pr.base.ref)}`
        $('#st-tl-n').textContent = `${plural(data.comments.length, 'comment')} · ${plural(reviewCount(data.reviews), 'review')} · ${data.inline.length} inline`
    } catch (e) {
        if (state.timelineKey !== key) return
        host.innerHTML = `<div class="tl-loading msg">${failureHtml('Could not load the conversation', e)}</div>`
        onRetry(host, openTimeline)
        state.timelineKey = null
    }
}

const REVIEW_STATES = {
    APPROVED: ['approved these changes', 'ok'],
    CHANGES_REQUESTED: ['requested changes', 'bad'],
    COMMENTED: ['reviewed', ''],
    DISMISSED: ['had a review dismissed', ''],
}

// GitHub's reactions, in the order it shows them
const REACTIONS = [['+1', '👍', 'thumbs up'], ['-1', '👎', 'thumbs down'], ['laugh', '😄', 'laugh'], ['hooray', '🎉', 'hooray'],
    ['confused', '😕', 'confused'], ['heart', '❤️', 'heart'], ['rocket', '🚀', 'rocket'], ['eyes', '👀', 'eyes']]

/** The reactions to a description or a comment, from the summary GitHub gives with it: counts, not who reacted. */
function reactionsHtml(r) {
    const on = REACTIONS.filter(([k]) => r?.[k] > 0)
    if (!on.length) return ''
    const people = (n) => n === 1 ? '1 person' : `${n} people`
    return `<div class="tl-reacts">${on.map(([k, emoji, name]) => `<span class="tl-react" title="${people(+r[k])} reacted with ${name}">${emoji}<span>${+r[k]}</span></span>`).join('')}</div>`
}

async function timelineHtml(cs, {comments, reviews, inline, reactions, cut, missing}, desc) {
    const pr = cs.pr
    const who = (u, name) => u
        ? `<img class="tl-av" src="${esc(u.avatar_url)}${u.avatar_url?.includes('?') ? '&' : '?'}s=48" alt="" loading="lazy" crossorigin="anonymous"><b>${esc(u.login)}</b>`
        : `<span class="tl-av tl-av-none"></span><b>${esc(name || 'ghost')}</b>`
    const when = (iso) => `<span class="dim" title="${esc(new Date(iso).toLocaleString())}">${esc(formatWhen(iso))}</span>`
    const ev = []
    for (const c of cs.commits || []) ev.push({t: c.commit.committer?.date || c.commit.author?.date, kind: 'commit', c})
    for (const c of comments) ev.push({t: c.created_at, kind: 'comment', c})
    // inline comments as threads, under the review of their first comment
    const threads = new Map()
    for (const c of [...inline].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
        const root = c.in_reply_to_id || c.id
        if (!threads.has(root)) threads.set(root, [])
        threads.get(root).push(c)
    }
    for (const r of reviews) {
        if (r.state === 'PENDING') continue
        const roots = [...threads.values()].filter((th) => th[0].pull_request_review_id === r.id)
        // a reply in a thread comes as an empty review of its own: it shows in the thread
        if (r.state === 'COMMENTED' && !r.body && !roots.length) continue
        ev.push({t: r.submitted_at || r.created_at, kind: 'review', c: r, roots})
    }
    ev.sort((a, b) => (a.t || '').localeCompare(b.t || ''))
    const bodies = await Promise.all(ev.map((e) => e.kind === 'commit' ? null : sanitize(e.c.body_html || '')))
    const threadBodies = new Map()
    await Promise.all([...threads.values()].flat().map(async (c) => threadBodies.set(c.id, await sanitize(c.body_html || ''))))

    const hunk = (h) => {
        const lines = (h || '').split('\n').slice(1).slice(-4)
        if (!lines.length) return ''
        return `<pre class="tl-hunk">${lines.map((l) => `<span class="${l[0] === '+' ? 'hk-add' : l[0] === '-' ? 'hk-del' : ''}">${esc(l)}</span>`).join('\n')}</pre>`
    }
    const thread = (th) => {
        const line = th[0].line || th[0].original_line
        return `<div class="tl-thread"><button class="tl-path" data-path="${esc(th[0].path)}">${fileIcon(th[0].path)}<span>${esc(th[0].path)}${line ? `:${esc(line)}` : ''}</span></button>
                    ${hunk(th[0].diff_hunk)}
                    ${th.map((c) => `<div class="tl-reply"><div class="tl-meta">${who(c.user)} ${when(c.created_at)}</div><article class="md">${threadBodies.get(c.id)}</article>${reactionsHtml(c.reactions)}</div>`).join('')}</div>`
    }
    let out = ''
    for (let i = 0; i < ev.length; i++) {
        const e = ev[i]
        if (e.kind === 'commit') {
            const group = [e.c]
            while (ev[i + 1]?.kind === 'commit') group.push(ev[++i].c)
            const a = group[0]
            out += `<div class="tl-item tl-commits"><div class="tl-meta"><span class="tl-ic">${icons.commit}</span>${who(a.author, a.commit.author?.name)}
                <span class="dim">added ${plural(group.length, 'commit')}</span> ${when(e.t)}</div>
                <ul>${group.map((c) => `<li data-sha="${esc(c.sha)}" title="Open this commit's changes"><span class="tl-cmsg">${esc(subject(c))}</span><code>${short(c.sha)}</code></li>`).join('')}</ul></div>`
        } else if (e.kind === 'comment') {
            out += `<div class="tl-item tl-card"><div class="tl-meta">${who(e.c.user)} <span class="dim">commented</span> ${when(e.t)}</div>
                <article class="md tl-body">${bodies[i]}</article>${reactionsHtml(e.c.reactions)}</div>`
        } else {
            const [label, cls] = REVIEW_STATES[e.c.state] || [esc(String(e.c.state).toLowerCase()), '']
            out += `<div class="tl-item tl-card tl-review ${cls}"><div class="tl-meta">${who(e.c.user)} <span class="tl-state ${cls}">${label}</span> ${when(e.t)}</div>
                ${bodies[i] ? `<article class="md tl-body">${bodies[i]}</article>` : ''}
                ${e.roots.map(thread).join('')}</div>`
        }
    }
    const s = prState(pr)
    const LISTS = {comments: 'comments', reviews: 'reviews', inline: 'inline comments'}
    const partial = [
        ...cut.map((k) => `Only the first ${TIMELINE_MAX} ${LISTS[k]} are shown: GitHub has more.`),
        missing.includes('inline') && 'The inline comments could not be read.',
        missing.includes('reactions') && 'The reactions to the description could not be read.',
    ].filter(Boolean)
    return `<div class="tl">${partial.length ? `<div class="notes tl-partial">${partial.map((t) => `<div class="note" role="status">${icons.info}<span class="note-text">${esc(t)}</span></div>`).join('')}</div>` : ''}
        <header class="tl-head"><h1>${esc(pr.title)} <span class="dim">#${esc(pr.number)}</span></h1>
            <div class="tl-sub"><span class="state-pill st-${esc(s)}">${esc(cap(s))}</span>
            <span><b>${esc(pr.user?.login || '')}</b> ${pr.merged_at ? 'merged' : 'wants to merge'} ${plural(pr.commits ?? cs.commits?.length ?? 0, 'commit')} into <code>${esc(pr.base.ref)}</code> from <code>${esc(pr.head.label)}</code></span></div></header>
        <div class="tl-item tl-card tl-desc"><div class="tl-meta">${who(pr.user)} <span class="dim">opened this pull request</span> ${when(pr.created_at)}</div>
            <article class="md tl-body">${desc || '<p class="dim">No description provided.</p>'}</article>${reactionsHtml(reactions)}</div>
        ${out}
        <div class="tl-end dim">${plural(comments.length, 'comment')} · ${plural(reviewCount(reviews), 'review')} · <a href="${esc(githubUrl(pr.html_url))}" target="_blank" rel="noopener">Open PR on GitHub</a></div>
    </div>`
}

// a saved copy answered for the view shown (each load starts afresh)
window.addEventListener('jd-offline', () => { state.offlineCopy = true; renderOffline() })
window.addEventListener(PACK_ANSWER, () => { if (!state.packAnswered) { state.packAnswered = true; renderRecordedBar() } })

// GitHub's 60 requests an hour without a token are used up: offer to sign in, at most every two minutes as the requests
// that follow fail too
let limitAskedAt = 0
window.addEventListener(RATE_LIMITED, (e) => {
    if (getToken() || Date.now() - limitAskedAt < 120e3) return
    limitAskedAt = Date.now()
    const until = e.detail.resetAt > Date.now() ? ` until ${new Date(e.detail.resetAt).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}` : ''
    toast(`GitHub's limit without sign-in, 60 requests an hour, is used up${until}. Signed in, it is 5,000 an hour.`, 'error', 20000, {label: 'Sign In…', run: tokenDialog})
})

const dateOf = (d) => new Date(d).toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'})

/**
 * The bar over the page while recorded data shows: a snapshot (with Exit, back to live GitHub), or an imported pack
 * answering while GitHub cannot be reached.
 */
function renderRecordedBar() {
    const snap = snapshotName()
    const t = state.target
    const pack = !snap && state.packAnswered
        && (offlineRepos().find((r) => r.pack && t && r.owner === t.owner && r.repo === t.repo)?.from || 'an offline pack')
    let bar = $('#rec-bar')
    document.body.classList.toggle('has-rec-bar', !!(snap || pack))
    if (!snap && !pack) return bar?.remove()
    if (!bar) {
        bar = document.createElement('div')
        bar.id = 'rec-bar'
        bar.className = 'rec-bar'
        document.body.prepend(bar)
    }
    const from = snap ? new URL(snap).host : pack
    const key = `${snap}|${from}`
    if (bar.dataset.key === key) return
    bar.dataset.key = key
    bar.innerHTML = `${icons.download}<span class="rec-text">${snap ? 'Recorded data' : 'Saved copy'} from <b>${esc(from)}</b><span class="rec-date"></span></span>
        ${snap ? '<button class="rec-exit" id="rec-exit" title="Leave the recorded data: show live GitHub">Exit</button>' : ''}`
    if (snap) {
        $('#rec-exit', bar).onclick = exitSnapshot
        snapshotInfo().then((info) => {
            if (info?.date && bar.dataset.key === key) $('.rec-date', bar).textContent = ` · ${dateOf(info.date)}`
        })
    }
}

function exitSnapshot() {
    setSnapshot('')
    dropParam('snap')
    renderRecordedBar()
    route(true)
}
window.addEventListener('online', () => renderOffline())
window.addEventListener('offline', () => renderOffline())
function renderOffline() {
    const pill = $('#offline-pill')
    if (!pill) return
    pill.hidden = navigator.onLine && !state.offlineCopy
}

const mb = (b) => b == null ? '?' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(b > 1e7 ? 0 : 1)} MB`
const failedNote = (n) => n ? ` (${plural(n, 'item')} failed)` : ''
const FULL_NOTE = 'The storage of this device is full: the download stopped. Remove saved data or free space, then download again.'

async function offlineDialog({all = null} = {}) {
    const dlg = $('#dialog')
    const t = state.target?.type === 'folder' ? null : state.target
    const snap = all || await snapshotRepos()
    const render = async () => {
        const repos = offlineRepos()
        const [use, saved] = await Promise.all([storageUse(), hasSavedData()])
        const here = t && !repos.some((r) => r.owner === t.owner && r.repo === t.repo)
        dlg.innerHTML = `
            <form class="dlg dlg-wide" method="dialog">
                <h2>Offline</h2>
                <p class="dim">${appOffline() ? `${icons.check} The app works offline in this browser.` : 'The app becomes available offline after this page loads once more.'}
                Downloaded pull requests open with no network, with their files, commits and conversations. Everything you open is kept too.
                Edits and Viewed marks made offline stay on this device; Commit and Push, and Viewed sync, once you are online.</p>
                <div class="off-list">${repos.length ? repos.map((r) => `
                    <div class="off-row"><div class="off-name"><b>${esc(r.owner)}/${esc(r.repo)}</b><span class="dim">${plural(r.prs.length, 'pull request')}${r.commits ? ', with commits' : ''} · ${esc(formatWhen(new Date(r.at).toISOString()))}</span></div>
                        <button type="button" class="btn btn-small" data-update="${esc(r.owner)}/${esc(r.repo)}">Update</button>
                        <button type="button" class="btn btn-small btn-ghost" data-remove="${esc(r.owner)}/${esc(r.repo)}">Remove</button></div>`).join('')
                    : '<div class="dim small">Nothing downloaded yet.</div>'}</div>
                ${snap?.length ? `<div class="off-new">
                    <div><b>This link's recorded pull requests</b> <span class="dim">(${snap.map((r) => `${esc(r.repo)}: ${r.prs.length}`).join(', ')})</span></div>
                    <div class="dlg-row"><button type="button" class="btn btn-primary" id="off-all">${icons.download} Download everything for offline</button></div>
                </div>` : ''}
                ${t && !snap?.length ? `<div class="off-new">
                    <div><b>${esc(t.owner)}/${esc(t.repo)}</b> <span class="dim">${here ? '' : '(downloaded: Update fetches new PRs and changes)'}</span></div>
                    <label class="cmt-amend"><input type="checkbox" id="off-commits" checked><span>Each commit's changes too (more data)</span></label>
                    <div class="dlg-row"><button type="button" class="btn btn-primary" id="off-go">${icons.download} Download open pull requests</button>
                    ${t.type === 'pr' ? `<button type="button" class="btn" id="off-one">Only #${t.number}</button>` : ''}</div>
                </div>` : ''}
                <div class="dlg-row"><button type="button" class="btn" id="off-pack">${icons.download} Import offline pack (.zip)</button></div>
                <div class="off-progress" id="off-progress" hidden><div class="off-bar"><i></i></div><span class="dim small" id="off-step"></span></div>
                <p class="dim small">${use ? `Storage used: ${mb(use.usage)} of ${mb(use.quota)}.` : ''} On iPhone and iPad, add the page to the Home Screen (Share → Add to Home Screen) so the saved data stays; Safari may clear the data of sites not opened for a few weeks.</p>
                <div class="dlg-actions">
                    <button type="button" class="btn btn-ghost" id="off-clear" ${saved ? '' : 'disabled'}>Remove all saved data</button>
                    <span class="spacer"></span>
                    <button type="button" class="btn" id="off-close">Close</button>
                </div>
            </form>`
        const onClick = (sel, fn) => { const b = $(sel, dlg); if (b) b.onclick = fn }
        onClick('#off-close', () => dlg.close())
        onClick('#off-clear', async () => {
            if (!confirm('Remove all saved pull requests from this device?')) return
            await clearOffline()
            toast('Saved data removed')
            render()
        })
        dlg.querySelectorAll('[data-remove]').forEach((b) => b.onclick = async () => { const [o, r] = b.dataset.remove.split('/'); await removeRepo(o, r); render() })
        dlg.querySelectorAll('[data-update]').forEach((b) => b.onclick = () => { const [o, r] = b.dataset.update.split('/'); run(o, r) })
        onClick('#off-go', () => run(t.owner, t.repo))
        onClick('#off-all', () => runAll(snap))
        onClick('#off-pack', () => { dlg.close(); pickPack() })
        onClick('#off-one', () => run(t.owner, t.repo, [t.number]))
    }
    // locks the dialog for a download; Close becomes Stop
    const begin = () => {
        if (!navigator.onLine) {
            toast('No network to download from', 'error')
            return null
        }
        for (const b of dlg.querySelectorAll('button')) if (b.id !== 'off-close') b.disabled = true
        $('#off-progress', dlg).hidden = false
        const ctl = new AbortController()
        $('#off-close', dlg).textContent = 'Stop'
        $('#off-close', dlg).onclick = () => ctl.abort()
        return ctl
    }
    const progress = (fraction, text) => {
        $('.off-bar i', dlg).style.width = `${Math.min(100, Math.round(fraction * 100))}%`
        $('#off-step', dlg).textContent = text
    }
    // every repository of the snapshot, one after the other, as one progress
    const runAll = async (list) => {
        const ctl = begin()
        if (!ctl) return
        let prs = 0, failed = 0, full = false
        try {
            for (const [i, r] of list.entries()) {
                if (ctl.signal.aborted || full) break
                const res = await downloadRepo(r.owner, r.repo, {
                    numbers: r.prs.map((p) => p.number), commits: true, signal: ctl.signal,
                    onProgress: ({done, total, step}) => progress((i + done / Math.max(1, total)) / list.length, `${r.repo} (${i + 1} of ${list.length}): ${step} · ${done} / ${total}`),
                })
                prs += res.prs
                failed += res.failed
                full ||= !!res.full
            }
            if (full) toast(`${FULL_NOTE} ${prs} pull requests were saved.`, 'error', 15000)
            else toast(ctl.signal.aborted ? 'Download stopped' : `${prs} pull requests saved for offline${failedNote(failed)}`, failed ? 'error' : 'info', 8000)
        } catch (e) {
            toast(`Download failed: ${errorText(e)}`, 'error', 8000)
        }
        if (dlg.open) render()
        if (!$('#landing').hidden) showLanding()
    }
    const run = async (owner, repo, numbers = null) => {
        const commits = $('#off-commits', dlg)?.checked ?? true
        const ctl = begin()
        if (!ctl) return
        try {
            const r = await downloadRepo(owner, repo, {
                numbers, commits, signal: ctl.signal,
                onProgress: ({done, total, step}) => progress(done / Math.max(1, total), `${step} · ${done} / ${total}`),
            })
            if (r.full) toast(`${FULL_NOTE} ${owner}/${repo}: ${plural(r.prs, 'pull request')} saved.`, 'error', 15000)
            else toast(r.aborted ? 'Download stopped' : `${owner}/${repo}: ${plural(r.prs, 'pull request')} saved for offline${failedNote(r.failed)}`, r.failed ? 'error' : 'info', 6000)
        } catch (e) {
            toast(`Download failed: ${errorText(e)}`, 'error', 8000)
        }
        if (dlg.open) render()
    }
    dlg.showModal()
    await render()
}

function pickPack() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.zip,application/zip'
    input.multiple = true
    input.onchange = () => loadPacks([...input.files])
    input.click()
}

const packsBase = (folder) => folder.endsWith('/') ? folder : folder + '/'

/** Downloads and imports the offline packs listed in <folder>/packs.json (an https URL). */
async function loadPacksFrom(folder) {
    const base = packsBase(folder)
    // already imported on this device (the link opened again offline): no download
    if (store.raw('packsFrom') === base && offlineRepos().some((r) => r.pack)) {
        history.replaceState(null, '', location.pathname)
        return route()
    }
    state.packsLoading = true
    showLanding()
    const t = toastEl('toast')
    try {
        const list = await (await fetch(base + 'packs.json')).json()
        const blobs = []
        for (const [i, name] of list.entries()) {
            const res = await fetch(base + name)
            if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
            const total = +res.headers.get('content-length') || 0
            const reader = res.body.getReader()
            const chunks = []
            let got = 0
            for (;;) {
                const {done, value} = await reader.read()
                if (done) break
                chunks.push(value)
                got += value.length
                t.textContent = `Downloading ${i + 1} of ${list.length}: ${name} · ${(got / 1e6).toFixed(0)}${total ? ` / ${(total / 1e6).toFixed(0)}` : ''} MB`
            }
            const blob = new Blob(chunks)
            blob.name = name
            blobs.push(blob)
        }
        t.remove()
        // a sandboxed page keeps the packs in memory only: then the link has to download them again
        if (await loadPacks(blobs, new URL(base).host)) {
            store.setRaw('packsFrom', base)
            history.replaceState(null, '', location.pathname)
        }
    } catch (e) {
        t.remove()
        toast(`Could not download the packs: ${e.message}`, 'error', 10000)
    } finally {
        state.packsLoading = false
    }
}

/** Imports offline packs (`from`: the host they came from; none for packs picked or dropped by hand); true when they are kept on this device. */
async function loadPacks(files, from = '') {
    files = files.filter((f) => /\.zip$/i.test(f.name || '') || (f.type || '').includes('zip'))
    if (!files.length) return false
    const t = toastEl('toast')
    try {
        let persisted = true
        const prsOf = new Map()
        for (const f of files) {
            const r = await importPack(f, (step, i, n) => { t.textContent = `${f.name}: ${step}${n > 1 ? ` ${i} / ${n}` : '…'}` }, {from})
            for (const x of r.repos) prsOf.set(x.repo, x.prs.length)
            persisted &&= r.persisted
        }
        const total = [...prsOf.values()].reduce((a, n) => a + n, 0)
        t.remove()
        toast(`Imported ${total} pull requests (${[...prsOf.keys()].join(', ')})${persisted ? ', kept on this device' : ': this page cannot keep data, keep the tab open'}`, 'info', 8000)
        if (!state.cs) showLanding()
        else go(location.pathname)
        return persisted
    } catch (e) {
        t.remove()
        toast(`Could not import: ${e?.name === 'QuotaExceededError' ? 'the storage of this device is full' : e.message}`, 'error', 8000)
    }
}

// links to other views of this page (?pr=…) open in place: a pack held in memory stays, and it is faster
document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="?"]')
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return
    e.preventDefault()
    closeDrawer()
    go(a.getAttribute('href'))
})

// Dropped on the page: a folder opens, two are compared (the first on the left), as Open Folder… and Compare Folders… do;
// .zip files are offline packs. The browser would otherwise open what is dropped in place of the page.
const dragsFiles = (e) => [...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')
let dragDepth = 0
window.addEventListener('dragenter', (e) => {
    if (!dragsFiles(e)) return
    dragDepth++
    document.body.classList.add('jd-drop')
})
window.addEventListener('dragleave', () => {
    if (dragDepth && !--dragDepth) document.body.classList.remove('jd-drop')
})
window.addEventListener('dragover', (e) => { if (dragsFiles(e)) e.preventDefault() })
window.addEventListener('drop', async (e) => {
    dragDepth = 0
    document.body.classList.remove('jd-drop')
    if (!dragsFiles(e)) return
    e.preventDefault()
    let dropped
    try {
        dropped = await droppedItems(e.dataTransfer)
    } catch (err) {
        return toast(`Could not read what was dropped: ${errorText(err)}`, 'error', 8000)
    }
    const folders = await Promise.all(dropped.folders.map(knownFolder))
    const packs = dropped.files.filter((f) => /\.zip$/i.test(f.name))
    if (folders.length === 1) openLocalFolder(folders[0])
    else if (folders.length === 2) runCompare(folders[0], folders[1])
    else if (folders.length) toast(`${folders.length} folders dropped: drop one to open it, or two to compare them`, 'error', 6000)
    else if (packs.length) loadPacks(packs)
    else toast('Drop a folder to open it, two folders to compare them, or an offline pack (.zip) to import it', 'info', 6000)
})

/** Why the edits shown cannot be committed here, else null. */
function editBlocked() {
    const pr = state.cs?.pr
    if (!state.editKey) return isLocal(state.cs) ? 'Two folders compared are read-only: open one of them to edit it.' : 'Only the full changes of an open pull request can be edited and committed.'
    if (pr && pr.state !== 'open') return 'Only the files of an open pull request can be edited'
    return null
}

const canEditPr = () => !editBlocked()

/** Why the edits can be made but not pushed (GitHub said the account has no write access), else null. */
const pushBlocked = () => state.editKey && state.cs?.branch?.canPush === false
    ? `You have no write access to ${whereName(state.editWhere)}: GitHub would refuse a push. Your edits stay on this device: shelve, copy or download them.`
    : null

function canEdit(f = currentFile()) {
    return !!(f && canEditPr() && f.status !== 'removed' && !isImagePath(f.path) && (!f.mode || REGULAR.has(f.mode)))
}

function applyEditable() {
    if (!shellBuilt) return
    const ok = state.editableFile && canEdit()
    const on = ok && state.editing
    const left = !!state.editableLeft && state.editing
    // a shelved file shows its two models read-only: no arrow applies to them
    const shown = !state.shelfShown && !state.plain
    state.sbs?.setEditable(on && shown, left && shown, applyTitles())
    state.unified?.updateOptions({readOnly: !on, domReadOnly: !on, originalEditable: left})
    updateUniArrows()
    // a folder's file on its own is edited there (and still while its edit opens against its first read, so no key
    // is lost); the editor also shows files read-only (showOutside)
    const plainOn = on && state.plain && projectTree(state.cs)
    if (!state.plainSwitch) state.fileEd?.updateOptions({readOnly: !plainOn, domReadOnly: !plainOn})
    $('#btn-edit').hidden = !(ok || state.editableLeft)
    $('#btn-edit').classList.toggle('on', on || left)
    $('#btn-edit').title = on || left ? 'Stop editing: the files show read-only'
        : isLocal(state.cs) ? `Edit the files (saved to ${editFolders()[0].folder.writable ? 'the folder' : 'this tab'})`
            : isBranch(state.cs) ? 'Edit the files (then commit to the branch)' : 'Edit the pull request\'s files (then commit to its branch)'
    $('#viewer').classList.toggle('editing', on || left)
}

/** The editor of the file shown: the file on its own, or the new side of its diff. */
function mainEditor() {
    if (isShown('file')) return state.fileEd
    if (isShown('sbs')) return state.sbs?.right
    if (isShown('unified')) return state.unified?.getModifiedEditor()
    return null
}

function setEditing(on) {
    state.editing = on
    applyEditable()
    if (on && state.editableFile && !isLocal(state.cs)) {
        mainEditor()?.focus()
        toast(`Editing ${isBranch(state.cs) ? state.cs.branch.name : 'the head of the pull request'}. Commit when done.`, 'info', 3000)
    }
}

/** A model's text with its BOM, as committed. */
function modelText(m) {
    return m.getValue(undefined, true)
}

let editTimer, editGen = 0
// while the side-by-side viewer's changes wait to be computed again after an edit: resolved when they are
let changesReady = null, changesDone = null
/** An edit of the side `side` ('R' the head, 'L' the left folder of a compare) of the file shown. */
function onEdited(f, side, original, modified, id) {
    const model = side === 'L' ? original : modified
    const text = modelText(model)
    const edits = side === 'L' ? state.cs.folders.left.edits : state.edits
    if (text === (side === 'L' ? state.leftPristine : state.pristine)) edits.delete(f.path)
    else edits.set(f.path, text)
    renderEdits()
    // the side-by-side viewer's bands follow the edit (Monaco's diff editor updates on its own); an applied change at
    // once, so that its arrow goes with it
    clearTimeout(editTimer)
    const gen = ++editGen
    changesReady ??= new Promise((resolve) => { changesDone = resolve })
    editTimer = setTimeout(async () => {
        try {
            const stale = () => id !== state.fileLoadId || modified.isDisposed() || original.isDisposed()
            if (stale() || state.view !== 'sbs' || !state.sbs) return
            const changes = await fileChanges(f, original, modified, stale).catch((e) => { if (e instanceof DiffTooLarge) return null; throw e })
            if (!changes || stale()) return
            state.sbs.updateChanges(changes)
            updateToolbar()
        } finally {
            if (gen === editGen) {
                changesReady = null
                changesDone()
            }
        }
    }, state.applying ? 0 : 300)
}

/**
 * An edit of a folder's file shown on its own (`model`, its text as read `pristine`): the file shows against its first
 * read from then on, where the caret was, and what is typed meanwhile follows it there.
 */
function onPlainEdited(f, model, pristine) {
    if (model.isDisposed() || state.fileEd?.getModel() !== model || currentFile()?.path !== f.path) return
    const text = modelText(model)
    if (text === pristine) state.edits.delete(f.path)
    else state.edits.set(f.path, text)
    renderEdits()
    if (state.plainSwitch === model || text === pristine) return
    state.plainSwitch = model
    const ed = state.fileEd, top = ed.getScrollTop()
    openFileAt(state.index, false, true).then(() => {
        state.plainSwitch = null
        showView(state.view)
        applyEditable()
        updateToolbar()
        const now = mainEditor()
        if (currentFile()?.path !== f.path || now === ed || !now?.getModel()) return
        const latest = modelText(model)
        // the keys typed meanwhile, as one edit whose changes are computed at once (as an applied change's are)
        if (modelText(now.getModel()) !== latest) {
            state.applying = true
            try { now.getModel().setValue(latest) } finally { state.applying = false }
        }
        now.setScrollTop(top)
        now.setPosition(ed.getPosition())
        now.focus()
    })
}

// Applying a difference (apply.js), as IntelliJ's diff viewer does: an arrow on each change into each side that can be
// edited (a pull request's or a branch's head in edit mode, a folder's file against its first read, both sides of two
// writable folders compared), Accept or Revert and Append in Search Everywhere, IntelliJ's keys. An apply is an edit of
// that side like any other: onEdited takes it, and the editor's own Undo reverts it.

/** The diff shown, for applying: its editors ({L, R}) and changes; null when none shows. */
function diffView() {
    if (state.shelfShown) return null
    if (isShown('sbs') && state.sbs?.left.getModel()) return {eds: {L: state.sbs.left, R: state.sbs.right}, changes: state.sbs.changes}
    if (isShown('unified') && state.unified?.getModel()) return {eds: {L: uniEditor('L'), R: uniEditor('R')}, changes: normalizeChanges(state.unified.getLineChanges())}
    return null
}

/** The sides a change can be applied to: those being edited. */
function applyTargets() {
    const on = state.editing && !state.shelfShown && !state.plain
    return {L: on && !!state.editableLeft, R: on && state.editableFile && canEdit()}
}

/** What the arrows into each side say: applying the file as it was over an edit is IntelliJ's Revert, else Accept. */
function applyTitles(inline = false) {
    const t = (s, key) => key ? `${s} (${key})` : s
    // IntelliJ's unified view says Revert for the left side's lines whatever the left side is (UnifiedDiffChangeUi)
    return {R: t(inline || !isCompare(state.cs) ? 'Revert' : 'Accept', shortcut(settings.keymap, APPLY_LEFT)), L: t('Accept', shortcut(settings.keymap, APPLY_RIGHT))}
}

/**
 * Applies to the side `to` change `at` (its index: an arrow), else the changes the caret or the selection of the editor in
 * use is in, as IntelliJ's selected changes; lines selected inside a change apply alone. `append`: after the lines of
 * `to` instead of over them.
 */
async function applyDiff(to, {at = null, append = false} = {}) {
    // the changes shown are those before an edit until they are computed again: an arrow clicked then applies its change
    // if it is still there
    if (changesReady || uniStale()) {
        const was = at !== null && diffView()?.changes[at]
        await Promise.all([changesReady, uniSettled()])
        if (was) at = diffView()?.changes.findIndex((c) => c.l0 === was.l0 && c.l1 === was.l1 && c.r0 === was.r0 && c.r1 === was.r1) ?? -1
        if (at < 0) return
    }
    const v = diffView()
    if (!v) return
    if (!applyTargets()[to]) return toast(`The ${to === 'L' ? 'left' : 'right'} side is read-only here`, 'info', 3000)
    let picked = [{i: at, pick: null}]
    if (at === null) {
        // the unified view shows the right side's editor only
        const ed = uniInline() && isShown('unified') ? v.eds.R : [v.eds.L, v.eds.R].find((e) => e.hasTextFocus()) || (state.lastEditor === v.eds.L ? v.eds.L : v.eds.R)
        picked = selectedChanges(v.changes, ed === v.eds.L ? 'L' : 'R', ed.getSelections() || [])
        if (!picked.length) return toast('No difference at the caret: put the caret in one, or select lines of one', 'info', 3000)
    }
    const models = {L: v.eds.L.getModel(), R: v.eds.R.getModel()}
    const edits = picked.map(({i, pick}) => changeEdit(state.monaco, v.changes[i], to, models, {append, pick}))
    state.applying = true
    try {
        if (!pushEdits(v.eds[to], edits)) return
    } finally {
        state.applying = false
    }
    v.eds[to].focus()
}

// Monaco's diff editor computes its changes again a moment after an edit
let uniDirty = false
const uniWaiters = []
const uniStale = () => uniDirty && isShown('unified')
const uniSettled = () => uniStale() ? new Promise((resolve) => { uniWaiters.push(resolve); setTimeout(resolve, DIFF_TIME) }) : null

/** The arrows of the unified and aligned views, for the changes they show. */
function updateUniArrows() {
    const de = state.unified
    if (!state.uniArrows) return
    const changes = de.getModel() && isShown('unified') && !state.shelfShown ? normalizeChanges(de.getLineChanges()) : []
    state.uniArrows.update(changes, {targets: applyTargets(), titles: applyTitles(uniInline()), inline: uniInline()})
}

function renderEdits() {
    if (!shellBuilt) return
    // a new file made or rolled back, or an edit made elsewhere: the tree shows the files edited here too
    if (state.cs && state.ready) {
        if (extraKey(viewFiles().extra) !== state.treeExtra) setTreeFiles()
    }
    const local = isLocal(state.cs), entries = local ? localEdits() : null
    const n = local ? entries.length : state.edits.size
    $('#btn-commit').hidden = !n
    $('#btn-commit span').textContent = `${local ? 'Changes' : 'Commit'}${n > 1 ? ` (${n})` : ''}`
    $('#btn-commit').title = local ? 'The files edited here: Rollback, and ' + (editFolders()[0].folder.writable ? 'Save All' : 'Download') : 'Commit the edits to the branch'
    $('#strip-badge').hidden = !n
    $('#strip-badge').textContent = n
    state.tree?.setEdited(local ? entries.map((e) => e.path) : state.edits.keys())
    renderHeadTags()
    if (state.sidePanel === 'commit') renderCommitPanel()
    renderShelf()
    if (local) scheduleFolderSave()
    else saveEdits()
}

// stored per branch (editKeyOf: a PR's edits are its head branch's) with the head they were made on, so they survive a
// reload or a closed browser: {head, files: {path: text}, added?: [path]}, `added` the files that are new. `pending`:
// [{path, head, text, added?}] edits of another head not carried over to `head` yet (a read failed, or another tab was
// on that head), tried again on each load, and `shelf`: [{id, name?, reason?, date, files: [{path, head, text, added?}]}]
// edits put aside, not applied: shelved by the user (`name`), or by a load (`reason` 'changed': the file changed on
// GitHub since; 'replaced': the file was edited again since), newest first
const editStore = () => store.get('edits', {}) || {}

/** Stores `fn(entry)` as the branch's entry, read afresh as another tab may have written it; false when not kept. */
function writeStoredEdits(key, fn) {
    const all = editStore()
    const e = fn(all[key] || {})
    e.added = e.added?.filter((p) => e.files && p in e.files)
    if (!e.added?.length) delete e.added
    if (!e.pending?.length) delete e.pending
    e.shelf = e.shelf?.filter((s) => s.files.length)
    if (!e.shelf?.length) delete e.shelf
    const has = Object.keys(e.files || {}).length || e.pending || e.shelf
    if (has) all[key] = e
    else delete all[key]
    const ok = store.set('edits', all)
    if (!ok && has && !state.editsUnsaved)
        toast('Your edits could not be saved on this device (its storage is full or unavailable): they are only in this tab until committed', 'error', 15000)
    state.editsUnsaved = !ok && !!has
    return ok
}

let saveTimer
function saveEdits() {
    clearTimeout(saveTimer)
    if (state.editKey && state.editKey !== FOLDER_EDITS) saveTimer = setTimeout(flushEdits, 200)
}

/** Stores the files this tab changed since it last read or wrote them, so another tab's edits of other files stay. */
function flushEdits() {
    clearTimeout(saveTimer)
    const key = state.editKey, head = state.editHead, base = state.editsBase
    if (!key || key === FOLDER_EDITS) return
    const changed = [...new Set([...state.edits.keys(), ...base.keys()])].filter((p) => state.edits.get(p) !== base.get(p))
    if (!changed.length) return
    const ok = writeStoredEdits(key, (e) => {
        if (e.head && e.head !== head && Object.keys(e.files || {}).length) {
            // another tab is on another head: these wait aside until a load carries them over
            const pending = (e.pending || []).filter((p) => !(p.head === head && changed.includes(p.path)))
            for (const p of changed) if (state.edits.has(p)) pending.push({path: p, head, text: state.edits.get(p), ...state.added.has(p) && {added: true}})
            return {...e, pending}
        }
        const files = {...(e.head === head ? e.files : {})}
        const added = new Set(e.head === head ? e.added : [])
        for (const p of changed) {
            state.edits.has(p) ? files[p] = state.edits.get(p) : delete files[p]
            state.added.has(p) ? added.add(p) : added.delete(p)
        }
        return {...e, head, files, added: [...added]}
    })
    if (ok) state.editsBase = new Map(state.edits)
}

/**
 * The edits of the branch `where` stored under `key` (path -> text) for its head `head`, or null when a newer load
 * started; none without a key, off a PR's full changes (they stay stored). An edit made on another head is carried over
 * when its file is the same at both heads, shelved when it changed, and kept as it is when a read fails (tried again on
 * the next load).
 */
async function attachEdits(where, key, head, id, signal) {
    flushEdits()
    if (!key) return {edits: new Map(), added: new Set()}
    const held = (e) => [
        ...(e.head && e.head !== head ? Object.entries(e.files || {}).map(([path, text]) => ({path, head: e.head, text, ...e.added?.includes(path) && {added: true}})) : []),
        ...(e.pending || []),
    ]
    const same = new Map() // 'head:path' -> whether the file is the same at that head and at cs's
    await Promise.all(held(editStore()[key] || {}).map(async ({path, head: h}) => {
        const s = await sameAt(where, path, h, head, signal)
        if (s !== undefined) same.set(`${h}:${path}`, s)
    }))
    if (id !== state.loadId) return null
    // what was typed or written by another tab meanwhile is in storage now
    flushEdits()
    const now = editStore()[key] || {}
    const here = now.head === head
    if (!held(now).length) return {edits: new Map(here ? Object.entries(now.files || {}) : []), added: new Set(here ? now.added : [])}
    let files = {}, added = new Set()
    const changed = [], replaced = []
    writeStoredEdits(key, (e) => {
        files = e.head === head ? {...e.files} : {}
        added = new Set(e.head === head ? e.added : [])
        const pending = [], shelf = e.shelf || [], made = []
        // one entry for each reason, a file once in each
        const shelve = (reason, h) => {
            if (shelf.some((s) => s.files.some((f) => f.path === h.path && f.head === h.head && f.text === h.text))) return
            let s = made.find((m) => m.reason === reason && !m.files.some((f) => f.path === h.path))
            if (!s) made.push(s = {id: shelfId(), reason, date: Date.now(), files: []})
            s.files.push(h)
        }
        for (const h of held(e)) {
            const s = same.get(`${h.head}:${h.path}`)
            if (s === undefined) pending.push(h)
            else if (!s) {
                changed.push(h.path)
                shelve('changed', h)
            } else if (!(h.path in files)) {
                files[h.path] = h.text
                if (h.added) added.add(h.path)
            } else if (files[h.path] !== h.text) {
                replaced.push(h.path)
                shelve('replaced', h)
            }
        }
        return {...e, head, files, added: [...added], pending, shelf: [...made, ...shelf]}
    })
    if (changed.length) toast(`Your edits of ${filesLabel(changed)} are shelved: changed on GitHub since`, 'error', 12000, {label: 'Show', run: openShelf})
    if (replaced.length) toast(`Your older edits of ${filesLabel(replaced)} are shelved: edited again since`, 'error', 12000, {label: 'Show', run: openShelf})
    return {edits: new Map(Object.entries(files)), added}
}

/**
 * Whether `path` is the same at commits `a` and `b` of the repository `where`, missing at both counting as the same (a
 * new file); undefined when it could not be read.
 */
async function sameAt(where, path, a, b, signal) {
    if (a === b) return true
    const read = (ref) => getFileContent(where.owner, where.repo, ref, path, {signal}).catch((e) => { if (e.status === 404) return null; throw e })
    try {
        const [x, y] = await Promise.all([read(a), read(b)])
        if (!x || !y) return !x && !y
        return !x.binary && !y.binary && x.text === y.text
    } catch { /* read again on the next load */ }
}

// The Shelf, as in the IDE: edits put aside, by the user (Shelve Changes) or by a load. A shelved file shows against its
// current version; Unshelve makes it an edit again where the file did not change since (else it needs a merge:
// issues/open/three-way-merge.md).

const SHELF_REASONS = {changed: 'Changed on GitHub since edited', replaced: 'Replaced by a newer edit'}
const shelfName = (s) => s.name || SHELF_REASONS[s.reason] || 'Shelved changes'
const shelfId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
/** The branch whose Shelf shows, else null. */
const shelfKey = () => state.where ? editKeyOf(state.where) : null
/** The branch's head now (also while one of a pull request's commits shows). */
const shelfHead = () => state.cs?.pr?.head.sha ?? state.cs?.headSha
/** The branch's Shelf, newest first. */
const shelfOf = (key) => [...editStore()[key]?.shelf || []].sort((a, b) => b.date - a.date)

/** The edit of `path` made on the branch's head now, if any. */
function currentEdit(path) {
    if (state.editKey) return state.edits.get(path)
    const e = editStore()[shelfKey()]
    return e?.head === shelfHead() ? e.files?.[path] : undefined
}

// 'repo:shelved on:head:path' -> whether the file is the same at the two commits: true or false, null while it is read,
// 'error' when it could not be (read again on the next load)
const shelfChecks = new Map()

function shelfSame(f) {
    const w = state.where, head = shelfHead()
    const k = `${whereName(w)}:${f.head}:${head}:${f.path}`
    if (!shelfChecks.has(k)) {
        shelfChecks.set(k, null)
        sameAt(w, f.path, f.head, head).then((s) => { shelfChecks.set(k, s ?? 'error'); renderShelf() })
    }
    return shelfChecks.get(k)
}

/** Why the shelved file `f` cannot be unshelved now, else null. */
function unshelveWhy(f) {
    const name = baseName(f.path)
    if (!state.editKey) return 'Unshelve puts edits on the full changes of the pull request: choose All commits'
    if (editBlocked()) return editBlocked()
    if (!state.ready) return 'The pull request is loading'
    if (state.edits.has(f.path)) return `${name} has an edit now: commit it or roll it back first (a merge is not built yet)`
    const s = shelfSame(f)
    if (s === null) return `Checking whether ${name} changed on GitHub since…`
    if (s === 'error') return `${name} could not be read from GitHub to check that it did not change: reload to try again`
    if (!s) return `${name} changed on GitHub since this edit (made on ${short(f.head)}): unshelving it needs a merge, not built yet`
    return null
}

/** The Shelf's selection, the newest entry when none is: {entry, files, file} (`file` when one is); null for no entries. */
function shelfSelection(list = shelfOf(shelfKey())) {
    const sel = state.shelfSel
    const entry = sel && list.find((s) => s.id === sel.id)
    const file = entry && sel.path && entry.files.find((f) => f.path === sel.path)
    if (entry && (file || !sel.path)) return {entry, files: file ? [file] : entry.files, file}
    if (!list.length) return null
    state.shelfSel = {id: list[0].id, path: null}
    return {entry: list[0], files: list[0].files, file: null}
}

function openShelf() {
    state.shelfSel = null
    setSidePanel('shelf')
    if (mobileQuery.matches) openDrawer()
}

/** The Shelf tab's count and the Commit tab's link to it; the Shelf itself when it shows. */
function renderShelf() {
    if (!shellBuilt || !commitWindow()) return
    const key = shelfKey()
    const list = key ? shelfOf(key) : []
    const n = list.reduce((m, s) => m + s.files.length, 0)
    $('#stab-shelf-n').textContent = n || ''
    $('#cmt-shelf').hidden = !n
    $('#cmt-shelf').textContent = `${plural(n, 'file')} on the Shelf`
    if (state.sidePanel !== 'shelf') return
    const sel = shelfSelection(list)
    $('#shelf-list').innerHTML = list.map((s) => shelfEntryHtml(s, sel)).join('') || `<div class="tree-msg dim">${key
        ? 'Nothing shelved. Edits put aside land here: <b>Shelve Changes</b> in the Commit tab, and edits of files that changed on GitHub since.'
        : 'The Shelf keeps the edits of a branch.'}</div>`
    const why = sel ? sel.files.map(unshelveWhy) : []
    const ok = why.filter((w) => !w).length, many = why.length > 1
    const none = !sel && 'Nothing shelved'
    setShelfAction('#sh-unshelve', none || (!ok && why.find(Boolean)), ok === why.length
        ? `Unshelve: make ${many ? 'these edits' : 'this edit'} current again` : `Unshelve ${ok} of ${why.length} files; the others stay: ${why.find(Boolean)}`)
    setShelfAction('#sh-copy', none || (many && 'Copy takes one file: select it'), 'Copy the shelved text')
    setShelfAction('#sh-download', none, many ? 'Download the shelved files (.zip)' : 'Download the shelved file')
    setShelfAction('#sh-delete', none, sel?.file ? 'Delete the file from the Shelf' : 'Delete the entry from the Shelf')
}

function shelfEntryHtml(s, sel) {
    const open = !state.shelfCollapsed.has(s.id)
    const date = new Date(s.date)
    const why = s.name ? 'Shelved' : s.reason === 'changed' ? 'Put aside as the files changed on GitHub after the edits' : 'Put aside as the files were edited again since'
    const head = `<div class="tr sh-entry${sel?.entry === s && !sel.file ? ' sel' : ''}" data-id="${esc(s.id)}" style="--d:0"
            title="${esc(`${why} · ${date.toLocaleString()} · ${plural(s.files.length, 'file')}`)}">
            <span class="tw">${open ? icons.chevronDown : icons.chevronRight}</span><span class="fi fi-glyph sh-ic">${icons.shelf}</span>
            <span class="tn">${esc(shelfName(s))}</span><span class="tc sh-date">${esc(shortDate(date))}</span></div>`
    return !open ? head : head + s.files.map((f) => {
        const dir = f.path.slice(0, -baseName(f.path).length - 1)
        return `<div class="tr tr-file sh-file${sel?.file === f ? ' sel' : ''}" data-id="${esc(s.id)}" data-path="${esc(f.path)}" style="--d:1"
                title="${esc(`${f.path}, edited on ${short(f.head)}: compare with the current version`)}">
                <span class="tw"></span>${fileIcon(f.path)}<span class="tn">${esc(baseName(f.path))}</span>${dir ? `<span class="tc sh-dir">${esc(dir)}</span>` : ''}</div>`
    }).join('')
}

/** A date in a few characters, for a row: its time when today, else its day. */
function shortDate(d) {
    const now = new Date()
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})
    return d.toLocaleDateString(undefined, {month: 'short', day: 'numeric', ...d.getFullYear() !== now.getFullYear() && {year: 'numeric'}})
}

/** A Shelf button, off with the reason as its tip (and a tap's toast: touch screens have no tips). */
function setShelfAction(sel, why, title) {
    const b = $(sel)
    b.setAttribute('aria-disabled', String(!!why))
    b.dataset.why = why || ''
    b.title = why || title
}

function shelfAction(b, fn) {
    if (b.dataset.why) return toast(b.dataset.why, 'info', 5000)
    const sel = shelfSelection()
    if (sel) fn(sel)
}

function onShelfClick(e) {
    const row = e.target.closest('.tr')
    if (!row) return
    const {id, path} = row.dataset
    if (!path) {
        // the chevron, or a click on the entry selected, opens or closes it
        if (e.target.closest('.tw') || (state.shelfSel?.id === id && !state.shelfSel.path))
            state.shelfCollapsed.has(id) ? state.shelfCollapsed.delete(id) : state.shelfCollapsed.add(id)
        state.shelfSel = {id, path: null}
        return renderShelf()
    }
    state.shelfSel = {id, path}
    renderShelf()
    setTab('changes')
    if (mobileQuery.matches) closeDrawer()
    showShelved(state.shelfSel)
}

/** Takes the files `paths` out of the branch `key`'s shelf entry `id`; an entry left empty goes. */
function dropShelved(key, id, paths) {
    writeStoredEdits(key, (e) => ({...e, shelf: (e.shelf || []).map((s) => s.id === id ? {...s, files: s.files.filter((f) => !paths.includes(f.path))} : s)}))
    renderShelf()
}

/** Leaves the shelved file shown for the changed file `path`, else for the one open before. */
function leaveShelved(path) {
    state.shelfShown = null
    const i = state.order.findIndex((f) => f.path === path)
    if (state.order.length) return openFileAt(i >= 0 ? i : Math.max(state.index, 0), i >= 0)
    state.fileLoadId++
    setLoading(false)
    showMessage('No changed files')
}

function unshelveSelected({entry, files}) {
    const ok = files.filter((f) => !unshelveWhy(f)), paths = ok.map((f) => f.path)
    for (const f of ok) {
        state.edits.set(f.path, f.text)
        if (f.added) state.added.add(f.path)
    }
    renderEdits()
    flushEdits()
    dropShelved(state.editKey, entry.id, paths)
    toast(`Unshelved ${filesLabel(paths)}: edited here now`)
    const shown = state.shelfShown
    if (shown?.id === entry.id && paths.includes(shown.path)) leaveShelved(shown.path)
    else if (!shown && paths.includes(currentFile()?.path)) reopenFile(true)
}

function deleteSelected({entry, files, file}) {
    const key = shelfKey(), paths = files.map((f) => f.path)
    dropShelved(key, entry.id, paths)
    const shown = state.shelfShown
    if (shown?.id === entry.id && paths.includes(shown.path)) leaveShelved()
    toast(`Deleted ${file ? baseName(file.path) : `“${shelfName(entry)}”`} from the Shelf`, 'info', 10000,
        {label: 'Undo', run: () => restoreShelved(key, entry, paths)})
}

/** Puts the files `paths` of `entry`, as it was before they were deleted, back on the branch `key`'s Shelf. */
function restoreShelved(key, entry, paths) {
    writeStoredEdits(key, (e) => {
        const shelf = [...e.shelf || []], i = shelf.findIndex((s) => s.id === entry.id)
        const files = entry.files.filter((f) => paths.includes(f.path) || shelf[i]?.files.some((x) => x.path === f.path))
        if (i >= 0) shelf[i] = {...shelf[i], files}
        else shelf.push({...entry, files})
        return {...e, shelf: shelf.sort((a, b) => b.date - a.date)}
    })
    renderShelf()
}

async function copySelected({files: [f]}) {
    try {
        await navigator.clipboard.writeText(f.text)
        toast(`Copied the shelved ${baseName(f.path)}`)
    } catch (e) {
        toast(`Could not copy: ${e.message}`, 'error')
    }
}

async function downloadSelected({entry, files}) {
    if (files.length === 1) return saveFile(baseName(files[0].path), new Blob([files[0].text], {type: 'text/plain'}))
    const {strToU8, zipSync} = await import('fflate')
    const zip = zipSync(Object.fromEntries(files.map((f) => [f.path, strToU8(f.text)])))
    saveFile(`${shelfName(entry).replace(/[\\/:*?"<>|]+/g, '-')}.zip`, new Blob([zip], {type: 'application/zip'}))
}

/** The folder New File puts a file in: the folder selected last in the tree, else the open file's. */
const newFileFolder = () => state.tree.selectedDir ?? dirName(currentFile()?.path || '')

/** Why `path` (`rel` as typed, under its folder) cannot be a new file of the branch or the folder, else null. */
function newFileError(rel, path) {
    if (!rel) return 'Type a name for the file'
    const parts = path.split('/')
    if (parts.some((p) => !p)) return 'A path has no empty parts: no / at its start or end, and no //'
    if (parts.some((p) => p === '.' || p === '..')) return 'A path has no . or .. in it'
    if (parts.some((p) => p.toLowerCase() === '.git')) return 'Git keeps .git for itself'
    if (/[\x00-\x1f\x7f\\]/.test(path)) return 'A path has no backslash or control character in it'
    if (state.tree.files.has(path) || state.edits.has(path)) return `${path} exists already: open it from the tree`
    if (state.tree.hasDir(path)) return `${path} is a folder`
    for (let i = 1; i < parts.length; i++) {
        const above = parts.slice(0, i).join('/')
        if (state.tree.files.has(above)) return `${above} is a file, not a folder`
    }
    return null
}

/** New File: asks for a path under `folder` (folders in it are made too), and opens the empty file to edit. */
function newFileDialog(folder = newFileFolder()) {
    const cs = state.cs
    if (!isProject(cs)) return
    if (editBlocked()) return toast(editBlocked(), 'error', 6000)
    const how = !cs.folder ? 'It is committed as a new file with Commit and Push.'
        : cs.folder.writable ? 'It is made on the disk at once.' : 'It is kept in this tab: Download saves it.'
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>New File</h2>
            <p class="dim">In <b>${esc(projectName(cs))}</b>, under <code>${esc(folder ? folder + '/' : '/')}</code>: a name, or a path
            with folders (<code>docs/notes.md</code>). ${how}</p>
            <input id="nf-path" placeholder="name.ext" aria-label="File name" autocomplete="off" spellcheck="false">
            <div class="dlg-err" id="nf-err" hidden></div>
            <div class="dlg-actions"><span class="spacer"></span>
                <button type="button" id="nf-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary" id="nf-go">Create</button></div>
        </form>`, {focus: '#nf-path', cancel: '#nf-cancel'})
    $('form', dlg).onsubmit = async (e) => {
        e.preventDefault()
        const rel = $('#nf-path', dlg).value.trim()
        const path = folder ? `${folder}/${rel}` : rel
        const why = newFileError(rel, path)
        if (why) return showError($('#nf-err', dlg), why)
        // a folder's folders not read yet are on the disk
        if (cs.folder && await cs.folder.exists(path)) return showError($('#nf-err', dlg), `${path} exists already: open it from the tree`)
        dlg.close()
        createFile(path)
    }
}

async function createFile(path) {
    state.edits.set(path, '')
    state.added.add(path)
    state.editing = true
    state.codeFor = path
    renderEdits()
    if (isFolder(state.cs)) saveFolder([path])
    if (mobileQuery.matches) closeDrawer()
    setTab('changes')
    await openFileAt(state.order.findIndex((f) => f.path === path), true)
    if (currentFile()?.path === path) mainEditor()?.focus()
}

async function copyPath(path) {
    try {
        await navigator.clipboard.writeText(path)
        toast(`Copied ${path}`, 'info', 2000)
    } catch (err) {
        toast(`Could not copy: ${err.message}`, 'error')
    }
}

/** The context menu of a row of the tree: a branch's or a folder's, or two folders compared; false for none. */
function treeMenu(e, at) {
    if (isCompare(state.cs)) return compareMenu(e, at)
    if (!isProject(state.cs)) return false
    const {file, dir} = at, path = file ?? dir
    openMenu(e.target.closest('.tr'), [
        {label: `${icons.newFile} New File…`, disabled: !!editBlocked(), action: () => newFileDialog(file ? dirName(file) : dir)},
        path && {label: `${icons.copy} Copy Path`, action: () => copyPath(path)},
    ].filter(Boolean))
    return true
}

function saveFile(name, blob) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Shows the shelved file `sel` ({id, path}) against its current version (the head's, with its edit if any), read-only. */
async function showShelved(sel) {
    const s = shelfOf(shelfKey()).find((x) => x.id === sel.id), f = s?.files.find((x) => x.path === sel.path)
    if (!f || !state.cs) return
    const id = ++state.fileLoadId
    endMdSplit()
    disarmStep()
    setLoading(true)
    const head = shelfHead()
    const {signal, joined} = fileLoad()
    const load = contentOf(head, f.path, signal)
    joined()
    const c = await load.catch((e) => e.status === 404 ? {text: '', missing: true} : {error: e})
    if (id !== state.fileLoadId) return
    if (c.error || c.binary) {
        setLoading(false)
        return toast(`Could not open ${f.path}: ${c.error ? errorText(c.error) : 'a binary file'}`, 'error')
    }
    const edit = currentEdit(f.path)
    const monaco = state.monaco
    const lang = await ensureLanguage(monaco, languageForPath(f.path, c.text))
    if (id !== state.fileLoadId) return
    const uri = (side) => monaco.Uri.parse(`jd-shelf-${side}://${id}/${f.path.split('/').map(encodeURIComponent).join('/')}`)
    const shelved = monaco.editor.createModel(f.text, lang, uri('a'))
    const current = monaco.editor.createModel(edit ?? c.text, lang, uri('b'))
    const old = state.shelfModels
    state.shelfModels = [shelved, current]
    state.shelfShown = {id: s.id, path: f.path}
    state.editableFile = false
    state.plain = false
    state.tooLarge = false
    state.fileFailed = false
    applyEditable()
    const labels = {
        left: `${icons.lock}<span class="tag tag-ed" title="${esc(`On the Shelf: ${shelfName(s)}`)}">shelved</span>`
            + `<span class="path">${esc(f.path)}</span><span class="dim">edited on ${short(f.head)}</span>`,
        right: `${icons.lock}<span class="sha">${short(head)}</span><span class="dim">Current version</span>`
            + (edit !== undefined ? '<span class="tag tag-ed" title="Edited here and not committed yet">with your edit</span>' : '')
            + (c.missing ? '<span class="tag tag-note" title="The file is not at the head of the branch">no such file</span>' : ''),
    }
    try {
        if (renderer() === 'sbs') {
            const changes = await computeDiff(shelved, current, () => id !== state.fileLoadId)
            if (id !== state.fileLoadId) return
            showView('sbs')
            if (state.unified) setDiffModels(state.unified, null)
            ensureSbs().setModels(shelved, current, changes, labels)
            if (changes.length) state.sbs.goTo(0, false)
        } else {
            showView('unified')
            $('#uni-left').innerHTML = labels.left
            $('#uni-right').innerHTML = labels.right
            $('#uni-head').classList.toggle('aligned', viewMode() === 'sbs')
            const de = ensureUnified()
            de.updateOptions(monacoOptions())
            state.uniOrigin.from = 'scroll'
            const updated = waitForDiff(de)
            setDiffModels(de, {original: shelved, modified: current})
            if (!await updated) throw new DiffTooLarge()
            if (id !== state.fileLoadId) return
            if (de.getLineChanges()?.length) uniGoTo(0)
        }
    } catch (e) {
        if (!(e instanceof DiffTooLarge)) throw e
        if (id !== state.fileLoadId) return
        state.tooLarge = true
        showMessage(`The diff of the shelved ${esc(f.path)} is too large to compute<div class="dim small">No result in ${(DIFF_TIME + DIFF_GRACE) / 1000} s</div>`)
    } finally {
        old?.forEach((m) => setTimeout(() => m.dispose(), 0))
    }
    $('#st-lang').innerHTML = `${fileIcon(f.path)}<span>${esc(languageName(languageForPath(f.path)))}</span>`
    $('#st-stat').innerHTML = ''
    setLoading(false)
    updateToolbar()
}

// another tab of this PR wrote its edits: its changes are taken where this tab has none of its own
window.addEventListener('storage', (ev) => {
    if (ev.key !== 'jd.edits') return
    renderShelf()
    if (!state.editKey || state.editKey === FOLDER_EDITS || !state.ready) return
    const e = editStore()[state.editKey] || {head: state.editHead, files: {}}
    if (e.head !== state.editHead) return
    const files = e.files || {}, base = state.editsBase
    let open = false, any = false
    for (const p of new Set([...Object.keys(files), ...base.keys()])) {
        if (files[p] === base.get(p) || state.edits.get(p) !== base.get(p)) continue
        const isOpen = p === currentFile()?.path && state.editableFile
        // the file being edited here keeps its text: it is written only if edited again
        if (isOpen && state.editing) continue
        open ||= isOpen
        any = true
        if (p in files) { state.edits.set(p, files[p]); base.set(p, files[p]) }
        else { state.edits.delete(p); base.delete(p) }
        e.added?.includes(p) ? state.added.add(p) : state.added.delete(p)
    }
    if (!any) return
    renderEdits()
    if (open) reopenFile(true)
})

const checkedEdits = () => [...state.edits.keys()].filter((p) => !state.cmtExcluded.has(p))

function rollbackChecked() {
    if (isLocal(state.cs)) return rollbackLocal()
    const paths = checkedEdits()
    const made = paths.filter((p) => state.added.has(p))
    if (!paths.length || !confirm(`Discard the edits of ${filesLabel(paths)}?${made.length ? ` The new ${made.length === 1 ? 'file goes' : 'files go'} too.` : ''}`)) return
    for (const p of paths) {
        state.edits.delete(p)
        state.added.delete(p)
    }
    renderEdits()
    if (paths.includes(currentFile()?.path)) reopenFile(true)
}

/** Shelve Changes: the checked edits to a new Shelf entry, named as the IDE does (the commit message, else the date). */
function shelveDialog() {
    const paths = checkedEdits()
    if (!paths.length || !state.ready) return
    const name = firstLine($('#cmt-msg').value.trim()) || `Changes of ${new Date().toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'})}`
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>Shelve Changes</h2>
            <p class="dim">Moves your edits of ${esc(filesLabel(paths))} to the Shelf: the files go back to the head's version, and
            Unshelve brings the edits back.</p>
            <input id="sv-name" value="${esc(name)}" aria-label="Name" autocomplete="off" spellcheck="false">
            <div class="dlg-actions"><span class="spacer"></span>
                <button type="button" id="sv-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary" id="sv-go">Shelve</button></div>
        </form>`, {focus: '#sv-name', cancel: '#sv-cancel'})
    $('#sv-name', dlg).select()
    $('form', dlg).onsubmit = (e) => {
        e.preventDefault()
        dlg.close()
        shelveEdits(paths, $('#sv-name', dlg).value.trim() || name)
    }
}

function shelveEdits(paths, name) {
    const key = state.editKey
    const entry = {id: shelfId(), name, date: Date.now(), files: paths.map((path) => ({path, head: state.editHead, text: state.edits.get(path),
        ...state.added.has(path) && {added: true}}))}
    // the edits stay unless the Shelf has them
    if (!writeStoredEdits(key, (e) => ({...e, shelf: [entry, ...e.shelf || []]})))
        return toast('Could not shelve: this device could not save the Shelf (its storage is full or unavailable)', 'error', 10000)
    for (const p of paths) {
        state.edits.delete(p)
        state.added.delete(p)
    }
    renderEdits()
    flushEdits()
    if (paths.includes(currentFile()?.path)) reopenFile(true)
    toast(`Shelved ${filesLabel(paths)}`, 'info', 6000, {label: 'Show', run: openShelf})
}

/** The message of the commit the edits are on, once read; else null. */
function headCommitMessage() {
    const h = state.headMessage
    return h && h.sha === state.editHead ? h.text : null
}

// cs.commits stops at 250 and misses a push made since the load: the message is read from the commit itself
async function loadHeadMessage() {
    const sha = state.editHead, w = state.editWhere
    if (!sha || !w || headCommitMessage() !== null) return
    try {
        state.headMessage = {sha, text: (await getGitCommit(w.owner, w.repo, sha)).message || ''}
    } catch (e) {
        // a snapshot has no such response: its list of commits is complete and current
        const last = state.cs.commits?.at(-1)
        if (last?.sha === sha) state.headMessage = {sha, text: last.commit.message}
        else if (sha === state.editHead) showError($('#cmt-err'), `Could not read the last commit: ${errorText(e)}`)
    }
}

async function onAmendToggle() {
    const ta = $('#cmt-msg')
    // as in the IDE: Amend brings the last commit's message, unticking it restores what was typed
    if (!$('#cmt-amend').checked) {
        ta.value = state.cmtTyped ?? ''
        return renderCommitPanel(false)
    }
    state.cmtTyped = ta.value
    ta.value = ''
    renderCommitPanel(false)
    await loadHeadMessage()
    if ($('#cmt-amend').checked && !ta.value) ta.value = headCommitMessage() ?? ''
    renderCommitPanel(false)
}

function renderCommitPanel(tree = true) {
    if (!shellBuilt || !state.cmtTree) return
    const local = isLocal(state.cs)
    // a folder's, or the two of a compare (each under its folder: the key)
    const files = local ? localEdits().map((e) => ({path: e.key, status: e.added ? 'added' : 'modified', additions: 0, deletions: 0, open: e.path}))
        : [...state.edits.keys()].map((path) => {
            // your edit's lines, against the head (a file not opened here yet has no count)
            const head = state.added.has(path) ? '' : state.headTexts.get(path)
            const c = head == null ? null : countLines(head, state.edits.get(path))
            return {path, status: state.added.has(path) ? 'added' : 'modified', additions: c?.additions, deletions: c?.deletions}
        })
    state.cmtPaths = new Map(files.map((f) => [f.path, f.open ?? f.path]))
    const included = files.filter((f) => !state.cmtExcluded.has(f.path))
    if (tree) {
        if (files.length) {
            state.cmtTree.setFiles(files)
            state.cmtTree.setViewed(new Set(included.map((f) => f.path)))
            state.cmtTree.select(files.find((f) => f.open === currentFile()?.path)?.path ?? currentFile()?.path)
        } else {
            state.cmtTree.clear()
            const stored = !state.editKey && state.where && Object.keys(editStore()[shelfKey()]?.files || {}).length
            const folder = state.cs?.folder, two = state.cs?.folders
            $('#cmt-tree').innerHTML = `<div class="tree-msg dim">${stored
                ? `Your ${plural(stored, 'edited file')} ${stored === 1 ? 'is' : 'are'} kept on the pull request's head: choose <b>All commits</b> to see and commit ${stored === 1 ? 'it' : 'them'}.`
                : !canEditPr() ? esc(editBlocked())
                    : folder ? `No changes. Edit a file of the Project tree, or make one with New File (${icons.newFile}): ${folder.writable
                        ? `it is saved to <b>${esc(folder.name)}</b> as you type.` : 'it is kept in this tab, and Download saves it.'}`
                    : two ? `No changes. Edit either side of a file, or apply a difference with its arrow: ${two.left.writable
                        ? `each side is saved to its own folder, <b>${esc(two.left.name)}</b> or <b>${esc(two.right.name)}</b>, as you type.` : 'the edits are kept in this tab, and Download saves them.'}`
                    : isBranch(state.cs) ? `No changes. Edit a file of the Project tree, or make one with New File (${icons.newFile}), and commit here to <b>${esc(state.editWhere.branch)}</b>.`
                    : `No changes. Edit the right side of a file's diff, and commit here to <b>${esc(state.editWhere.branch)}</b>.`}</div>`
        }
    }
    $('#cmt').classList.toggle('local', local)
    $('#cmt-local').hidden = !local
    if (local) return renderLocalPanel(files, included)
    if ($('#cmt-err').dataset.local) {
        delete $('#cmt-err').dataset.local
        $('#cmt-err').hidden = true
    }
    const amend = $('#cmt-amend').checked
    $('#cmt-shelve').disabled = !included.length || !state.ready
    const made = included.filter((f) => f.status === 'added').length
    $('#cmt-count').textContent = !files.length ? '' : made ? `${included.length - made} modified, ${made} added` : `${included.length} modified`
    $('#cmt-to').innerHTML = state.editWhere ? `to ${icons.branch}<span>${esc(state.editWhere.branch)}</span>` : ''
    const id = identity()
    // an amend keeps the commit's author and date, as git does; the committer is who amends
    const committer = id.committer || id.author
    $('#cmt-who').innerHTML = amend
        ? `Author: <b>the commit's own</b> (Amend keeps it) · committer: <b>${committer ? esc(committer.name) : 'your GitHub account'}</b>`
        : id.author
            ? `Author: <b>${esc(id.author.name)}</b> &lt;${esc(id.author.email)}&gt;${id.committer ? ` · committer: <b>${esc(id.committer.name)}</b>` : ''}`
            : 'Author: <b>your GitHub account</b>'
    const msg = $('#cmt-msg').value.trim()
    // an amend with no files can still change the message
    const headMsg = headCommitMessage()
    const noPush = pushBlocked()
    $('#cmt-note').hidden = !noPush
    $('#cmt-note').textContent = noPush || ''
    $('#cmt-go').disabled = state.committing || !state.ready || !canEditPr() || !!noPush || !msg
        || (!included.length && !(amend && headMsg !== null && msg !== headMsg.trim()))
    $('#cmt-go').textContent = state.committing ? 'Pushing…' : amend ? 'Amend and Push' : 'Commit and Push'
}

/** Who commits: {author, committer}, each {name, email}, or null for the token's GitHub account. */
function identity() {
    const v = store.get('identity', null)
    const ok = (p) => p && p.name && p.email ? {name: p.name, email: p.email} : null
    return {author: ok(v?.author), committer: ok(v?.committer)}
}

function commitOptionsDialog() {
    const id = identity()
    const v = (p, k) => esc(p?.[k] || '')
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>Commit Options</h2>
            <p class="dim">Who the commits made here are by. Left empty, GitHub uses the account of your token.
            GitHub links a commit to a profile by its email. Amend keeps the amended commit's author and date; its
            committer is the one given here (else the author, else your account).</p>
            <label class="dlg-label">Author</label>
            <div class="dlg-row"><input id="co-an" placeholder="Name" value="${v(id.author, 'name')}" autocomplete="name"><input id="co-ae" placeholder="Email" value="${v(id.author, 'email')}" autocomplete="email" type="email"></div>
            <label class="cmt-amend"><input type="checkbox" id="co-same" ${id.committer ? '' : 'checked'}><span>Committer is the author</span></label>
            <div class="dlg-row" id="co-crow" ${id.committer ? '' : 'hidden'}><input id="co-cn" placeholder="Committer name" value="${v(id.committer, 'name')}"><input id="co-ce" placeholder="Committer email" value="${v(id.committer, 'email')}" type="email"></div>
            <div class="dlg-tools">
                <button type="button" id="co-me" class="btn btn-small btn-ghost" title="Fill in the name and email of your token's account">Use my account</button>
                <button type="button" id="co-clear" class="btn btn-small btn-ghost">Clear</button>
            </div>
            <div class="dlg-err" id="co-err" hidden></div>
            <div class="dlg-actions">
                <span class="spacer"></span>
                <button type="button" id="co-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary">Save</button>
            </div>
        </form>`, {focus: '#co-an', cancel: '#co-cancel'})
    const field = (k) => $('#co-' + k, dlg)
    field('same').onchange = (e) => { field('crow').hidden = e.target.checked }
    field('clear').onclick = () => {
        for (const k of ['an', 'ae', 'cn', 'ce']) field(k).value = ''
        field('same').checked = true
        field('crow').hidden = true
    }
    field('me').onclick = async () => {
        try {
            const me = await accountIdentity()
            field('an').value = me.name
            field('ae').value = me.email
        } catch (e) {
            showError(field('err'), getToken() ? e.message : 'Add a GitHub token first')
        }
    }
    $('form', dlg).onsubmit = (e) => {
        e.preventDefault()
        const get = (k) => field(k).value.trim()
        const author = get('an') || get('ae') ? {name: get('an'), email: get('ae')} : null
        const committer = !field('same').checked && (get('cn') || get('ce')) ? {name: get('cn'), email: get('ce')} : null
        if ([author, committer].some((p) => p && (!p.name || !/^[^@\s]+@[^@\s]+$/.test(p.email)))) {
            return showError(field('err'), 'A name and a valid email are both needed')
        }
        store.set('identity', {author, committer})
        dlg.close()
        renderCommitPanel(false)
    }
}

function openCommitPanel() {
    setSidePanel('commit')
    if (mobileQuery.matches) openDrawer()
    setTimeout(() => $('#cmt-msg').focus(), 50)
}

async function doCommit() {
    if ($('#cmt-go').disabled || !state.ready) return
    if (!getToken()) {
        toast('Committing needs a GitHub token with Contents: write', 'error')
        return tokenDialog()
    }
    const where = state.editWhere
    const amend = $('#cmt-amend').checked
    const message = $('#cmt-msg').value.trim()
    const paths = checkedEdits()
    if (amend && !confirm(`Amend replaces the last commit of ${where.branch} (a force push). Continue?`)) return
    state.committing = true
    $('#cmt-err').hidden = true
    renderCommitPanel(false)
    try {
        const id = identity()
        const {sha, previous} = await commitFiles({...where, expectedHead: state.editHead, message, amend, author: id.author, committer: id.committer,
            files: paths.map((path) => ({path, text: state.edits.get(path), ...state.added.has(path) && {added: true}}))})
        // the unchecked files keep their edits: unchanged by this commit, they carry over to the new head
        const committed = Object.fromEntries(paths.map((p) => [p, state.edits.get(p)]))
        const made = paths.filter((p) => state.added.has(p))
        state.edits = new Map([...state.edits].filter(([p]) => !paths.includes(p)))
        for (const p of made) state.added.delete(p)
        flushEdits()
        const key = state.editKey
        state.cmtExcluded.clear()
        $('#cmt-msg').value = ''
        $('#cmt-amend').checked = false
        state.cmtTyped = ''
        renderEdits()
        toast(`${amend ? 'Amended' : 'Committed'} ${sha.slice(0, 7)} and pushed to ${where.branch}`, 'info', 10000, {
            label: 'Undo', run: () => undoCommit(where, previous, sha, key, committed, made),
        })
        if (await waitForHead(sha, ++state.commitGen)) reloadTarget()
    } catch (err) {
        let m = errorText(err)
        if (err.network || err.status === 503 || !navigator.onLine) m = state.editsUnsaved
            ? 'No network, and this device could not save your edits: keep this tab open, and Commit and Push once you are online again.'
            : 'No network: your edits are kept on this device. Commit and Push once you are online again.'
        else if (/protected branch/i.test(err.detail) || (state.cs?.branch?.protected && [403, 409, 422].includes(err.status)))
            m = `GitHub refused the push: ${where.branch} is a protected branch, whose rules (a pull request, reviews or checks) do not allow a direct push. `
                + `Your edits stay here: New Branch… in the branch popup puts them on a new branch.${err.detail ? ` (${err.detail})` : ''}`
        else if (err.status === 403 || err.status === 404) m += `. The token needs Contents: write on ${whereName(where)}.`
        showError($('#cmt-err'), m)
    } finally {
        state.committing = false
        renderCommitPanel(false)
    }
}

/** GitHub updates the PR's head a moment after a push (a branch's at once). False when a newer commit or undo took over (`gen`). */
async function waitForHead(sha, gen) {
    const t = state.target, w = state.editWhere
    const head = t.type === 'branch' ? () => branchHead(w.owner, w.repo, w.branch) : () => getPullHead(t.owner, t.repo, t.number)
    for (let k = 0; k < 10 && gen === state.commitGen; k++) {
        if (await head().catch(() => null) === sha) break
        await new Promise((r) => setTimeout(r, 1500))
    }
    return gen === state.commitGen
}

/** Moves the branch back and restores the committed edits, as the IDE's Undo Commit does. */
async function undoCommit(where, previous, sha, key, committed, made) {
    // the commit's reload would show the head this undoes, and drop the restored edits as made on another head
    const gen = ++state.commitGen
    try {
        await moveBranch({...where, sha: previous, expected: sha})
    } catch (e) {
        toast(`Undo failed: ${errorText(e)}`, 'error', 8000)
        if (await waitForHead(sha, gen)) reloadTarget()
        return
    }
    // a load of the commit already under way is cancelled too
    state.loadId++
    // the edits made since the commit win over the committed ones; all are now edits of `previous`
    const open = state.editKey === key
    const files = {...committed, ...(open ? Object.fromEntries(state.edits) : editStore()[key]?.files || {})}
    const added = [...new Set([...made, ...(open ? state.added : editStore()[key]?.added || [])])]
    if (open) {
        state.edits = new Map(Object.entries(files))
        state.added = new Set(added)
        state.editsBase = new Map(state.edits)
        state.editHead = previous
        // shown at the commit undone, the page offers Commit again once it shows `previous`
        if (state.cs?.headSha !== previous) state.ready = false
        renderEdits()
    }
    writeStoredEdits(key, (e) => ({...e, head: previous, files, added}))
    toast(`${where.branch} is back at ${previous.slice(0, 7)}`)
    if (await waitForHead(previous, gen)) reloadTarget()
}

// Local folders (folder.js): a folder of this device shows as a branch does, its files in the Project tree, edited and
// saved to it; two folders compared show as a compare does, each side edited and saved in its own folder, with the
// files copied or deleted from the list as IntelliJ's Compare Directories does. This tab keeps them by name: Back and
// Forward show them again, and a reload forgets them (their link then says to open them again), as nothing of a folder
// is stored. A folder picked again is the same LocalFolder (knownFolder): its edits show in its folder view and in a
// compare alike.

/** The folders opened in this tab, by name (one of the same name opened later replaces it): {folder, cs}. */
const folders = new Map()
/** The compares of two folders made in this tab, by their names ('a\0b'): their change sets. */
const folderCompares = new Map()

/** The change set a folder target names, if this tab has it. */
function localChangeSet(t) {
    return t.with ? folderCompares.get(`${t.name}\0${t.with}`) : folders.get(t.name)?.cs
}

/** The side `ref` ('base' or 'head') of the local change set shown: {name, read(path), names(dir)}. */
const localSide = (ref) => state.cs.local[ref]

/** Where TypeScript reads the imports of a file at `ref` of the change set shown. */
function tsSource(ref) {
    const local = state.cs?.local?.[ref]
    return local ? {ref, read: local.read, list: local.names} : {owner: state.target.owner, repo: state.target.repo, ref}
}

/** The files and folders of `folder`'s folder `path`, but for the files made here: they show as edits. */
async function listFolder(folder, path) {
    const {files, dirs} = await folder.list(path)
    return {files: files.filter((f) => !folder.added.has(f.path)), dirs}
}

/** A side of a local change set: `folder`'s files as first read, which its edits are against. */
function folderSide(folder) {
    // a file made here (New File, a copy) that is in no folder yet is empty, its edit its text
    const read = (path) => folder.added.has(path) ? Promise.resolve({text: ''}) : folder.original(path)
    return {name: folder.name, names: (dir) => folder.names(dir), read}
}

/** Every folder open in this tab: in its own view, or a side of a compare. */
function knownFolders() {
    return new Set([...[...folders.values()].map((v) => v.folder), ...[...folderCompares.values()].flatMap((cs) => [cs.folders.left, cs.folders.right])])
}

/** The folder open in this tab that `folder`, just picked, is (the same directory), else `folder`. */
async function knownFolder(folder) {
    if (!folder.handle) return folder
    for (const k of knownFolders()) if (k.handle && await k.handle.isSameEntry(folder.handle).catch(() => false)) return k
    return folder
}

/** The folders whose edits the view shows, each with its side: a folder's own (the head), or the two compared. */
function editFolders(cs = state.cs) {
    if (cs?.folder) return [{folder: cs.folder, side: 'R'}]
    if (cs?.folders) return [{folder: cs.folders.left, side: 'L'}, {folder: cs.folders.right, side: 'R'}]
    return []
}

/** The folder on the side `side` ('L' or 'R') of the compare shown. */
const sideFolder = (side) => (side === 'L' ? state.cs.folders.left : state.cs.folders.right)

/** How the Changes tab names a side of the compare shown: its folder's name, and the side when both have the same. */
function sideLabel(side) {
    const {left, right} = state.cs.folders, f = side === 'L' ? left : right
    return left.name === right.name ? `${f.name} (${side === 'L' ? 'left' : 'right'})` : f.name
}

/**
 * The files edited in the view's folders: [{key, folder, side, path, added}]; `key`, the Changes tab's, is the path, and
 * in a compare the path under its side's folder.
 */
function localEdits() {
    const two = isCompare(state.cs)
    return editFolders().flatMap(({folder, side}) => [...folder.edits.keys()].sort().map((path) => ({
        key: two ? `${sideLabel(side)}/${path}` : path, folder, side, path, added: folder.added.has(path),
    })))
}

/** The local edits checked in the Changes tab. */
const checkedLocal = () => localEdits().filter((e) => !state.cmtExcluded.has(e.key))

/**
 * A folder as a change set, as a branch is one: its files read so far (the root, and the folders in `read`), the other
 * folders in `lazyDirs`, read as they open; a read-only snapshot has all its files at once.
 */
async function folderChangeSet(folder, read = new Set()) {
    const files = [], lazyDirs = [], readDirs = new Set([''])
    if (!folder.writable) files.push(...folder.all().files)
    else {
        for (const queue = ['']; queue.length;) {
            const r = await listFolder(folder, queue.shift())
            files.push(...r.files)
            for (const d of r.dirs) {
                if (!read.has(d.path)) lazyDirs.push(d)
                else {
                    queue.push(d.path)
                    readDirs.add(d.path)
                }
            }
        }
    }
    const side = folderSide(folder)
    return {
        title: folder.name, owner: null, repo: folder.name, files, lazyDirs, readDirs, commits: [], baseSha: 'base', headSha: 'head',
        folder, local: {base: side, head: side},
        notes: [
            folder.writable ? `Edits are saved to ${folder.name} as you type (Save All: ${MOD}S). Its folders are read as they open: Search Everywhere finds the files of the folders read so far.`
                : `Read-only: this browser cannot write to a folder (it has no File System Access API, as in Firefox, Safari and every browser on iPhone), so it gave jetdiff a copy of the files of ${folder.name}. Edits stay in this tab: Download saves them.`,
            folder.git && `${folder.name} is a git repository: its .git folder is left out, and an edited file shows against the file as first read here, not against the last commit (not built yet).`,
        ].filter(Boolean),
    }
}

/** A folder picked (the one open in this tab, if it is that folder), or null: cancelled, or it could not be opened (said). */
async function pickFolderOrSay() {
    try {
        const folder = await pickFolder()
        return folder && await knownFolder(folder)
    } catch (e) {
        toast(`Could not open the folder: ${errorText(e)}`, 'error', 8000)
        return null
    }
}

/** Open Folder…: asks for a folder of this device and shows it. */
async function openFolderDialog() {
    const folder = await pickFolderOrSay()
    if (folder) openLocalFolder(folder)
}

/** Shows the folder `folder`, picked or dropped, in its Project tree. */
async function openLocalFolder(folder) {
    let cs
    try {
        cs = await folderChangeSet(folder)
    } catch (e) {
        return toast(`Could not read ${folder.name}: ${errorText(e)}`, 'error', 8000)
    }
    const before = folders.get(folder.name)?.folder
    if (before && before !== folder && before.unsaved().length
        && !confirm(`${before.name}, open before, has ${plural(before.unsaved().length, 'edit')} not saved: opening this folder of the same name drops them. Open it?`)) return
    folders.set(folder.name, {folder, cs})
    closeDrawer()
    history.pushState(null, '', '?' + targetToParams({type: 'folder', name: folder.name}))
    route(true)
}

/** Reload of a folder: its folders read so far, and its files with no edit, are read from the disk again. */
async function reloadFolder() {
    const cs = state.cs, folder = cs.folder
    await saveFolder()
    folder.refresh()
    let fresh
    try {
        fresh = await folderChangeSet(folder, cs.readDirs)
    } catch (e) {
        return toast(`Could not read ${folder.name}: ${errorText(e)}`, 'error', 8000)
    }
    const v = folders.get(folder.name)
    if (v?.folder !== folder || state.cs !== cs) return
    v.cs = fresh
    route(true)
}

function renderLocalHeader() {
    const {cs} = state, folder = cs.folder
    const copies = !editFolders(cs)[0].folder.writable
    $('#branch').hidden = true
    // the folder's name is the project's, which a phone does not show
    $('#title').innerHTML = folder ? `<span class="dim">Local folder</span> <span class="only-mobile">${esc(folder.name)}</span>`
        : `<span class="dim">Compare</span> ${esc(cs.folders.left.name)} <span class="dim">with</span> ${esc(cs.folders.right.name)}`
    $('#title').title = folder ? `${folder.name}: a folder of this device${folder.writable ? '' : ', read-only in this browser'}` : cs.title
    const pill = $('#state-pill')
    pill.className = copies ? 'state-pill st-protected' : 'state-pill hidden'
    pill.textContent = 'Read-only'
    pill.title = `This browser cannot write to a folder: edits stay in this tab, and Download saves them`
    document.body.classList.toggle('branch-view', !!folder)
    $('#strip-changes').title = folder ? 'Project: the files of the folder' : 'Differences: the files that differ'
    $('#strip-changes').innerHTML = folder ? icons.folder : icons.changes
    $('#strip-commit').title = `Changes: the files edited here (Rollback, ${copies ? 'Download' : 'Save All'})`
    $('#stab-commit').textContent = 'Changes'
    $('#btn-new-file').hidden = !folder
    state.sideTitle = folder ? 'Project' : 'Differences'
    $('#side').classList.remove('is-pr')
    renderSideHead()
    renderTabs()
}

/**
 * The labels of a local change set's file: a folder's file as first read and as edited, or the file in each folder
 * (`left`: {editable, roTag} of the left side).
 */
function localLabels(f, editable, roTag, left) {
    const cs = state.cs, added = f.status === 'added', path = esc(f.prevPath || f.path)
    const none = `<span class="sha">∅</span>`
    if (cs.folder) {
        return {
            left: `${icons.lock}${added ? none : `<span class="path">${path}</span><span class="dim">as first read</span>`}`,
            right: (editable ? '' : icons.lock) + '<span class="dim">Your version</span>' + (added ? '<span class="tag tag-add">new file</span>' : '')
                + roTag + `<span class="head-tags">${headTagsHtml(f)}</span>`,
        }
    }
    const {left: l, right: r} = cs.folders
    return {
        left: `${left.editable ? '' : icons.lock}<span class="sha">${esc(l.name)}</span>${added ? none : `<span class="path">${path}</span>`}${left.roTag}`
            + `<span class="head-tags-l">${headTagsHtml(f, 'L')}</span>`,
        right: `${editable ? '' : icons.lock}<span class="sha">${esc(r.name)}</span>${f.status === 'removed' ? '<span class="dim">Deleted</span>' : `<span class="path">${esc(f.path)}</span>`}`
            + (added ? '<span class="tag tag-add">new file</span>' : '') + roTag + `<span class="head-tags">${headTagsHtml(f)}</span>`,
    }
}

// a folder's edits are written this long after typing pauses, as in the IDE (and when the file is left, and on Save All)
const AUTOSAVE_MS = 1000
let folderSaveTimer

function scheduleFolderSave() {
    clearTimeout(folderSaveTimer)
    if (editFolders().some(({folder}) => folder.writable && !folder.refused && folder.unsaved().length)) folderSaveTimer = setTimeout(() => saveFolder(), AUTOSAVE_MS)
}

/**
 * Writes the unsaved edits of the view's folders (those of `paths`; in `folder` alone, if given), and says what failed,
 * keeping those edits: {saved: [{folder, path}], failed: [{folder, path, message, kind}]}, or null with nothing to save
 * to. After a refusal to let jetdiff write, only Save All (`asked`) asks again. `force`: over a file changed on the
 * disk meanwhile.
 */
async function saveFolder(paths = null, {force = false, asked = false, folder = null} = {}) {
    clearTimeout(folderSaveTimer)
    const cs = state.cs
    const list = (folder ? [folder] : editFolders(cs).map((e) => e.folder)).filter((f) => f.writable && (asked || !f.refused))
    if (!list.length) return null
    const out = {saved: [], failed: []}, told = []
    for (const f of list) {
        f.refused = false
        const before = new Map(f.errors)
        const r = await f.save(paths, {force})
        if (r.failed.some((x) => x.kind === 'refused')) f.refused = true
        out.saved.push(...r.saved.map((path) => ({folder: f, path})))
        out.failed.push(...r.failed.map((x) => ({...x, folder: f})))
        // a failure is told once, until it changes or Save All is asked for
        told.push(...r.failed.filter((x) => asked || before.get(x.path)?.message !== x.message).map((x) => ({...x, folder: f})))
    }
    if (state.cs === cs) {
        renderHeadTags()
        if (state.sidePanel === 'commit') renderCommitPanel(false)
    }
    const ask = told.find((f) => f.kind === 'refused' || f.kind === 'gesture')
    if (ask) toast(ask.kind === 'refused' ? `${ask.message}. Save All asks again.` : ask.message, 'error', 15000, {label: 'Save All', run: saveAll})
    else if (told.length) {
        const [one] = told
        toast(told.length === 1 ? `${one.message}. Your edit is kept.` : `${told.length} files could not be saved (${one.message}). Your edits are kept.`, 'error', 15000,
            told.length === 1 && one.kind === 'changed' ? {label: 'Overwrite', run: () => saveFolder([one.path], {force: true, asked: true, folder: one.folder})} : {label: 'Show', run: openCommitPanel})
    }
    return out
}

/** Save All (⌘S, Ctrl+S): every edit of the view's folders, asking for permission to write when needed. */
async function saveAll() {
    const list = editFolders()
    if (!list.length) return
    if (!list[0].folder.writable) {
        const edits = localEdits()
        return toast(`${list.map((e) => e.folder.name).join(' and ')} ${list.length > 1 ? 'are' : 'is'} read-only in this browser: Download saves your edits`, 'info', 6000,
            edits.length ? {label: 'Download', run: () => downloadEdits(edits)} : null)
    }
    const r = await saveFolder(null, {asked: true})
    if (!r || r.failed.length) return
    const names = [...new Set((r.saved.length ? r.saved : list).map((s) => s.folder.name))].join(' and ')
    toast(r.saved.length ? `Saved ${filesLabel([...new Set(r.saved.map((s) => s.path))])} to ${names}` : `Everything is saved to ${names}`, 'info', 2500)
}

/** A read-only folder's Save: the edited files of `entries` (localEdits) downloaded, one as it is, several as a .zip. */
async function downloadEdits(entries) {
    entries = entries.filter((e) => e.folder.edits.has(e.path))
    if (!entries.length) return
    const text = (e) => e.folder.edits.get(e.path)
    if (entries.length === 1) saveFile(baseName(entries[0].path), new Blob([text(entries[0])], {type: 'text/plain'}))
    else {
        const {strToU8, zipSync} = await import('fflate')
        // a compare's under each side's folder
        const zip = zipSync(Object.fromEntries(entries.map((e) => [e.key, strToU8(text(e))])))
        const name = isCompare(state.cs) ? `${state.cs.folders.left.name}-${state.cs.folders.right.name}` : entries[0].folder.name
        saveFile(`${name}-edits.zip`, new Blob([zip], {type: 'application/zip'}))
    }
    for (const folder of new Set(entries.map((e) => e.folder))) {
        const mine = entries.filter((e) => e.folder === folder)
        folder.markDownloaded(mine.map((e) => e.path), new Map(mine.map((e) => [e.path, text(e)])))
    }
    if (state.sidePanel === 'commit') renderCommitPanel(false)
}

/** The Commit tool window of a folder or of two compared: no commit; Save All (or Download), and what could not be saved. */
function renderLocalPanel(files, included) {
    const list = editFolders(), writable = list[0].folder.writable
    const name = (folder) => `<b>${esc(folder.name)}</b>`
    const made = included.filter((f) => f.status === 'added').length
    $('#cmt-count').textContent = !files.length ? '' : made ? `${included.length - made} modified, ${made} added` : `${included.length} modified`
    const unsaved = list.reduce((n, {folder}) => n + folder.unsaved().length, 0)
    $('#cmt-local-text').innerHTML = !writable
        ? `${list.length > 1 ? 'Read-only copies of' : 'A read-only copy of'} ${list.map((e) => name(e.folder)).join(' and ')}: Download saves the checked files (several as a .zip)${
            unsaved ? `; ${plural(unsaved, 'edit')} not downloaded as ${unsaved === 1 ? 'it is' : 'they are'} now` : ''}.`
        : list.map(({folder}) => {
            const n = folder.unsaved().length
            return `<div>${folder.refused ? `Not saving: you did not allow jetdiff to write to ${name(folder)}. Save All asks again.`
                : n ? `${plural(n, 'file')} not saved to ${name(folder)} yet.` : `Saved to ${name(folder)} as you type.`}</div>`
        }).join('')
    const b = $('#cmt-save')
    b.innerHTML = writable ? `${icons.download} Save All` : `${icons.download} Download`
    b.disabled = writable ? !unsaved : !included.length
    b.title = writable ? `Save every edit to ${list.map((e) => e.folder.name).join(' and ')} (${MOD}S)` : 'Download the checked files: one as it is, several as a .zip'
    $('#cmt-note').hidden = true
    const err = $('#cmt-err')
    const errors = list.flatMap(({folder, side}) => {
        const open = folder.unsaved()
        return [...folder.errors.values()].filter((e) => open.includes(e.path)).map((e) => ({...e, side, folder}))
    })
    err.dataset.local = '1'
    err.hidden = !errors.length
    err.innerHTML = errors.map((e) => `<div>${list.length > 1 ? `${esc(e.folder.name)}: ` : ''}${esc(e.message)}${e.kind === 'changed'
        ? ` <button type="button" class="btn btn-small" data-overwrite="${esc(e.path)}" data-side="${e.side}" title="Write your version over the one on the disk">Overwrite</button>` : ''}</div>`).join('')
}

/** Rollback in a folder or two compared: the checked files as first read, on the disk too; a new file deleted. */
function rollbackLocal() {
    const entries = checkedLocal()
    if (!entries.length) return
    const made = entries.filter((e) => e.added).length, writable = entries[0].folder.writable
    const disk = writable ? ` on the disk${made ? '' : ' too'}` : ''
    const back = ` ${entries.length - made === 1 ? 'It goes' : 'They go'} back to as first read${disk}.`
    if (!confirm(`Discard the edits of ${filesLabel(entries.map((e) => e.key))}?${made < entries.length ? back : ''}${made ? ` The new ${made === 1 ? 'file goes' : 'files go'} too${disk}.` : ''}`)) return
    for (const e of entries) {
        e.folder.edits.delete(e.path)
        e.folder.added.delete(e.path)
    }
    renderEdits()
    for (const folder of new Set(entries.map((e) => e.folder))) saveFolder(entries.filter((e) => e.folder === folder).map((e) => e.path), {folder})
    if (isCompare(state.cs)) relistCompare(entries.map((e) => e.path))
    if (entries.some((e) => e.path === currentFile()?.path)) reopenFile(true)
}

/** Compare with Folder…: the folder shown with another, picked now. */
async function compareWithFolder() {
    const left = state.cs?.folder
    if (!left) return
    await saveFolder()
    const right = await pickFolderOrSay()
    if (right) runCompare(left, right)
}

/** Compare Folders…: two folders, picked one after the other (the browser lets a page ask for each only after a click). */
async function compareFoldersDialog() {
    const left = await pickFolderOrSay()
    if (!left) return
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>Compare ${esc(left.name)} with…</h2>
            <p class="dim">The files that differ between the two folders show as changes, ${esc(left.name)} on the left: added,
            removed and changed. Files the same in both are not listed.</p>
            <div class="dlg-actions"><span class="spacer"></span>
                <button type="button" id="cf-cancel" class="btn btn-ghost">Cancel</button>
                <button type="submit" class="btn btn-primary" id="cf-go">${icons.folder} Choose the Other Folder…</button></div>
        </form>`, {focus: '#cf-go', cancel: '#cf-cancel'})
    $('form', dlg).onsubmit = async (e) => {
        e.preventDefault()
        dlg.close()
        const right = await pickFolderOrSay()
        if (right) runCompare(left, right)
    }
}

/** The note of the compare `cs` on the files the same in both, which a copy adds to. */
function sameNote(cs) {
    const where = cs.folders.left.writable ? 'saved in its own folder' : 'kept in this tab (Download saves the edits)'
    return `${plural(cs.same, 'file')} the same in both ${cs.same === 1 ? 'is' : 'are'} not listed.${cs.git ? ' .git is left out.' : ''} Each side is edited and ${where}; Reload compares them again.`
}

/**
 * Reads both folders whole, with progress and Stop, and shows the files that differ. Their edits count: saved first to
 * a writable folder, and a read-only copy's as they are in this tab.
 */
async function runCompare(left, right) {
    for (const f of [left, right]) {
        if (f.writable) await f.save()
        f.refresh()
    }
    const ctl = new AbortController()
    const dlg = openDialog(`
        <form class="dlg" method="dialog">
            <h2>Comparing ${esc(left.name)} with ${esc(right.name)}</h2>
            <div class="off-progress"><div class="off-bar"><i></i></div><span class="dim small" id="cf-step">Listing the files…</span></div>
            <div class="dlg-actions"><span class="spacer"></span><button type="button" id="cf-stop" class="btn">Stop</button></div>
        </form>`, {focus: '#cf-stop', cancel: '#cf-stop'})
    dlg.addEventListener('close', () => ctl.abort(), {once: true})
    let r
    try {
        r = await compareFolders(left, right, {signal: ctl.signal, onProgress: ({step, done, total}) => {
            $('#cf-step', dlg).textContent = total ? `${step}: ${done} of ${total}` : `${step}: ${done}`
            $('.off-bar i', dlg).style.width = total ? `${Math.round(done / total * 100)}%` : '0'
        }})
    } catch (e) {
        if (e.name === 'AbortError') return toast('Compare stopped', 'info', 3000)
        if (dlg.open) dlg.close()
        return toast(`Could not compare the folders: ${errorText(e)}`, 'error', 8000)
    }
    if (ctl.signal.aborted) return
    dlg.close()
    const cs = {
        title: `${left.name} ↔ ${right.name}`, owner: null, repo: left.name, commits: [], baseSha: 'base', headSha: 'head',
        files: r.files.map((f) => ({...f, additions: null, deletions: null})), same: r.same, git: left.git || right.git, madeSame: new Set(),
        folders: {left, right}, local: {base: folderSide(left), head: folderSide(right)},
    }
    cs.notes = [sameNote(cs)]
    folderCompares.set(`${left.name}\0${right.name}`, cs)
    closeDrawer()
    history.pushState(null, '', '?' + targetToParams({type: 'folder', name: left.name, with: right.name}))
    route(true)
}

/** What a compare with no file left to show says. */
const noDifferences = (cs) => `No differences: ${esc(cs.folders.left.name)} and ${esc(cs.folders.right.name)} have the same files`

/** Whether the compare's file `f` is on the side `side`. */
const onSide = (f, side) => (side === 'L' ? f.status !== 'added' : f.status !== 'removed')

/**
 * Takes the files `paths` out of the compare shown, as IntelliJ's Compare Directories hides equal files: copied (`same`,
 * counted with the files the same in both), or deleted. The file shown goes to the next one.
 */
function dropFromCompare(paths, same) {
    const cs = state.cs, gone = new Set(paths), at = state.index
    const open = gone.has(currentFile()?.path)
    cs.files = cs.files.filter((f) => !gone.has(f.path))
    if (same) {
        for (const p of paths) cs.madeSame.add(p)
        cs.same += paths.length
        renderSameNote(cs)
    }
    if (open) state.index = -1
    setTreeFiles()
    if (!open) return
    if (state.order.length) openFileAt(Math.min(at, state.order.length - 1))
    else showNoFile()
}

function renderSameNote(cs) {
    const old = cs.notes[0]
    cs.notes[0] = sameNote(cs)
    const i = state.notes.indexOf(old)
    if (i >= 0) state.notes[i] = cs.notes[0]
    renderNotes()
}

/** Files rolled back in the compare shown that a copy took out of it: listed again when they differ now. */
function relistCompare(paths) {
    const cs = state.cs, {left, right} = cs.folders, listed = new Set(cs.files.map((f) => f.path))
    const back = []
    for (const p of paths) {
        if (listed.has(p) || !cs.madeSame.has(p)) continue
        const l = left.wanted(p), r = right.wanted(p)
        if (l === r) continue
        cs.madeSame.delete(p)
        cs.same--
        back.push({path: p, status: l === null ? 'added' : r === null ? 'removed' : 'modified', additions: null, deletions: null})
    }
    if (!back.length) return
    cs.files.push(...back)
    renderSameNote(cs)
    setTreeFiles()
}

/**
 * Copies the files `paths` of the compare shown to the side `to`, over the file there or as a new one (its folders made
 * too), as IntelliJ's Compare Directories does: a text file as an edit of that side, saved at once, which Rollback
 * undoes; a binary one written whole. Each is the same on both sides then: it leaves the list.
 */
async function copyFiles(paths, to) {
    const cs = state.cs, src = sideFolder(other(to)), dst = sideFolder(to)
    const done = [], texts = [], failed = []
    for (const path of paths) {
        const f = cs.files.find((x) => x.path === path)
        if (!f || !onSide(f, other(to))) continue
        try {
            const c = src.edits.has(path) ? {text: src.edits.get(path)} : await src.original(path)
            if (c.binary) {
                if (!dst.writable) throw new Error(`${path} is a binary file: a read-only copy keeps edits of text files only`)
                await dst.writeBytes(path, new Uint8Array(await c.blob.arrayBuffer()))
            } else {
                // what the side had is what Rollback goes back to, and what the save checks the disk against
                if (onSide(f, to)) await dst.original(path)
                else dst.added.add(path)
                if (dst.firstText.get(path) === c.text) dst.edits.delete(path)
                else dst.edits.set(path, c.text)
                texts.push(path)
            }
            done.push(path)
        } catch (e) {
            failed.push(e.message || String(e))
        }
    }
    if (state.cs !== cs) return
    renderEdits()
    if (texts.length && dst.writable) await saveFolder(texts, {folder: dst, asked: true})
    if (state.cs !== cs) return
    if (failed.length) toast(failed.length === 1 ? `Not copied: ${failed[0]}` : `${failed.length} files not copied (${failed[0]})`, 'error', 10000)
    if (!done.length) return
    toast(`Copied ${filesLabel(done)} to ${dst.name}`, 'info', 3000)
    dropFromCompare(done, true)
}

/** Deletes the compare's file `path`, which only the side `side` has, from that side's folder, as IntelliJ's Set Delete. */
async function deleteFromCompare(path, side) {
    const cs = state.cs, folder = sideFolder(side), f = cs.files.find((x) => x.path === path)
    if (!f || onSide(f, other(side)) || !onSide(f, side)) return
    if (!folder.writable) return toast(`${folder.name} is a read-only copy: a file cannot be deleted from it`, 'error', 6000)
    if (!confirm(`Delete ${path} from ${folder.name}? It is deleted on the disk.`)) return
    try {
        await folder.remove(path)
    } catch (e) {
        return toast(`Could not delete ${path}: ${e.message}`, 'error', 10000)
    }
    if (state.cs !== cs) return
    toast(`Deleted ${path} from ${folder.name}`, 'info', 3000)
    renderEdits()
    dropFromCompare([path], false)
}

/** The actions on a file of the compare shown, or on the files under a folder: copy to either side, delete. */
function compareActions({file, dir}) {
    const cs = state.cs, {left, right} = cs.folders
    const files = cs.files.filter((f) => (file ? f.path === file : !dir || f.path.startsWith(dir + '/')))
    const from = (side) => files.filter((f) => onSide(f, side)).map((f) => f.path)
    const count = (list) => (file ? '' : ` ${plural(list.length, 'File')}`)
    const toR = from('L'), toL = from('R')
    const only = file && files[0] && (onSide(files[0], 'L') !== onSide(files[0], 'R')) ? (onSide(files[0], 'L') ? 'L' : 'R') : null
    const gone = only && sideFolder(only)
    // `text` in the menu, `pal` in Search Everywhere (which acts on the file shown); a file has no copy from a side it is
    // not on
    return [
        {text: `Copy${count(toR)} to Right`, pal: 'Copy File to Right', ic: icons.right, sub: right.name, disabled: !toR.length, action: () => copyFiles(toR, 'R')},
        {text: `Copy${count(toL)} to Left`, pal: 'Copy File to Left', ic: icons.left, sub: left.name, disabled: !toL.length, action: () => copyFiles(toL, 'L')},
        only && {text: `Delete from ${only === 'L' ? 'Left' : 'Right'}…`, pal: `Delete File from ${only === 'L' ? 'Left' : 'Right'}…`, ic: icons.trash, sub: gone.name,
            disabled: !gone.writable, action: () => deleteFromCompare(file, only)},
    ].filter((it) => it && !(file && it.disabled && it.ic !== icons.trash))
}

/** The context menu of a row of a compare's list. */
function compareMenu(e, at) {
    const path = at.file ?? at.dir
    openMenu(e.target.closest('.tr'), [
        ...compareActions(at).map((it) => ({label: `${it.ic} ${it.text} <span class="dim">${esc(it.sub)}</span>`, disabled: it.disabled, action: it.action})),
        path && '-',
        path && {label: `${icons.copy} Copy Path`, action: () => copyPath(path)},
    ].filter(Boolean))
    return true
}

// leaving the page, or another tab or app taking over, saves a folder's edits, as the IDE does when its window is left
document.addEventListener('visibilitychange', () => { if (document.hidden && isLocal(state.cs)) saveFolder() })

// a folder's edits are lost with the page unless saved (downloaded, in a read-only one); others are stored, but not
// committed
window.addEventListener('beforeunload', (e) => {
    const unsaved = [...knownFolders()].some((f) => f.unsaved().length)
    if (unsaved) saveFolder()
    if (unsaved || (!isLocal(state.cs) && state.edits.size)) { e.preventDefault(); e.returnValue = '' }
})

/** Reads file `i` ahead, for the load of `signal`: it stops when the next file opens, unless that is this one. */
function prefetch(i, signal) {
    const f = state.order[i]
    if (!f || isImagePath(f.path)) return
    const {cs} = state
    if (f.status !== 'added' && cs.baseSha) contentOf(cs.baseSha, f.prevPath || f.path, signal).catch(() => {})
    if (f.status !== 'removed') contentOf(cs.headSha, f.path, signal).catch(() => {})
}

// the most lines of an original tokenized before the unified view shows it (about a second on a slow phone)
const TOKENIZE_UP_FRONT = 1000

// a Markdown file longer than this opens as code: its preview (rendered, sanitized and laid out whole) takes seconds on
// a phone, and 19,000 lines froze one for 8 s
const MD_PREVIEW_LINES = 3000

// Monaco's time for one diff: past it, it gives a coarser diff
const DIFF_TIME = 20000
// and no answer at all this much later is a diff too large to compute
const DIFF_GRACE = 10000

class DiffTooLarge extends Error {}

/**
 * Resolves true on the diff editor's next diff, false when none came in time. Monaco also tells of the empty diff a new
 * pair of models starts with: that one is not waited for.
 */
function waitForDiff(de) {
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

const viewModels = new WeakMap() // diff editor -> the view model it shows

/**
 * Shows a pair of models in a diff editor (null for none) through a view model of ours, disposed when the next pair
 * shows: Monaco 0.52's setModel({original, modified}) never disposes the view model it makes, which keeps every pair of
 * models shown, their tokens and its listeners.
 */
function setDiffModels(de, models) {
    const old = viewModels.get(de)
    const vm = models && de.createViewModel(models)
    de.setModel(vm)
    vm ? viewModels.set(de, vm) : viewModels.delete(de)
    old?.dispose()
}

// one diff at a time: the hidden diff editor holds one pair of models
let diffQueue = Promise.resolve()

/**
 * Line changes from Monaco's diff algorithm (VS Code's), computed by a diff editor that is never shown; null once
 * `stale()`. Throws DiffTooLarge when Monaco gives no answer.
 */
function computeDiff(original, modified, stale = () => false) {
    const run = diffQueue.then(() => stale() || original.isDisposed() || modified.isDisposed() ? null : diffNow(original, modified))
    diffQueue = run.catch(() => {})
    return run
}

async function diffNow(original, modified) {
    const monaco = state.monaco
    if (!state.differ) {
        const host = document.createElement('div')
        host.style.cssText = 'position:absolute;left:-10000px;top:0;width:800px;height:400px;visibility:hidden'
        document.body.appendChild(host)
        state.differ = monaco.editor.createDiffEditor(host, {readOnly: true, renderSideBySide: true, maxComputationTime: DIFF_TIME, automaticLayout: false})
    }
    const de = state.differ
    de.updateOptions({ignoreTrimWhitespace: settings.ignore === 'trim'})
    let a = original, b = modified
    if (settings.ignore === 'all') {
        // diff with all whitespace removed from each line (line numbers stay the same); word highlights would not map back
        const strip = (m) => monaco.editor.createModel(m.getLinesContent().map((l) => l.replace(/\s+/g, '')).join('\n'), 'plaintext')
        a = strip(original)
        b = strip(modified)
    }
    const updated = waitForDiff(de)
    setDiffModels(de, {original: a, modified: b})
    const ok = await updated
    const changes = ok ? de.getLineChanges() || [] : null
    setDiffModels(de, null) // models are disposed when the next file opens; a diff editor must not hold them then
    if (a !== original) {
        a.dispose()
        b.dispose()
        changes?.forEach((c) => { c.charChanges = undefined })
    }
    if (!changes) throw new DiffTooLarge()
    return changes
}

function ensureSbs() {
    if (!state.sbs) {
        state.sbs = new SideBySideViewer($('#view-sbs'), state.monaco, {fontSize: fontSize(), lineHeight: lineHeight(), fontFamily: FONT})
        state.sbs.onMove = () => updateToolbar()
        state.sbs.onApply = (i, to, append) => applyDiff(to, {at: i, append})
        state.sbs.setOptions({syncScroll: settings.syncScroll, highlight: settings.highlight, collapse: settings.collapseUnchanged})
        attachEditor(state.sbs.left)
        attachEditor(state.sbs.right)
    }
    return state.sbs
}

function monacoOptions() {
    return {
        renderSideBySide: viewMode() === 'sbs',
        renderOverviewRuler: !mobileQuery.matches,
        ignoreTrimWhitespace: settings.ignore !== 'none',
        // IntelliJ's context (TextDiffSettings' CONTEXT_RANGE) and fewest lines folded, as the side-by-side viewer has them (folding.js)
        hideUnchangedRegions: {enabled: settings.collapseUnchanged, contextLineCount: 4, minimumLineCount: 2, revealLineCount: 20},
        wordWrap: settings.wordWrap ? 'on' : 'off',
        diffWordWrap: settings.wordWrap ? 'on' : 'off',
        fontSize: fontSize(),
        lineHeight: lineHeight(),
    }
}

function ensureUnified() {
    if (!state.unified) {
        state.unified = state.monaco.editor.createDiffEditor($('#uni-ed'), {
            useInlineViewWhenSpaceIsLimited: false,
            enableSplitViewResizing: false,
            readOnly: true,
            domReadOnly: true,
            originalEditable: false,
            automaticLayout: true,
            minimap: {enabled: false},
            scrollBeyondLastLine: false,
            renderLineHighlight: 'none',
            roundedSelection: false,
            folding: false,
            stickyScroll: {enabled: false},
            renderIndicators: true,
            renderMarginRevertIcon: false,
            renderGutterMenu: false,
            lineDecorationsWidth: 14,
            fontFamily: FONT,
            fontLigatures: false,
            contextmenu: false,
            hover: HOVER,
            occurrencesHighlight: 'off',
            selectionHighlight: false,
            matchBrackets: 'never',
            guides: {indentation: false},
            unicodeHighlight: {ambiguousCharacters: false, invisibleCharacters: false},
            renderValidationDecorations: 'off',
            scrollbar: {useShadows: false, verticalScrollbarSize: 12, horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false},
            maxComputationTime: 20000,
            theme: MONACO_THEME,
            ...monacoOptions(),
        })
        state.unified.getModifiedEditor().onDidScrollChange(() => updateToolbar())
        state.uniOrigin = new StepOrigin(state.monaco, [state.unified.getOriginalEditor(), state.unified.getModifiedEditor()], () => updateToolbar())
        state.uniArrows = new DiffArrows(state.monaco, state.unified, (i, to, append) => applyDiff(to, {at: i, append}))
        state.unified.onDidUpdateDiff(() => {
            uniDirty = false
            uniWaiters.splice(0).forEach((resolve) => resolve())
            updateUniArrows()
            updateToolbar()
        })
        for (const ed of [state.unified.getOriginalEditor(), state.unified.getModifiedEditor()]) ed.onDidChangeModelContent(() => { uniDirty = true })
        fullWidthSelection(state.monaco, state.unified.getModifiedEditor())
        fullWidthSelection(state.monaco, state.unified.getOriginalEditor())
        attachEditor(state.unified.getOriginalEditor())
        attachEditor(state.unified.getModifiedEditor())
    }
    return state.unified
}

// Go to Declaration: the TS service for TypeScript and JavaScript, else the declarations found in the changed files
// (both sides), else GitHub's code search in the repository. A location: {path, side, ref, line, column, text}, `side`
// 'base' or 'head' of a changed file, or 'outside' for a file shown on its own (`lib` and `text` for TypeScript's).

/** The editors Go to Declaration works in. */
const editors = new Set()

function attachEditor(ed) {
    editors.add(ed)
    attachGoTo(state.monaco, ed, goToDeclaration)
    ed.onDidFocusEditorText(() => { state.lastEditor = ed })
    // a click that takes the caret to another line, or into another editor, is a navigation: Back comes here
    let before = null
    ed.onMouseDown((e) => { before = e.target.position ? currentPlace() : null })
    // and the moves IntelliJ counts as navigation (FindUtil, SearchAgainAction, GotoLineAction, EditorActionUtil's text
    // start and end, CodeBlockUtil's brace): Find from where it started, each Find Next or Previous, Go to Line, the
    // text's start or end, the matching brace. Arrows, page keys and steps (F7) are not.
    let prev = null, navKey = false, findStart = null
    const find = ed.getContribution('editor.contrib.findController')?.getState()
    find?.onFindReplaceStateChange((e) => { if (e.isRevealed && find.isRevealed) findStart = prev })
    ed.getContainerDomNode().addEventListener('keydown', (e) => { navKey = isNavigationKey(e) }, true)
    ed.onDidChangeCursorPosition((e) => {
        const now = locationIn(ed), from = prev
        prev = now
        if (e.source === 'mouse') {
            if (before && now && !samePlace(before, now)) rememberPlace(before)
            before = null
            return
        }
        if (!from || !now || samePlace(from, now)) return
        if (e.source === 'api' && find?.isRevealed && findStart) {
            // Find's first jump, as its search is typed: from where it started; the jumps as more is typed are not places
            rememberPlace(findStart)
            findStart = null
        } else if (e.source === 'code.jump' || (navKey && (e.source === 'api' || e.source === 'keyboard'))) rememberPlace(from)
        navKey = false
    })
}

/** Whether the key event `e` is one of the editors' navigation keys: Find Next or Previous, the text's start or end, the matching brace. */
function isNavigationKey(e) {
    const mod = MAC ? e.metaKey : e.ctrlKey
    if (e.key === 'F3' || (e.key === 'Enter' && e.target.closest?.('.find-widget'))) return true
    if (MAC && e.metaKey && e.key.toLowerCase() === 'g') return true
    if (mod && (e.key === 'Home' || e.key === 'End')) return true
    if (MAC && e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return true
    return isAppKey(e, settings.keymap, 'editor.action.jumpToBracket')
}

/** The editor with the focus, else the last one that had it. */
const focusedEditor = () => [...editors].find((ed) => ed.hasTextFocus()) || state.lastEditor || null

/** What an editor shows: {path, side, ref, lang, lib?}, or null. */
function editorContext(ed) {
    if (ed === state.fileEd) return state.outside && {...state.outside}
    const f = currentFile(), cs = state.cs
    if (!f || !cs) return null
    if (state.shelfShown) {
        // the shelved text is at no commit; the current version is the head's file (Back shows it on its own)
        const {path} = state.shelfShown
        return ed === state.sbs?.right || ed === state.unified?.getModifiedEditor() ? {path, side: 'outside', ref: shelfHead(), lang: languageForPath(path)} : null
    }
    const lang = languageForPath(f.path)
    if (ed === state.sbs?.left || ed === state.unified?.getOriginalEditor()) return {path: f.prevPath || f.path, side: 'base', ref: cs.baseSha, lang}
    if (ed === state.sbs?.right || ed === state.unified?.getModifiedEditor()) return {path: f.path, side: 'head', ref: cs.headSha, lang}
    return null
}

function locationIn(ed) {
    const ctx = ed && editorContext(ed), p = ed?.getPosition()
    return ctx && p ? {...ctx, line: p.lineNumber, column: p.column} : null
}

/** A location in the repository at `ref`: a changed file's side when the changes have that file at `ref`. */
function locationOf(path, ref, line, column, text) {
    const cs = state.cs
    const changed = ref === cs.headSha ? state.order.some((f) => f.path === path && f.status !== 'removed')
        : ref === cs.baseSha && state.order.some((f) => (f.prevPath || f.path) === path && f.status !== 'added')
    return {path, side: changed ? (ref === cs.headSha ? 'head' : 'base') : 'outside', ref, line, column, text}
}

class NoAccess extends Error {}

async function goToDeclaration(ed = focusedEditor(), position = ed?.getPosition()) {
    const ctx = ed && editorContext(ed), w = position && nameAt(ed, position)
    if (!ctx || !w) return
    const id = state.declId = (state.declId || 0) + 1
    const from = {...ctx, line: position.lineNumber, column: position.column}
    let found
    try {
        found = await declarationsOf(ed.getModel(), position, w.word, ctx)
    } catch (e) {
        if (id !== state.declId) return
        if (e instanceof NoAccess) return toast(e.message, 'error', 8000, {label: 'Sign In…', run: tokenDialog})
        if (e.retryAt) return toast(`GitHub's code search allows 10 searches a minute: try again in ${Math.max(1, Math.ceil((e.retryAt - Date.now()) / 1000))} s`, 'error', 8000)
        return toast(`Could not search ${repoName(state.target)} for ${w.word}: ${errorText(e)}`, 'error', 8000)
    }
    if (id !== state.declId || !ed.getModel()) return
    if (!found.length) return toast(`Cannot find the declaration of ${w.word}`, 'info', 3000)
    if (found.length === 1) return jumpTo(found[0], from)
    const note = (r) => r.side === 'base' ? 'old' : r.side === 'outside' ? (r.lib ? 'TypeScript' : 'not changed') : ''
    chooseDeclaration(ed, position, w.word, found.map((r) => ({...r, path: r.lib || r.path, text: r.preview ?? r.text, note: note(r)})), (r) => jumpTo(found[r.i], from))
}

async function declarationsOf(model, position, word, ctx) {
    if (TS_LANGUAGES.has(ctx.lang) && !ctx.lib) {
        const ts = await tsDefinitions(state.monaco, model, position).catch((e) => { console.warn('TypeScript service', e); return null })
        if (ts?.length) return numbered(ts.map((r) => r.lib ? {...r, path: r.lib, side: 'outside'} : locationOf(r.path, r.ref, r.line, r.column, r.text)))
    }
    if (ctx.lib) return []
    const inChanges = await searchChanges(word, ctx)
    return numbered(inChanges.length ? inChanges : await searchRepository(word, ctx))
}

const numbered = (list) => list.map((r, i) => ({...r, i}))

// at most this many versions of the changed files are read for one search (those viewed are loaded already); without a
// token GitHub allows 60 requests an hour, so one search takes at most half of them
// in a branch, all of whose files are listed, only the nearest
const maxSearched = () => getToken() && !isProject(state.cs) ? 200 : 30

/** `word`'s declarations in the changed files of the language family of `ctx`, both sides. */
async function searchChanges(word, ctx) {
    const cs = state.cs, open = currentFile()
    const langs = new Set(familyOf(ctx.lang))
    const versions = []
    for (const f of state.order) {
        if (!langs.has(languageForPath(f.path))) continue
        if (f.status !== 'removed') versions.push({path: f.path, side: 'head', ref: cs.headSha, model: f === open ? state.models[1] : null})
        if (f.status !== 'added' && cs.baseSha) versions.push({path: f.prevPath || f.path, side: 'base', ref: cs.baseSha, model: f === open ? state.models[0] : null})
    }
    // the file searched from first, then the files nearest to it
    const near = (p) => {
        if (p === ctx.path) return 1e6
        const a = p.split('/'), b = ctx.path.split('/')
        let n = 0
        while (n < a.length - 1 && a[n] === b[n]) n++
        return n
    }
    versions.sort((a, b) => near(b.path) - near(a.path))
    const found = await mapLimit(versions.slice(0, maxSearched()), 8, async (v) => {
        // the open file as shown, with its edits
        const text = v.model && !v.model.isDisposed() ? v.model.getValue() : (await contentOf(v.ref, v.path).catch(() => null))?.text
        return text ? findDeclarations(text, word, languageForPath(v.path)).map((d) => ({path: v.path, side: v.side, ref: v.ref, ...d})) : []
    })
    // a declaration unchanged on both sides shows once, on the side searched from (the new one from elsewhere)
    const prefer = ctx.side === 'base' ? 'base' : 'head'
    const out = []
    for (const r of found.flat()) {
        const twin = out.findIndex((o) => o.path === r.path && o.text === r.text && o.side !== r.side)
        if (twin < 0) out.push(r)
        else if (r.side === prefer) out[twin] = r
    }
    return out
}

/** Runs `fn` on each item, at most `n` at a time; the results in order. */
async function mapLimit(items, n, fn) {
    const out = new Array(items.length)
    let next = 0
    await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => {
        while (next < items.length) { const i = next++; out[i] = await fn(items[i]) }
    }))
    return out
}

// the files of a code search read for declarations, those whose matches look like one first
const MAX_SEARCH_FILES = 10

/** `word`'s declarations in the repository's other files, by GitHub's code search, read at the commit of `ctx`. */
async function searchRepository(word, ctx) {
    const t = state.target
    // a folder has no code search: its files read so far were searched
    if (isLocal(state.cs)) return []
    if (!getToken() && !snapshotName()) throw new NoAccess(`Searching ${repoName(t)} for ${word} needs GitHub access: sign in or add a token`)
    const langs = new Set(familyOf(ctx.lang))
    const changed = new Set(state.order.flatMap((f) => [f.path, f.prevPath]))
    const items = (await searchCode(t.owner, t.repo, word)).filter((it) => langs.has(languageForPath(it.path)) && !changed.has(it.path))
    const looks = (it) => it.fragments.some((fr) => findDeclarations(fr, word, languageForPath(it.path)).length)
    items.sort((a, b) => looks(b) - looks(a))
    const found = await mapLimit(items.slice(0, MAX_SEARCH_FILES), 4, async (it) => {
        const c = await contentOf(ctx.ref, it.path).catch(() => null)
        return c?.text ? findDeclarations(c.text, word, languageForPath(it.path)).map((d) => ({path: it.path, side: 'outside', ref: ctx.ref, ...d})) : []
    })
    return found.flat()
}

// IntelliJ's Navigate Back and Forward (IdeDocumentHistoryImpl): where a navigation started is remembered when it took
// the caret to another line or another file (a click in an editor, another file opened, Go to Declaration); arrow keys
// and typing are not navigation. A place on the same file and line as the last one replaces it; at most 150 are kept
// (its editor.navigation.history.stack.size).
const HISTORY_LIMIT = 150
// a step back or forward moves the caret too: it is no new place
let historyMoving = false
const samePlace = (a, b) => !!a && !!b && a.path === b.path && a.side === b.side && a.line === b.line

/** The caret's place in the file shown: in the editor that has the focus, else the one shown. */
function currentPlace() {
    const ed = focusedEditor()
    return locationIn(ed?.getContainerDomNode().checkVisibility?.() ? ed : mainEditor())
}

/** Remembers `from`, where a navigation started, for Back; a new place forgets the places forward. */
function rememberPlace(from) {
    if (historyMoving || !from) return
    if (samePlace(state.back.at(-1), from)) state.back.pop()
    state.back.push(from)
    if (state.back.length > HISTORY_LIMIT) state.back.shift()
    state.forward = []
}

async function jumpTo(loc, from) {
    rememberPlace(from)
    await openLocation(loc)
}

/** Navigate Back (-1) to where a navigation started, or Forward (1) again (its getTargetForwardInfo skips where the caret is). */
async function goBack(dir) {
    const [from, to] = dir < 0 ? [state.back, state.forward] : [state.forward, state.back]
    const here = currentPlace()
    let loc = from.pop()
    while (dir > 0 && loc && from.length && samePlace(loc, here)) loc = from.pop()
    if (!loc) return
    if (here) to.push(here)
    historyMoving = true
    try {
        await openLocation(loc)
    } finally {
        historyMoving = false
    }
}

async function openLocation(loc) {
    // a folder's file in a folder not read yet: read, and opened as any of its files
    if (loc.side === 'outside' && isFolder(state.cs) && !loc.lib) {
        await openPath(loc.path, true)
        const ed = currentFile()?.path === loc.path && mainEditor()
        if (ed) reveal(ed, loc.line, loc.column)
        return
    }
    if (loc.side === 'outside') return showOutside(loc)
    const i = state.order.findIndex((f) => loc.side === 'head' ? f.path === loc.path && f.status !== 'removed' : (f.prevPath || f.path) === loc.path && f.status !== 'added')
    if (i < 0) return
    if (i !== state.index || !(isShown('sbs') || isShown('unified') || (isShown('file') && state.plain))) {
        await openFileAt(i, true, true)
        if (state.index !== i) return
    }
    let ed, line = loc.line
    if (isShown('file')) ed = state.fileEd
    else if (isShown('sbs')) ed = loc.side === 'base' ? state.sbs.left : state.sbs.right
    else if (isShown('unified')) {
        const inline = viewMode() !== 'sbs'
        ed = loc.side === 'base' && !inline ? state.unified.getOriginalEditor() : state.unified.getModifiedEditor()
        if (loc.side === 'base' && inline) line = headLine(state.unified.getLineChanges() || [], line)
    }
    if (ed) reveal(ed, line, loc.column)
}

/** The head's line for a base line, through the diff's line changes (a deleted line goes to where it was). */
function headLine(changes, line) {
    let delta = 0
    for (const c of changes) {
        const o0 = c.originalStartLineNumber, o1 = c.originalEndLineNumber || o0
        if (line < o0) break
        if (line <= o1 && c.originalEndLineNumber) return Math.max(1, c.modifiedStartLineNumber)
        delta = (c.modifiedEndLineNumber || c.modifiedStartLineNumber) - o1
    }
    return line + delta
}

function reveal(ed, lineNumber, column) {
    const p = {lineNumber, column}
    ed.setPosition(p)
    ed.revealPositionInCenterIfOutsideViewport(p)
    ed.focus()
}

function ensureFileEditor() {
    if (!state.fileEd) {
        $('#view-file').innerHTML = '<div class="sbs-head file-head" id="file-head"></div><div class="file-ed" id="file-ed"></div>'
        state.fileEd = state.monaco.editor.create($('#file-ed'), {
            readOnly: true, domReadOnly: true, lineNumbersMinChars: 4, glyphMargin: false, folding: false, lineDecorationsWidth: 14,
            minimap: {enabled: false}, scrollBeyondLastLine: false, renderLineHighlight: 'none', roundedSelection: false,
            fontFamily: FONT, fontSize: fontSize(), lineHeight: lineHeight(), fontLigatures: false, overviewRulerBorder: false,
            hideCursorInOverviewRuler: true, overviewRulerLanes: 0, contextmenu: false, occurrencesHighlight: 'off', selectionHighlight: false,
            guides: {indentation: false, bracketPairs: false}, stickyScroll: {enabled: false}, matchBrackets: 'never',
            unicodeHighlight: {ambiguousCharacters: false, invisibleCharacters: false}, automaticLayout: true, links: false,
            hover: HOVER, quickSuggestions: false, renderValidationDecorations: 'off', cursorBlinking: 'solid', fixedOverflowWidgets: true,
            scrollbar: {useShadows: false, verticalScrollbarSize: 12, horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false},
        })
        fullWidthSelection(state.monaco, state.fileEd)
        attachEditor(state.fileEd)
    }
    return state.fileEd
}

let outsideId = 0

/** Shows a file outside the changes on its own, read-only, at the location. */
async function showOutside(loc) {
    const id = ++state.fileLoadId
    endMdSplit()
    state.shelfShown = null
    state.plain = false
    const monaco = state.monaco
    setLoading(true)
    let text = loc.text
    const {signal, joined} = fileLoad()
    if (!loc.lib) {
        const load = contentOf(loc.ref, loc.path, signal)
        joined()
        const c = await load.catch((e) => ({error: e}))
        if (id !== state.fileLoadId) return
        if (c.error || c.binary) {
            setLoading(false)
            return toast(`Could not open ${loc.path}: ${c.error ? c.error.message : 'a binary file'}`, 'error')
        }
        text = c.text
    }
    const lang = loc.lib ? 'typescript' : languageForPath(loc.path)
    const monLang = await ensureLanguage(monaco, lang)
    if (id !== state.fileLoadId) return
    const ed = ensureFileEditor()
    const old = ed.getModel()
    const uri = monaco.Uri.from({scheme: 'jd-o', authority: String(++outsideId), path: '/' + loc.path})
    const model = monaco.editor.createModel(text, monLang, uri)
    if (TS_LANGUAGES.has(lang) && !loc.lib) {
        addRoot(uri, tsSource(loc.ref))
        registerHover(monaco, monLang)
    }
    ed.setModel(model)
    ed.updateOptions({readOnly: true, domReadOnly: true})
    if (old) { dropRoot(monaco, old.uri); old.dispose() }
    disarmStep()
    state.outside = {path: loc.path, side: 'outside', ref: loc.ref, lang, ...loc.lib && {lib: loc.lib, text}}
    const t = state.target, local = isLocal(state.cs)
    const blob = !loc.lib && !local && `https://github.com/${t.owner}/${t.repo}/blob/${loc.ref}/${loc.path.split('/').map(encodeURIComponent).join('/')}`
    const where = loc.lib ? 'TypeScript' : local ? esc(localSide(loc.ref).name) : short(loc.ref)
    $('#file-head').innerHTML = `<span class="sbs-head-left">${icons.lock}<span class="sha">${where}</span><span class="path">${esc(loc.path)}</span>`
        + `<span class="tag tag-ro">${loc.lib ? 'library' : fullPr(state.cs) ? 'not changed in this pull request' : 'not in these changes'}</span>`
        + (blob ? `<a class="file-gh" href="${esc(blob)}" target="_blank" rel="noopener" title="Open on GitHub">${icons.external}</a>` : '') + '</span>'
    $('#st-lang').innerHTML = `${fileIcon(loc.path)}<span>${esc(languageName(lang))}</span>`
    $('#st-stat').innerHTML = ''
    showView('file')
    setLoading(false)
    updateToolbar()
    reveal(ed, loc.line, loc.column)
}

function applyMonacoOptions() {
    state.unified?.updateOptions(monacoOptions())
}

function applyFont() {
    state.sbs?.setFont(fontSize(), lineHeight())
    state.fileEd?.updateOptions({fontSize: fontSize(), lineHeight: lineHeight()})
    applyMonacoOptions()
}

function setView(mode) {
    setSetting('view', mode)
    applyView()
}

function renderViewButtons() {
    $('#btn-sbs').classList.toggle('on', chosenView() === 'sbs')
    $('#btn-unified').classList.toggle('on', chosenView() === 'unified')
    // Code and Preview's code is one column, whichever is chosen
    $('#seg-view').hidden = state.mdSplit
    // IntelliJ's toggle over the diff, on the code views
    const fold = $('#btn-collapse-unchanged')
    fold.classList.toggle('on', settings.collapseUnchanged)
    fold.hidden = state.view !== 'sbs' && state.view !== 'unified'
}

function applyView() {
    renderViewButtons()
    reopenFile()
}

function showView(which) {
    state.view = which
    // a folder's file edited on its own stays over the diff it then opens in, until that is ready (onPlainEdited): a
    // hidden editor would lose the keys typed meanwhile
    const keep = state.plainSwitch ? 'file' : null
    for (const v of ['sbs', 'unified', 'md', 'msg', 'file']) $('#view-' + v).classList.toggle('active', v === which || v === keep)
    $('#viewer').classList.toggle('md-split', state.mdSplit && which !== 'md' && which !== 'msg')
    // a file on its own (but a branch's), or a shelved one: not a changed file to mark viewed or edit
    $('#toolbar').classList.toggle('outside', (which === 'file' && !state.plain) || !!state.shelfShown)
    renderViewButtons()
}

const isShown = (view) => $('#view-' + view).classList.contains('active')

// the object URLs of the images the message view shows: revoked when it shows something else
let messageUrls = []

function showMessage(html, urls = []) {
    for (const u of messageUrls) URL.revokeObjectURL(u)
    messageUrls = urls
    $('#view-msg').innerHTML = html ? `<div class="msg">${html}</div>` : ''
    if (html) showView('msg')
    updateToolbar()
}

function showBinary(f, orig, mod) {
    const {cs} = state
    const size = (c) => (c?.size != null ? `${(c.size / 1024).toFixed(1)} KB` : '')
    if (isImagePath(f.path)) {
        const urls = []
        const src = (blob) => { urls.push(URL.createObjectURL(blob)); return urls.at(-1) }
        const img = (c, label) => c?.blob
            ? `<figure><figcaption>${label} <span class="dim">${size(c)}</span></figcaption><div class="img-box"><img src="${src(c.blob)}" alt=""></div></figure>`
            : `<figure><figcaption>${label}</figcaption><div class="img-box empty dim">none</div></figure>`
        // a folder's image on its own, as a branch's shows one version
        const sides = cs.folder ? [img(mod, esc(f.path))]
            : [img(orig.binary ? orig : null, isLocal(cs) ? esc(localSide('base').name) : short(cs.baseSha) || '∅'),
                img(mod.binary ? mod : null, isLocal(cs) ? esc(localSide('head').name) : short(cs.headSha))]
        showMessage(`<div class="img-diff">${sides.join('')}</div>`, urls)
    } else {
        showMessage(cs.folder ? `Binary file<div class="dim small">${size(mod)}</div>` : `Binary file<div class="dim small">${size(orig) || '∅'} → ${size(mod) || '∅'}</div>`)
    }
}

function diffInfo() {
    if (isShown('md')) {
        const n = state.mdMarks?.length || 0
        return {count: n, prev: state.mdCur > 0, next: state.mdCur < n - 1, cur: state.mdCur ?? -1}
    }
    if (isShown('sbs') && state.sbs) {
        const v = state.sbs
        return {count: v.count, prev: v.canStep(-1), next: v.canStep(1), cur: v.currentIndex()}
    }
    if (isShown('unified') && state.unified) {
        const n = state.unified.getLineChanges()?.length || 0
        return {count: n, prev: uniStepIndex(-1) >= 0, next: uniStepIndex(1) >= 0, cur: state.uniOrigin.from === 'step' ? state.uniCur : -1}
    }
    return {count: 0, prev: false, next: false, cur: -1}
}

// The unified and aligned views (Monaco's diff editor) step as the side-by-side viewer does (sbs.js). Sides: 'L' the
// original editor, 'R' the modified. The unified view shows deleted lines in the modified editor, between its lines (they
// are in the original model, whose editor is hidden there): its caret stays in the modified editor, on the line below a
// deletion, where Monaco's own Go to Next Difference puts it.

const uniInline = () => viewMode() !== 'sbs'
const uniEditor = (side) => side === 'L' ? state.unified.getOriginalEditor() : state.unified.getModifiedEditor()
const uniUserSide = () => !uniInline() && state.lastEditor === state.unified.getOriginalEditor() ? 'L' : 'R'

/** The middle of the 0-based line at `y` px of `ed`'s content, the view zones above a line counted with it. */
function lineAt(ed, y) {
    let lo = 1, hi = ed.getModel().getLineCount()
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (ed.getTopForLineNumber(mid, true) <= y) lo = mid
        else hi = mid - 1
    }
    return lo - 0.5
}

/** The change a step in direction `dir` goes to in the unified or aligned view, or -1 (SideBySideViewer._stepIndex). */
function uniStepIndex(dir) {
    const changes = normalizeChanges(state.unified.getLineChanges())
    if (!changes.length) return -1
    const {from, editor} = state.uniOrigin
    let i
    if (from === 'step') i = state.uniCur + dir
    else if (from === 'caret' && editor.getModel()) {
        i = changeFrom(changes, editor === state.unified.getOriginalEditor() ? 'L' : 'R', editor.getPosition().lineNumber - 1, dir)
    } else {
        const side = uniUserSide(), ed = uniEditor(side), top = ed.getScrollTop()
        i = changeFrom(changes, side, top < 1 && dir > 0 ? -1 : lineAt(ed, top + ed.getLayoutInfo().height / 2), dir)
    }
    return i >= 0 && i < changes.length ? i : -1
}

/** Change `i` of the unified or aligned view in the middle of the view, the caret at its first line (SideBySideViewer.goTo). */
function uniGoTo(i, focus = false) {
    const c = normalizeChanges(state.unified.getLineChanges())[i]
    if (!c) return
    const user = uniUserSide()
    const side = state.uniSide = user
    const ed = uniEditor(side)
    state.uniCur = i
    // the aligned view scrolls its other editor along
    state.uniOrigin.step(() => {
        for (const s of uniInline() ? ['R'] : ['L', 'R']) uniEditor(s).setPosition({lineNumber: caretLine(uniEditor(s), c, s), column: 1})
        ed.setScrollPosition({scrollTop: centredTop(ed, c, side, lineHeight()), scrollLeft: 0})
        if (focus) ed.focus()
    })
}

/** After a step past the file's last difference (or before its first): {dir, hide}, until the next action. */
let stepTip = null

function disarmStep() {
    stepTip?.hide()
    stepTip = null
}

/** Where the tip of a step goes: under the caret's line, else under the button. */
function stepTipPoint(dir) {
    let ed = null
    if (isShown('sbs')) ed = state.sbs.caretEditor
    else if (isShown('unified')) ed = uniEditor(state.uniOrigin.from === 'step' ? state.uniSide : uniUserSide())
    else if (isShown('file')) ed = state.fileEd
    if (ed?.getModel()) return caretPoint(ed)
    const mark = isShown('md') && state.mdMarks?.[state.mdCur]
    if (mark) {
        const r = mark.getBoundingClientRect(), b = mark.closest('.mdp-body').getBoundingClientRect()
        return {x: Math.max(r.left, b.left), y: Math.max(b.top, Math.min(r.bottom, b.bottom - 40))}
    }
    const r = $(dir > 0 ? '#btn-next-diff' : '#btn-prev-diff').getBoundingClientRect()
    return {x: r.left + r.width / 2, y: r.bottom}
}

/**
 * Next (dir 1) or Previous (-1) Difference, as in the IDE: the caret at the difference's first line, in the middle of the
 * view. Past the file's last difference, a tip says to press again, and a second press with nothing else in between
 * opens the next file at its first difference (the previous file at its last).
 */
function stepDiff(dir) {
    // the view still shows the file before
    if ($('#loading-bar').classList.contains('on')) return
    const again = stepTip?.dir === dir
    disarmStep()
    if (again) return stepFile(dir, true)
    const focus = stepFocusQuery.matches
    let moved = false
    if (isShown('md')) {
        const next = state.mdCur + dir
        moved = next >= 0 && next < (state.mdMarks?.length || 0)
        if (moved) markCurrent(next)
    } else if (isShown('sbs')) {
        moved = state.sbs.step(dir, focus)
    } else if (isShown('unified') && state.unified) {
        const i = uniStepIndex(dir)
        moved = i >= 0
        if (moved) uniGoTo(i, focus)
    }
    if (!moved) {
        // a file shown outside the changes has none: the press goes on from the changed file it was opened from
        const more = fileStep(dir) >= 0
        const {x, y} = stepTipPoint(dir)
        stepTip = {dir: more ? dir : 0, hide: pointTip(x, y, more ? `Press again to go to the ${dir > 0 ? 'next' : 'previous'} file` : 'No more differences')}
    }
    updateToolbar()
}

function updateToolbar() {
    if (!shellBuilt) return
    const d = diffInfo()
    const loading = $('#loading-bar').classList.contains('on')
    const first = fileStep(-1) < 0, last = fileStep(1) < 0
    $('#diff-count').textContent = loading || state.plain ? '' : isShown('file') ? 'Not in the changes' : state.tooLarge ? 'Too large to compare'
        : state.fileFailed ? 'Not loaded' : d.count === 0 ? 'No differences' : plural(d.count, 'difference')
    $('#btn-prev-diff').disabled = !d.prev && first
    $('#btn-next-diff').disabled = !d.next && last
    $('#btn-prev-file').disabled = first
    $('#btn-next-file').disabled = last
    $('#st-pos').textContent = d.cur >= 0 && d.count ? `Difference ${d.cur + 1} of ${d.count}` : ''
}

function setLoading(on) {
    $('#loading-bar')?.classList.toggle('on', on)
}

// ⌘S said once what happens to the edits (onKey)
let saveTold = false

function onKey(e) {
    const k = e.key.toLowerCase()
    const mod = e.metaKey || e.ctrlKey
    // ⌘S is never the browser's Save Page here, in a dialog either
    if (mod && !e.altKey && !e.shiftKey && k === 's') e.preventDefault()
    if ($('#dialog').open || state.palette?.isOpen || choosing() || menuKeys) return
    // Find Action (Ctrl/⌘+Shift+A), Go to File (Ctrl/⌘+P, Ctrl/⌘+Shift+O), Search Everywhere (Ctrl/⌘+K)
    if (mod && !e.altKey && (e.shiftKey ? k === 'a' || k === 'o' : k === 'p' || k === 'k')) {
        e.preventDefault()
        return state.palette.open(k === 'a' ? 'actions' : k === 'k' ? 'all' : 'files')
    }
    // Save All, as in the IDE: a folder's edits saved now; elsewhere they are kept as typed, and the browser's Save Page is
    // not what the keys mean here
    if (mod && !e.altKey && !e.shiftKey && k === 's') {
        e.preventDefault()
        if (isLocal(state.cs)) return saveAll()
        if (!saveTold && state.edits?.size) {
            saveTold = true
            toast('Your edits are kept here as you type: commit to push them', 'info', 3000)
        }
        return
    }
    if (e.target.closest?.('input, textarea') && !e.target.closest('.monaco-editor')) return
    // Accept Left or Right Side with the focus off the editors (in them, Monaco runs them: keymap.js)
    const apply = !e.target.closest?.('.monaco-editor') && [APPLY_LEFT, APPLY_RIGHT].find((c) => isAppKey(e, settings.keymap, c))
    if (apply) {
        e.preventDefault()
        return applyDiff(apply === APPLY_LEFT ? 'R' : 'L')
    }
    // Navigate Back and Forward with the focus off the editors (in them, Monaco runs them); ⌘[ is the browser's Back too
    const nav = !e.target.closest?.('.monaco-editor') && [BACK, FORWARD].find((c) => isAppKey(e, settings.keymap, c))
    if (nav) {
        e.preventDefault()
        return goBack(nav === BACK ? -1 : 1)
    }
    // the editor font: Ctrl/⌘ + = − 0 (instead of zooming the page), or Alt+Shift+. / , as in the IDE
    if ((mod && !e.altKey && ['=', '+', '-', '_', '0'].includes(e.key)) || (e.altKey && e.shiftKey && (e.code === 'Period' || e.code === 'Comma'))) {
        e.preventDefault()
        return changeFont(e.key === '0' ? 0 : (e.key === '=' || e.key === '+' || e.code === 'Period') ? 1 : -1)
    }
    // typing in the editable head: only F7 / Shift+F7 and the file keys stay shortcuts
    if (e.key !== 'F7' && !isFileKey(e) && state.editing && ((state.editableFile && e.target.closest?.('.sbs-right, .editor.modified'))
        || (state.editableLeft && e.target.closest?.('.sbs-left, .editor.original')))) return
    if (e.key === 'F7') {
        e.preventDefault()
        // a held key does not go on past the tip into the next file
        if (!(e.repeat && stepTip)) stepDiff(e.shiftKey ? -1 : 1)
    } else if (isFileKey(e)) {
        e.preventDefault()
        stepFile(e.key === 'ArrowRight' ? 1 : -1)
    } else if (k === 'v' && !mod && !e.altKey) {
        const f = currentFile()
        if (f && !isProject(state.cs) && !isLocal(state.cs) && listed(f.path)) { e.preventDefault(); toggleViewed(f, !state.viewed.has(f.path)) }
    } else if (e.key === 'Escape') {
        closeMenu()
        closeDrawer()
    }
}

const glyph = (icon) => `<span class="fi fi-glyph pal-ai">${icon}</span>`

function actionItems() {
    const s = settings
    const f = currentFile()
    const t = state.target
    const A = (label, run, extra = {}) => ({label, run, icon: glyph(extra.ic || icons.gear), ...extra})
    const local = isLocal(state.cs), folder = state.cs?.folder
    const writable = local && editFolders()[0].folder.writable, names = editFolders().map((e) => e.folder.name).join(' and ')
    const to = diffView() ? applyTargets() : {}, revert = !isCompare(state.cs)
    const toggle = (k, label) => A(label, () => changeSetting(k), {toggle: s[k]})
    const options = (k, title, labels) => labels.map(([v, l]) => A(`${title}: ${l}`, () => changeSetting(k, v), {toggle: s[k] === v}))
    return [
        A('Next Difference', () => stepDiff(1), {hint: 'F7', ic: icons.down}),
        A('Previous Difference', () => stepDiff(-1), {hint: '⇧F7', ic: icons.up}),
        A('Next File', () => stepFile(1), {hint: FILE_KEYS[1], ic: icons.right}),
        A('Previous File', () => stepFile(-1), {hint: FILE_KEYS[0], ic: icons.left}),
        f && !isProject(state.cs) && !local && A(state.viewed.has(f.path) ? 'Unmark File as Viewed' : 'Mark File as Viewed', () => toggleViewed(f, !state.viewed.has(f.path)), {hint: 'V', ic: icons.check}),
        A('Side-by-Side Viewer', () => setView('sbs'), {toggle: chosenView() === 'sbs', ic: icons.sideBySide}),
        A('Unified Viewer', () => setView('unified'), {toggle: chosenView() === 'unified', ic: icons.unified}),
        toggle('align', 'Align Changes In Side-by-Side Diff'),
        toggle('syncScroll', 'Synchronize Scrolling'),
        ...options('ignore', 'Ignore Differences', [['none', 'None'], ['trim', 'Trim Whitespaces'], ['all', 'Ignore Whitespaces']]),
        ...options('highlight', 'Highlighting Differences', [['lines', 'Lines'], ['words', 'Words'], ['none', 'None']]),
        toggle('collapseUnchanged', 'Collapse Unchanged Fragments'),
        toggle('wordWrap', 'Soft-Wrap'),
        ...mdModes().map(([mode, label]) => A(`Markdown: ${label}`, () => setMdMode(mode), {toggle: s.mdMode === mode, ic: MD_ICONS[mode], sub: 'how Markdown files show'})),
        state.cs?.commits?.length && A('Show Log', () => showLog(), {ic: icons.log}),
        A('Open Another Pull Request…', () => openPrDialog(), {ic: icons.folder}),
        A('Open Folder…', () => openFolderDialog(), {ic: icons.folder, sub: canWriteFolders() ? 'of this device, to edit' : 'of this device, read-only in this browser'}),
        A(folder ? 'Compare with Folder…' : 'Compare Folders…', () => folder ? compareWithFolder() : compareFoldersDialog(), {ic: icons.sideBySide, sub: folder ? `${folder.name} with another` : 'two of this device'}),
        writable && A('Save All', () => saveAll(), {hint: `${MOD}S`, ic: icons.download, sub: `to ${names}`}),
        local && !editFolders()[0].folder.writable && localEdits().length && A('Download Edited Files', () => downloadEdits(localEdits()), {ic: icons.download, sub: 'a .zip of several'}),
        A('Download for Offline…', () => offlineDialog(), {ic: icons.download}),
        state.cs?.pr && A('View Timeline', () => openTimeline(), {ic: icons.comment}),
        (local ? localEdits().length : state.edits.size) && A(local ? 'Changes…' : 'Commit…', () => openCommitPanel(), {ic: icons.commit, ...local && {sub: 'the files edited here'}}),
        to.R && A(revert ? 'Revert' : 'Accept Left Side', () => applyDiff('R'), {hint: shortcut(s.keymap, APPLY_LEFT), ic: icons.right,
            sub: revert ? 'the difference at the caret, or the lines selected, as it was' : 'into the right side: the difference at the caret, or the lines selected'}),
        to.L && A('Accept Right Side', () => applyDiff('L'), {hint: shortcut(s.keymap, APPLY_RIGHT), ic: icons.left, sub: 'into the left side: the difference at the caret, or the lines selected'}),
        to.R && A('Append Left Side', () => applyDiff('R', {append: true}), {ic: icons.right, sub: 'after the right side\'s lines of the difference at the caret'}),
        to.L && A('Append Right Side', () => applyDiff('L', {append: true}), {ic: icons.left, sub: 'after the left side\'s lines of the difference at the caret'}),
        ...isCompare(state.cs) && f ? compareActions({file: f.path}).filter((it) => !it.disabled).map((it) => A(it.pal, it.action, {ic: it.ic, sub: it.sub})) : [],
        state.where && A('Branches…', () => branchPopup($('#branch')), {ic: icons.branch, sub: state.where.branch}),
        state.where && A('New Branch…', () => newBranchDialog(state.where.branch, shelfHead()), {ic: icons.branch, sub: `from ${state.where.branch}`}),
        isProject(state.cs) && canEditPr() && A('New File…', () => newFileDialog(), {ic: icons.newFile, sub: 'in the folder selected'}),
        state.ready && checkedEdits().length && A('Shelve Changes…', shelveDialog, {ic: icons.shelf, sub: 'the edits checked in the Commit tab'}),
        shelfKey() && A('Shelf', openShelf, {ic: icons.shelf, sub: 'edits put aside'}),
        state.editableFile && A(state.editing ? 'Stop Editing' : 'Edit File', () => setEditing(!state.editing), {ic: icons.pencil}),
        A('Go to Declaration', () => goToDeclaration(), {hint: shortcut(s.keymap, DECLARATION), sub: 'the name at the caret'}),
        A('Back', () => goBack(-1), {hint: shortcut(s.keymap, BACK), ic: icons.left, sub: 'to where you were: the file and the line'}),
        A('Forward', () => goBack(1), {hint: shortcut(s.keymap, FORWARD), ic: icons.right, sub: 'again, after Back'}),
        ...Object.entries(KEYMAPS).map(([k, name]) => A(`Keymap: ${name}`, () => setKeymapSetting(k), {toggle: s.keymap === k, sub: 'editor keys'})),
        A('Increase Font Size', () => changeFont(1), {hint: `${MOD}=`, sub: `editor, now ${fontSize()}px`}),
        A('Decrease Font Size', () => changeFont(-1), {hint: `${MOD}−`}),
        A('Reset Font Size', () => changeFont(0), {hint: `${MOD}0`}),
        A('Expand All', () => state.tree.collapseAll(false), {ic: icons.expand}),
        A('Collapse All', () => state.tree.collapseAll(true), {ic: icons.collapse}),
        A('Show Diff', () => setTab('changes'), {ic: icons.changes}),
        !local && A('Pull Requests', showPrList, {sub: repoName(t), ic: icons.pr}),
        A(isProject(state.cs) ? 'Project' : 'Changed Files', () => { setSidePanel('changes'); openDrawer() }, {ic: isProject(state.cs) ? icons.folder : icons.commit}),
        !local && A(state.cs?.pr ? 'Open PR on GitHub' : isBranch(state.cs) ? 'Open Branch on GitHub' : 'Open on GitHub', () => window.open($('#btn-github').href, '_blank', 'noopener'), {ic: icons.github}),
        ...openOnGitHubItems().map((it) => A(it.label.replace(/<[^>]+>/g, '').replace(/^\s+/, ''), it.action, {ic: icons.external})),
        A('Reload', () => reloadTarget(), {ic: icons.refresh}),
        ...THEMES.map((th) => A(`Theme: ${th.title}`, () => setThemeId(th.id), {toggle: s.theme === th.id, sub: th.dark ? 'dark' : 'light'})),
        A('GitHub Access: Sign In or Token…', tokenDialog, {ic: icons.lock}),
        A('Start Page', () => go(location.pathname), {ic: icons.folder}),
    ].filter(Boolean)
}

function setupPalette() {
    const sources = {
        files: {
            title: 'Files', limit: 8,
            items: () => state.order.map((f) => {
                const parts = f.path.split('/')
                const name = parts.pop()
                return {label: name, sub: parts.join('/'), alt: f.path, icon: fileIcon(f.path), cls: `st-${f.status}`,
                    hint: state.viewed.has(f.path) ? '✓ viewed' : '', run: () => selectFile(f.path)}
            }),
        },
        actions: {title: 'Actions', limit: 8, items: actionItems},
        commits: {
            title: 'Commits', limit: 5,
            items: () => (state.cs?.commits || []).map((c) => ({
                label: subject(c),
                sub: `${short(c.sha)} · ${commitAuthor(c)} · ${formatWhen(commitDate(c))}`,
                alt: c.sha, icon: glyph(icons.commit), run: () => openCommitSpec(c.sha),
            })),
        },
        prs: {
            title: 'Pull Requests', remote: true,
            items: async (q) => isLocal(state.cs) ? [] : (await listPullRequests(state.target.owner, state.target.repo, {state: 'open', text: q})).map((p) => ({
                label: p.title, sub: `#${p.number} · ${p.user || ''}${p.draft ? ' · draft' : ''}`, icon: glyph(icons.pr),
                run: () => navigate(prTarget(p.number)),
            })),
        },
    }
    state.palette = new Palette(sources, {tabs: [
        {key: 'all', title: 'All'}, {key: 'files', title: 'Files'}, {key: 'actions', title: 'Actions'},
        {key: 'commits', title: 'Commits'}, {key: 'prs', title: 'Pull Requests'},
    ]})
    onDoubleShift(() => { if (!$('#app').hidden && !$('#dialog').open) state.palette.toggle() })
    $('#btn-search').onclick = () => state.palette.open()
}

applyThemeCss(themeById(settings.theme))
installTooltips()
// a sandboxed page has no service worker: even reading navigator.serviceWorker throws there
try { navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('No offline app', e)) } catch { /* no offline app here */ }
window.addEventListener('popstate', () => route())
onAppUpdate(() => toast('jetdiff updated', 'info', 24 * 3600e3, {label: 'Reload', run: () => location.reload()}))
if (takeSignInToken()) getViewer().then((me) => toast(`Signed in to GitHub as ${me.login}`)).catch(() => {})
route()
