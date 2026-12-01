import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {strFromU8, unzipSync} from 'fflate'
import {test, expect, clickArrow, sideText} from './fixture.js'

// Playwright cannot drive the browser's folder picker: the Origin Private File System gives real directory handles, and
// showDirectoryPicker is stubbed to hand them out. The read-only mode (no showDirectoryPicker) takes a real folder through
// the webkitdirectory input.

/** Makes the folder `name` in the page's private file system with `files` (path -> text, or an array of bytes). */
async function makeFolder(page, name, files) {
    await page.evaluate(async ([name, files]) => {
        const root = await navigator.storage.getDirectory()
        const dir = await root.getDirectoryHandle(name, {create: true})
        for (const [p, content] of Object.entries(files)) {
            const parts = p.split('/'), file = parts.pop()
            let d = dir
            for (const part of parts) d = await d.getDirectoryHandle(part, {create: true})
            const w = await (await d.getFileHandle(file, {create: true})).createWritable()
            await w.write(Array.isArray(content) ? new Uint8Array(content) : content)
            await w.close()
        }
    }, [name, files])
}

/** The next folder pickers give the folders `names` of the private file system, in turn. */
async function willPick(page, ...names) {
    await page.evaluate((names) => {
        window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(names.shift())
    }, names)
}

/** Drops the folders `names` of the private file system on the page, as Chrome hands them out (getAsFileSystemHandle). */
async function dropFolders(page, ...names) {
    await page.evaluate(async (names) => {
        const root = await navigator.storage.getDirectory()
        const handles = await Promise.all(names.map((n) => root.getDirectoryHandle(n)))
        const items = handles.map((h) => ({kind: 'file', getAsFileSystemHandle: async () => h, webkitGetAsEntry: () => null, getAsFile: () => null}))
        // a page cannot make a DataTransfer of folders: the event carries one as the browser's would read
        const drop = new Event('drop', {cancelable: true})
        Object.defineProperty(drop, 'dataTransfer', {value: {items}})
        window.dispatchEvent(drop)
    }, names)
}

/** The text of `p` in the private file system's folder `name`, or null. */
const diskText = (page, name, p) => page.evaluate(async ([name, p]) => {
    let d = await (await navigator.storage.getDirectory()).getDirectoryHandle(name)
    const parts = p.split('/'), file = parts.pop()
    try {
        for (const part of parts) d = await d.getDirectoryHandle(part)
        return await (await (await d.getFileHandle(file)).getFile()).text()
    } catch {
        return null
    }
}, [name, p])

const row = (page, p) => page.locator(`#tree .tr-file[data-file="${p}"]`)
const dirRow = (page, name) => page.locator('#tree .tr-dir', {has: page.locator(`.tn:text-is("${name}")`)})

const PROJECT = {
    'README.md': '# Demo\n\nA local folder.\n',
    'src/main.ts': 'export const answer = 42\n',
    'src/util/text.ts': 'export function shout(s: string) {\n    return s.toUpperCase()\n}\n',
    'notes.txt': 'one\ntwo\nthree\n',
    '.git/HEAD': 'ref: refs/heads/main\n',
}

/** Opens the folder `name` from the start page. */
async function openFolder(page, name) {
    await willPick(page, name)
    await page.locator('#land-folder').click()
    await expect(page.locator('#tree .tr-dir').first()).toBeVisible({timeout: 30000})
    await expect(page.locator('#loading-bar')).not.toHaveClass(/\bon\b/)
}

/** Types `text` at the end of the first line of the file shown on its own, which then shows against its first read. */
async function typeInFile(page, text) {
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(text)
    await expect(page.locator('#view-sbs.active, #view-unified.active')).toHaveCount(1)
}

test('Open Folder shows its files in the Project tree, read per folder, .git left out; a file opens on its own', async ({page}) => {
    await page.goto('./')
    await expect(page.locator('#land-folder-mode')).toContainText('Edits are saved to the folder as you type')
    await makeFolder(page, 'demo', PROJECT)
    await openFolder(page, 'demo')
    await expect(page).toHaveURL(/\?folder=demo/)
    await expect(page.locator('#title')).toHaveText('Local folder demo')
    await expect(page.locator('#side-title-text')).toHaveText('Project')
    await expect(page.locator('#tree .tr-dir .tn')).toHaveText(['demo', 'src'])
    await expect(page.locator('#tree .tr-file .tn')).toHaveText(['notes.txt', 'README.md'])
    await expect(page.locator('#notes')).toContainText('Edits are saved to demo as you type')
    await expect(page.locator('#notes')).toContainText('demo is a git repository: its .git folder is left out')
    // its README first, rendered
    await expect(page.locator('#view-md')).toContainText('A local folder.')
    await expect(page.locator('#btn-github')).toBeHidden()
    await expect(page.locator('#chk-viewed')).toBeHidden()
    // a folder is read as it opens
    await dirRow(page, 'src').click()
    await expect(row(page, 'src/main.ts')).toBeVisible()
    await expect(dirRow(page, 'util')).toBeVisible()
    await expect(page.locator('#tree .tr-file[data-file="src/util/text.ts"]')).toHaveCount(0)
    await dirRow(page, 'util').click()
    await row(page, 'src/util/text.ts').click()
    await expect(page.locator('#view-file')).toHaveClass(/active/)
    await expect(page.locator('#file-head')).toContainText('src/util/text.tsdemo')
    await expect(page.locator('#view-file .view-lines')).toContainText('return s.toUpperCase()')
    await expect(page).toHaveURL(/[?&]file=src%2Futil%2Ftext\.ts/)
    // Search Everywhere finds what was read, and offers the folder's actions
    await page.keyboard.press('Escape')
    await page.locator('#btn-search').click()
    await page.locator('.pal-input input').fill('compare with')
    await expect(page.locator('.pal-list')).toContainText('Compare with Folder…')
})

