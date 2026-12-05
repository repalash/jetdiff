import {test, expect, ready, recorded, fakeBranch, HEAD, PR, PR_BRANCH} from './fixture.js'

test.use({token: true})

const R = '/repos/repalash/threepipe'
// the head branch of the recorded pull request, at its head: the files the pull request changes are in the recording
const BRANCH = PR_BRANCH
const KEY = `repalash/threepipe:${BRANCH}`
const AUTH = 'plugins/cloud/src/auth/CloudAuth.ts'
const NEW = 'c0ffee'.padEnd(40, '0')
const segments = (path) => path.split('/').map(encodeURIComponent).join('/')

const writes = (github) => github.writes.filter((w) => w.method !== 'GET' && w.path !== '/graphql')
const storedEdits = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem('jd.edits') || '{}')[k], KEY)

/** Waits for the branch's files to show. */
async function shown(page) {
    await expect(page.locator('#tree .tr-dir').first()).toBeVisible({timeout: 30000})
    await expect(page.locator('#loading-bar')).not.toHaveClass(/\bon\b/)
}

const row = (page, path) => page.locator(`#tree .tr-file[data-file="${path}"]`)
const dirRow = (page, name) => page.locator('#tree .tr-dir', {has: page.locator(`.tn:text-is("${name}")`)})

test('?branch= opens a branch: all its files in the Project tree, its README on its own, read-only until edited', async ({page}) => {
    fakeBranch(page.github)
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await shown(page)
    await expect(page.locator('#branch')).toHaveText(BRANCH)
    await expect(page.locator('#title')).toContainText('The head commit')
    await expect(page.locator('#side-title-text')).toHaveText('Project')
    // the folders start closed, as in the IDE's Project view
    await expect(page.locator('#tree .tr-dir .tn')).toHaveText(['threepipe', 'plugins/cloud', 'src'])
    await expect(page.locator('#tree .tr-file .tn')).toHaveText(['package.json', 'README.md'])
    await expect(page.locator('#tree .tvd')).toHaveCount(0)
    await expect(page.locator('#view-md')).toHaveClass(/active/)
    await expect(page.locator('#view-md')).toContainText('A 3D viewer framework.')
    await expect(page.locator('#chk-viewed')).toBeHidden()
    await expect(page.locator('#btn-edit')).toBeVisible()

    await dirRow(page, 'src').click()
    await row(page, 'src/index.ts').click()
    await expect(page.locator('#view-file')).toHaveClass(/active/)
    await expect(page.locator('#file-head')).toContainText(`${HEAD.slice(0, 8)}src/index.ts${BRANCH}`)
    await expect(page.locator('#view-file .view-lines')).toContainText('export const version = 1')
    await expect(page).toHaveURL(/[?&]file=src%2Findex\.ts/)
    await expect(page.locator('#diff-count')).toHaveText('')
    await expect(page.locator('#btn-edit')).toBeVisible()
})

