import {DIFF_COLORS, diffFill, EDITOR_COLORS, fullWidthSelection, HOVER} from './editor.js'
import {caretLine, centredTop, changeFrom, normalizeChanges, StepOrigin} from './steps.js'
import {appendKey} from './apply.js'
import {pointTip} from './tooltip.js'
import {UnchangedFolds} from './folding.js'

// IntelliJ's diff icons (expui/diff arrow@14x14, arrowRight@14x14, arrowLeftDown@14x14, arrowRightDown@14x14), drawn on
// a 14px box: «, », and Append's arrows that turn down under the other side's lines
const ICONS = {
    L: new Path2D('M6.5 2.5L2 7L6.5 11.5M11.5 2.5L7 7L11.5 11.5'),
    R: new Path2D('M7.5 11.5L12 7L7.5 2.5M2.5 11.5L7 7L2.5 2.5'),
    appendL: new Path2D('M2.5 4.5V11.5H9.5M5.5 1.5V8.5H12.5'),
    appendR: new Path2D('M11.5 4.5V11.5H4.5M8.5 1.5V8.5H1.5'),
}
// an icon's box, the gutter column it takes beside the line numbers of the side it applies from (as IntelliJ's editor
// gutter shows it, between the text and the numbers), and how far from its middle a touch still hits it
const ARROW = 14, ICON_COL = 18, TOUCH_HIT = 16
// DiffLineSeparatorRenderer's wave across a fold of unchanged lines: a quarter of its period (the divider's 30px / 6), its
// half height, and the gap it keeps for antialiasing
const STEP = 5, WAVE_H = 3, WAVE_GAP = 1, PERIOD = 4 * STEP

/** Maps a fractional 0-based line position from one side to the other through the changes, piecewise linearly. */
function mapPosition(changes, x, fromLeft) {
    let offset = 0
    for (const c of changes) {
        const a0 = fromLeft ? c.l0 : c.r0, a1 = fromLeft ? c.l1 : c.r1
        const b0 = fromLeft ? c.r0 : c.l0, b1 = fromLeft ? c.r1 : c.l1
        if (x < a0) return x + (b0 - a0)
        if (x < a1) return b0 + (x - a0) * (b1 - b0) / (a1 - a0)
        offset = b1 - a1
    }
    return x + offset
}

