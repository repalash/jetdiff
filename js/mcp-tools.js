// The tools the MCP App's view gives the chat's agent while it is open (MCP Apps' app tools: the page answers tools/list
// and tools/call from the chat): what the view shows, the user's edits as a patch, a file shown at a line, and a new
// version of the agent's content. The view saves and pushes nothing: the agent applies the edits, commits and pushes with
// its own access. Results are text, in parts of at most MAX_TEXT characters.

// a result's text at most; a longer one comes in parts, the next for `page`
const MAX_TEXT = 100000

const TOOLS = [
    {
        name: 'jetdiff_get_view',
        title: 'What jetdiff shows',
        description: 'What the jetdiff view shows the user: its title and source, the files and their status, the file and line shown, and the text the user selected with its lines.',
        inputSchema: {type: 'object', properties: {page: {type: 'integer', minimum: 1, description: 'The part to read of a result too long for one (the first is 1).'}}, additionalProperties: false},
        annotations: {readOnlyHint: true},
    },
    {
        name: 'jetdiff_get_edits',
        title: 'Read the user\'s edits',
        description: 'The user\'s edits in the jetdiff view, as a unified diff against the content shown (git apply or patch -p1 in the repository\'s root), and the changes they took back with the arrows. '
            + 'The view saves and pushes nothing: apply the diff, commit and push yourself.',
        inputSchema: {type: 'object', properties: {page: {type: 'integer', minimum: 1, description: 'The part to read of a diff too long for one result (the first is 1).'}}, additionalProperties: false},
        annotations: {readOnlyHint: true},
    },
    {
        name: 'jetdiff_show',
        title: 'Show a file at a line',
        description: 'Shows a file of the jetdiff view at a line, and selects lines from startLine to line.',
        inputSchema: {
            type: 'object',
            properties: {
                path: {type: 'string', description: 'The file, as jetdiff_get_view lists it.'},
                line: {type: 'integer', minimum: 1, description: 'The line to show (the last selected with startLine).'},
                startLine: {type: 'integer', minimum: 1, description: 'Selects the lines from this one to line.'},
                side: {type: 'string', enum: ['RIGHT', 'LEFT'], description: 'RIGHT: the new version (the default); LEFT: the old one.'},
            },
            required: ['path'],
            additionalProperties: false,
        },
        // it only moves the view
        annotations: {readOnlyHint: true},
    },
    {
        name: 'jetdiff_update',
        title: 'Show a new version',
        description: 'Puts your new version of files into the jetdiff view, so the user sees your follow-up as a diff from what they have now. '
            + 'Give whole files (small changes) or a patch (applied to the user\'s current text, their edits included). Refused while they have edits you have not read with jetdiff_get_edits, unless force.',
        inputSchema: {
            type: 'object',
            properties: {
                title: {type: 'string', maxLength: 200, description: 'A new title for the view.'},
                files: {type: 'array', description: 'Files\' new text; a path not in the view is a new file; no after deletes the file.',
                    items: {type: 'object', properties: {path: {type: 'string'}, after: {type: 'string'}}, required: ['path'], additionalProperties: false}},
                patch: {type: 'string', description: 'A unified diff (git\'s format, many files) to apply to the files as the user has them now.'},
                force: {type: 'boolean', description: 'Update even though the user edited these files since you last read the edits: their text becomes the old side.'},
            },
            additionalProperties: false,
        },
        // it changes only what the view shows, which the user then reviews
        annotations: {readOnlyHint: false, destructiveHint: false},
    },
]

/**
 * The view's tools, for tools/list: `opened` what the tool opened ({url} or {content}; null before its result), a link
 * having no jetdiff_update (the page tells the chat when the list changes).
 */
export function listTools(opened) {
    return opened && !opened.content ? TOOLS.filter((t) => t.name !== 'jetdiff_update') : TOOLS
}

const text = (t, isError = false) => ({content: [{type: 'text', text: t}], ...isError ? {isError: true} : {}})
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** `t` in parts of at most `size` characters, cut after a line where one ends in the last tenth of a part. */
function parts(t, size = MAX_TEXT) {
    const out = []
    while (t.length > size) {
        let cut = t.lastIndexOf('\n', size - 1) + 1
        if (cut < size * 0.9) cut = size
        out.push(t.slice(0, cut))
        t = t.slice(cut)
    }
    out.push(t)
    return out
}

/** Part `page` of `body`, `head` before it on every part, with a note on what is left. */
function paged(head, body, page = 1, tool) {
    const all = parts(body, MAX_TEXT - head.length - 200)
    if (page > all.length) return text(`There ${all.length === 1 ? 'is one part' : `are ${all.length} parts`} only.`, true)
    const note = all.length > 1 ? `[part ${page} of ${all.length}${page < all.length ? `: call ${tool} with page ${page + 1} for the next; the parts joined are the whole` : ''}]\n` : ''
    return text(head + note + all[page - 1])
}

