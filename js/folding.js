// Collapse Unchanged Fragments in the side-by-side viewer (sbs.js), as IntelliJ's diff does it (FoldingModelSupport,
// which SimpleDiffViewer installs on its two editors): the unchanged lines between changes fold past 4 lines of context
// around each change, in both editors together; a fold shows as one line with a wave across it (DiffLineSeparatorRenderer),
// joined over the divider. A click expands it to the fold nested in it (8 lines of context, then 16, then none), and a
// caret moved into one (Go to Line, Find, a declaration) expands it.
//
// Monaco hides the lines of a fold (the hidden areas its own diff editor folds unchanged regions with) and shows a view
// zone of one line in their place. The folds' lines are tracked through edits with decorations, as IntelliJ's fold
// regions are range markers: the zones stay on their lines, and the expanded folds stay expanded when the changes are
// computed again.

const RANGE = 4 // TextDiffSettings' CONTEXT_RANGE, as it is by default
const SHIFTS = [RANGE, RANGE * 2, RANGE * 4] // FoldingModelSupport.getRangeShift: the context of each level of folds
const MIN_LINES = 2 // FoldingBuilderBase.createBlock: a shorter run is not folded

/** The 0-based half-open lines [s, e) of a side that a fold with that context leaves, or null when too few. */
function foldLines(s, e, n) {
    s = Math.min(Math.max(s, 0), n)
    e = Math.min(Math.max(e, 0), n)
    return e - s >= MIN_LINES ? [s, e] : null
}

/**
 * The unchanged runs around the changes ({l0, l1, r0, r1}, 0-based half-open), as FoldingBuilderBase builds them:
 * groups of blocks, one per level of context and outermost first, each with the lines it folds on each side ({L, R}:
 * [s, e] or null).
 */
export function foldGroups(changes, nL, nR) {
    const groups = []
    const add = (sL, eL, sR, eR) => {
        const blocks = []
        for (const k of SHIFTS) {
            const L = foldLines(sL + k, eL - k, nL), R = foldLines(sR + k, eR - k, nR)
            if (L || R) blocks.push({L, R, expanded: false, ids: {L: null, R: null}})
        }
        if (blocks.length) groups.push(blocks)
    }
    let l = -Infinity, r = -Infinity
    for (const c of changes) {
        add(l, c.l0, r, c.r0)
        l = c.l1
        r = c.r1
    }
    add(l, Infinity, r, Infinity)
    return groups
}

export class UnchangedFolds {
    /** `eds`: {L, R}, the two editors; `onChange()`: the folds changed (expanded, collapsed, installed). */
    constructor(monaco, eds, onChange = () => {}) {
        this.monaco = monaco
        this.eds = eds
        this.onChange = onChange
        this.groups = []
        this.zones = {L: [], R: []}
        this.folds = {L: null, R: null} // the folds shown, worked out again after an edit (_shown)
        this.hover = null // the block under the pointer
        this.lineHeight = 20
        this.busy = false
        const flush = monaco.editor.CursorChangeReason.ContentFlush
        const {CONTENT_VIEW_ZONE, GUTTER_VIEW_ZONE} = monaco.editor.MouseTargetType
        // a zone's block under the pointer: the editors tell which zone it is over (its nodes are under the lines' layer)
        const blockAt = (side, e) => (e.target?.type === CONTENT_VIEW_ZONE || e.target?.type === GUTTER_VIEW_ZONE)
            && this.zones[side].find((z) => z.id === e.target.detail.viewZoneId)?.block || null
        // where a press started: a click (or a tap, not a drag that scrolls) on a fold expands it, as IntelliJ's mouseClicked
        // (Monaco tells of no press on a zone by touch, only of its end)
        let down = null
        const press = (e) => { down = e.button === 0 ? {x: e.clientX, y: e.clientY} : null }
        for (const side of ['L', 'R']) eds[side].getContainerDomNode().addEventListener('pointerdown', press, true)
        this.disposables = ['L', 'R'].flatMap((side) => [
            eds[side].onDidChangeCursorPosition((e) => {
                if (!this.busy && e.reason !== flush) this.reveal(side, e.position.lineNumber - 1)
            }),
            eds[side].onDidChangeModelContent(() => { this.folds[side] = null }),
            eds[side].onMouseMove((e) => this.setHover(blockAt(side, e))),
            eds[side].onMouseLeave(() => this.setHover(null)),
            eds[side].onMouseUp((e) => {
                const block = blockAt(side, e), {clientX, clientY} = e.event.browserEvent
                if (block && down && Math.abs(clientX - down.x) + Math.abs(clientY - down.y) < 10) this.expand(block)
                down = null
            }),
        ])
    }

    get active() { return this.groups.length > 0 }

    setLineHeight(lh) {
        this.lineHeight = lh
        this.folds = {L: null, R: null}
    }

