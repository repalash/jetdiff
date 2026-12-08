import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test, expect, PR} from './fixture.js'
import {NO_LOCAL_NETWORK_CHECKS, askApp, callViewTool, openChat, received, shown} from './mcp-host.js'
import {fileDiff} from '../js/patch.js'

// The MCP App as the agent's editor, in the tests' strict chat (tests/mcp-host.js): the agent's own change (files or a
// patch) shown from the tool's input, the user's edits on the new side (typing, the arrows, Undo), and the view's tools
// the chat calls (tools/list, tools/call): what is shown, the edits as a patch the agent applies (git apply, here), a file
// at a line, a follow-up version; and Send, the message the user sends the chat.
test.use(NO_LOCAL_NETWORK_CHECKS)

const GREET_OLD = 'export function greet(name) {\n    return \'Hello, \' + name\n}\n'
const GREET_NEW = 'export function greet(name, mark) {\n    return \'Hello, \' + name + mark\n}\n'
const FILES = [
    {path: 'src/greet.js', before: GREET_OLD, after: GREET_NEW},
    {path: 'src/answer.js', after: 'export const answer = 42\n'},
    {path: 'docs/old.md', before: '# Old\n'},
]
// the arrows' test (as tests/apply.spec.js): three lines changed, one added
const OLD = 'x\none\ntwo\nthree\ny\nkeep\nend\n'
const NEW = 'x\nONE\nTWO\nTHREE\ny\nkeep\nadded\nend\n'


// in the page: the editor in `sel` with a model, the side-by-side viewer's side or the unified view's new side (its second)
const editorIn = (s) => window.monaco.editor.getEditors().filter((e) => e.getContainerDomNode().closest(s) && e.getModel()).at(-1)

/** The text of the editor in `sel` (the side-by-side viewer's right side by default). */
const sideText = (frame, sel = '.sbs-right') => frame.evaluate(`(${editorIn})(${JSON.stringify(sel)})?.getModel().getValue()`)

/** Types `text` at the start of line `line` of the editor in `sel`, as the user would. */
async function typeAt(page, frame, line, text, sel = '.sbs-right') {
    await frame.evaluate(`{const ed = (${editorIn})(${JSON.stringify(sel)}); ed.setPosition({lineNumber: ${line}, column: 1}); ed.focus()}`)
    // a long text goes in at once, as a paste would
    if (text.length > 200) await page.keyboard.insertText(text)
    else await page.keyboard.type(text)
}

/** The unified diff in a jetdiff_get_edits result. */
const diffOf = (text) => text.slice(text.indexOf('diff --git'))

/** `files` ({path: text}) in a folder of their own with `patch` applied by git apply (`args` more of its options): the folder's files. */
function gitApply(files, patch, args = []) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jetdiff-apply-'))
    for (const [p, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, p)), {recursive: true})
        fs.writeFileSync(path.join(dir, p), text)
    }
    execFileSync('git', ['apply', ...args, '-'], {cwd: dir, input: patch})
    const out = {}
    const read = (d) => {
        for (const e of fs.readdirSync(path.join(dir, d), {withFileTypes: true})) {
            const p = path.posix.join(d, e.name)
            if (e.isDirectory()) read(p)
            else out[p] = fs.readFileSync(path.join(dir, p), 'utf8')
        }
    }
    read('')
    fs.rmSync(dir, {recursive: true})
    return out
}

/** The arrow into the side `to` of the change at the 0-based line `line` of the side it applies from (tests/fixture.js clickArrow). */
async function clickArrow(page, app, to, line) {
    const box = await app.locator('.mv-view-sbs .sbs-divider').boundingBox()
    const x = to === 'R' ? 9 : box.width - 9, y = line * 20 + 10
    await page.mouse.move(box.x + x, box.y + y)
    await page.mouse.click(box.x + x, box.y + y)
}