test('an edit is saved to the disk as you type, shows against the file as first read, and Rollback restores it', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'demo', PROJECT)
    await openFolder(page, 'demo')
    await dirRow(page, 'src').click()
    await row(page, 'src/main.ts').click()
    await expect(page.locator('#view-file .view-lines')).toContainText('export const answer = 42')
    await expect(page.locator('#btn-edit')).toHaveClass(/on/)
    await typeInFile(page, ' // edited')
    // the file shows against its first read, the caret still where it was: typing goes on
    await page.keyboard.type('!')
    await expect(page.locator('#view-sbs .sbs-head-left')).toContainText('src/main.tsas first read')
    await expect(page.locator('#view-sbs .sbs-head-right')).toContainText('Your version')
    await expect(page.locator('.sbs-head-right .tag-ed')).toHaveText('edited here')
    await expect(row(page, 'src/main.ts')).toHaveClass(/edited/)
    await expect(page.locator('#diff-count')).toHaveText('1 difference')
    await expect.poll(() => diskText(page, 'demo', 'src/main.ts')).toBe('export const answer = 42 // edited!\n')
    // nothing of a folder is stored
    expect(await page.evaluate(() => localStorage.getItem('jd.edits'))).toBeNull()
    expect(await page.evaluate(() => localStorage.getItem('jd.recent'))).toBeNull()

    // an edit made on the disk meanwhile is not overwritten
    await makeFolder(page, 'demo', {'src/main.ts': 'changed elsewhere\n'})
    await page.locator('.sbs-right .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type('?')
    await expect(page.locator('#toasts')).toContainText('src/main.ts changed on the disk since jetdiff read it: not overwritten. Your edit is kept.')
    await expect(page.locator('.sbs-head-right .tag-ro')).toHaveText('not saved')
    expect(await diskText(page, 'demo', 'src/main.ts')).toBe('changed elsewhere\n')
    await page.locator('.toast-action', {hasText: 'Overwrite'}).click()
    await expect.poll(() => diskText(page, 'demo', 'src/main.ts')).toBe('export const answer = 42 // edited!?\n')
    await expect(page.locator('.sbs-head-right .tag-ro')).toHaveCount(0)

    // Rollback: the file as first read, on the disk too
    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-local-text')).toContainText('Saved to demo as you type.')
    await expect(page.locator('#cmt-msg')).toBeHidden()
    await expect(page.locator('#cmt-shelve')).toBeHidden()
    await expect(page.locator('#stab-shelf')).toBeHidden()
    page.once('dialog', (d) => d.accept())
    await page.locator('#cmt-rollback').click()
    await expect(row(page, 'src/main.ts')).not.toHaveClass(/edited/)
    await expect.poll(() => diskText(page, 'demo', 'src/main.ts')).toBe('export const answer = 42\n')
    await expect(page.locator('#view-file')).toHaveClass(/active/)
})