    /**
     * Folds the unchanged runs around `changes`, all collapsed, or with `keep` as they were (IntelliJ's FoldingCache: a
     * new fold inside one that was collapsed is collapsed, inside one expanded, expanded); none for no changes (Monaco
     * cannot hide all of a file's lines, where IntelliJ shows the wave alone).
     */
    install(changes, keep = false) {
        const states = keep && this.active ? {L: this._states('L'), R: this._states('R')} : null
        const nL = this.eds.L.getModel().getLineCount(), nR = this.eds.R.getModel().getLineCount()
        const groups = changes.length ? foldGroups(changes, nL, nR) : []
        if (states) {
            const at = {L: 0, R: 0}
            for (const g of groups) for (const b of g) b.expanded = this._wasExpanded(states, at, b)
        }
        this._keepCarets(groups)
        this._set(groups)
    }

    /**
     * Folds exactly the lines `ranges` ([{L: [s, e], R: [s, e]}], 0-based half-open, a side null for none) for good: the
     * lines of a file that are not known (a patch's sides, which show only its hunks), which no click or caret
     * expands, saying `title` on hover. Their lines then follow edits as other folds' do.
     */
    installFixed(ranges, title = '') {
        this._set(ranges.map((r) => [{L: r.L, R: r.R, expanded: false, fixed: true, title, ids: {L: null, R: null}}]))
    }

    /** No folds: the lines all shown. */
    clear() {
        if (this.active) this._set([])
    }

    /** Expands a block: the next one nested in it (more context) shows, as a click on IntelliJ's fold does. */
    expand(block) {
        if (block.expanded || block.fixed) return
        block.expanded = true
        this._apply()
    }

    /** Expands the folds that hide 0-based line `line` of `side`, as an editor expands the fold a caret goes into. */
    reveal(side, line) {
        const fold = this.foldAt(side, line)
        if (!fold || fold.block.fixed) return false
        for (const b of fold.group) if (b.ids[side] && this._has(b, side, line)) b.expanded = true
        this._apply()
        return true
    }

    /** The fold of `side` that hides 0-based line `line`: {s, e, block, group}, or null. */
    foldAt(side, line) {
        const f = this.shown(side)
        let lo = 0, hi = f.length - 1
        while (lo <= hi) {
            const mid = (lo + hi) >> 1
            if (f[mid].e <= line) lo = mid + 1
            else if (f[mid].s > line) hi = mid - 1
            else return f[mid]
        }
        return null
    }

    /**
     * The folds shown on `side`, in order, at their lines now: [{s, e, top, block, group}], `top` the zone's in the
     * content, with the line height `lineHeight`.
     */
    shown(side) {
        if (this.folds[side]) return this.folds[side]
        const model = this.eds[side].getModel(), lh = this.lineHeight
        const out = []
        let hidden = 0
        for (const group of this.groups) {
            const block = group.find((b) => b.ids[side] && !b.expanded)
            const r = block && model.getDecorationRange(block.ids[side])
            // a fold hides two lines at least, but one of the lines not known may be alone
            if (!r || r.endLineNumber < r.startLineNumber + (block.fixed ? 0 : 1)) continue
            const s = r.startLineNumber - 1, e = r.endLineNumber
            out.push({s, e, top: s * lh - hidden, block, group})
            hidden += (e - s - 1) * lh
        }
        return (this.folds[side] = out)
    }