test('the agent\'s change as files: shown from the tool\'s input, as data (never HTML); the new side editable, an added file as one editor, a deleted one read-only', async ({page}) => {
    const evil = '<img src=x onerror="window.pwned=1">'
    const chat = await openChat(page, {title: `Greet with a mark ${evil}`, files: [...FILES, {path: 'src/evil.html', before: '', after: `${evil}\n`}]})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('#title')).toHaveText(`Greet with a mark ${evil}`)
    // no project: the title alone names it, and the count is the tree's root only
    await expect(app.locator('#label')).toBeHidden()
    await expect(app.locator('.mv-tree .tr-dir').first()).toContainText('4 files')
    await expect(app.locator('#open')).toBeHidden()
    await expect(app.locator('.mv-github')).toBeHidden()
    await expect(app.locator('.mv-tree .tr-file')).toHaveCount(4)
    // the first file of the tree's order with a new side (docs/old.md, deleted, is first)
    await expect(app.locator('.mv-tree .tr-file.sel')).toHaveAttribute('data-file', 'src/answer.js')
    await app.locator('.mv-tree .tr-file[data-file="src/greet.js"]').click()
    await expect(app.locator('.mv-view-sbs.active .sbs-head-left')).toContainText('Before')
    await expect(app.locator('.mv-view-sbs.active .sbs-head-right')).toContainText('After')
    await expect(app.locator('.mv-diff-count')).toHaveText('1 difference')
    expect(await sideText(frame)).toBe(GREET_NEW)
    expect(await sideText(frame, '.sbs-left')).toBe(GREET_OLD)
    await expect(app.locator('.mv-view-sbs > :first-child')).toHaveClass(/\beditable\b/)
    // a new file: one editor, editable
    await app.locator('.mv-tree .tr-file[data-file="src/answer.js"]').click()
    await expect(app.locator('.mv-view-sbs.active > :first-child')).toHaveClass(/\bone-R\b/)
    await expect(app.locator('.mv-view-sbs.active .sbs-head-left')).toContainText('new file')
    // a deleted file: nothing to edit
    await app.locator('.mv-tree .tr-file[data-file="docs/old.md"]').click()
    await expect(app.locator('.mv-view-sbs.active > :first-child')).toHaveClass(/\bone-L\b/)
    await expect(app.locator('.mv-view-sbs > :first-child')).not.toHaveClass(/\beditable\b/)
    // the HTML in a file is text in the editor
    await app.locator('.mv-tree .tr-file[data-file="src/evil.html"]').click()
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    expect(await sideText(frame)).toBe(`${evil}\n`)
    expect(await frame.evaluate(() => [window.pwned, document.querySelectorAll('img[src="x"]').length])).toEqual([undefined, 0])
    // a chat without ui/message has no Send
    await typeAt(page, frame, 1, 'a')
    await expect(app.locator('#send')).toBeHidden()
})

test('the agent\'s change as a patch alone: its hunks at their lines, the unchanged parts between them folded; the edits come back as a patch that applies to the real file', async ({page}) => {
    const full = Array.from({length: 100}, (_, i) => `line ${i + 1}`)
    const before = full.join('\n') + '\n'
    const after = full.map((l, i) => i === 9 ? 'line 10 changed' : i === 79 ? 'line 80 changed' : l).join('\n') + '\n'
    const patch = fileDiff('src/long.txt', before, after) + fileDiff('src/added.txt', null, 'a\nb\n')
    const chat = await openChat(page, {patch, path: 'src/long.txt', line: 80})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('#title')).toHaveText('2 changed files')
    await expect(app.locator('.mv-tree .tr-file.sel')).toHaveAttribute('data-file', 'src/long.txt')
    await expect(app.locator('.mv-diff-count')).toHaveText('2 differences')
    // Collapse Unchanged Fragments is on: the lines the patch did not show are folded away
    await expect(app.locator('.mv-fold')).toHaveClass(/\bon\b/)
    const right = await sideText(frame)
    expect(right.split('\n')[79]).toBe('line 80 changed')
    expect(right.split('\n')[40]).toBe('')
    expect(await frame.evaluate(() => window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('.sbs-right') && e.getModel()).getPosition().lineNumber)).toBe(80)

    // the user edits a line the patch showed
    await typeAt(page, frame, 11, 'my ')
    const r = await callViewTool(page, 'jetdiff_get_edits')
    expect(r.isError).toBe(false)
    expect(r.text).toContain('The user\'s edits: 1 file, +1 −1')
    expect(r.text).toContain('git apply, or patch -p1')
    // its context is only lines the patch showed, so it applies to the real file
    const applied = gitApply({'src/long.txt': after}, diffOf(r.text))
    expect(applied['src/long.txt']).toBe(after.replace('line 11\n', 'my line 11\n'))

    // an edit of the last line a hunk showed has no context after it: git apply is told so
    await typeAt(page, frame, 13, 'end ')
    const loose = await callViewTool(page, 'jetdiff_get_edits')
    expect(loose.text).toContain('git apply --unidiff-zero')
    expect(gitApply({'src/long.txt': after}, diffOf(loose.text), ['--unidiff-zero'])['src/long.txt']).toBe(after.replace('line 11\n', 'my line 11\n').replace('line 13\n', 'end line 13\n'))
})