export class SideBySideViewer {
    constructor(container, monaco, {fontSize = 13, lineHeight = 20, fontFamily} = {}) {
        this.monaco = monaco
        this.changes = []
        this.lineHeight = lineHeight
        this.fontSize = fontSize
        this.fontFamily = fontFamily
        this.expect = {L: null, R: null}
        this.cur = -1
        this.onMove = null // scrolled, or the caret moved
        this.syncScroll = true
        this.highlight = 'words' // 'words' | 'lines' | 'none', as in the IDE's "Highlighting Differences"
        this.targets = {L: false, R: false} // the editable sides, which the arrows apply changes to
        this.titles = {L: '', R: ''} // what an arrow into each side says
        this.onApply = null // (change index, side applied to, append)
        this.hover = null // the arrow under the pointer: {i, to}
        this.collapse = false // Collapse Unchanged Fragments
        this.unknown = null // the lines not known, folded for good (setUnknownLines)

        container.innerHTML = `
            <div class="sbs">
                <div class="sbs-head">
                    <div class="sbs-head-left"></div>
                    <div class="sbs-head-right"></div>
                </div>
                <div class="sbs-body">
                    <div class="sbs-ed sbs-left"></div>
                    <canvas class="sbs-divider"></canvas>
                    <div class="sbs-ed sbs-right"></div>
                </div>
            </div>`
        this.root = container.firstElementChild
        this.root.style.setProperty('--jd-lh', lineHeight + 'px')
        this.headLeft = this.root.querySelector('.sbs-head-left')
        this.headRight = this.root.querySelector('.sbs-head-right')
        this.canvas = this.root.querySelector('.sbs-divider')
        this.ctx = this.canvas.getContext('2d')

        const common = {
            readOnly: true,
            domReadOnly: true,
            lineNumbers: 'off',
            glyphMargin: false,
            folding: false,
            lineDecorationsWidth: 14,
            lineNumbersMinChars: 0,
            minimap: {enabled: false},
            scrollBeyondLastLine: false,
            renderLineHighlight: 'none',
            roundedSelection: false,
            fontFamily,
            fontSize,
            lineHeight,
            fontLigatures: false,
            overviewRulerBorder: false,
            hideCursorInOverviewRuler: true,
            contextmenu: false,
            occurrencesHighlight: 'off',
            selectionHighlight: false,
            renderWhitespace: 'none',
            guides: {indentation: false, bracketPairs: false},
            stickyScroll: {enabled: false},
            matchBrackets: 'never',
            unicodeHighlight: {ambiguousCharacters: false, invisibleCharacters: false},
            automaticLayout: true,
            wordWrap: 'off',
            links: false,
            hover: HOVER,
            codeLens: false,
            quickSuggestions: false,
            renderValidationDecorations: 'off',
            cursorBlinking: 'solid',
            fixedOverflowWidgets: true,
        }
        const scrollbar = {horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false, useShadows: false}
        this.left = monaco.editor.create(this.root.querySelector('.sbs-left'), {
            ...common,
            overviewRulerLanes: 0,
            scrollbar: {...scrollbar, vertical: 'hidden', verticalScrollbarSize: 0},
        })
        this.right = monaco.editor.create(this.root.querySelector('.sbs-right'), {
            ...common,
            lineDecorationsWidth: 4, // the IDE starts the right side's text just after the divider
            overviewRulerLanes: 1,
            scrollbar: {...scrollbar, vertical: 'auto', verticalScrollbarSize: 12},
        })
        this.disposables = []
        for (const side of ['L', 'R']) {
            const ed = this._ed(side)
            fullWidthSelection(monaco, ed)
            this.disposables.push(
                ed.onDidFocusEditorWidget(() => { this.lastFocused = ed; this._requestDraw() }),
                // Monaco tells of the blur a moment after the other side took the focus
                ed.onDidBlurEditorWidget(() => this._requestDraw()),
                ed.onDidScrollChange((e) => this._scrolled(side, e)),
                ed.onDidLayoutChange(() => this.draw()),
                // the caret row's line number is brighter, as in the IDE
                ed.onDidChangeCursorPosition(() => this._requestDraw()),
            )
        }
        this.origin = new StepOrigin(monaco, [this.left, this.right], () => { this._requestDraw(); this.onMove?.() })
        this.folds = new UnchangedFolds(monaco, {L: this.left, R: this.right}, () => this._requestDraw())
        this.folds.setLineHeight(lineHeight)
        this.decoL = this.left.createDecorationsCollection()
        this.decoR = this.right.createDecorationsCollection()
        this.resizeObs = new ResizeObserver(() => this.draw())
        this.resizeObs.observe(this.canvas)
        this.mod = appendKey(() => this._requestDraw())
        this._arrowEvents()
    }

    /**
     * The divider's pointer events: an arrow's hover (with a tip, as IntelliJ's) and a click or a tap that applies; a
     * fold's row, which expands it as its line in the editors does.
     */
    _arrowEvents() {
        const cv = this.canvas
        let timer = 0, hideTip = null
        const unhover = () => {
            clearTimeout(timer)
            hideTip?.()
            hideTip = null
            if (!this.hover) return
            this.hover = null
            this._requestDraw()
        }
        cv.addEventListener('pointermove', (e) => {
            const hit = this._arrowAt(e.offsetX, e.offsetY, e.pointerType !== 'mouse')
            const fold = hit ? null : this._foldAt(e.offsetX, e.offsetY)
            this.folds.setHover(fold?.block ?? null)
            cv.style.cursor = hit || (fold && !fold.block.fixed) ? 'pointer' : ''
            if (hit?.i === this.hover?.i && hit?.to === this.hover?.to) return
            unhover()
            if (!hit) return
            this.hover = hit
            this._requestDraw()
            if (e.pointerType !== 'mouse') return
            timer = setTimeout(() => {
                const r = cv.getBoundingClientRect()
                hideTip = pointTip(r.left + hit.x, r.top + hit.y + ARROW / 2, this._title(hit))
            }, 300)
        })
        cv.addEventListener('pointerleave', () => {
            unhover()
            this.folds.setHover(null)
            cv.style.cursor = ''
        })
        cv.addEventListener('click', (e) => {
            const hit = this._arrowAt(e.offsetX, e.offsetY, e.pointerType && e.pointerType !== 'mouse')
            const fold = hit ? null : this._foldAt(e.offsetX, e.offsetY)
            unhover()
            cv.style.cursor = ''
            if (fold) return this.folds.expand(fold.block)
            if (!hit) return
            this.onApply?.(hit.i, hit.to, (e.ctrlKey || e.metaKey) && this.changes[hit.i].type === 'mod')
        })
    }