test('a file of a branch is edited against its head and committed to the branch, which then shows at its new head', async ({page}) => {
    const {github} = page
    const b = fakeBranch(github)
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=src/index.ts`)
    await shown(page)
    await expect(page.locator('#view-file')).toHaveClass(/active/)
    // edited where it shows; once edited, it shows against the branch's head, the new side editable
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' // edited')
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await expect(page.locator('.sbs-head-right')).toContainText('Your version')
    await expect(row(page, 'src/index.ts')).toHaveClass(/edited/)
    await expect(page.locator('.sbs-head-right .tag-ed')).toHaveText('edited here')
    await expect.poll(() => storedEdits(page)).toEqual({head: HEAD, files: {'src/index.ts': 'export const version = 1 // edited\n'}})

    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-to')).toHaveText(`to ${BRANCH}`)
    await page.locator('#cmt-msg').fill('Bump the version')
    github.writes.length = 0
    await page.locator('#cmt-go').click()
    await expect(page.locator('#toasts')).toContainText(`Committed c0ffee0 and pushed to ${BRANCH}`)
    // the lease: the branch is where the edits were made
    expect(github.writes.find((w) => w.method === 'GET' && w.path.includes('/git/ref/')).path).toBe(`${R}/git/ref/heads/${segments(BRANCH)}`)
    expect(writes(github).map((w) => `${w.method} ${w.path}`)).toEqual([
        `POST ${R}/git/trees`, `POST ${R}/git/commits`, `PATCH ${R}/git/refs/heads/${segments(BRANCH)}`,
    ])
    const [tree, commit, ref] = writes(github)
    expect(tree.body).toEqual({base_tree: 'tree0', tree: [{path: 'src/index.ts', mode: '100644', type: 'blob', content: 'export const version = 1 // edited\n'}]})
    expect(commit.body).toMatchObject({message: 'Bump the version', parents: [HEAD]})
    expect(ref.body).toEqual({sha: NEW, force: false})
    // the branch reloads at its new head: the edit is in it now
    await expect.poll(() => github.writes.some((w) => w.path === `${R}/git/trees/root-${NEW}?recursive=1`)).toBe(true)
    expect(b.head).toBe(NEW)
    await expect(row(page, 'src/index.ts')).not.toHaveClass(/edited/)
    expect(await storedEdits(page)).toBeUndefined()

    // Undo moves the branch back, and the edit is one again
    github.writes.length = 0
    await page.locator('.toast-action', {hasText: 'Undo'}).click()
    await expect(row(page, 'src/index.ts')).toHaveClass(/edited/)
    expect(writes(github).map((w) => [w.path, w.body])).toEqual([[`${R}/git/refs/heads/${segments(BRANCH)}`, {sha: HEAD, force: true}]])
    expect(b.head).toBe(HEAD)
    await expect.poll(() => storedEdits(page)).toEqual({head: HEAD, files: {'src/index.ts': 'export const version = 1 // edited\n'}})
})

test('a GitHub tree or blob path opens the branch it names, the longest that matches, at the folder or the file', async ({page}) => {
    fakeBranch(page.github, {branches: ['dev', 'fix', BRANCH]})
    await page.goto(`./repalash/threepipe/tree/${BRANCH}/src`)
    await shown(page)
    await expect(page).toHaveURL(`./?branch=${encodeURIComponent(`repalash/threepipe/${BRANCH}`)}&file=src`)
    await expect(page.locator('#branch')).toHaveText(BRANCH)
    // the folder is selected, open
    await expect(dirRow(page, 'src')).toHaveClass(/sel/)
    await expect(row(page, 'src/index.ts')).toBeVisible()
    await expect(page.locator('#view-msg')).toContainText(`Choose a file of ${BRANCH}`)

    await page.goto(`./repalash/threepipe/blob/${BRANCH}/src/viewer/Viewer.ts`)
    await shown(page)
    await expect(page.locator('#view-file .view-lines')).toContainText('export class Viewer {}')
    await expect(row(page, 'src/viewer/Viewer.ts')).toHaveClass(/sel/)

    // the start page takes them too
    await page.goto('./')
    await page.locator('#open-input').fill(`https://github.com/repalash/threepipe/blob/${BRANCH}/package.json`)
    await page.locator('#open-input').press('Enter')
    await expect(page.locator('#view-file .view-lines')).toContainText('"name": "threepipe"')

    await page.goto('./repalash/threepipe/tree/v0.6.0/src')
    await expect(page.locator('#land-error')).toContainText('repalash/threepipe has no branch that v0.6.0/src starts with')
})