test('a patch alone: the lines it does not show fold for good, unnumbered, in both views; no click unfolds them', async ({page}) => {
    const full = Array.from({length: 100}, (_, i) => `line ${i + 1}`)
    const after = full.map((l, i) => i === 9 ? 'line 10 changed' : i === 79 ? 'line 80 changed' : l)
    const chat = await openChat(page, {patch: fileDiff('src/long.txt', full.join('\n') + '\n', after.join('\n') + '\n')})
    const frame = await shown(chat)
    const {app} = chat
    // the lines each editor shows: the hunks' (7–13 and 77–83), none of the empty ones between or after them
    const visible = (sel) => frame.evaluate(`(${editorIn})(${JSON.stringify(sel)}).getVisibleRanges()
        .flatMap((r) => Array.from({length: r.endLineNumber - r.startLineNumber + 1}, (_, i) => r.startLineNumber + i))`)
    const HUNKS = [7, 8, 9, 10, 11, 12, 13, 77, 78, 79, 80, 81, 82, 83]
    await expect.poll(() => visible('.sbs-right')).toEqual(HUNKS)
    expect(await visible('.sbs-left')).toEqual(HUNKS)
    // a wave in their place, before, between and after the hunks, which a click leaves folded
    await expect(app.locator('.sbs-right .sbs-fold.fixed:not(.sbs-fold-margin)')).toHaveCount(3)
    await app.locator('.sbs-right .sbs-fold.fixed:not(.sbs-fold-margin)').nth(1).click({force: true})
    await app.locator('.mv-fold').click()
    expect(await visible('.sbs-right')).toEqual(HUNKS)
    // the unified view: the same lines, its line numbers only theirs
    await app.locator('.mv-uni-btn').click()
    await expect(app.locator('.mv-view-uni.active')).toBeVisible()
    await expect.poll(() => visible('.mv-uni-ed')).toEqual(HUNKS)
    const numbers = (await app.locator('.mv-view-uni .editor.modified .line-numbers').allTextContents()).map(Number).filter(Boolean)
    expect(numbers.every((n) => HUNKS.includes(n))).toBe(true)
    await expect(app.locator('.mv-view-uni .sbs-fold.fixed:not(.sbs-fold-margin)')).toHaveCount(3)
})

test('a deleted file shows only its lines, as removed, and an added file only its own, in either view: no empty line as a change', async ({page}) => {
    const chat = await openChat(page, {files: FILES})
    const frame = await shown(chat)
    const {app} = chat
    // the lines a side's bands cover, by line
    const bands = (sel) => frame.evaluate(`(${editorIn})(${JSON.stringify(sel)}).getModel().getAllDecorations()
        .filter((d) => /^dl-/.test(d.options.className || '')).map((d) => [d.range.startLineNumber, d.range.endLineNumber])`)
    for (const view of ['sbs', 'uni']) {
        await app.locator(`.mv-${view}-btn`).click()
        await app.locator('.mv-tree .tr-file[data-file="docs/old.md"]').click()
        await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
        // one editor, the side-by-side viewer's, whatever the view
        await expect(app.locator('.mv-view-sbs.active > :first-child')).toHaveClass(/\bone-L\b/)
        await expect(app.locator('.mv-view-uni')).not.toHaveClass(/\bactive\b/)
        await expect(app.locator('.mv-diff-count')).toHaveText('1 difference')
        expect(await bands('.sbs-left')).toEqual([[1, 1]])
        await app.locator('.mv-tree .tr-file[data-file="src/answer.js"]').click()
        await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
        await expect(app.locator('.mv-view-sbs.active > :first-child')).toHaveClass(/\bone-R\b/)
        expect(await bands('.sbs-right')).toEqual([[1, 1]])
        // a modified file in the unified view is Monaco's unified diff
        await app.locator('.mv-tree .tr-file[data-file="src/greet.js"]').click()
        await expect(app.locator(view === 'sbs' ? '.mv-view-sbs.active' : '.mv-view-uni.active')).toBeVisible()
    }
})