    /** The fold whose row of the divider is at (x, y): the left side's on its half, the right's on the other. */
    _foldAt(x, y) {
        if (!this.folds.active) return null
        const side = x < this.leftW + this.curveW / 2 ? 'L' : 'R'
        const line = this.folds.yToLine(side, y + this._ed(side).getScrollTop())
        return this.folds.foldAt(side, Math.floor(line))
    }

    _title({i, to}) {
        return this.mod.held() && this.changes[i]?.type === 'mod' ? 'Append' : this.titles[to]
    }

    _ed(side) { return side === 'L' ? this.left : this.right }

    /** `labels` are HTML for the two headers. */
    setModels(original, modified, lineChanges, labels = {}) {
        this.changes = normalizeChanges(lineChanges)
        this.cur = -1
        // before the models change: a scroll on the way must not read the old caret
        this.origin.from = 'scroll'
        this.folds.clear()
        this.left.setModel(original)
        this.right.setModel(modified)
        this.emptyL = original.getValueLength() === 0
        this.emptyR = modified.getValueLength() === 0
        // an added or deleted file shows as one editor with its own line numbers, as in the IDE
        const one = this.one = this.emptyL && !this.emptyR ? 'R' : this.emptyR && !this.emptyL ? 'L' : null
        this.root.classList.toggle('one-L', one === 'L')
        this.root.classList.toggle('one-R', one === 'R')
        for (const side of ['L', 'R']) this._ed(side).updateOptions({lineNumbers: one === side ? 'on' : 'off', lineNumbersMinChars: one === side ? 4 : 0})
        this.headLeft.innerHTML = one === 'R' ? labels.right || '' : labels.left || ''
        this.headRight.innerHTML = one ? '' : labels.right || ''
        this._layoutDivider()
        this._decorate()
        this._fold(false)
        this.left.setScrollPosition({scrollTop: 0, scrollLeft: 0})
        this.right.setScrollPosition({scrollTop: 0, scrollLeft: 0})
        this.draw()
    }

    /** New line changes for the same models, after an edit: keeps the scroll position. */
    updateChanges(lineChanges) {
        this.changes = normalizeChanges(lineChanges)
        this.cur = Math.min(this.cur, this.changes.length - 1)
        this._layoutDivider()
        this._decorate()
        // the folds follow the changes, those expanded staying so
        this._fold(true)
        this.draw()
    }

    /**
     * Makes the right side (the PR's head) editable, and the left too with `left`; the arrows apply changes into the
     * sides editable, saying `titles` ({L, R}).
     */
    setEditable(on, left = false, titles = this.titles) {
        this.right.updateOptions({readOnly: !on, domReadOnly: !on})
        this.left.updateOptions({readOnly: !left, domReadOnly: !left})
        this.root.classList.toggle('editable', !!on)
        const moved = this.targets.L !== !!left || this.targets.R !== !!on
        this.targets = {L: !!left, R: !!on}
        this.titles = titles
        this.hover = null
        if (moved && this.left.getModel()) this._layoutDivider()
        this.draw()
    }

    /**
     * The arrows: one into each editable side on every change, on the line its text starts at on the side it applies
     * from (IntelliJ's gutter operation at the fragment's start offset: for a side with no lines of the change, the line
     * after them, the last line at the end), in that side's icon column: [{i, to, x, y}], `x`, `y` the middle of each.
     */
    _arrows() {
        if (this.one || this.highlight === 'none' || !(this.targets.L || this.targets.R)) return []
        const lh = this.lineHeight, H = this.canvas.clientHeight, W = this.canvas.clientWidth
        const sL = this.left.getScrollTop(), sR = this.right.getScrollTop()
        const nL = this.left.getModel().getLineCount(), nR = this.right.getModel().getLineCount()
        const at = (side, line, count, scroll) => this._y(side, Math.min(line, count - 1)) + lh / 2 - scroll
        const out = []
        this.changes.forEach((c, i) => {
            if (this.targets.R) {
                const y = at('L', c.l0, nL, sL)
                if (y > -lh && y < H + lh) out.push({i, to: 'R', x: ICON_COL / 2, y})
            }
            if (this.targets.L) {
                const y = at('R', c.r0, nR, sR)
                if (y > -lh && y < H + lh) out.push({i, to: 'L', x: W - ICON_COL / 2, y})
            }
        })
        return out
    }