test('a link\'s line (line=, as the MCP server writes it): a blob link\'s file opens with the caret there, a repository link keeps its file', async ({page}) => {
    const long = Array.from({length: 120}, (_, i) => `export const v${i + 1} = ${i + 1}`).join('\n') + '\n'
    const b = fakeBranch(page.github, {branches: ['dev', BRANCH], text: {'src/index.ts': long}})
    const caret = () => page.evaluate(() => window.monaco?.editor.getEditors().find((e) => e.getContainerDomNode().closest('#view-file'))?.getPosition()?.lineNumber)
    await page.goto(`./?blob=repalash/threepipe/${BRANCH}/src/index.ts&line=80`)
    await shown(page)
    await expect(page.locator('#view-file .view-lines')).toContainText('export const v80 = 80')
    await expect.poll(caret).toBe(80)
    // a repository opens its default branch, at the file the link names
    b.name = 'dev'
    await page.goto('./?repo=repalash/threepipe&file=src/index.ts&line=7')
    await shown(page)
    await expect(page).toHaveURL(/branch=repalash%2Fthreepipe%2Fdev&file=src%2Findex\.ts&line=7/)
    await expect.poll(caret).toBe(7)
})

test('while GitHub is asked which branch a link names, the splash says so, and the branch opens once it answers', async ({page, context}) => {
    fakeBranch(page.github, {branches: [BRANCH]})
    let release
    const held = new Promise((r) => { release = r })
    await context.route('https://api.github.com/repos/repalash/threepipe/git/matching-refs/**', async (route) => { await held; await route.fallback() })
    await page.goto(`./repalash/threepipe/blob/${BRANCH}/src/viewer/Viewer.ts`)
    await expect(page.locator('#splash-status')).toHaveText(`Finding the branch of ${BRANCH}/src/viewer/Viewer.ts in repalash/threepipe on GitHub…`)
    await expect(page.locator('.splash')).toBeVisible()
    release()
    await expect(page.locator('#view-file .view-lines')).toContainText('export class Viewer {}')
    await expect(page.locator('.splash')).toBeHidden()
})

test('from the start page, the message that the branch is being found goes once the branch opens', async ({page}) => {
    fakeBranch(page.github, {branches: [BRANCH]})
    await page.goto('./')
    await page.locator('#open-input').fill(`https://github.com/repalash/threepipe/blob/${BRANCH}/package.json`)
    await page.locator('#open-input').press('Enter')
    await expect(page.locator('#view-file .view-lines')).toContainText('"name": "threepipe"')
    await expect(page.locator('#toasts')).not.toContainText('Finding the branch')
})

test('a repository\'s own link, or owner/repo on the start page, opens its default branch', async ({page}) => {
    fakeBranch(page.github, {name: 'dev'})
    await page.goto('./repalash/threepipe')
    await shown(page)
    await expect(page.locator('#branch')).toHaveText('dev')
    expect(new URL(page.url()).searchParams.get('branch')).toBe('repalash/threepipe/dev')
    await page.goto('./')
    await page.locator('#open-input').fill('repalash/threepipe')
    await page.locator('#open-form button').click()
    await shown(page)
    await expect(page.locator('#branch')).toHaveText('dev')
})