test('the user\'s edits as a unified diff that git apply applies to the agent\'s files, Undo, and No edits when there are none', async ({page}) => {
    const chat = await openChat(page, {files: FILES, path: 'src/greet.js'})
    const frame = await shown(chat)
    const {app} = chat
    expect((await callViewTool(page, 'jetdiff_get_edits')).text).toBe('No edits: the user has changed nothing in the view since you opened it or last updated it.')
    await expect(app.locator('.mv-undo')).toBeDisabled()
    await typeAt(page, frame, 2, '// the mark ends it\n')
    await expect(app.locator('.mv-undo')).toBeEnabled()
    await app.locator('.mv-tree .tr-file[data-file="src/answer.js"]').click()
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    await typeAt(page, frame, 2, 'export const question = 6 * 7\n')
    const r = await callViewTool(page, 'jetdiff_get_edits')
    expect(r.text).toContain('The user\'s edits: 2 files, +2 −0')
    expect(r.text).toContain('commit and push yourself')
    // applied to the agent's version, the patch gives the user's
    const applied = gitApply({'src/greet.js': GREET_NEW, 'src/answer.js': 'export const answer = 42\n'}, diffOf(r.text))
    const greet = GREET_NEW.replace('    return', '// the mark ends it\n    return')
    expect(applied).toEqual({'src/greet.js': greet, 'src/answer.js': 'export const answer = 42\nexport const question = 6 * 7\n'})
    // the edits stay with the file: back to it, they are there
    await app.locator('.mv-tree .tr-file[data-file="src/greet.js"]').click()
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    expect(await sideText(frame)).toBe(greet)
    // Undo, in the file shown since it opened
    await app.locator('.mv-tree .tr-file[data-file="src/answer.js"]').click()
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    await typeAt(page, frame, 1, 'abc')
    await app.locator('.mv-undo').click()
    await expect.poll(() => sideText(frame)).toBe('export const answer = 42\nexport const question = 6 * 7\n')
})

test('an arrow takes back one of the agent\'s changes: the edits say so, with the patch that does it; Undo puts it back', async ({page}) => {
    const chat = await openChat(page, {files: [{path: 'a.txt', before: OLD, after: NEW}]})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('.mv-diff-count')).toHaveText('2 differences')
    await clickArrow(page, app, 'R', 6)
    await expect(app.locator('.mv-diff-count')).toHaveText('1 difference')
    expect(await sideText(frame)).toBe('x\nONE\nTWO\nTHREE\ny\nkeep\nend\n')
    const r = await callViewTool(page, 'jetdiff_get_edits')
    expect(r.text).toContain('The user took back one of your changes')
    expect(r.text).toContain('- a.txt: lines 7–7 of the new version')
    expect(gitApply({'a.txt': NEW}, diffOf(r.text))['a.txt']).toBe('x\nONE\nTWO\nTHREE\ny\nkeep\nend\n')
    await app.locator('.mv-undo').click()
    await expect(app.locator('.mv-diff-count')).toHaveText('2 differences')
    expect((await callViewTool(page, 'jetdiff_get_edits')).text).toMatch(/^No edits: /)

    // in the unified view, the Revert arrow in the gutter
    await app.locator('.mv-uni-btn').click()
    await expect(app.locator('.mv-view-uni.active')).toBeVisible()
    await expect(app.locator('.mv-view-uni .jd-apply-revert')).toHaveCount(2)
    await app.locator('.mv-view-uni .jd-apply-revert').first().click()
    await expect.poll(() => sideText(frame, '.mv-uni-ed')).toBe('x\none\ntwo\nthree\ny\nkeep\nadded\nend\n')
    expect((await callViewTool(page, 'jetdiff_get_edits')).text).toContain('- a.txt: lines 2–4 of the new version')
})