    _arrowAt(x, y, touch) {
        const rx = touch ? TOUCH_HIT : ICON_COL / 2, ry = touch ? TOUCH_HIT : this.lineHeight / 2
        let best = null
        for (const a of this._arrows()) {
            const d = Math.abs(a.x - x) + Math.abs(a.y - y)
            if (Math.abs(a.x - x) <= rx && Math.abs(a.y - y) <= ry && (!best || d < best.d)) best = {...a, d}
        }
        return best
    }

    /** IntelliJ's icon of an arrow, with its hover box (as its gutter icons' hover). */
    _drawArrow(ctx, {i, to, x, y}) {
        if (this.hover?.i === i && this.hover?.to === to) {
            ctx.fillStyle = EDITOR_COLORS.hover
            ctx.beginPath()
            ctx.roundRect(x - ARROW / 2 - 2, y - ARROW / 2 - 2, ARROW + 4, ARROW + 4, 4)
            ctx.fill()
        }
        const append = this.mod.held() && this.changes[i].type === 'mod'
        ctx.save()
        ctx.translate(Math.round(x - ARROW / 2), Math.round(y - ARROW / 2))
        ctx.strokeStyle = EDITOR_COLORS.icon
        ctx.lineWidth = 1
        ctx.lineCap = 'round'
        ctx.stroke(ICONS[append ? (to === 'R' ? 'appendR' : 'appendL') : to])
        ctx.restore()
    }

    _layoutDivider() {
        const lines = Math.max(this.left.getModel()?.getLineCount() || 1, this.right.getModel()?.getLineCount() || 1)
        const digits = Math.max(2, String(lines).length)
        const charW = this.fontSize * 0.6
        this.numW = Math.ceil(digits * charW + 16)
        this.curveW = 34
        // the icon columns of the arrows, outside the line numbers: into the right side from the left one's, and back
        this.iconL = this.targets.R ? ICON_COL : 0
        this.iconR = this.targets.L ? ICON_COL : 0
        this.leftW = this.iconL + this.numW
        this.rightW = this.numW + this.iconR
        const w = this.leftW + this.curveW + this.rightW
        this.canvas.style.width = w + 'px'
        this.root.style.setProperty('--jd-divw', w + 'px')
        // the right header starts at the right line numbers, as in the IDE
        this.root.querySelector('.sbs-head').style.gridTemplateColumns = `minmax(0,1fr) ${this.leftW + this.curveW}px ${this.rightW}px minmax(0,1fr)`
    }

    setOptions({syncScroll, highlight, collapse}) {
        if (syncScroll !== undefined) this.syncScroll = syncScroll
        if (highlight !== undefined && highlight !== this.highlight) {
            this.highlight = highlight
            if (this.left.getModel()) {
                this._decorate()
                this._fold(true)
            }
        }
        // IntelliJ's toggle collapses all the unchanged fragments, or expands them all
        if (collapse !== undefined && collapse !== this.collapse) {
            this.collapse = collapse
            if (this.left.getModel()) this._fold(false)
        }
        this.draw()
    }

    /**
     * Folds the unchanged lines when Collapse Unchanged Fragments is on (`keep`: those expanded stay expanded): not in an
     * added or deleted file, which has none, nor with no highlighting, where IntelliJ has no changes to fold around.
     */
    _fold(keep) {
        // the lines not known stay folded, whatever the toggle says; once in place they follow edits themselves
        if (this.unknown) {
            if (!keep || !this.folds.active) this.folds.installFixed(this.unknown.ranges, this.unknown.title)
        } else if (this.collapse && !this.one && this.highlight !== 'none') this.folds.install(this.changes, keep)
        else this.folds.clear()
    }

    /**
     * The lines of the next models that are not known ({ranges: [{L, R}], title}, see UnchangedFolds.installFixed), or
     * null: those fold for good in place of the unchanged ones. Set before setModels.
     */
    setUnknownLines(unknown) {
        this.unknown = unknown?.ranges.length ? unknown : null
    }

    /** The y of fractional 0-based line `line` of `side` in its editor's content, the folds counted. */
    _y(side, line) { return this.folds.lineToY(side, line) }

