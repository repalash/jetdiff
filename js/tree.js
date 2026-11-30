import {fileIcon, icons} from './icons.js'
import {baseName, doubleClicks, esc, plural} from './util.js'

const cmp = (a, b) => a.localeCompare(b, undefined, {sensitivity: 'base', numeric: true})

// Chains of single directories are compacted into one row ("tests/e2e"), as in the IDE's Changes view. `lazy`: folders
// whose contents are not read yet (they show, empty, and are not compacted).
function buildTree(files, lazy = new Set()) {
    const root = {name: '', path: '', dirs: new Map(), files: []}
    const dirOf = (parts, n) => {
        let node = root
        for (let i = 0; i < n; i++) {
            const key = parts[i]
            if (!node.dirs.has(key)) node.dirs.set(key, {name: key, path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: []})
            node = node.dirs.get(key)
        }
        return node
    }
    for (const f of files) {
        const parts = f.path.split('/')
        dirOf(parts, parts.length - 1).files.push(f)
    }
    for (const p of lazy) {
        const parts = p.split('/')
        dirOf(parts, parts.length).lazy = true
    }
    const finish = (node) => {
        const dirs = [...node.dirs.values()].map((d) => {
            while (d.files.length === 0 && d.dirs.size === 1 && !d.lazy) {
                const only = [...d.dirs.values()][0]
                d = {...only, name: d.name + '/' + only.name}
            }
            return d
        })
        dirs.forEach(finish)
        node.children = dirs.sort((a, b) => cmp(a.name, b.name))
        node.files.sort((a, b) => cmp(baseName(a.path), baseName(b.path)))
        node.count = node.files.length + dirs.reduce((s, d) => s + d.count, 0)
    }
    finish(root)
    return root
}

function flattenTree(root) {
    const out = []
    const walk = (n) => {
        n.children.forEach(walk)
        out.push(...n.files)
    }
    walk(root)
    return out
}

const ROOT_KEY = '|root'
const dirKey = (d) => d.path + '|' + d.name

// rows drawn above and below those in view: scrolling shows drawn rows while the next ones are drawn
const OVERSCAN = 30

const STATUS_LABEL = {added: 'Added', removed: 'Deleted', modified: 'Modified', renamed: 'Renamed', copied: 'Copied', changed: 'Changed'}

export class FileTree {
    /**
     * `onToggleViewed` adds a Viewed slot to each file; with `checks` the slot is a checkbox (files to include in a
     * commit) and `viewed` means checked. In a project tree (setFiles), `onOpenDir(path)` is told when a folder not read
     * yet opens; `onContext(event, {file} | {dir})` of a right click on a row, true when it showed a menu.
     */
    constructor(el, {onSelect, onOpen = null, onToggleViewed = null, onOpenDir = null, onContext = null, checks = false, rootLabel = ''}) {
        this.el = el
        this.onSelect = onSelect
        this.onOpen = onOpen
        this.onToggleViewed = onToggleViewed
        this.onOpenDir = onOpenDir
        this.checks = checks
        this.rootLabel = this.label = rootLabel
        this.edited = new Set() // edited here and not committed yet
        this.collapsed = new Set()
        this.project = false // all the files of a branch or a folder: folders start closed, no Viewed slots
        this.marks = true // a change's Viewed slot
        this.opened = new Set() // the folders open in a project tree
        this.lazy = new Set() // the folders not read yet
        this.loading = new Set() // those being read
        this.selected = null
        this.selectedDir = null // the folder row selected last (a project tree's New File goes there)
        this.viewed = new Set()
        this.files = new Map() // path -> file
        this.rows = new Map() // path -> its row, for the files drawn
        // only the rows in view are drawn (a compare of two big folders lists tens of thousands): `list` holds them all
        this.list = []
        this.at = new Map() // a file's path, or a folder's key, -> its index in `list`
        this.span = null // the rows drawn: [first, end)
        el.addEventListener('scroll', () => this._paint(), {passive: true})
        new ResizeObserver(() => this._paint(true)).observe(el)
        const isDouble = doubleClicks()
        el.addEventListener('click', (e) => {
            const row = e.target.closest('.tr')
            if (!row) return
            if (e.target.closest('.tvd') && this.onToggleViewed) {
                e.stopPropagation()
                return this.onToggleViewed(row.dataset.file)
            }
            if (row.dataset.dir !== undefined) {
                const key = row.dataset.dir
                this._setOpen(key, !this._isOpen(key))
                if (this.project) {
                    this.selectedDir = key.split('|')[0]
                    this.selected = null
                }
                this.render()
                const path = key.split('|')[0]
                if (this._isOpen(key) && this.lazy.has(path) && !this.loading.has(path)) {
                    this.loading.add(path)
                    this.render()
                    this.onOpenDir?.(path)
                }
            } else if (row.dataset.file) {
                const path = row.dataset.file
                if (isDouble(path) && this.onOpen) this.onOpen(path)
                else this.onSelect(path)
            }
        })
        el.addEventListener('contextmenu', (e) => {
            const row = e.target.closest('.tr')
            if (!row || !onContext || !(row.dataset.file || row.dataset.dir)) return
            if (onContext(e, row.dataset.file ? {file: row.dataset.file} : {dir: row.dataset.dir.split('|')[0]})) e.preventDefault()
        })
    }