test('New File makes the file on the disk; Save All saves at once; a write refused says so and keeps the edit', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'demo', PROJECT)
    await openFolder(page, 'demo')
    await dirRow(page, 'src').click()
    await expect(dirRow(page, 'src')).toHaveClass(/sel/)
    await page.locator('#btn-new-file').click()
    await expect(page.locator('#dialog')).toContainText('In demo, under src/')
    await expect(page.locator('#dialog')).toContainText('It is made on the disk at once.')
    // a file of a folder not read yet is found on the disk
    await page.locator('#nf-path').fill('util/text.ts')
    await page.locator('#nf-go').click()
    await expect(page.locator('#nf-err')).toHaveText('src/util/text.ts exists already: open it from the tree')
    await page.locator('#nf-path').fill('lib/new.ts')
    await page.locator('#nf-go').click()
    await expect(row(page, 'src/lib/new.ts')).toHaveClass(/edited/)
    await expect.poll(() => diskText(page, 'demo', 'src/lib/new.ts')).toBe('')
    await expect(page.locator('.sbs-head-right .tag-add')).toHaveText('new file')
    await page.keyboard.type('export {}')
    // Save All does not wait for typing to pause
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.locator('#toasts')).toContainText('Saved src/lib/new.ts to demo')
    expect(await diskText(page, 'demo', 'src/lib/new.ts')).toBe('export {}')

    // the browser asks for permission to write, and the user says no
    await page.evaluate(() => {
        FileSystemDirectoryHandle.prototype.queryPermission = async () => 'prompt'
        FileSystemDirectoryHandle.prototype.requestPermission = async () => 'denied'
    })
    await page.keyboard.type(' // more')
    await expect(page.locator('#toasts')).toContainText('You did not allow jetdiff to save in demo: your edits are kept in this tab only, not on the disk. Save All asks again.')
    expect(await diskText(page, 'demo', 'src/lib/new.ts')).toBe('export {}')
    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-local-text')).toContainText('Not saving: you did not allow jetdiff to write to demo')
    // no more asking while typing; Save All asks again, and now the user allows it
    await page.evaluate(() => { FileSystemDirectoryHandle.prototype.requestPermission = async () => 'granted' })
    await page.locator('#cmt-save').click()
    await expect.poll(() => diskText(page, 'demo', 'src/lib/new.ts')).toBe('export {} // more')
    await expect(page.locator('#cmt-local-text')).toContainText('Saved to demo as you type.')

    // Rollback of a new file deletes it from the disk
    page.once('dialog', (d) => d.accept())
    await page.locator('#cmt-rollback').click()
    await expect(row(page, 'src/lib/new.ts')).toHaveCount(0)
    await expect.poll(() => diskText(page, 'demo', 'src/lib/new.ts')).toBeNull()
})

test('Go to Declaration finds a TypeScript declaration in a folder not read yet, and opens it there', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'demo', {...PROJECT, 'src/main.ts': 'import {shout} from \'./util/text\'\n\nexport const answer = shout(\'x\')\n'})
    await openFolder(page, 'demo')
    await dirRow(page, 'src').click()
    await row(page, 'src/main.ts').click()
    const name = page.locator('#file-ed .view-line', {hasText: 'answer'}).locator('span span', {hasText: 'shout'}).first()
    await name.click({modifiers: ['ControlOrMeta']})
    await expect(page.locator('#file-head')).toContainText('src/util/text.ts')
    await expect(row(page, 'src/util/text.ts')).toHaveClass(/sel/)
    await expect.poll(() => page.evaluate(() => {
        const ed = window.monaco.editor.getEditors().find((e) => e.hasTextFocus())
        return ed && `${ed.getPosition().lineNumber}:${ed.getPosition().column}`
    })).toBe('1:17')
})

test('a reload goes back to the start page, which opens the folder again; Back and Forward show it as it was', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'demo', PROJECT)
    await openFolder(page, 'demo')
    await dirRow(page, 'src').click()
    await row(page, 'src/main.ts').click()
    await typeInFile(page, ' // edited')
    // another view of the page, and back: the edit is there
    await page.locator('#proj').click()
    await page.locator('.menu-item', {hasText: 'Start Page'}).click()
    await expect(page.locator('#landing')).toBeVisible()
    await page.goBack()
    await expect(page.locator('.sbs-head-right .tag-ed')).toHaveText('edited here')
    await expect(row(page, 'src/main.ts')).toHaveClass(/edited/)
    await expect.poll(() => diskText(page, 'demo', 'src/main.ts')).toBe('export const answer = 42 // edited\n')

    await page.reload()
    await expect(page.locator('#land-error')).toContainText('Open demo again')
    await expect(page.locator('#land-error')).toContainText('A page cannot open a folder of this device by itself')
    await expect(page).toHaveURL(/\/$/)
    await willPick(page, 'demo')
    await page.locator('#land-error .retry').click()
    await expect(page.locator('#view-md')).toContainText('A local folder.')
})

test('Compare with Folder lists the files that differ, added, removed and changed, but not the same ones or .git', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', {
        'same.txt': 'same\n', 'changed.txt': 'old line\nkept\n', 'gone.txt': 'removed\n', 'size.txt': 'abc\n', 'sub/deep.ts': 'export const a = 1\n',
        '.git/HEAD': 'ref: refs/heads/main\n', '.git/objects/x': 'left',
    })
    await makeFolder(page, 'right', {
        'same.txt': 'same\n', 'changed.txt': 'new line\nkept\n', 'new.txt': 'added\n', 'size.txt': 'abcdef\n', 'sub/deep.ts': 'export const a = 1\n',
        '.git/HEAD': 'ref: refs/heads/other\n',
    })
    await openFolder(page, 'left')
    await willPick(page, 'right')
    await page.locator('#btn-search').click()
    await page.locator('.pal-input input').fill('Compare with Folder')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\?folder=left&with=right/)
    await expect(page.locator('#title')).toHaveText('Compare left with right')
    await expect(page.locator('#tree .tr-file')).toHaveCount(4)
    const status = (p) => page.locator(`#tree .tr-file[data-file="${p}"]`)
    await expect(status('new.txt')).toHaveClass(/st-added/)
    await expect(status('gone.txt')).toHaveClass(/st-removed/)
    await expect(status('changed.txt')).toHaveClass(/st-modified/)
    await expect(status('size.txt')).toHaveClass(/st-modified/)
    await expect(page.locator('#notes')).toContainText('2 files the same in both are not listed. .git is left out.')
    await expect(page.locator('#tree .tvd')).toHaveCount(0)
    await expect(page.locator('#chk-viewed')).toBeHidden()
    await status('changed.txt').click()
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await expect(page.locator('#view-sbs .sbs-head-left')).toContainText('leftchanged.txt')
    await expect(page.locator('#view-sbs .sbs-head-right')).toContainText('rightchanged.txt')
    await expect(page.locator('.sbs-left .view-lines')).toContainText('old line')
    await expect(page.locator('.sbs-right .view-lines')).toContainText('new line')
    await expect(page.locator('#diff-count')).toHaveText('1 difference')

    // from the start page, with two picks
    await page.goto('./')
    await willPick(page, 'right', 'left')
    await page.locator('#land-compare').click()
    await expect(page.locator('#dialog')).toContainText('Compare right with…')
    await page.locator('#cf-go').click()
    await expect(page.locator('#title')).toHaveText('Compare right with left')
    await expect(page.locator('#tree .tr-file[data-file="new.txt"]')).toHaveClass(/st-removed/)
})