test('New File makes a file under the folder selected, which commits as added', async ({page}) => {
    const {github} = page
    fakeBranch(github)
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=src/index.ts`)
    await shown(page)
    await dirRow(page, 'viewer').click()
    await expect(dirRow(page, 'viewer')).toHaveClass(/sel/)
    await page.locator('#btn-new-file').click()
    await expect(page.locator('#dialog')).toContainText('under src/viewer/')
    await page.locator('#nf-path').fill('Viewer.ts')
    await page.locator('#nf-go').click()
    await expect(page.locator('#nf-err')).toHaveText('src/viewer/Viewer.ts exists already: open it from the tree')
    await page.locator('#nf-path').fill('../x.ts')
    await page.locator('#nf-go').click()
    await expect(page.locator('#nf-err')).toHaveText('A path has no . or .. in it')
    await page.locator('#nf-path').fill('tools/Helper.ts')
    await page.locator('#nf-go').click()
    // an empty file, open to edit
    await expect(row(page, 'src/viewer/tools/Helper.ts')).toHaveClass(/st-added/)
    await expect(row(page, 'src/viewer/tools/Helper.ts')).toHaveClass(/sel/)
    await expect(page.locator('.sbs-head-right .tag-add')).toHaveText('new file')
    await expect(page.locator('#btn-edit')).toHaveClass(/\bon\b/)
    await page.keyboard.type('export const help = true')
    await expect.poll(() => storedEdits(page)).toEqual({head: HEAD, files: {'src/viewer/tools/Helper.ts': 'export const help = true'}, added: ['src/viewer/tools/Helper.ts']})

    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-count')).toHaveText('0 modified, 1 added')
    await expect(page.locator('#cmt-tree .tr-file')).toHaveClass(/st-added/)
    await page.locator('#cmt-msg').fill('Add a helper')
    github.writes.length = 0
    await page.locator('#cmt-go').click()
    await expect(page.locator('#toasts')).toContainText('Committed c0ffee0')
    // its folder is not in the branch yet: read, and found missing
    expect(github.writes.map((w) => w.path)).toContain(`${R}/git/trees/${encodeURIComponent(`${HEAD}:src/viewer/tools`)}`)
    expect(writes(github)[0].body.tree).toEqual([{path: 'src/viewer/tools/Helper.ts', mode: '100644', type: 'blob', content: 'export const help = true'}])
})

test('a new file that is in the branch already is not committed over it', async ({page}) => {
    const {github} = page
    const b = fakeBranch(github)
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await shown(page)
    await page.locator('#btn-new-file').click()
    await page.locator('#nf-path').fill('NOTES.md')
    await page.locator('#nf-go').click()
    await expect(page.locator('.sbs-head-right .tag-add')).toBeVisible()
    await page.keyboard.type('mine')
    // made on GitHub meanwhile
    b.files = [...b.files, 'NOTES.md']
    await page.locator('#btn-commit').click()
    await page.locator('#cmt-msg').fill('Notes')
    await page.locator('#cmt-go').click()
    await expect(page.locator('#cmt-err')).toContainText('NOTES.md is in the branch already: nothing was committed')
    expect(writes(github)).toEqual([])
})

test('the edits of a pull request and of its head branch are the same: shown, and committed, in either view', async ({page}) => {
    const {github} = page
    const pr = recorded(`${R}/pulls/193`)
    github.handle(({path}) => path === `${R}/pulls/193` && {...pr, state: 'open'})
    fakeBranch(github)
    await page.goto(`./?pr=${PR}&file=${AUTH}`)
    await ready(page)
    await page.locator('.sbs-right .view-line').nth(3).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' // from the pull request')
    await expect.poll(async () => Object.keys((await storedEdits(page))?.files || {})).toEqual([AUTH])

    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=${AUTH}`)
    await shown(page)
    await expect(row(page, AUTH)).toHaveClass(/edited/)
    // an edited file shows against the branch's head
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await expect(page.locator('.sbs-right .view-lines')).toContainText('// from the pull request')
    await page.locator('#btn-new-file').click()
    await page.locator('#nf-path').fill('NOTES.md')
    await page.locator('#nf-go').click()
    await expect(page.locator('.sbs-head-right .tag-add')).toBeVisible()
    await page.keyboard.type('notes')
    await expect.poll(async () => (await storedEdits(page))?.files['plugins/cloud/src/auth/NOTES.md']).toBe('notes')
    expect((await storedEdits(page)).added).toEqual(['plugins/cloud/src/auth/NOTES.md'])

    // back in the pull request: the new file is among its files, as added
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    await expect(page.locator('#tree .tr-file[data-file="plugins/cloud/src/auth/NOTES.md"]')).toHaveClass(/st-added/)
    await expect(page.locator('#tree .tr-file.edited')).toHaveCount(2)
    await page.locator('#tree .tr-file[data-file="plugins/cloud/src/auth/NOTES.md"]').click()
    await expect(page.locator('#view-md')).toContainText('notes')
    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-count')).toHaveText('1 modified, 1 added')
})