test('the view\'s tools: listed with titles, what the view shows and selects, a file shown at its lines; an unknown one an error', async ({page}) => {
    const chat = await openChat(page, {title: 'Greet', files: FILES})
    const frame = await shown(chat)
    const {app} = chat
    const list = (await askApp(page, 'tools/list')).result.tools
    expect(list.map((t) => t.name)).toEqual(['jetdiff_get_view', 'jetdiff_get_edits', 'jetdiff_show', 'jetdiff_update'])
    expect(list.every((t) => t.title && t.description && t.inputSchema.type === 'object')).toBe(true)
    // reading and showing are read-only; an update changes only what the view shows, for the user to review
    expect(Object.fromEntries(list.map((t) => [t.name, t.annotations]))).toEqual({jetdiff_get_view: {readOnlyHint: true}, jetdiff_get_edits: {readOnlyHint: true},
        jetdiff_show: {readOnlyHint: true}, jetdiff_update: {readOnlyHint: false, destructiveHint: false}})
    expect(await askApp(page, 'tools/call', {name: 'nope', arguments: {}})).toMatchObject({error: {code: -32602}})
    expect(await callViewTool(page, 'jetdiff_show', {path: 'src/greet.js', line: 0})).toMatchObject({isError: true, text: expect.stringContaining('line is a whole number')})
    expect(await callViewTool(page, 'jetdiff_show', {path: 'nope.js', line: 1})).toMatchObject({isError: true, text: expect.stringContaining('nope.js is not in the view')})

    expect(await callViewTool(page, 'jetdiff_show', {path: 'src/greet.js', startLine: 1, line: 2})).toEqual({text: 'Showing src/greet.js, lines 1–2 selected.', isError: false, error: undefined})
    await expect(app.locator('.mv-tree .tr-file.sel')).toHaveAttribute('data-file', 'src/greet.js')
    const view = JSON.parse((await callViewTool(page, 'jetdiff_get_view')).text)
    expect(view).toMatchObject({title: 'Greet', source: 'the content you gave open_in_jetdiff', kind: 'changes', shown: 'src/greet.js',
        files: [{path: 'docs/old.md', status: 'removed'}, {path: 'src/answer.js', status: 'added'}, {path: 'src/greet.js', status: 'modified'}],
        place: {path: 'src/greet.js', side: 'RIGHT', line: 2, selection: {startLine: 1, endLine: 2, text: GREET_NEW.split('\n').slice(0, 2).join('\n')}}})
    // the old side's lines
    await callViewTool(page, 'jetdiff_show', {path: 'src/greet.js', line: 2, side: 'LEFT'})
    expect(await frame.evaluate(() => window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('.sbs-left') && e.getModel()).getPosition().lineNumber)).toBe(2)
})