    /**
     * `project`: the files are all those of a branch or a folder (`label` names its root), `lazy` the folders not read
     * yet; else they are changes, with Viewed slots unless `marks` is false.
     */
    setFiles(files, {project = false, lazy = [], label = this.rootLabel, marks = true} = {}) {
        if (project !== this.project) this.selectedDir = null
        this.project = project
        this.marks = marks
        this.label = label
        this.input = files
        this.lazy = new Set(lazy)
        this.loading = new Set([...this.loading].filter((p) => this.lazy.has(p)))
        this._build()
    }

    /** The folder `dir` could not be read: it closes, to be read when it opens again. */
    folderFailed(dir) {
        this.loading.delete(dir)
        for (const k of [...this.opened]) if (k.split('|')[0] === dir) this.opened.delete(k)
        this.render()
    }

    _build() {
        this.root = buildTree(this.input, this.lazy)
        this.order = flattenTree(this.root)
        this.files = new Map(this.order.map((f) => [f.path, f]))
        this.render()
    }

    _isOpen(key) {
        return this.project && key !== ROOT_KEY ? this.opened.has(key) : !this.collapsed.has(key)
    }

    _setOpen(key, open) {
        if (this.project && key !== ROOT_KEY) open ? this.opened.add(key) : this.opened.delete(key)
        else open ? this.collapsed.delete(key) : this.collapsed.add(key)
    }

    /** Opens the folders down to `path` (a file's, or a folder's own with `self`); true if one was closed. */
    _openTo(path, self = false) {
        let opened = false
        if (this.collapsed.delete(ROOT_KEY)) opened = true
        for (let node = this.root; node;) {
            const d = node.children.find((c) => path.startsWith(c.path + '/') || (self && path === c.path))
            if (!d) break
            if (!this._isOpen(dirKey(d))) {
                this._setOpen(dirKey(d), true)
                opened = true
            }
            node = d
        }
        return opened
    }

    /** Selects the folder `path`, open, with the folders above it. */
    selectDir(path) {
        this.selected = null
        this.selectedDir = path
        this._openTo(path, true)
        this.render()
        this._reveal(this.list.findIndex((r) => r.key && r.key !== ROOT_KEY && r.key.split('|')[0] === path))
    }

    /** Whether `path` is a folder of the tree (one not read yet too). */
    hasDir(path) {
        for (let node = this.root; node;) {
            const d = node.children.find((c) => path === c.path || path.startsWith(c.path + '/'))
            if (!d || d.path === path) return !!d
            node = d
        }
        return false
    }

    /** Stops rendering until the next setFiles (the owner shows its own message in the element). */
    clear() {
        this.root = null
        this.order = []
        this.rows = new Map()
        this.list = []
        this.at = new Map()
        this.span = null
    }

    setEdited(paths) {
        const before = this.edited
        this.edited = new Set(paths)
        this._update(before, this.edited)
    }

    /** `viewed` is copied: the owner may change its set and pass it again. */
    setViewed(viewed) {
        const before = this.viewed
        this.viewed = new Set(viewed)
        this._update(before, this.viewed)
    }

    select(path) {
        const before = this.selected
        this.selected = path
        let opened = false
        if (this.project) {
            opened = !!this.root && path != null && this._openTo(path)
            // the folder row selected before is not any more
            if (this.selectedDir !== null) {
                this.selectedDir = null
                opened = true
            }
        } else {
            for (const key of [...this.collapsed]) {
                const dir = key.split('|')[0]
                if (key === ROOT_KEY || path?.startsWith(dir + '/')) {
                    this.collapsed.delete(key)
                    opened = true
                }
            }
        }
        // a folder opened for it: its rows are new
        if (opened) this.render()
        else this._update(new Set([before]), new Set([path]))
        this._reveal(this.at.get(path))
    }

    /** Draws again the rows of the files in one of the two sets and not the other (a selection, a mark). */
    _update(a, b) {
        if (!this.root) return
        for (const p of new Set([...a, ...b])) {
            if (a.has(p) === b.has(p)) continue
            const row = this.rows.get(p)
            if (!row) continue
            const t = document.createElement('template')
            t.innerHTML = this._fileRow(this.files.get(p), row.style.getPropertyValue('--d'))
            const fresh = t.content.firstElementChild
            row.replaceWith(fresh)
            this.rows.set(p, fresh)
        }
    }

    collapseAll(collapse) {
        this.collapsed.clear()
        this.opened.clear()
        // a project tree opens the folders read only: one not read yet is read when opened by hand
        const walk = (n) => n.children.forEach((d) => {
            if (this.project ? !collapse && !d.lazy : collapse) (this.project ? this.opened : this.collapsed).add(dirKey(d))
            walk(d)
        })
        walk(this.root)
        this.render()
    }