/** Compares the folders `left` and `right` from the start page, and opens the file `file`. */
async function compare(page, left, right, file) {
    await willPick(page, left, right)
    await page.locator('#land-compare').click()
    await page.locator('#cf-go').click()
    await expect(page.locator('#title')).toHaveText(`Compare ${left} with ${right}`)
    if (!file) return
    await page.locator(`#tree .tr-file[data-file="${file}"]`).click()
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await expect(page.locator('#loading-bar')).not.toHaveClass(/\bon\b/)
}

const MERGE = {
    left: {'app.ts': 'const a = 1\nconst b = 2\nkeep\nconst c = 3\n', 'only-left.txt': 'left\n', 'same.txt': 'same\n', 'lib/x.ts': 'x\n'},
    right: {'app.ts': 'const a = 10\nconst b = 2\nkeep\nconst c = 30\n', 'only-right.txt': 'right\n', 'same.txt': 'same\n', 'lib/x.ts': 'X\n'},
}

test('Compare Folders: a change applied each way with its arrow and undone, either side edited, each saved to its own folder', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', MERGE.left)
    await makeFolder(page, 'right', MERGE.right)
    await compare(page, 'left', 'right', 'app.ts')
    await expect(page.locator('#diff-count')).toHaveText('2 differences')
    await expect(page.locator('#btn-edit')).toHaveClass(/on/)

    // the left side's first line into the right side
    await clickArrow(page, 'R', 0)
    expect(await sideText(page, 'R')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    await expect(page.locator('#diff-count')).toHaveText('1 difference')
    await expect.poll(() => diskText(page, 'right', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    // Undo, where the change went
    await page.keyboard.press('ControlOrMeta+z')
    expect(await sideText(page, 'R')).toBe(MERGE.right['app.ts'])
    await expect.poll(() => diskText(page, 'right', 'app.ts')).toBe(MERGE.right['app.ts'])
    // the right side's last line into the left side
    await expect(page.locator('#diff-count')).toHaveText('2 differences')
    await clickArrow(page, 'L', 3)
    expect(await sideText(page, 'L')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    await page.keyboard.press('ControlOrMeta+z')
    expect(await sideText(page, 'L')).toBe(MERGE.left['app.ts'])
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe(MERGE.left['app.ts'])

    // either side typed in, each saved to its folder; the left side's edit is the left folder's
    await page.locator('.sbs-left .view-line', {hasText: 'keep'}).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' // left')
    await page.locator('.sbs-right .view-line', {hasText: 'keep'}).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' // right')
    await expect(page.locator('.sbs-head-left .tag-ed')).toHaveText('edited here')
    await expect(page.locator('.sbs-head-right .tag-ed')).toHaveText('edited here')
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.locator('#toasts')).toContainText('Saved app.ts to left and right')
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep // left\nconst c = 3\n')
    await expect.poll(() => diskText(page, 'right', 'app.ts')).toBe('const a = 10\nconst b = 2\nkeep // right\nconst c = 30\n')

    // the Changes tab: both folders' files, each under its folder
    await page.locator('#btn-commit').click()
    await expect(page.locator('#btn-commit')).toHaveText('Changes (2)')
    await expect(page.locator('#cmt-tree .tr-dir .tn')).toHaveText(['Changes', 'left', 'right'])
    await expect(page.locator('#cmt-tree .tr-file')).toHaveCount(2)
    await expect(page.locator('#cmt-local-text')).toContainText('Saved to left as you type.')
    await expect(page.locator('#cmt-local-text')).toContainText('Saved to right as you type.')
    // Rollback of the left one's only
    await page.locator('#cmt-tree .tr-file[data-file="right/app.ts"] .tck').click()
    page.once('dialog', (d) => d.accept())
    await page.locator('#cmt-rollback').click()
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe(MERGE.left['app.ts'])
    expect(await diskText(page, 'right', 'app.ts')).toBe('const a = 10\nconst b = 2\nkeep // right\nconst c = 30\n')
    await expect(page.locator('#cmt-tree .tr-file')).toHaveCount(1)
})