test('jetdiff_update: refused over edits the agent has not read; then the agent\'s follow-up shows as a diff from what the user has, as files or a patch', async ({page}) => {
    const chat = await openChat(page, {title: 'Arrows', files: [{path: 'a.txt', before: OLD, after: NEW}]})
    const frame = await shown(chat)
    const {app} = chat
    await typeAt(page, frame, 1, '// note\n')
    const mine = '// note\n' + NEW
    const patch = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -8,2 +8,2 @@\n added\n-end\n+END\n'
    const refused = await callViewTool(page, 'jetdiff_update', {patch})
    expect(refused).toMatchObject({isError: true, text: expect.stringContaining('the user edited a.txt since you last read the edits')})
    expect(await sideText(frame)).toBe(mine)

    await callViewTool(page, 'jetdiff_get_edits')
    const r = await callViewTool(page, 'jetdiff_update', {title: 'Arrows, and END', patch})
    expect(r.isError).toBe(false)
    expect(r.text).toContain('- a.txt: modified, +1 −1')
    await expect(app.locator('#title')).toHaveText('Arrows, and END')
    // the old side is what the user had, the new one the agent's
    await expect(app.locator('.mv-diff-count')).toHaveText('1 difference')
    expect(await sideText(frame, '.sbs-left')).toBe(mine)
    expect(await sideText(frame)).toBe(mine.replace('end\n', 'END\n'))
    expect((await callViewTool(page, 'jetdiff_get_edits')).text).toMatch(/^No edits: /)
    // the user's next edit is against the agent's new version
    await typeAt(page, frame, 2, 'X')
    const next = await callViewTool(page, 'jetdiff_get_edits')
    expect(next.text).toContain('+1 −1')
    expect(gitApply({'a.txt': mine.replace('end\n', 'END\n')}, diffOf(next.text))['a.txt']).toBe(mine.replace('end\n', 'END\n').replace('\nx\n', '\nXx\n'))

    // as files: a new one, and one deleted
    const files = await callViewTool(page, 'jetdiff_update', {files: [{path: 'b.txt', after: 'bee\n'}, {path: 'a.txt'}]})
    expect(files.text).toMatch(/- b\.txt: new, \+1 −0\n- a\.txt: deleted/)
    await expect(app.locator('.mv-tree .tr-file')).toHaveCount(2)
    // the file shown, updated, shows again: deleted now, nothing to edit
    await expect(app.locator('.mv-tree .tr-file.sel')).toHaveAttribute('data-file', 'a.txt')
    await expect(app.locator('.mv-view-sbs.active > :first-child')).toHaveClass(/\bone-L\b/)
    await app.locator('.mv-tree .tr-file[data-file="b.txt"]').click()
    await expect.poll(() => sideText(frame)).toBe('bee\n')
    expect(await callViewTool(page, 'jetdiff_update', {patch: 'diff --git a/nope b/nope\n--- a/nope\n+++ b/nope\n@@ -1 +1 @@\n-a\n+b\n'})).toMatchObject({isError: true, text: expect.stringContaining('nope is not in the view')})
})

test('Send to Claude: on the user\'s tap, a message with their edits as a patch, or where to read a long one; the chat told where the user is', async ({page}) => {
    const chat = await openChat(page, {files: [{path: 'a.txt', before: OLD, after: NEW}]}, {capabilities: {message: {}, updateModelContext: {}}, hostName: 'Claude'})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('#send')).toBeHidden()
    await typeAt(page, frame, 1, 'first\n')
    await expect(app.locator('#send')).toBeVisible()
    await expect(app.locator('#send')).toHaveText('Send to Claude')
    expect(await received(page, 'ui/message')).toEqual([])
    await app.locator('#send').click()
    await expect(app.locator('#send')).toHaveText('Sent')
    await expect(app.locator('#send')).toBeDisabled()
    const [message] = await received(page, 'ui/message')
    expect(message.params.role).toBe('user')
    const text = message.params.content[0].text
    expect(text).toMatch(/^I edited 1 file in jetdiff \(\+1 −0\)\.\n\n```diff\ndiff --git a\/a\.txt b\/a\.txt\n/)
    expect(gitApply({'a.txt': NEW}, text.slice(text.indexOf('diff --git'), text.lastIndexOf('```')))['a.txt']).toBe('first\n' + NEW)
    // the edits sent count as read: an update goes ahead
    expect((await callViewTool(page, 'jetdiff_update', {files: [{path: 'a.txt', after: 'first\n' + NEW + 'more\n'}]})).isError).toBe(false)
    // an edit too long for a message: where to read it
    await typeAt(page, frame, 1, 'y'.repeat(9000))
    await expect(app.locator('#send')).toHaveText('Send to Claude')
    await app.locator('#send').click()
    await expect.poll(async () => (await received(page, 'ui/message')).length).toBe(2)
    expect((await received(page, 'ui/message'))[1].params.content[0].text).toMatch(/^I edited 1 file in jetdiff \(\+1 −1\)\. The diff is too long for this message \(a\.txt\): read it with the jetdiff_get_edits tool\.$/)
    // where the user is, for the chat's model
    await frame.evaluate(() => {
        const ed = window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('.sbs-right') && e.getModel())
        ed.setSelection({startLineNumber: 3, startColumn: 1, endLineNumber: 4, endColumn: 4})
    })
    await expect.poll(async () => (await received(page, 'ui/update-model-context')).at(-1)?.params.content[0].text).toBe('In jetdiff, the user is at a.txt, lines 3–4 selected of the new side.\n\nONE\nTWO')
})