    _fileRow(f, depth) {
        const viewed = this.viewed.has(f.path)
        const title = this.project ? `${f.path}${f.status === 'added' ? '  (new file)' : ''}`
            : `${STATUS_LABEL[f.status] || f.status}: ${f.prevPath ? f.prevPath + ' → ' : ''}${f.path}${f.additions == null && f.deletions == null ? '' : `  (+${f.additions ?? '?'} −${f.deletions ?? '?'})`}`
        const slot = !this.onToggleViewed || this.project || !this.marks ? ''
            : this.checks ? `<span class="tvd tck" title="${viewed ? 'Included in the commit' : 'Not included'}"><i class="tvd-box">${viewed ? icons.check : ''}</i></span>`
                : `<span class="tvd" title="${viewed ? 'Viewed: click to unmark' : 'Mark as viewed'}"><i class="tvd-dot"></i><i class="tvd-box">${viewed ? icons.check : ''}</i></span>`
        const edited = this.edited.has(f.path)
        return `<div class="tr tr-file st-${esc(f.status)}${f.path === this.selected ? ' sel' : ''}${viewed ? ' viewed' : ''}${edited ? ' edited' : ''}" data-file="${esc(f.path)}" style="--d:${depth}" title="${esc(title)}${edited ? ' · edited here, not committed' : ''}">
                    <span class="tw"></span>${this.checks ? slot : ''}${fileIcon(f.path)}<span class="tn">${esc(baseName(f.path))}</span>${edited ? '<span class="ted" title="Edited here, not committed"></span>' : ''}${this.checks ? '' : slot}
                </div>`
    }

    /** Lists the tree's rows again: for new files or folders opened or closed (a selection or a mark changes its rows only). */
    render() {
        if (!this.root) return
        const list = []
        const walk = (node, depth) => {
            for (const d of node.children) {
                const key = dirKey(d)
                const open = this._isOpen(key)
                list.push({key, label: d.name, depth, count: d.count, open})
                if (open && this.loading.has(d.path)) list.push({wait: true, depth: depth + 1})
                if (open) walk(d, depth + 1)
            }
            for (const f of node.files) list.push({f, depth})
        }
        const rootOpen = this._isOpen(ROOT_KEY)
        list.push({key: ROOT_KEY, label: this.label, depth: 0, count: this.root.count, open: rootOpen})
        if (rootOpen) walk(this.root, 1)
        this.list = list
        this.at = new Map(list.map((r, i) => [r.f ? r.f.path : r.key, i]))
        if (!this.win?.isConnected) {
            this.el.innerHTML = '<div class="tree-rows"><div class="tree-win"></div></div>'
            this.sizer = this.el.firstElementChild
            this.win = this.sizer.firstElementChild
        }
        this._paint(true)
    }

    /** Draws the rows in view (`force`: even when they are those drawn already). */
    _paint(force = false) {
        if (!this.root || !this.win?.isConnected) return
        this.rowH = parseFloat(getComputedStyle(this.el).getPropertyValue('--row')) || 24
        const h = this.rowH, n = this.list.length
        // a tree not shown yet (a closed drawer, another tab) draws a window's height of rows: the observer draws it again
        const view = this.el.clientHeight || innerHeight, top = this.el.scrollTop
        const first = Math.max(0, Math.floor(top / h) - OVERSCAN), end = Math.min(n, Math.ceil((top + view) / h) + OVERSCAN)
        if (!force && this.span?.[0] === first && this.span[1] === end) return
        this.span = [first, end]
        this.sizer.style.height = `${n * h}px`
        this.win.style.top = `${first * h}px`
        this.win.innerHTML = this.list.slice(first, end).map((r) => this._rowHtml(r)).join('')
        this.rows = new Map([...this.win.querySelectorAll('.tr-file')].map((r) => [r.dataset.file, r]))
    }

    /** Scrolls the row at index `i` into view, at the nearest edge. */
    _reveal(i) {
        if (i == null || i < 0) return
        const h = this.rowH || 24, top = i * h, el = this.el
        if (top < el.scrollTop) el.scrollTop = top
        else if (top + h > el.scrollTop + el.clientHeight) el.scrollTop = top + h - el.clientHeight
        this._paint()
    }

    _rowHtml(r) {
        if (r.f) return this._fileRow(r.f, r.depth)
        if (r.wait) return `<div class="tr tr-wait dim" style="--d:${r.depth}"><span class="tw"></span>Loading…</div>`
        // a project tree's folders show no count: one not read yet has none
        const {key, label, depth, count, open} = r
        return `<div class="tr tr-dir${this.project && key.split('|')[0] === this.selectedDir && key !== ROOT_KEY ? ' sel' : ''}" data-dir="${esc(key)}" style="--d:${depth}">
                <span class="tw">${open ? icons.chevronDown : icons.chevronRight}</span>
                <span class="fi fi-glyph fi-folder">${icons.folder}</span>
                ${label ? `<span class="tn">${esc(label)}</span>` : ''}${this.project ? '' : `<span class="tc">${plural(count, 'file')}</span>`}
            </div>`
    }
}
