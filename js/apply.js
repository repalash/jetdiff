// Applying a difference from one side of a diff to the other, as IntelliJ's diff viewer does (SimpleDiffViewer,
// SimpleDiffChangeUi): the arrow on a change replaces the other side's lines with this side's (Accept, or Revert where
// the left side is the file before the edits), Ctrl/⌘-click on a modified change appends them after the other side's
// instead, and the keys apply the changes the caret or the selection is in. Lines selected inside a change apply alone,
// as IntelliJ's partly included changes roll back (DocumentTracker.partiallyApplyBlocks): the left side's lines, then
// the right side's, as a unified diff lists them. Every apply is one edit of the target editor (pushEditOperations), so
// its own Undo reverts it. The side-by-side viewer (sbs.js) draws its arrows on its divider; Monaco's diff editor (the
// unified and aligned views) gets them as gutter decorations (DiffArrows).

import {caretLine} from './steps.js'

export const other = (side) => (side === 'L' ? 'R' : 'L')

/** A change's 0-based lines on a side: [first, end), empty for a point (the boundary after line `first`). */
const linesOn = (c, side) => (side === 'L' ? [c.l0, c.l1] : [c.r0, c.r1])

/** The texts of the 0-based lines [a, b) of `model`. */
function lineTexts(model, a, b) {
    const out = []
    for (let l = a + 1; l <= b; l++) out.push(model.getLineContent(l))
    return out
}

/** The edit that puts `lines` in place of the 0-based lines [a, b) of `model` (a point when a === b), or null. */
function linesEdit(monaco, model, a, b, lines) {
    const eol = model.getEOL(), count = model.getLineCount(), end = (l) => model.getLineMaxColumn(l)
    const R = monaco.Range
    if (b > a) {
        if (lines.length) return {range: new R(a + 1, 1, b, end(b)), text: lines.join(eol)}
        // the lines go with a line break: the one after them, or before them at the end of the text
        if (b < count) return {range: new R(a + 1, 1, b + 1, 1), text: ''}
        if (a > 0) return {range: new R(a, end(a), b, end(b)), text: ''}
        return {range: new R(1, 1, b, end(b)), text: ''}
    }
    if (!lines.length) return null
    if (a < count) return {range: new R(a + 1, 1, a + 1, 1), text: lines.join(eol) + eol}
    return {range: new R(count, end(count), count, end(count)), text: eol + lines.join(eol)}
}

/**
 * The edit of the side `to` that applies change `c` from the other side: its lines in place of `to`'s (`append`: after
 * them), or with `pick` = {side, lines: Set of 0-based lines of that side in the change} only those lines: picked lines
 * of the source go in, picked lines of the target go out.
 */
export function changeEdit(monaco, c, to, models, {append = false, pick = null} = {}) {
    const from = other(to)
    const [s0, s1] = linesOn(c, from), [t0, t1] = linesOn(c, to)
    const src = lineTexts(models[from], s0, s1)
    if (append) return linesEdit(monaco, models[to], t1, t1, src)
    if (!pick) return linesEdit(monaco, models[to], t0, t1, src)
    const dst = lineTexts(models[to], t0, t1)
    const keep = (texts, start, side, picked) => texts.filter((_, i) => (pick.side === side && pick.lines.has(start + i)) === picked)
    const taken = keep(src, s0, from, true), kept = keep(dst, t0, to, false)
    return linesEdit(monaco, models[to], t0, t1, to === 'R' ? [...taken, ...kept] : [...kept, ...taken])
}

/** The 0-based lines a selection covers, or null for a caret alone; one that ends at a line's start leaves it out. */
function selectedLines(sel) {
    if (sel.isEmpty()) return null
    const last = sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber ? sel.endLineNumber - 1 : sel.endLineNumber
    const out = []
    for (let l = sel.startLineNumber; l <= last; l++) out.push(l - 1)
    return out
}

/**
 * The changes the selections of an editor on `side` are in, as IntelliJ's selected changes: [{i, pick}], `pick` the
 * lines picked inside change `i` when the selection covers only part of it, else null (the whole change). A caret
 * alone is in the change on its line, or in a point on the line below it.
 */
export function selectedChanges(changes, side, selections) {
    const out = new Map()
    for (const sel of selections) {
        const lines = selectedLines(sel), caret = sel.getPosition().lineNumber - 1
        changes.forEach((c, i) => {
            const [a, b] = linesOn(c, side)
            const hit = b > a ? (lines || [caret]).filter((l) => l >= a && l < b) : (lines || [caret]).includes(a) ? [a] : []
            if (!hit.length) return
            const was = out.get(i)
            if (!lines || b === a || was === null) return out.set(i, null)
            out.set(i, new Set([...was || [], ...hit]))
        })
    }
    return [...out].sort((x, y) => x[0] - y[0]).map(([i, lines]) => {
        const [a, b] = linesOn(changes[i], side)
        return {i, pick: lines && lines.size < b - a ? {side, lines} : null}
    })
}