    _decorate() {
        if (this.highlight === 'none') {
            this.decoL.set([])
            this.decoR.set([])
            return
        }
        const m = this.monaco
        const L = [], R = []
        const lane = m.editor.OverviewRulerLane.Full
        // a theme with no color for a modified block (diffFill) marks it as removed on the left, inserted on the right
        const d = DIFF_COLORS, ruler = {ins: d.insertedRuler, del: d.deletedRuler}
        const rulerL = {...ruler, mod: d.modifiedRuler || d.deletedRuler}, rulerR = {...ruler, mod: d.modifiedRuler || d.insertedRuler}
        const markL = (t) => ({color: rulerL[t], position: lane}), markR = (t) => ({color: rulerR[t], position: lane})
        const lc = this.left.getModel().getLineCount(), rc = this.right.getModel().getLineCount()
        // marginClassName too: the band covers the gutter, so it runs on unbroken from the divider into the code
        const band = (arr, from, to, t) => arr.push({range: new m.Range(from + 1, 1, to, 1), options: {isWholeLine: true, className: `dl-${t}`, marginClassName: `dl-${t}`, overviewRuler: (arr === L ? markL : markR)(t)}})
        // a point (empty side) is a 2px line on the boundary below line `at`: 1px at the bottom of the line above and
        // 1px at the top of the line below (only the latter above line 1)
        const point = (arr, at, count, type) => {
            const add = (line, cls) => arr.push({range: new m.Range(line, 1, line, 1), options: {isWholeLine: true, className: cls, marginClassName: cls}})
            if (at >= 1) add(Math.min(at, count), `dl-pt-bot dl-pt-${type}`)
            if (at + 1 <= count) add(at + 1, `dl-pt-top dl-pt-${type}`)
        }
        const isEmpty = (l0, c0, l1, c1) => l1 === 0 || (l0 === l1 && c0 === c1)
        for (const c of this.changes) {
            const t = c.type
            if (c.l1 > c.l0) band(L, c.l0, c.l1, t)
            else if (!this.emptyL) point(L, c.l0, lc, t)
            if (c.r1 > c.r0) band(R, c.r0, c.r1, t)
            else {
                if (!this.emptyR) point(R, c.r0, rc, t)
                const line = Math.max(1, Math.min(c.r0, rc))
                R.push({range: new m.Range(line, 1, line, 1), options: {overviewRuler: markR(t)}})
            }
            if (t !== 'mod' || this.highlight !== 'words') continue
            for (const ch of c.chars) {
                const o = [ch.originalStartLineNumber, ch.originalStartColumn, ch.originalEndLineNumber, ch.originalEndColumn]
                const r = [ch.modifiedStartLineNumber, ch.modifiedStartColumn, ch.modifiedEndLineNumber, ch.modifiedEndColumn]
                const oEmpty = isEmpty(...o), rEmpty = isEmpty(...r)
                // drawn under the text, as the line's band is, so the selection goes over both (style.css)
                const className = `dw-${oEmpty ? 'ins' : rEmpty ? 'del' : 'mod'}`
                if (!oEmpty) L.push({range: new m.Range(...o), options: {className}})
                if (!rEmpty) R.push({range: new m.Range(...r), options: {className}})
            }
        }
        this.decoL.set(L)
        this.decoR.set(R)
    }

    _scrolled(side, e) {
        const ed = this._ed(side)
        const exp = this.expect[side]
        if (exp && Math.abs(ed.getScrollTop() - exp.top) < 1 && Math.abs(ed.getScrollLeft() - exp.left) < 1) {
            this.expect[side] = null
        } else if ((e.scrollTopChanged || e.scrollLeftChanged) && this.syncScroll) {
            this._sync(side, side === 'L' ? 'R' : 'L')
        }
        this._requestDraw()
        this.onMove?.()
    }

    _sync(fromSide, toSide) {
        const a = this._ed(fromSide), b = this._ed(toSide)
        const h = a.getLayoutInfo().height
        // through the folds: a fold's zone maps to the other side's fold of the same lines
        const center = this.folds.yToLine(fromSide, a.getScrollTop() + h / 2)
        const mapped = mapPosition(this.changes, center, fromSide === 'L')
        const maxTop = Math.max(0, b.getScrollHeight() - b.getLayoutInfo().height)
        const top = Math.round(Math.min(maxTop, Math.max(0, this._y(toSide, mapped) - h / 2)))
        const left = a.getScrollLeft()
        if (Math.abs(b.getScrollTop() - top) < 1 && Math.abs(b.getScrollLeft() - left) < 1) return
        this.expect[toSide] = {top, left: Math.min(left, Math.max(0, b.getScrollWidth() - b.getLayoutInfo().contentWidth))}
        b.setScrollPosition({scrollTop: top, scrollLeft: left})
    }

    _requestDraw() {
        if (this._raf) return
        this._raf = requestAnimationFrame(() => {
            this._raf = 0
            this.draw()
        })
    }