test('a branch GitHub lists in part: its folders are read as they open, and a link to a file deep in it opens', async ({page}) => {
    const {github} = page
    fakeBranch(github, {truncated: true})
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await shown(page)
    await expect(page.locator('#notes')).toContainText('too many files for GitHub to list at once')
    await expect(page.locator('#tree .tr-dir .tn')).toHaveText(['threepipe', 'plugins', 'src'])
    expect(github.writes.some((w) => w.path === `${R}/git/trees/tree-src`)).toBe(false)
    await dirRow(page, 'src').click()
    await expect(row(page, 'src/index.ts')).toBeVisible()
    await expect(dirRow(page, 'viewer')).toBeVisible()
    expect(github.writes.filter((w) => w.path === `${R}/git/trees/tree-src`)).toHaveLength(1)

    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=plugins/cloud/tests/auth.test.ts`)
    await shown(page)
    await expect(row(page, 'plugins/cloud/tests/auth.test.ts')).toHaveClass(/sel/)
    await expect(page.locator('#view-file .view-lines')).toContainText('describe')
})

test('without write access the files can be edited, and Commit says why it cannot push', async ({page}) => {
    const {github} = page
    const b = fakeBranch(github, {push: false})
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=src/index.ts`)
    await shown(page)
    await expect(page.locator('#file-head .tag-ro')).toHaveCount(0)
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.type('x')
    await page.locator('#btn-commit').click()
    await page.locator('#cmt-msg').fill('m')
    await expect(page.locator('#cmt-note')).toContainText('You have no write access to repalash/threepipe')
    await expect(page.locator('#cmt-go')).toBeDisabled()
    await expect.poll(async () => Object.keys((await storedEdits(page))?.files || {})).toEqual(['src/index.ts'])
})

test('a push GitHub refuses on a protected branch says why, and the edits stay', async ({page}) => {
    const {github} = page
    fakeBranch(github, {push: true, protect: true})
    github.handlers.unshift(({method}) => method === 'PATCH' && {status: 422, body: {message: `Protected branch update failed for refs/heads/${BRANCH}.`}})
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=src/index.ts`)
    await shown(page)
    await expect(page.locator('#state-pill')).toHaveText('Protected')
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.type('x')
    await page.locator('#btn-commit').click()
    await page.locator('#cmt-msg').fill('m')
    await page.locator('#cmt-go').click()
    await expect(page.locator('#cmt-err')).toContainText(`GitHub refused the push: ${BRANCH} is a protected branch`)
    await expect(page.locator('#cmt-err')).toContainText('Protected branch update failed')
    await expect.poll(async () => Object.keys((await storedEdits(page))?.files || {})).toEqual(['src/index.ts'])
})

test('offline, a branch not opened before says it is not saved for offline', async ({page}) => {
    await page.route('https://api.github.com/**', (route) => route.abort('internetdisconnected'))
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await expect(page.locator('#land-error')).toContainText('GitHub could not be reached')
    await expect(page.locator('#land-error')).toContainText('Offline, a branch opens only if it was opened on this device before')
})

test.describe('without a token', () => {
    test.use({token: false})
    test('edits stay on the device, and Commit asks for a token', async ({page}) => {
        fakeBranch(page.github)
        await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=src/index.ts`)
        await shown(page)
        await page.locator('#view-file .view-line').first().click()
        await page.keyboard.type('x')
        await page.locator('#btn-commit').click()
        await page.locator('#cmt-msg').fill('m')
        await page.locator('#cmt-go').click()
        await expect(page.locator('#toasts')).toContainText('Committing needs a GitHub token with Contents: write')
        await expect(page.locator('#dialog')).toContainText('GitHub access')
    })
})