/** Applies `edits` to `editor`'s model as one step of its undo, the caret at the first of them. */
export function pushEdits(editor, edits) {
    edits = edits.filter(Boolean)
    if (!edits.length) return false
    const model = editor.getModel()
    editor.pushUndoStop()
    model.pushEditOperations(editor.getSelections(), edits.map((e) => ({range: e.range, text: e.text, forceMoveMarkers: true})), () => null)
    editor.pushUndoStop()
    const first = edits.reduce((a, e) => (e.range.startLineNumber < a.range.startLineNumber ? e : a))
    editor.setPosition({lineNumber: first.range.startLineNumber, column: 1})
    return true
}

// Ctrl or ⌘ held turns the arrows of modified changes into Append, as Ctrl does in IntelliJ
const modListeners = new Set()
let modDown = false
const setMod = (on) => {
    if (on === modDown) return
    modDown = on
    document.body.classList.toggle('jd-append', on)
    for (const fn of modListeners) fn(on)
}
addEventListener('keydown', (e) => setMod(e.ctrlKey || e.metaKey), true)
addEventListener('keyup', (e) => setMod(e.ctrlKey || e.metaKey), true)
addEventListener('blur', () => setMod(false))

/** Whether Ctrl or ⌘ is held (`held()`); `fn(on)` is told when that changes, until `dispose()`. */
export function appendKey(fn) {
    if (fn) modListeners.add(fn)
    return {held: () => modDown, dispose: () => modListeners.delete(fn)}
}

/**
 * The arrows of Monaco's diff editor `de`, in the glyph margin (the line decorations hold its + and −): in the aligned
 * view on the line each change starts at on the side it applies from, as IntelliJ's side-by-side viewer (caretLine); in
 * the unified view, as IntelliJ's (UnifiedDiffChangeUi), Revert and Accept with no Append, in the one editor it shows, on
 * the change's first line there. IntelliJ's is the first deleted line; Monaco shows deleted lines in a view zone, which
 * has no glyph margin, so a change with lines on the right has them on its first one. `onApply(i, to, append)`.
 */
export class DiffArrows {
    constructor(monaco, de, onApply) {
        this.monaco = monaco
        this.de = de
        this.eds = {L: de.getOriginalEditor(), R: de.getModifiedEditor()}
        this.deco = {L: this.eds.L.createDecorationsCollection(), R: this.eds.R.createDecorationsCollection()}
        this.at = {L: new Map(), R: new Map()} // per editor: 'line:side applied to' -> change index
        this.changes = []
        for (const side of ['L', 'R']) {
            this.eds[side].onMouseDown((e) => {
                if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || !e.target.position) return
                const line = e.target.position.lineNumber, lane = e.target.detail?.glyphMarginLane
                const to = lane === monaco.editor.GlyphMarginLane.Left ? 'L' : lane === monaco.editor.GlyphMarginLane.Right ? 'R'
                    : this.at[side].has(`${line}:R`) ? 'R' : 'L'
                const i = this.at[side].get(`${line}:${to}`)
                if (i === undefined) return
                e.event.preventDefault()
                e.event.stopPropagation()
                onApply(i, to, !this.inline && (e.event.ctrlKey || e.event.metaKey) && this.changes[i]?.type === 'mod')
            })
        }
    }

    /**
     * Draws the arrows of `changes` (normalized) into the editable sides `targets` ({L, R}), titled `titles`; `inline`:
     * the unified view.
     */
    update(changes, {targets, titles, inline}) {
        this.changes = changes
        this.inline = inline
        const marks = {L: [], R: []}
        this.at = {L: new Map(), R: new Map()}
        const {Range, editor: {GlyphMarginLane}} = this.monaco
        changes.forEach((c, i) => {
            for (const to of ['L', 'R']) {
                if (!targets[to]) continue
                const ed = inline ? 'R' : other(to)
                const line = caretLine(this.eds[ed], c, ed)
                marks[ed].push({range: new Range(line, 1, line, 1), options: {
                    glyphMarginClassName: inline ? `jd-apply jd-apply-${to === 'R' ? 'revert' : 'accept'}`
                        : `jd-apply jd-apply-${to === 'R' ? 'r' : 'l'}${c.type === 'mod' ? ' jd-apply-mod' : ''}`,
                    glyphMarginHoverMessage: {value: titles[to]},
                    glyphMargin: {position: to === 'R' ? GlyphMarginLane.Right : GlyphMarginLane.Left},
                }})
                this.at[ed].set(`${line}:${to}`, i)
            }
        })
        const glyph = targets.L || targets.R
        if (this.glyph !== glyph) {
            this.glyph = glyph
            this.de.updateOptions({glyphMargin: glyph})
        }
        this.deco.L.set(marks.L)
        this.deco.R.set(marks.R)
    }
}