test('a chat that is not Claude: Send to chat; no context sent where the chat does not take it', async ({page}) => {
    const chat = await openChat(page, {files: [{path: 'a.txt', before: OLD, after: NEW}]}, {capabilities: {message: {}}})
    const frame = await shown(chat)
    await typeAt(page, frame, 1, 'z')
    await expect(chat.app.locator('#send')).toHaveText('Send to chat')
    await page.waitForTimeout(800)
    expect(await received(page, 'ui/update-model-context')).toEqual([])
})

test('a GitHub link as before, and its view\'s tools: no jetdiff_update; the edits against the pull request\'s head', async ({page}) => {
    const chat = await openChat(page, {url: `https://github.com/${PR.replace(/\/(\d+)$/, '/pull/$1')}`})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('#open')).toBeVisible()
    await expect.poll(async () => (await received(page, 'notifications/tools/list_changed')).length).toBe(1)
    expect((await askApp(page, 'tools/list')).result.tools.map((t) => t.name)).toEqual(['jetdiff_get_view', 'jetdiff_get_edits', 'jetdiff_show'])
    expect(JSON.parse((await callViewTool(page, 'jetdiff_get_view')).text)).toMatchObject({kind: 'pull request', source: expect.stringContaining('?pr=repalash/threepipe/193'), shown: 'plugins/cloud/src/auth/CloudAuth.ts'})
    await callViewTool(page, 'jetdiff_show', {path: 'plugins/cloud/tests/auth.test.ts', line: 3})
    await expect(app.locator('.mv-pos')).toHaveText('2/5')
    await typeAt(page, frame, 1, '// reviewed\n')
    const r = await callViewTool(page, 'jetdiff_get_edits')
    expect(r.text).toContain('against repalash/threepipe#193 as GitHub has it')
    expect(diffOf(r.text)).toMatch(/^diff --git a\/plugins\/cloud\/tests\/auth\.test\.ts b\/plugins\/cloud\/tests\/auth\.test\.ts\n--- a\/.*\n\+\+\+ b\/.*\n@@ -1,3 \+1,4 @@\n\+\/\/ reviewed\n/)
})

test('the agent\'s change on a phone: a card with its title and files; jetdiff_show picks the file it opens; full screen, unified and editable @phone', async ({page}) => {
    const chat = await openChat(page, {title: 'Greet with a mark', files: FILES}, {width: 390, maxHeight: 700, full: {width: 390, height: 700}, platform: 'mobile'})
    await shown(chat, {open: false})
    const {app} = chat
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'card')
    // the header is the change's title; the card has its details, without the title again
    await expect(app.locator('#title')).toHaveText('Greet with a mark')
    await expect(app.locator('.mv-card-title')).toBeHidden()
    await expect(app.locator('.mv-card-meta')).toHaveText(/^3 files changed\+\d+ −\d+$/)
    await expect(app.locator('.mv-card-file')).toHaveCount(3)
    expect((await callViewTool(page, 'jetdiff_show', {path: 'src/greet.js', line: 2})).text).toBe('The view is a card in the conversation: it opens src/greet.js at line 2 when they open the diff.')
    await expect(app.locator('.mv-card-file').first()).toHaveAttribute('data-file', 'src/greet.js')
    await app.locator('.mv-card-open').click()
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'full')
    await expect(app.locator('.mv-view-uni.active .uni-head')).toContainText('src/greet.js')
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    const frame = chat.view()
    await typeAt(page, frame, 1, '// ', '.mv-uni-ed')
    expect((await callViewTool(page, 'jetdiff_get_edits')).text).toContain('+1 −1')
})