    draw() {
        const cv = this.canvas
        const dpr = window.devicePixelRatio || 1
        const W = cv.clientWidth, H = cv.clientHeight
        if (!W || !H || !this.left.getModel()) return
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
            cv.width = Math.round(W * dpr)
            cv.height = Math.round(H * dpr)
        }
        const ctx = this.ctx
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, W, H)
        // separators to the editors, under the bands so a band crosses them unbroken
        ctx.fillStyle = EDITOR_COLORS.separator
        ctx.fillRect(0, 0, 1, H)
        ctx.fillRect(W - 1, 0, 1, H)
        const lh = this.lineHeight
        const sL = this.left.getScrollTop(), sR = this.right.getScrollTop()
        const x0 = this.leftW, x1 = W - this.rightW
        const yL = (line) => this._y('L', line) - sL
        const yR = (line) => this._y('R', line) - sR

        for (const c of this.highlight === 'none' ? [] : this.changes) {
            let a0 = yL(c.l0), a1 = yL(c.l1), b0 = yR(c.r0), b1 = yR(c.r1)
            // an empty side is the 2px line on the boundary: the curve starts at that thickness, not from a point
            if (a1 === a0) { a0 = Math.round(a0) - 1; a1 = a0 + 2 }
            if (b1 === b0) { b0 = Math.round(b0) - 1; b1 = b0 + 2 }
            if (Math.max(a1, b1) < -2 || Math.min(a0, b0) > H + 2) continue
            ctx.fillStyle = diffFill(ctx, c.type === 'mod' ? 'modified' : c.type === 'ins' ? 'inserted' : 'deleted', x0, x1)
            ctx.fillRect(0, a0, x0, a1 - a0)
            ctx.fillRect(x1, b0, W - x1, b1 - b0)
            const k = this.curveW * 0.55
            ctx.beginPath()
            ctx.moveTo(x0, a0)
            ctx.bezierCurveTo(x0 + k, a0, x1 - k, b0, x1, b0)
            ctx.lineTo(x1, b1)
            ctx.bezierCurveTo(x1 - k, b1, x0 + k, a1, x0, a1)
            ctx.closePath()
            ctx.fill()
        }

        ctx.font = `${this.fontSize - 1}px ${this.fontFamily}`
        ctx.textBaseline = 'middle'
        // a fold's row has no number, as IntelliJ hides it
        const drawNums = (side, empty, s, x, align) => {
            if (empty) return
            const ed = this._ed(side), folds = this.folds.shown(side)
            const caret = ed.hasWidgetFocus() || ed === this.lastFocused ? ed.getPosition()?.lineNumber - 1 : -1
            const count = ed.getModel().getLineCount()
            const first = Math.max(0, Math.floor(this.folds.yToLine(side, s)))
            const last = Math.min(count, Math.ceil(this.folds.yToLine(side, s + H)))
            ctx.textAlign = align
            let f = 0
            for (let i = first; i < last; i++) {
                while (f < folds.length && folds[f].e <= i) f++
                if (f < folds.length && folds[f].s <= i) { i = folds[f].e - 1; continue }
                ctx.fillStyle = i === caret ? EDITOR_COLORS.lineNumberCaret : EDITOR_COLORS.lineNumber
                ctx.fillText(String(i + 1), x, this._y(side, i) - s + lh / 2 + 0.5)
            }
        }
        drawNums('L', this.emptyL, sL, x0 - 8, 'right')
        drawNums('R', this.emptyR, sR, W - this.iconR - 8, 'right')
        this._drawFolds(ctx, W, H, x0, x1, sL, sR)
        for (const a of this._arrows()) this._drawArrow(ctx, a)
        // the line a step went to, as in the IDE: a » before its number, until the user scrolls or moves the caret
        if (this.origin.from === 'step' && this.stepSide && !this.one) {
            const left = this.stepSide === 'L'
            const line = this._ed(this.stepSide).getPosition().lineNumber - 1
            // smaller than the numbers, in the 8px their column leaves on its left
            ctx.font = `${this.fontSize - 3}px ${this.fontFamily}`
            ctx.textAlign = 'left'
            ctx.fillStyle = EDITOR_COLORS.lineNumberCaret
            ctx.fillText('»', left ? this.iconL + 1 : x1 + 1, this._y(this.stepSide, line) - (left ? sL : sR) + lh / 2 + 0.5)
        }
    }

    /**
     * The folds' waves on the divider (DiffLineSeparatorRenderer): across each side's line numbers, from the wave in its
     * editor, and joined over the curves between them (drawConnectorLine), bolder on the fold under the pointer; and
     * where the editors start theirs, so that a wave runs on unbroken from one editor to the other.
     */
    _drawFolds(ctx, W, H, x0, x1, sL, sR) {
        if (!this.folds.active) return
        const lh = this.lineHeight
        // the waves in the editors: a period starts where the divider's ends (or begins), whatever the scroll
        const phase = (side, origin) => {
            const ed = this._ed(side), {contentLeft} = ed.getLayoutInfo(), el = ed.getContainerDomNode()
            const mod = (v) => ((v % PERIOD) + PERIOD) % PERIOD
            const m = mod(origin) + 'px', c = mod(origin - contentLeft + ed.getScrollLeft()) + 'px'
            if (el.style.getPropertyValue('--jd-wave-m') !== m) el.style.setProperty('--jd-wave-m', m)
            if (el.style.getPropertyValue('--jd-wave-c') !== c) el.style.setProperty('--jd-wave-c', c)
        }
        // the divider's wave crosses its edges at the middle of the line, going down from the left and coming up to the right
        phase('L', this.left.getLayoutInfo().width + x0 - STEP)
        phase('R', x1 - 3 * STEP - W)
        const top = (y) => y + (lh - 2 * WAVE_H - 2 * WAVE_GAP) / 2
        const wave = (from, to, y, origin) => {
            ctx.save()
            ctx.beginPath()
            ctx.rect(from, y, to - from, lh)
            ctx.clip()
            ctx.beginPath()
            const up = top(y) + WAVE_GAP, mid = up + WAVE_H, low = mid + WAVE_H, dx = STEP / 2
            for (let x = origin - Math.ceil((origin - from) / PERIOD) * PERIOD; x < to; x += PERIOD) {
                ctx.moveTo(x, up)
                ctx.quadraticCurveTo(x + STEP - dx, up, x + STEP, mid)
                ctx.quadraticCurveTo(x + 2 * STEP - dx, low, x + 2 * STEP, low)
                ctx.quadraticCurveTo(x + 3 * STEP - dx, low, x + 3 * STEP, mid)
                ctx.quadraticCurveTo(x + 4 * STEP - dx, up, x + 4 * STEP, up)
            }
            ctx.stroke()
            ctx.restore()
        }
        const visible = (y) => y > -lh && y < H
        const L = this.folds.shown('L'), R = this.folds.shown('R')
        const right = new Map(R.map((f) => [f.block, f])), left = new Set(L.map((f) => f.block))
        ctx.strokeStyle = EDITOR_COLORS.wave
        for (const f of L) {
            const r = right.get(f.block), a = f.top - sL, b = r ? r.top - sR : null
            if (!visible(a) && !(r && visible(b))) continue
            ctx.lineWidth = f.block === this.folds.hover ? 2 : 1
            wave(0, x0, a, x0 - STEP)
            if (!r) continue
            wave(x1, W, b, x1 - 3 * STEP)
            this._connector(ctx, x0, x1, a, b)
        }
        for (const r of R) {
            if (left.has(r.block) || !visible(r.top - sR)) continue
            ctx.lineWidth = r.block === this.folds.hover ? 2 : 1
            wave(x1, W, r.top - sR, x1 - 3 * STEP)
        }
    }

    /** DiffLineSeparatorRenderer.drawConnectorLine: the wave over the divider from the fold at y1 to the one at y2. */
    _connector(ctx, x1, x2, y1, y2) {
        const step = STEP, height = WAVE_H, lh = this.lineHeight
        const align = (lh - 2 * height - 2 * WAVE_GAP) / 2 + height + WAVE_GAP
        y1 += align
        y2 += align
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        if (Math.abs(y2 - y1) / Math.abs(x2 - x1) < 0.2) {
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
            if (x2 - x1 > 5 * step) {
                ctx.quadraticCurveTo(x1 + step * 0.5, y1 + height, x1 + step, y1 + height)
                ctx.quadraticCurveTo(x1 + step * 1.5, y1 + height, x1 + step * 2, my)
                ctx.quadraticCurveTo(x1 + step * 2.5, my - height, mx, my - height)
                ctx.quadraticCurveTo(x2 - step * 2.5, my - height, x2 - step * 2, my)
                ctx.quadraticCurveTo(x2 - step * 1.5, y2 + height, x2 - step, y2 + height)
                ctx.quadraticCurveTo(x2 - step * 0.5, y2 + height, x2, y2)
            } else {
                ctx.quadraticCurveTo(mx, my + 2 * height, x2, y2)
            }
        } else if (y1 > y2) {
            ctx.bezierCurveTo(x1 + step * 0.125, y1 + height * 0.125, x1 + step * 0.125, y1 + height * 0.5, x1 + step * 0.5, y1 + height * 0.5)
            ctx.bezierCurveTo(x2 - step * 2, y1 + height * 0.5, x2 - step * 2, y2 + 2 * height * 2, x2, y2)
        } else {
            ctx.bezierCurveTo(x1 + step * 2, y1 + 2 * height * 2, x1 + step * 2, y2 + height * 0.5, x2 - step * 0.5, y2 + height * 0.5)
            ctx.bezierCurveTo(x2 - step * 0.125, y2 + height * 0.5, x2 - step * 0.125, y2 + height * 0.125, x2, y2)
        }
        ctx.stroke()
    }

    get count() { return this.changes.length }

    /** The side the user is in: the one last focused, or the one an added or deleted file shows. */
    _userSide() {
        return this.one || (this.lastFocused === this.left ? 'L' : 'R')
    }

    /**
     * The change a step in direction `dir` (1 or -1) goes to, or -1 at the ends: the next from the change last gone to,
     * else from the caret the user moved, else from the middle of the view the user scrolled (scrolled to the top, a step
     * down starts from the top).
     */
    _stepIndex(dir) {
        const {from, editor} = this.origin
        let i
        if (from === 'step') i = this.cur + dir
        else if (from === 'caret') i = changeFrom(this.changes, editor === this.left ? 'L' : 'R', editor.getPosition().lineNumber - 1, dir)
        else {
            const side = this._userSide(), ed = this._ed(side), top = ed.getScrollTop()
            i = changeFrom(this.changes, side, top < 1 && dir > 0 ? -1 : this.folds.yToLine(side, top + ed.getLayoutInfo().height / 2), dir)
        }
        return i >= 0 && i < this.changes.length ? i : -1
    }

    /** Moves to the next (dir 1) or previous (dir -1) change; returns false at the ends. */
    step(dir, focus) {
        const i = this._stepIndex(dir)
        if (i < 0) return false
        this.goTo(i, focus)
        return true
    }

    canStep(dir) { return this._stepIndex(dir) >= 0 }

    /**
     * Shows change `i` in the middle of the view, the caret at column 1 of its first line on each side (the line below,
     * on a side without lines), and `focus`es the side the user is in, or the side with lines when that one has none.
     */
    goTo(i, focus = false) {
        const c = this.changes[i]
        if (!c) return
        this.cur = i
        const user = this._userSide()
        // the side the user is in, as in the IDE: on a side without lines in the change, the caret goes where it is
        const side = this.stepSide = user
        const other = side === 'L' ? 'R' : 'L'
        const ed = this._ed(side), lh = this.lineHeight
        this.origin.step(() => {
            for (const s of ['L', 'R']) this._ed(s).setPosition({lineNumber: caretLine(this._ed(s), c, s), column: 1})
            ed.setScrollPosition({scrollTop: centredTop(ed, c, side, lh), scrollLeft: 0})
            if (this.syncScroll) this._sync(side, other)
            else this._ed(other).setScrollPosition({scrollTop: centredTop(this._ed(other), c, other, lh), scrollLeft: 0})
            if (focus) ed.focus()
        })
        this.draw()
        this.onMove?.()
    }

    /** The editor whose caret the user follows: the one the last step went to, else the one the user is in. */
    get caretEditor() { return this._ed(this.origin.from === 'step' ? this.stepSide : this._userSide()) }

    /** The index of the change last navigated to, or -1 once the user scrolled or moved the caret. */
    currentIndex() {
        return this.origin.from === 'step' ? this.cur : -1
    }

    setFont(fontSize, lineHeight) {
        // the relayout scrolls; a difference that was current stays current
        const keep = this.currentIndex()
        if (keep >= 0) requestAnimationFrame(() => this.goTo(keep))
        this.fontSize = fontSize
        this.lineHeight = lineHeight
        this.folds.setLineHeight(lineHeight)
        this.root.style.setProperty('--jd-lh', lineHeight + 'px')
        this.left.updateOptions({fontSize, lineHeight})
        this.right.updateOptions({fontSize, lineHeight})
        this._layoutDivider()
        this.draw()
    }

    dispose() {
        cancelAnimationFrame(this._raf)
        this.mod.dispose()
        this.resizeObs.disconnect()
        this.disposables.forEach((d) => d.dispose())
        this.origin.dispose()
        this.folds.dispose()
        this.left.dispose()
        this.right.dispose()
        this.root.remove()
    }
}
