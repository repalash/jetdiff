// Unified diffs for the MCP App: reading the one an agent gives (git's format, many files), the sides a patch shows,
// applying one to a text, and writing the user's edits as one an agent can apply (git apply, patch -p1). Lines are
// compared as git compares them: split at \n, a \r kept as part of its line.

// a line with no line break after it (a text's last, or a hunk's line before "\ No newline at end of file") carries this
// at its end, so that it differs from the same line with one, as git compares them
const NO_EOL = '\u0000'
const NO_EOL_MARK = '\\ No newline at end of file'

/** A text's lines, the last with NO_EOL when no line break ends it. */
export function textLines(text) {
    if (!text) return []
    const lines = text.split('\n')
    if (lines.at(-1) === '') lines.pop()
    else lines[lines.length - 1] += NO_EOL
    return lines
}

/** Lines back into text. */
export function linesText(lines) {
    if (!lines.length) return ''
    const last = lines.at(-1)
    return last.endsWith(NO_EOL) ? [...lines.slice(0, -1), last.slice(0, -1)].join('\n') : lines.join('\n') + '\n'
}

// past this many differences, the middle of two texts is one change (Myers' search costs about lines × differences)
const MAX_D = 4000

/**
 * The changes from lines `a` to lines `b`: [{a0, a1, b0, b1}], 0-based and half-open (an empty side is where the other's
 * lines go), by Myers' algorithm (git's default), after the lines both start and end with.
 */
export function diffLines(a, b) {
    let start = 0, endA = a.length, endB = b.length
    while (start < endA && start < endB && a[start] === b[start]) start++
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
    if (start === endA && start === endB) return []
    if (start === endA || start === endB) return [{a0: start, a1: endA, b0: start, b1: endB}]
    const n = endA - start, m = endB - start, max = Math.min(n + m, MAX_D)
    const off = max + 1
    const v = new Int32Array(2 * max + 3)
    const trace = []
    let found = -1
    for (let d = 0; d <= max && found < 0; d++) {
        trace.push(v.slice(off - d - 1, off + d + 2))
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1
            let y = x - k
            while (x < n && y < m && a[start + x] === b[start + y]) { x++; y++ }
            v[off + k] = x
            if (x >= n && y >= m) { found = d; break }
        }
    }
    if (found < 0) return [{a0: start, a1: endA, b0: start, b1: endB}]
    // back from the end: each d is one line deleted (a move right) or inserted (down), after the lines both have
    const moves = []
    let x = n, y = m
    for (let d = found; d > 0; d--) {
        const t = trace[d], at = (k) => t[k + d + 1]
        const k = x - y
        const down = k === -d || (k !== d && at(k - 1) < at(k + 1))
        const pk = down ? k + 1 : k - 1
        const px = at(pk), py = px - pk
        moves.push({x: px, y: py, down})
        x = px
        y = py
    }
    moves.reverse()
    // the moves grouped into changes: those with no line both have between them
    const out = []
    let cur = null
    for (const mv of moves) {
        if (!cur || mv.x !== cur.a1 - start || mv.y !== cur.b1 - start) {
            cur = {a0: start + mv.x, a1: start + mv.x, b0: start + mv.y, b1: start + mv.y}
            out.push(cur)
        }
        if (mv.down) cur.b1++
        else cur.a1++
    }
    return out
}

/**
 * The unified diff of one file, git's way (a/ and b/ paths, /dev/null for a side that is not there), or '' for no
 * difference. `before`/`after` null: the file is not on that side. `known` (Set of 0-based lines of `before`): the lines
 * of it that may be context, when only part of it is known (a patch's).
 */