const menuItems = (page) => page.locator('#menu .menu-item:visible .menu-label')
const menuItem = (page, text) => page.locator('#menu .menu-item:visible', {has: page.locator(`.menu-label:text-is("${text}")`)})

test('the branch popup: the default branch first, groups by prefix, Recent, search, and a submenu per branch', async ({page}) => {
    const {github} = page
    fakeBranch(github, {branches: ['master', 'dev', BRANCH, 'feature/editor', 'feature/tree', 'fix/a-bug']})
    github.handle(({path}) => path.startsWith(`${R}/pulls?head=`) && (path.includes(encodeURIComponent('repalash:feature/editor'))
        ? [{number: 77, title: 'The editor', state: 'open', merged_at: null}] : []))
    await page.addInitScript(() => localStorage.setItem('jd.recent', JSON.stringify([{key: 'branch=repalash%2Fthreepipe%2Fmaster', title: 'x', label: 'x', at: 1}])))
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await shown(page)
    await page.locator('#branch').click()
    await expect(menuItems(page)).toHaveText(['New Branch…from ' + BRANCH, 'Commit…', 'master', 'dev', 'master', 'editor', 'tree', 'a-bug', 'release-review-next0'])
    await expect(page.locator('#menu .menu-html')).toHaveText(['Recent', 'Branches', 'feature', 'fix'])
    // the default branch is starred, the current one checked
    await expect(page.locator('#menu .menu-item.has-sub').nth(1).locator('.menu-star')).toHaveCount(1)
    await expect(page.locator('#menu .menu-item.checked .menu-label')).toHaveText('release-review-next0')

    await page.locator('#menu .menu-search input').fill('tree')
    await expect(menuItems(page)).toHaveText(['tree'])
    await expect(page.locator('#menu .menu-html:visible')).toHaveText(['feature'])
    // Enter opens its submenu, ← goes back
    await page.keyboard.press('Enter')
    await expect(page.locator('#menu .menu-html')).toHaveText('feature/tree')
    await expect(menuItems(page)).toContainText(['Open', 'Compare with Current', 'New Branch from Here…', 'All Branches'])
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('#menu .menu-html').first()).toHaveText('Recent')

    await menuItem(page, 'editor').click()
    await expect(page.locator('#menu .menu-item', {hasText: 'Open Its Pull Request'})).toHaveText('Open Its Pull Request #77')
    await page.locator('#menu .menu-item', {hasText: 'Open Its Pull Request'}).click()
    await expect(page).toHaveURL(/\?pr=repalash%2Fthreepipe%2F77$/)

    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await shown(page)
    await page.locator('#branch').click()
    await menuItem(page, 'dev').click()
    await expect(menuItem(page, 'Open')).toBeVisible()
    await expect(page.locator('#menu')).not.toContainText('Open Its Pull Request')
    await page.locator('#menu .menu-item', {hasText: 'Compare with Current'}).click()
    await expect(page).toHaveURL(`./?compare=${encodeURIComponent(`repalash/threepipe/dev...${BRANCH}`)}`)

    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await shown(page)
    await page.locator('#branch').click()
    await menuItem(page, 'master').first().click()
    await menuItem(page, 'Open').click()
    await expect(page).toHaveURL(`./?branch=${encodeURIComponent('repalash/threepipe/master')}`)
})