test('Compare Folders: lines selected inside a change apply alone, with the keys', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', {'a.txt': 'x\none\ntwo\nthree\ny\n'})
    await makeFolder(page, 'right', {'a.txt': 'x\nONE\nTWO\nTHREE\ny\n'})
    await compare(page, 'left', 'right', 'a.txt')
    // one line of the left side's into the right side: ahead of the right side's lines, as IntelliJ applies part of a change
    await page.locator('.sbs-left .view-line', {hasText: 'two'}).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Control+Alt+r')
    expect(await sideText(page, 'R')).toBe('x\ntwo\nONE\nTWO\nTHREE\ny\n')
    // one line of the right side's into the left side: after the left side's
    await page.locator('.sbs-right .view-line', {hasText: 'THREE'}).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Control+Alt+a')
    expect(await sideText(page, 'L')).toBe('x\none\ntwo\nthree\nTHREE\ny\n')
    await expect.poll(() => diskText(page, 'left', 'a.txt')).toBe('x\none\ntwo\nthree\nTHREE\ny\n')
    await expect.poll(() => diskText(page, 'right', 'a.txt')).toBe('x\ntwo\nONE\nTWO\nTHREE\ny\n')
    // Search Everywhere's names, as IntelliJ's
    await page.locator('#btn-search').click()
    await page.locator('.pal-input input').fill('accept')
    await expect(page.locator('.pal-list')).toContainText('Accept Left Side')
    await expect(page.locator('.pal-list')).toContainText('Accept Right Side')
})

test('Compare Folders: the list copies a file to either side and deletes one only one side has; a file made the same leaves it', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', MERGE.left)
    await makeFolder(page, 'right', MERGE.right)
    await compare(page, 'left', 'right')
    const file = (p) => page.locator(`#tree .tr-file[data-file="${p}"]`)
    await expect(page.locator('#tree .tr-file')).toHaveCount(4)
    await expect(page.locator('#notes')).toContainText('1 file the same in both is not listed.')

    // a changed file, to the right
    await file('lib/x.ts').click({button: 'right'})
    await expect(page.locator('#menu')).toContainText('Copy to Right')
    await expect(page.locator('#menu')).not.toContainText('Delete')
    await page.locator('.menu-item', {hasText: 'Copy to Right'}).click()
    await expect.poll(() => diskText(page, 'right', 'lib/x.ts')).toBe('x\n')
    await expect(file('lib/x.ts')).toHaveCount(0)
    await expect(page.locator('#notes')).toContainText('2 files the same in both are not listed.')
    // a copy is an edit of that side: Rollback undoes it, and the file is listed again
    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-tree .tr-file')).toHaveCount(1)
    page.once('dialog', (d) => d.accept())
    await page.locator('#cmt-rollback').click()
    await expect.poll(() => diskText(page, 'right', 'lib/x.ts')).toBe('X\n')
    await expect(file('lib/x.ts')).toHaveClass(/st-modified/)
    await expect(page.locator('#notes')).toContainText('1 file the same in both is not listed.')
    await page.locator('#strip-changes').click()
    await file('lib/x.ts').click({button: 'right'})
    await page.locator('.menu-item', {hasText: 'Copy to Right'}).click()
    await expect(file('lib/x.ts')).toHaveCount(0)
    // a file the left side lacks, to the left: made there, its folders too
    await makeFolder(page, 'right', {'deep/new/n.txt': 'n\n'})
    await page.locator('#btn-reload').click()
    await expect(file('deep/new/n.txt')).toBeVisible()
    await file('deep/new/n.txt').click({button: 'right'})
    await page.locator('.menu-item', {hasText: 'Copy to Left'}).click()
    await expect.poll(() => diskText(page, 'left', 'deep/new/n.txt')).toBe('n\n')
    await expect(file('deep/new/n.txt')).toHaveCount(0)

    // a file only the left side has: deleted, after a question
    await file('only-left.txt').click({button: 'right'})
    await expect(page.locator('#menu')).not.toContainText('Copy to Left')
    page.once('dialog', (d) => { expect(d.message()).toBe('Delete only-left.txt from left? It is deleted on the disk.'); d.accept() })
    await page.locator('.menu-item', {hasText: 'Delete from Left'}).click()
    await expect.poll(() => diskText(page, 'left', 'only-left.txt')).toBeNull()
    await expect(file('only-left.txt')).toHaveCount(0)
    // dismissed, nothing goes
    await file('only-right.txt').click({button: 'right'})
    page.once('dialog', (d) => d.dismiss())
    await page.locator('.menu-item', {hasText: 'Delete from Right'}).click()
    await expect(file('only-right.txt')).toBeVisible()
    expect(await diskText(page, 'right', 'only-right.txt')).toBe('right\n')

    // the file shown, from Search Everywhere
    await file('app.ts').click()
    await page.locator('#btn-search').click()
    await page.locator('.pal-input input').fill('copy file to left')
    await page.keyboard.press('Enter')
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe(MERGE.right['app.ts'])
    await expect(file('app.ts')).toHaveCount(0)
    await expect(page.locator('#tree .tr-file')).toHaveCount(1)
})