const VALIDATORS = {
    jetdiff_get_view: (a) => a.page === undefined || (Number.isInteger(a.page) && a.page >= 1) || 'page is a whole number from 1',
    jetdiff_get_edits: (a) => a.page === undefined || (Number.isInteger(a.page) && a.page >= 1) || 'page is a whole number from 1',
    jetdiff_show: (a) => typeof a.path !== 'string' ? 'path is required: a file of the view'
        : a.line !== undefined && !(Number.isInteger(a.line) && a.line >= 1) ? 'line is a whole number from 1'
            : a.startLine !== undefined && !(Number.isInteger(a.startLine) && a.startLine >= 1 && a.line && a.startLine <= a.line) ? 'startLine is a whole number from 1 to line'
                : a.side !== undefined && !['LEFT', 'RIGHT'].includes(a.side) ? 'side is RIGHT or LEFT' : true,
    jetdiff_update: (a) => a.files !== undefined && (!Array.isArray(a.files) || a.files.some((f) => typeof f?.path !== 'string' || (f.after !== undefined && typeof f.after !== 'string')))
        ? 'files is a list of {path, after?}, after a string'
        : a.patch !== undefined && typeof a.patch !== 'string' ? 'patch is a string'
            : a.title !== undefined && (typeof a.title !== 'string' || a.title.length > 200) ? 'title is a string of at most 200 characters'
                : !a.files?.length && !a.patch ? 'give files or a patch' : true,
}

/**
 * Calls tool `name` of the view `viewer` with `args`: a tools/call result ({content, isError?}), or null for a tool
 * the view has not.
 */
export async function callTool(viewer, name, args = {}) {
    const check = VALIDATORS[name]
    if (!check) return null
    const ok = check(args || {})
    if (ok !== true) return text(`Invalid arguments: ${ok}.`, true)
    try {
        return await TOOL_CALLS[name](viewer, args || {})
    } catch (e) {
        return text(e?.message || String(e), true)
    }
}

const TOOL_CALLS = {
    async jetdiff_get_view(viewer, {page}) {
        const s = await viewer.viewState()
        return paged('', JSON.stringify(s, null, 1), page, 'jetdiff_get_view')
    },

    async jetdiff_get_edits(viewer, {page}) {
        const r = await viewer.editsReport()
        const against = viewer.content ? 'your version (the new side you gave, or your last jetdiff_update)' : `${viewer.label} as GitHub has it (its new side)`
        if (!r.files) {
            return text(`No edits: the user has changed nothing in the view${viewer.content ? ' since you opened it or last updated it' : ' since it opened'}.`)
        }
        const whose = viewer.content ? 'your changes' : 'the changes'
        const n = r.takenBack.length
        const back = n ? `The user took back ${n === 1 ? `one of ${whose}` : `${n} of ${whose}`} (the old text is back, with the arrows or by hand):\n`
            + r.takenBack.map((b) => `- ${b.path}: ${b.endLine >= b.line ? `lines ${b.line}–${b.endLine}` : `the lines removed before line ${b.line}`} of the new version`).join('\n') + '\n' : ''
        const how = r.loose ? 'git apply --unidiff-zero (a hunk ends where your patch showed no more lines, so it has no context after it, which plain git apply takes for the end of the file)'
            : 'git apply, or patch -p1'
        const head = `The user's edits: ${plural(r.files, 'file')}, +${r.additions} −${r.deletions}, as a unified diff against ${against}. `
            + `Apply it in the repository's root (${how}), then commit and push yourself: the view saves nothing.\n`
            + back + '\n'
        return paged(head, r.patch, page, 'jetdiff_get_edits')
    },

    async jetdiff_show(viewer, {path, line, startLine, side}) {
        const done = await viewer.show({path, line, startLine, side})
        const where = `${path}${line ? startLine ? `, lines ${startLine}–${line} selected` : ` at line ${line}` : ''}${side === 'LEFT' ? ' of the old version' : ''}`
        return text(done === 'card' ? `The view is a card in the conversation: it opens ${where} when they open the diff.`
            : done === 'later' ? `The view opens ${where} once it has loaded.` : `Showing ${where}.`)
    },

    async jetdiff_update(viewer, args) {
        const r = await viewer.update(args)
        if (r.refused) {
            return text(`Not updated: the user edited ${r.refused.join(', ')} since you last read the edits. Read them with jetdiff_get_edits first (a patch then applies to their text), `
                + 'or call again with force: true to make their text the old side as it is.', true)
        }
        const list = r.files.map((f) => `- ${f.path}: ${f.status === 'removed' ? 'deleted' : f.status === 'added' ? 'new' : f.status}, +${f.additions} −${f.deletions}`).join('\n')
        return text(`Updated ${plural(r.files.length, 'file')}:\n${list}\nThe user sees each as a diff from what they had (their edits included) to your version; `
            + 'their earlier edits of these files are part of the old side now, and jetdiff_get_edits reports only what they change from here.')
    },
}