test('the branch popup by keys, from Search Everywhere, in a pull request too', async ({page}) => {
    const {github} = page
    fakeBranch(github, {branches: ['dev', BRANCH, 'fix/a-bug']})
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    await expect(page.locator('#branch')).toHaveText(BRANCH)
    await page.keyboard.press('Control+Shift+A')
    await page.keyboard.type('Branches')
    await page.keyboard.press('Enter')
    await expect(page.locator('#menu .menu-search input')).toBeFocused()
    // the first match is chosen as one types; → opens its submenu
    await page.keyboard.type('a-bug')
    await expect(page.locator('#menu .menu-item.kbd .menu-label')).toHaveText('a-bug')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#menu .menu-html')).toHaveText('fix/a-bug')
    await expect(page.locator('#menu .menu-item.kbd .menu-label')).toHaveText('Open')
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('#menu .menu-item.kbd')).toContainText('Compare with Current')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`./?branch=${encodeURIComponent('repalash/threepipe/fix/a-bug')}`)
})

test('New Branch… makes a branch at the head, takes the edits to it, and opens it; New Branch from Here, at that branch', async ({page}) => {
    const {github} = page
    const b = fakeBranch(github)
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}&file=src/index.ts`)
    await shown(page)
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.type('// ')
    await expect.poll(() => storedEdits(page)).toBeTruthy()
    await page.locator('#branch').click()
    await page.locator('#menu .menu-item', {hasText: 'New Branch…'}).click()
    await expect(page.locator('#dialog')).toContainText(`From ${BRANCH} at ${HEAD.slice(0, 8)} in repalash/threepipe`)
    await expect(page.locator('#nb-take')).toBeChecked()
    await page.locator('#nb-name').fill('a b')
    await page.locator('#nb-go').click()
    await expect(page.locator('#nb-err')).toContainText('a b is not a name git takes for a branch')
    await page.locator('#nb-name').fill('dev')
    await page.locator('#nb-go').click()
    await expect(page.locator('#nb-err')).toHaveText('repalash/threepipe has a branch dev already')
    await page.locator('#nb-name').fill('feature/new')
    b.name = 'feature/new'
    await page.locator('#nb-go').click()
    await expect(page).toHaveURL(`./?branch=${encodeURIComponent('repalash/threepipe/feature/new')}`)
    expect(b.created).toEqual([{ref: 'refs/heads/feature/new', sha: HEAD}])
    await shown(page)
    await expect(page.locator('#branch')).toHaveText('feature/new')
    await expect(row(page, 'src/index.ts')).toHaveClass(/edited/)
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('jd.edits')))
    expect(stored).toEqual({'repalash/threepipe:feature/new': {head: HEAD, files: {'src/index.ts': 'export const version = 1// \n'}}})

    await page.locator('#branch').click()
    await menuItem(page, 'dev').click()
    await menuItem(page, 'New Branch from Here…').click()
    await expect(page.locator('#dialog')).toContainText(`From dev at ${'00000003'}`)
    await expect(page.locator('#nb-take')).toHaveCount(0)
})

test('a branch on a phone: the Project tree in the drawer, a file in the view @phone', async ({page}) => {
    fakeBranch(page.github)
    await page.goto(`./?branch=repalash/threepipe/${BRANCH}`)
    await expect(page.locator('#loading-bar')).not.toHaveClass(/\bon\b/, {timeout: 30000})
    await expect(page.locator('#branch')).toBeVisible()
    await page.locator('#btn-drawer').click()
    await dirRow(page, 'src').click()
    await row(page, 'src/index.ts').click()
    await expect(page.locator('body')).not.toHaveClass(/drawer-open/)
    await expect(page.locator('#view-file .view-lines')).toContainText('export const version = 1')
    // edited, it shows as a diff (unified on a phone); typed back, no edit is left
    await page.locator('#view-file .view-line').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type('x')
    await expect(page.locator('#view-unified')).toHaveClass(/active/)
    await page.keyboard.press('Backspace')
    await expect(row(page, 'src/index.ts')).not.toHaveClass(/edited/)
    // the chip opens the branch popup there too
    await page.locator('#branch').click()
    await menuItem(page, 'dev').click()
    await expect(page.locator('#menu .menu-html')).toHaveText('dev')
    await menuItem(page, 'All Branches').click()
    await expect(menuItem(page, 'dev')).toBeVisible()
})