test('Compare Folders: a file changed on the disk is not written over; Overwrite writes it', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', MERGE.left)
    await makeFolder(page, 'right', MERGE.right)
    await compare(page, 'left', 'right', 'app.ts')
    await makeFolder(page, 'left', {'app.ts': 'changed elsewhere\n'})
    await page.locator('.sbs-left .view-line', {hasText: 'keep'}).click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect(page.locator('#toasts')).toContainText('app.ts changed on the disk since jetdiff read it: not overwritten. Your edit is kept.')
    await expect(page.locator('.sbs-head-left .tag-ro')).toHaveText('not saved')
    expect(await diskText(page, 'left', 'app.ts')).toBe('changed elsewhere\n')
    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-err')).toContainText('left: app.ts changed on the disk')
    await page.locator('#cmt-err [data-overwrite]').click()
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep!\nconst c = 3\n')
    await expect(page.locator('.sbs-head-left .tag-ro')).toHaveCount(0)
})

test('a folder open in its own view and compared is the same folder: its edits show in both', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', MERGE.left)
    await makeFolder(page, 'right', MERGE.right)
    await openFolder(page, 'left')
    await row(page, 'same.txt').click()
    await typeInFile(page, ' and more')
    await willPick(page, 'right')
    await page.locator('#btn-search').click()
    await page.locator('.pal-input input').fill('Compare with Folder')
    await page.keyboard.press('Enter')
    await expect(page.locator('#title')).toHaveText('Compare left with right')
    await row(page, 'same.txt').click()
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await page.locator('.sbs-left .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect(page.locator('#view-sbs .sbs-head-left .tag-ed')).toHaveText('edited here')
    await page.goBack()
    await expect(page.locator('#title')).toHaveText('Local folder left')
    await expect(page.locator('.sbs-right .view-lines')).toContainText('same and more!')
    await expect.poll(() => diskText(page, 'left', 'same.txt')).toBe('same and more!\n')
})

/** A folder on the test machine's disk, for the webkitdirectory input: its path. */
function diskFolder(name, files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jetdiff-folder-'))
    for (const [p, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, name, p)), {recursive: true})
        fs.writeFileSync(path.join(root, name, p), text)
    }
    return path.join(root, name)
}