    /** The y of fractional 0-based line `x` of `side` in its content: a line in a fold is at its part of the zone. */
    lineToY(side, x) {
        const lh = this.lineHeight, f = this.shown(side)
        if (!f.length) return x * lh
        let lo = 0, hi = f.length
        while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (f[mid].s <= x) lo = mid + 1
            else hi = mid
        }
        const p = f[lo - 1]
        if (!p) return x * lh
        if (x < p.e) return p.top + (x - p.s) / (p.e - p.s) * lh
        return p.top + lh + (x - p.e) * lh
    }

    /** The fractional 0-based line of `side` at `y` in its content (lineToY's inverse). */
    yToLine(side, y) {
        const lh = this.lineHeight, f = this.shown(side)
        let lo = 0, hi = f.length
        while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (f[mid].top <= y) lo = mid + 1
            else hi = mid
        }
        const p = f[lo - 1]
        if (!p) return y / lh
        if (y < p.top + lh) return p.s + (y - p.top) / lh * (p.e - p.s)
        return p.e + (y - p.top - lh) / lh
    }

    /** Sets the hovered block (its waves drawn bolder on both sides, as IntelliJ's). */
    setHover(block) {
        if (block?.fixed) block = null
        if (block === this.hover) return
        this.hover = block
        for (const side of ['L', 'R']) {
            this.eds[side].getContainerDomNode().classList.toggle('jd-fold-hover', !!block)
            for (const z of this.zones[side]) for (const n of z.nodes) n.classList.toggle('hover', z.block === block)
        }
        this.onChange()
    }

    dispose() {
        this.disposables.forEach((d) => d.dispose())
    }

    _has(b, side, line) {
        const r = this.eds[side].getModel().getDecorationRange(b.ids[side])
        return r && r.startLineNumber - 1 <= line && line < r.endLineNumber
    }

    /**
     * FoldingModelSupport's runBatchFoldingOperationDoNotCollapseCaret: in the editor with the focus, the folds around
     * the caret stay expanded.
     */
    _keepCarets(groups) {
        for (const side of ['L', 'R']) {
            const ed = this.eds[side]
            if (!ed.hasTextFocus()) continue
            const line = ed.getPosition().lineNumber - 1
            for (const g of groups) for (const b of g) if (!b.fixed && b[side] && b[side][0] <= line && line < b[side][1]) b.expanded = true
        }
    }

    /** Puts `groups` in place of the folds: their decorations, the hidden lines and the zones. */
    _set(groups) {
        for (const side of ['L', 'R']) {
            // a model let go of (disposed) took its decorations along
            const model = this.eds[side].getModel()
            if (!model) continue
            const old = this.groups.flatMap((g) => g.map((b) => b.ids[side]).filter(Boolean))
            const blocks = groups.flat().filter((b) => b[side])
            const ids = model.deltaDecorations(old, blocks.map((b) => ({
                range: new this.monaco.Range(b[side][0] + 1, 1, b[side][1], model.getLineMaxColumn(b[side][1])),
                options: {description: 'jd-unchanged-fold', stickiness: this.monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges},
            })))
            blocks.forEach((b, i) => { b.ids[side] = ids[i] })
        }
        this.groups = groups
        this.hover = null
        this._apply()
    }

    /** Hides the lines of the folds collapsed, with a zone in place of each. */
    _apply() {
        this.busy = true
        try {
            for (const side of ['L', 'R']) {
                this.folds[side] = null
                const ed = this.eds[side], model = ed.getModel()
                if (!model) continue
                const folds = this.shown(side)
                ed.setHiddenAreas(folds.map((f) => new this.monaco.Range(f.s + 1, 1, f.e, 1)), this)
                ed.changeViewZones((acc) => {
                    for (const z of this.zones[side]) acc.removeZone(z.id)
                    this.zones[side] = folds.map((f) => this._zone(acc, side, model, f.block))
                })
            }
        } finally {
            this.busy = false
        }
        this.onChange()
    }

    _zone(acc, side, model, block) {
        const node = document.createElement('div'), margin = document.createElement('div')
        node.className = margin.className = 'sbs-fold' + (block === this.hover ? ' hover' : '') + (block.fixed ? ' fixed' : '')
        margin.classList.add('sbs-fold-margin')
        if (block.title) node.title = margin.title = block.title
        const id = block.ids[side]
        const zone = {
            // after the line before the fold, wherever an edit moved it
            get afterLineNumber() { return (model.getDecorationRange(id)?.startLineNumber || 1) - 1 },
            heightInLines: 1,
            // the line after it is hidden, which hides a zone otherwise
            showInHiddenAreas: true,
            domNode: node,
            marginDomNode: margin,
        }
        return {id: acc.addZone(zone), nodes: [node, margin], block}
    }

    /** Each group's outermost expanded and outermost collapsed lines on `side`, now (collectFoldedGroupsStates). */
    _states(side) {
        const model = this.eds[side].getModel()
        const out = []
        for (const g of this.groups) {
            let expanded = null, collapsed = null
            for (const b of g) {
                const r = b.ids[side] && model.getDecorationRange(b.ids[side])
                if (!r || r.endLineNumber <= r.startLineNumber) continue
                const lines = [r.startLineNumber - 1, r.endLineNumber]
                if (!b.expanded) { collapsed = lines; break }
                expanded ??= lines
            }
            if (expanded || collapsed) out.push({expanded, collapsed})
        }
        return out
    }

    /** ExpandSuggester.isExpanded: what the states say of a new block, collapsed when they disagree or say nothing. */
    _wasExpanded(states, at, block) {
        let state = null
        for (const side of ['L', 'R']) {
            const lines = block[side]
            if (!lines) continue
            const was = this._stateOf(states[side], at, side, lines)
            if (!was) continue
            const [s, e] = lines
            const within = (r) => r && r[0] <= s && e <= r[1]
            const expanded = within(was.collapsed) ? false : within(was.expanded) ? true : null
            if (expanded === null) continue
            if (state !== null && state !== expanded) return false
            state = expanded
        }
        return state ?? false
    }

    /** ExpandSuggester.getCachedState: the group state whose lines hold [s, e), going on from where the last one was. */
    _stateOf(list, at, side, [s, e]) {
        for (; at[side] < list.length; at[side]++) {
            const st = list[at[side]], r = st.expanded || st.collapsed
            if (r[1] <= s) continue
            if (r[0] <= s && e <= r[1]) return st
            if (r[0] >= s) return null
        }
        return null
    }
}