export function fileDiff(path, before, after, {prevPath = path, context = 3, known = null} = {}) {
    const A = textLines(before), B = textLines(after)
    const changes = diffLines(A, B)
    const sameSides = (before === null) === (after === null) && prevPath === path
    if (!changes.length && sameSides) return ''
    const ctx = (i) => !known || known.has(i)
    // changes closer than two contexts apart go in one hunk, if the lines between them may be context
    const hunks = []
    for (const c of changes) {
        const h = hunks.at(-1)
        let near = h && c.a0 - h.a1 <= 2 * context
        for (let i = h ? h.a1 : 0; near && i < c.a0; i++) near = ctx(i)
        if (near) {
            h.changes.push(c)
            h.a1 = c.a1
            h.b1 = c.b1
        } else hunks.push({changes: [c], a0: c.a0, a1: c.a1, b0: c.b0, b1: c.b1})
    }
    const out = [`diff --git a/${prevPath} b/${path}`]
    if (before === null) out.push('new file mode 100644')
    if (after === null) out.push('deleted file mode 100644')
    if (before !== null && after !== null && prevPath !== path) out.push(`rename from ${prevPath}`, `rename to ${path}`)
    if (!changes.length) return out.join('\n') + '\n'
    out.push(`--- ${before === null ? '/dev/null' : `a/${prevPath}`}`, `+++ ${after === null ? '/dev/null' : `b/${path}`}`)
    const put = (sign, line) => line.endsWith(NO_EOL) ? out.push(sign + line.slice(0, -1), NO_EOL_MARK) : out.push(sign + line)
    const range = (s, n) => `${n ? s + 1 : s}${n === 1 ? '' : `,${n}`}`
    for (const h of hunks) {
        let lead = 0, tail = 0
        while (lead < context && h.a0 - lead > 0 && ctx(h.a0 - lead - 1)) lead++
        while (tail < context && h.a1 + tail < A.length && ctx(h.a1 + tail)) tail++
        const a0 = h.a0 - lead, b0 = h.b0 - lead, a1 = h.a1 + tail, b1 = h.b1 + tail
        out.push(`@@ -${range(a0, a1 - a0)} +${range(b0, b1 - b0)} @@`)
        let ai = a0
        for (const c of h.changes) {
            for (; ai < c.a0; ai++) put(' ', A[ai])
            for (let i = c.a0; i < c.a1; i++) put('-', A[i])
            for (let i = c.b0; i < c.b1; i++) put('+', B[i])
            ai = c.a1
        }
        for (; ai < a1; ai++) put(' ', A[ai])
    }
    return out.join('\n') + '\n'
}

/** The lines a change adds and removes: {additions, deletions}. */
export function countLines(before, after) {
    let additions = 0, deletions = 0
    for (const c of diffLines(textLines(before), textLines(after))) {
        additions += c.b1 - c.b0
        deletions += c.a1 - c.a0
    }
    return {additions, deletions}
}