test.describe('without the File System Access API', () => {
    test.beforeEach(async ({context}) => {
        await context.addInitScript(() => { delete window.showDirectoryPicker; delete Window.prototype.showDirectoryPicker })
    })

    test('a folder dropped opens read-only, read whole, .git left out', async ({page}) => {
        await page.goto('./')
        await page.evaluate(() => {
            // a FileSystemDirectoryEntry as Firefox and Safari hand one out: entries a batch at a time, then none
            const dir = (name, children) => ({name, isDirectory: true, createReader: () => {
                let done = false
                return {readEntries: (ok) => { ok(done ? [] : children); done = true }}
            }})
            const file = (name, text) => ({name, isDirectory: false, file: (ok) => ok(new File([text], name))})
            const root = dir('copy', [file('README.md', '# Copy\n'), dir('src', [file('a.ts', 'export const a = 1\n')]), dir('.git', [file('HEAD', 'ref\n')])])
            const drop = new Event('drop', {cancelable: true})
            Object.defineProperty(drop, 'dataTransfer', {value: {items: [{kind: 'file', webkitGetAsEntry: () => root, getAsFile: () => null}]}})
            window.dispatchEvent(drop)
        })
        await expect(page.locator('#state-pill')).toHaveText('Read-only')
        await expect(page.locator('#notes')).toContainText('copy is a git repository')
        await dirRow(page, 'src').click()
        await expect(row(page, 'src/a.ts')).toBeVisible()
        await expect(page.locator('#tree .tr-dir .tn:text-is(".git")')).toHaveCount(0)
    })

    test('a folder opens read-only, all its files at once: edits are downloaded, and leaving with edits not downloaded asks first', async ({page}) => {
        const dir = diskFolder('copy', {'README.md': '# Copy\n', 'src/a.ts': 'export const a = 1\n', 'src/b.ts': 'export const b = 2\n', '.git/HEAD': 'ref\n'})
        await page.goto('./')
        await expect(page.locator('#land-folder-mode')).toContainText('This browser opens folders read-only')
        const chooser = page.waitForEvent('filechooser')
        await page.locator('#land-folder').click()
        await (await chooser).setFiles(dir)
        await expect(page.locator('#state-pill')).toHaveText('Read-only')
        await expect(page.locator('#notes')).toContainText('Read-only: this browser cannot write to a folder')
        await expect(page.locator('#notes')).toContainText('copy is a git repository')
        await dirRow(page, 'src').click()
        await expect(row(page, 'src/a.ts')).toBeVisible()
        await row(page, 'src/a.ts').click()
        await typeInFile(page, ' // mine')
        await expect(page.locator('#view-sbs .sbs-head-left')).toContainText('src/a.tsas first read')
        await row(page, 'src/b.ts').click()
        await typeInFile(page, ' // mine too')

        await page.keyboard.press('ControlOrMeta+s')
        await expect(page.locator('#toasts')).toContainText('copy is read-only in this browser: Download saves your edits')
        await page.locator('#btn-commit').click()
        await expect(page.locator('#cmt-local-text')).toContainText('A read-only copy of copy: Download saves the checked files')
        // one file as it is
        await page.locator('#cmt-tree .tr-file[data-file="src/b.ts"] .tck').click()
        let download = page.waitForEvent('download')
        await page.locator('#cmt-save').click()
        let file = await download
        expect(file.suggestedFilename()).toBe('a.ts')
        expect(fs.readFileSync(await file.path(), 'utf8')).toBe('export const a = 1 // mine\n')
        // several as a .zip
        await page.locator('#cmt-tree .tr-file[data-file="src/b.ts"] .tck').click()
        download = page.waitForEvent('download')
        await page.locator('#cmt-save').click()
        file = await download
        expect(file.suggestedFilename()).toBe('copy-edits.zip')
        const zip = fs.readFileSync(await file.path())
        expect(zip.subarray(0, 2).toString()).toBe('PK')
        expect(zip.includes('src/a.ts') && zip.includes('src/b.ts')).toBe(true)

        // an edit after the download is not downloaded: leaving the page asks first
        await page.locator('#strip-changes').click()
        await row(page, 'src/a.ts').click()
        await page.locator('.sbs-right .view-line').first().click()
        await page.keyboard.press('End')
        await page.keyboard.type('!')
        const asked = page.waitForEvent('dialog')
        page.close({runBeforeUnload: true})
        const dialog = await asked
        expect(dialog.type()).toBe('beforeunload')
        await dialog.dismiss()
    })

    test('two read-only copies compared: either side edited in the tab, the edits counted, and downloaded under each folder', async ({page}) => {
        const a = diskFolder('one', {'a.txt': 'a\nb\n', 'same.txt': 'same\n'})
        const b = diskFolder('two', {'a.txt': 'a\nB\n', 'same.txt': 'same\n'})
        await page.goto('./')
        let chooser = page.waitForEvent('filechooser')
        await page.locator('#land-folder').click()
        await (await chooser).setFiles(a)
        await expect(page.locator('#state-pill')).toHaveText('Read-only')
        // an edit of the copy counts in the compare: same.txt differs now
        await row(page, 'same.txt').click()
        await typeInFile(page, ' here')
        chooser = page.waitForEvent('filechooser')
        await page.locator('#btn-search').click()
        await page.locator('.pal-input input').fill('Compare with Folder')
        await page.keyboard.press('Enter')
        await (await chooser).setFiles(b)
        await expect(page.locator('#title')).toHaveText('Compare one with two')
        await expect(page.locator('#state-pill')).toHaveText('Read-only')
        await expect(page.locator('#tree .tr-file')).toHaveCount(2)
        await expect(page.locator('#notes')).toContainText('Each side is edited and kept in this tab (Download saves the edits)')
        await row(page, 'a.txt').click()
        await expect(page.locator('#view-sbs')).toHaveClass(/active/)
        await expect(page.locator('#loading-bar')).not.toHaveClass(/\bon\b/)
        await clickArrow(page, 'L', 1)
        // an arrow clicked while the changes wait to be computed again applies once they are (applyDiff)
        await expect.poll(() => sideText(page, 'L')).toBe('a\nB\n')
        await page.locator('.sbs-right .view-line').first().click()
        await page.keyboard.press('End')
        await page.keyboard.type('!')
        await page.keyboard.press('ControlOrMeta+s')
        await expect(page.locator('#toasts')).toContainText('one and two are read-only in this browser: Download saves your edits')
        await page.locator('#btn-commit').click()
        await expect(page.locator('#cmt-local-text')).toContainText('Read-only copies of one and two: Download saves the checked files')
        await expect(page.locator('#cmt-tree .tr-file')).toHaveCount(3)
        const download = page.waitForEvent('download')
        await page.locator('#cmt-save').click()
        const file = await download
        expect(file.suggestedFilename()).toBe('one-two-edits.zip')
        const zip = unzipSync(fs.readFileSync(await file.path()))
        expect(Object.fromEntries(Object.entries(zip).map(([k, v]) => [k, strFromU8(v)]))).toEqual({
            'one/a.txt': 'a\nB\n', 'one/same.txt': 'same here\n', 'two/a.txt': 'a!\nB\n',
        })
    })
})

