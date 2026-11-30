import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test, expect} from './fixture.js'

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
    await expect(page.locator('#land-folder-mode')).toContainText('saved to it as you type')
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
    await expect(page.locator('#btn-edit')).toBeHidden()

    // from the start page, with two picks
    await page.goto('./')
    await willPick(page, 'right', 'left')
    await page.locator('#land-compare').click()
    await expect(page.locator('#dialog')).toContainText('Compare right with…')
    await page.locator('#cf-go').click()
    await expect(page.locator('#title')).toHaveText('Compare right with left')
    await expect(page.locator('#tree .tr-file[data-file="new.txt"]')).toHaveClass(/st-removed/)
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

    test('a folder opens read-only, all its files at once: edits are downloaded, and leaving with edits not downloaded asks first', async ({page}) => {
        const dir = diskFolder('copy', {'README.md': '# Copy\n', 'src/a.ts': 'export const a = 1\n', 'src/b.ts': 'export const b = 2\n', '.git/HEAD': 'ref\n'})
        await page.goto('./')
        await expect(page.locator('#land-folder-mode')).toContainText('This browser opens a folder read-only')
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
})

test.describe('offline', () => {
    test.use({serviceWorkers: 'allow'})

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