const unquote = (p) => p.startsWith('"') ? JSON.parse(p) : p
const strip = (p) => (p = unquote(p.trim().split('\t')[0]), p === '/dev/null' ? null : p.replace(/^[ab]\//, ''))

/**
 * The files of a unified diff (git's, or diff -u's): [{path, prevPath, status, hunks: [{oldStart, oldLines, newStart,
 * newLines, lines}]}], `lines` with their sign (' ', '-', '+', '\\'). Throws an Error saying where it cannot be read.
 */
export function parsePatch(text) {
    const lines = String(text).replace(/\r\n/g, '\n').split('\n')
    const files = []
    let f = null, i = 0
    const start = () => {
        f = {path: null, prevPath: null, status: 'modified', hunks: [], from: undefined, to: undefined}
        files.push(f)
    }
    while (i < lines.length) {
        const l = lines[i]
        if (l.startsWith('diff --git ')) {
            start()
            const m = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(l)
            if (m) {
                f.prevPath = m[1]
                f.path = m[2]
            }
            i++
            continue
        }
        if (l.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
            if (!f || f.hunks.length || f.from !== undefined) start()
            f.from = strip(l.slice(4))
            f.to = strip(lines[i + 1].slice(4))
            i += 2
            continue
        }
        if (f && !f.hunks.length) {
            if (l.startsWith('new file mode')) f.status = 'added'
            else if (l.startsWith('deleted file mode')) f.status = 'removed'
            else if (l.startsWith('rename from ')) f.prevPath = unquote(l.slice(12))
            else if (l.startsWith('rename to ')) f.path = unquote(l.slice(10))
        }
        const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l)
        if (h) {
            if (!f) throw new Error(`line ${i + 1}: a hunk with no file header (--- a/path, +++ b/path) before it`)
            const hunk = {oldStart: +h[1], oldLines: h[2] === undefined ? 1 : +h[2], newStart: +h[3], newLines: h[4] === undefined ? 1 : +h[4], lines: []}
            let o = hunk.oldLines, n = hunk.newLines
            const at = i + 1
            i++
            while (i < lines.length && (o > 0 || n > 0 || lines[i].startsWith('\\'))) {
                const s = lines[i]
                const sign = s === '' ? ' ' : s[0]
                if (sign === '\\') hunk.lines.push(s)
                else if (sign === ' ') { hunk.lines.push(' ' + s.slice(1)); o--; n-- }
                else if (sign === '-') { hunk.lines.push(s); o-- }
                else if (sign === '+') { hunk.lines.push(s); n-- }
                else throw new Error(`line ${i + 1}: "${s.slice(0, 40)}" is not a line of the hunk at line ${at}, which wants ${o} more old and ${n} more new lines`)
                if (o < 0 || n < 0) throw new Error(`line ${i + 1}: the hunk at line ${at} has more lines than its header counts`)
                i++
            }
            if (o > 0 || n > 0) throw new Error(`the hunk at line ${at} ends before its lines do: ${o} old and ${n} new missing`)
            f.hunks.push(hunk)
            continue
        }
        i++
    }
    const out = []
    for (const x of files) {
        if (x.from === null) x.status = 'added'
        if (x.to === null) x.status = 'removed'
        const path = x.to ?? x.path ?? x.from, prevPath = x.from ?? x.prevPath ?? path
        if (!path) continue
        out.push({path, prevPath: x.status === 'added' ? path : prevPath, status: x.status === 'modified' && prevPath !== path ? 'renamed' : x.status, hunks: x.hunks})
    }
    if (!out.length) throw new Error('no file in it: a unified diff has --- a/path and +++ b/path lines, then @@ hunks')
    return out
}

/** A hunk's lines with their sign ({sign, line}), a line before the no-newline mark carrying NO_EOL. */
function hunkLines(h) {
    const out = []
    for (const l of h.lines) {
        if (l[0] === '\\') {
            if (out.length) out.at(-1).line += NO_EOL
        } else out.push({sign: l[0], line: l.slice(1)})
    }
    return out
}

/**
 * The two sides a patch shows of a file, its lines at their numbers and the lines it does not show empty:
 * {before, after, known: {before: Set, after: Set}, more} (0-based lines each side shows; `more`: the file likely goes
 * on past its last hunk, whose context after it is as long as the patch's context, rather than shorter at the end).
 */
export function sidesOf(file) {
    const A = [], B = [], kA = new Set(), kB = new Set()
    let context = 0, tail = 0, eof = false
    for (const h of file.hunks) {
        let a = Math.max(0, h.oldStart - (h.oldLines ? 1 : 0)), b = Math.max(0, h.newStart - (h.newLines ? 1 : 0))
        while (A.length < a) A.push('')
        while (B.length < b) B.push('')
        const lines = hunkLines(h)
        const lead = lines.findIndex((l) => l.sign !== ' ')
        if (a > 0) context = Math.max(context, lead)
        tail = lines.length - 1 - lines.findLastIndex((l) => l.sign !== ' ')
        for (const {sign, line} of lines) {
            if (sign !== '+') { A[a] = line; kA.add(a++) }
            if (sign !== '-') { B[b] = line; kB.add(b++) }
        }
        eof = lines.at(-1)?.line.endsWith(NO_EOL)
    }
    const more = file.hunks.length > 0 && !eof && tail > 0 && tail >= (context || 3)
    return {before: file.status === 'added' ? null : linesText(A), after: file.status === 'removed' ? null : linesText(B), known: {before: kA, after: kB}, more}
}

/**
 * The changes from `before` to `after` that `edited` (a text of `after` edited) takes back: where the lines of such a
 * change are, `edited` has the old lines again, its lines around them as they were. [{a0, a1, b0, b1}] as diffLines.
 */
export function takenBack(before, after, edited) {
    const A = textLines(before), B = textLines(after), E = textLines(edited)
    const edits = diffLines(B, E)
    const out = []
    for (const c of diffLines(A, B)) {
        // the edits that touch the change, and the span of `after` they and the change cover
        const near = edits.filter((e) => e.a0 <= c.b1 && e.a1 >= c.b0)
        if (!near.length) continue
        const g0 = Math.min(c.b0, near[0].a0), g1 = Math.max(c.b1, near.at(-1).a1)
        // where that span is in `edited`: moved by the edits before it
        let shift = 0
        for (const e of edits) if (e.a1 <= g0 && !near.includes(e)) shift += e.b1 - e.b0 - (e.a1 - e.a0)
        const tail = near.reduce((s, e) => s + e.b1 - e.b0 - (e.a1 - e.a0), 0)
        const got = E.slice(g0 + shift, g1 + shift + tail)
        const want = [...B.slice(g0, c.b0), ...A.slice(c.a0, c.a1), ...B.slice(c.b1, g1)]
        if (got.length === want.length && got.every((l, i) => l === want[i])) out.push(c)
    }
    return out
}

/**
 * The lines of `to` known (0-based), where `from` is known only at the lines `known`: a line `to` keeps from `from` is
 * known as it was there, a line it has new is known.
 */
export function carryKnown(from, known, to) {
    const out = new Set(), B = textLines(to)
    let a = 0, b = 0
    const keep = (n) => { for (; n > 0; n--, a++, b++) if (known.has(a)) out.add(b) }
    for (const c of diffLines(textLines(from), B)) {
        keep(c.a0 - a)
        for (b = c.b0; b < c.b1; b++) out.add(b)
        a = c.a1
    }
    keep(B.length - b)
    return out
}

/**
 * `text` with the hunks of a patch's file applied, as patch(1) applies them: each where its old lines are, or the
 * nearest place they are within a few hundred lines. `wild`: an empty line of `text` matches any (a side a patch showed
 * in part, whose other lines are empty). Throws an Error naming the hunk that does not fit.
 */
export function applyHunks(text, file, {wild = false} = {}) {
    const out = textLines(text)
    let shift = 0
    for (const h of file.hunks) {
        const lines = hunkLines(h)
        const old = lines.filter((l) => l.sign !== '+').map((l) => l.line), neu = lines.filter((l) => l.sign !== '-').map((l) => l.line)
        const want = Math.max(0, h.oldStart - (h.oldLines ? 1 : 0)) + shift
        const fits = (at) => at >= 0 && at + old.length <= out.length && old.every((s, k) => out[at + k] === s || (wild && (out[at + k] === '' || out[at + k] === NO_EOL)))
        let at = -1
        for (let d = 0; d <= 300 && at < 0; d++) {
            if (fits(want - d)) at = want - d
            else if (fits(want + d)) at = want + d
        }
        if (at < 0) throw new Error(`the hunk @@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@ of ${file.path} does not fit: its old lines are not in the file there`)
        out.splice(at, old.length, ...neu)
        shift += at - want + neu.length - old.length
    }
    // only the last line may go without a line break
    for (let i = 0; i < out.length - 1; i++) if (out[i].endsWith(NO_EOL)) out[i] = out[i].slice(0, -1)
    return linesText(out)
}