test('a folder dropped on the page opens, and two dropped together are compared, the first on the left', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'demo', PROJECT)
    await makeFolder(page, 'left', MERGE.left)
    await makeFolder(page, 'right', MERGE.right)
    await dropFolders(page, 'demo')
    await expect(page.locator('#view-md')).toContainText('A local folder.')
    await row(page, 'notes.txt').click()
    await typeInFile(page, ' and more')
    await expect.poll(() => diskText(page, 'demo', 'notes.txt')).toBe('one and more\ntwo\nthree\n')
    await dropFolders(page, 'left', 'right')
    await expect(page.locator('#title')).toHaveText('Compare left with right')
    await expect(row(page, 'only-right.txt')).toHaveClass(/st-added/)
})

test('dropping three folders, or a file that is no offline pack, says what a drop does', async ({page}) => {
    await page.goto('./')
    for (const n of ['a', 'b', 'c']) await makeFolder(page, n, {'x.txt': n})
    await dropFolders(page, 'a', 'b', 'c')
    await expect(page.locator('#toasts')).toContainText('3 folders dropped: drop one to open it, or two to compare them')
    await page.evaluate(() => {
        const file = new File(['hi'], 'notes.txt')
        const drop = new Event('drop', {cancelable: true})
        Object.defineProperty(drop, 'dataTransfer', {value: {items: [{kind: 'file', getAsFileSystemHandle: async () => null, webkitGetAsEntry: () => null, getAsFile: () => file}]}})
        window.dispatchEvent(drop)
    })
    await expect(page.locator('#toasts')).toContainText('Drop a folder to open it, two folders to compare them')
    await expect(page.locator('#landing')).toBeVisible()
})

test.describe('offline', () => {
    test.use({serviceWorkers: 'allow'})

    test('two folders dropped with no network are compared, and an arrow applies a change, saved to the folder', async ({page, context}) => {
        await page.goto('./')
        await page.waitForFunction(() => navigator.serviceWorker.controller)
        await context.unrouteAll({behavior: 'ignoreErrors'})
        await context.route('**', (route) => route.abort('internetdisconnected'))
        await context.setOffline(true)
        await page.reload()
        await makeFolder(page, 'left', MERGE.left)
        await makeFolder(page, 'right', MERGE.right)
        await dropFolders(page, 'left', 'right')
        await expect(page.locator('#title')).toHaveText('Compare left with right')
        await row(page, 'app.ts').click()
        await expect(page.locator('#view-sbs')).toHaveClass(/active/)
        await expect(page.locator('#diff-count')).toHaveText('2 differences')
        await clickArrow(page, 'R', 0)
        await expect.poll(() => diskText(page, 'right', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    })

    test('a folder opens, and saves, with no network', async ({page, context}) => {
        await page.goto('./')
        await page.waitForFunction(() => navigator.serviceWorker.controller)
        await context.unrouteAll({behavior: 'ignoreErrors'})
        await context.route('**', (route) => route.abort('internetdisconnected'))
        await context.setOffline(true)
        await page.reload()
        await makeFolder(page, 'demo', PROJECT)
        await openFolder(page, 'demo')
        await expect(page.locator('#view-md')).toContainText('A local folder.')
        await row(page, 'notes.txt').click()
        await typeInFile(page, ' and more')
        await expect.poll(() => diskText(page, 'demo', 'notes.txt')).toBe('one and more\ntwo\nthree\n')
    })
})

test('@phone a folder opens, is edited and saves on a phone', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'demo', PROJECT)
    await willPick(page, 'demo')
    await page.locator('#land-folder').click()
    await expect(page.locator('#view-md')).toContainText('A local folder.')
    await page.locator('#btn-drawer').click()
    await row(page, 'notes.txt').click()
    await expect(page.locator('#view-file')).toHaveClass(/active/)
    await typeInFile(page, ' and more')
    await expect.poll(() => diskText(page, 'demo', 'notes.txt')).toBe('one and more\ntwo\nthree\n')
    await expect(page.locator('#btn-commit')).toHaveText('Changes')
})

test('@phone two folders compared on a phone: the unified view applies a change with its arrow, saved to the folder', async ({page}) => {
    await page.goto('./')
    await makeFolder(page, 'left', MERGE.left)
    await makeFolder(page, 'right', MERGE.right)
    await willPick(page, 'left', 'right')
    await page.locator('#land-compare').click()
    await page.locator('#cf-go').click()
    await expect(page.locator('#title')).toContainText('Compare')
    await page.locator('#btn-drawer').click()
    await page.locator('#tree .tr-file[data-file="app.ts"]').click()
    await expect(page.locator('#view-unified')).toHaveClass(/active/)
    await expect(page.locator('#uni-ed .jd-apply-revert')).toHaveCount(2)
    await page.locator('#uni-ed .jd-apply-revert').first().tap()
    await expect.poll(() => diskText(page, 'right', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    await expect(page.locator('#diff-count')).toHaveText('1 difference')
    // into the left side, from the glyph margin of the one editor
    await page.locator('#uni-ed .jd-apply-accept').first().tap()
    await expect.poll(() => diskText(page, 'left', 'app.ts')).toBe('const a = 1\nconst b = 2\nkeep\nconst c = 30\n')
    await expect(page.locator('#btn-commit')).toHaveText('Changes (2)')
})
