import {test, expect, ready, recorded, PR, HEAD} from './fixture.js'

// A pull request's Project tree, as IntelliJ's Project view beside Changes: its head branch's files, those it changes
// marked; a file it does not change opens on its own, is edited there, and commits with its edits
test.use({token: true})

const R = '/repos/repalash/threepipe'
const FILE = 'plugins/cloud/src/auth/CloudAuth.ts'
const NEW = 'c0ffee'.padEnd(40, '0')
const PR_FILES = [FILE, 'plugins/cloud/tests/auth.test.ts', 'plugins/cloud/CHANGELOG.md', 'website/package/plugin-cloud.md', 'CHANGELOG.md']
const TREE = [...PR_FILES, 'README.md', 'package.json', 'src/index.ts']
const INDEX = 'export const version = 1\n'
const row = (page, path) => page.locator(`#tree .tr-file[data-file="${path}"]`)

/** The recorded pull request, open, with its head's tree and a file it does not change; commits answered. */
function serve(github) {
    const pr = recorded(`${R}/pulls/193`)
    let head = HEAD
    github.alias[NEW] = HEAD
    const dirs = [...new Set(TREE.flatMap((p) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))]
    github.handle(({method, path, body}) => {
        if (path === `${R}/pulls/193`) return {...pr, state: 'open', head: {...pr.head, sha: head}}
        if (path === `${R}/git/trees/${HEAD}?recursive=1`) return {sha: 'root', truncated: false,
            tree: [...dirs.map((p) => ({path: p, type: 'tree', mode: '040000', sha: `t-${p}`})), ...TREE.map((p) => ({path: p, type: 'blob', mode: '100644', sha: `b-${p}`}))]}
        if (path === `${R}/contents/src/index.ts?ref=${HEAD}`) return {raw: INDEX}
        if (method === 'GET' && path.includes('/git/ref/')) return {object: {sha: head}}
        if (method === 'GET' && path.includes('/git/commits/')) return {sha: head, tree: {sha: 'tree0'}, parents: [{sha: 'parent0'}], author: {name: 'A', email: 'a@example.com', date: '2026-01-01T00:00:00Z'}}
        if (method === 'GET' && path.includes('/git/trees/')) return {tree: [{path: 'index.ts', mode: '100644', type: 'blob'}, {path: 'CloudAuth.ts', mode: '100644', type: 'blob'}]}
        if (method === 'POST' && path.endsWith('/git/trees')) return {sha: 'tree1'}
        if (method === 'POST' && path.endsWith('/git/commits')) return {sha: NEW}
        if (method === 'PATCH') return (head = body.sha, {})
    })
    return pr
}

test('a pull request\'s Project tree: its branch\'s files, its changes marked; a file it does not change edited, and committed with its edits', async ({page}) => {
    const {github} = page
    const pr = serve(github)
    await page.goto(`./?pr=${PR}&file=${FILE}`)
    await ready(page)
    await expect(page.locator('#tree .tr-file')).toHaveCount(5)
    // an edit of a file it changes
    await page.locator('.sbs-right .view-line').nth(3).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' // checked')
    await expect(row(page, FILE)).toHaveClass(/edited/)

    await page.locator('#strip-project').click()
    await expect(page.locator('#strip-project')).toHaveClass(/active/)
    await expect(page.locator('#side-title-text')).toHaveText('Project')
    await expect(page).toHaveURL(/[?&]side=project/)
    // the files at the root, the changed ones marked; the file open stays open, selected
    await expect(row(page, 'README.md')).toBeVisible()
    await expect(row(page, 'README.md')).not.toHaveClass(/st-modified/)
    await expect(row(page, 'CHANGELOG.md')).toHaveClass(/st-modified/)
    await expect(row(page, FILE)).toHaveClass(/sel/)
    await expect(page.locator('#file-pos')).toHaveText('1/5 files')
    // Next File goes through the changes only
    await page.locator('#btn-next-file').click()
    await ready(page)
    await expect(page.locator('#tree .tr-file.sel')).toHaveClass(/st-modified/)

    // a file the pull request does not change: on its own, editable
    await page.locator('#tree .tr-dir', {has: page.locator('.tn:text-is("src")')}).click()
    await row(page, 'src/index.ts').click()
    await expect(page.locator('#view-file')).toHaveClass(/active/)
    await expect(page.locator('#file-head')).toContainText('not changed in this pull request')
    await expect(page.locator('#file-head')).toContainText(pr.head.ref)
    await expect(page.locator('#file-pos')).toHaveText('')
    await expect(page.locator('.viewed-toggle')).toBeHidden()
    await page.locator('#view-file .view-line', {hasText: 'export const version = 1'}).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' // edited')
    // edited: against the head, as a diff, and among the edits
    await expect(page.locator('#view-sbs')).toHaveClass(/active/)
    await expect(page.locator('.sbs-right .view-lines')).toContainText('export const version = 1 // edited')
    await expect(row(page, 'src/index.ts')).toHaveClass(/edited/)
    await expect(page.locator('#btn-commit')).toBeVisible()

    // Changes lists it too, as a modified file
    await page.locator('#strip-changes').click()
    await expect(page.locator('#side-title-text')).toHaveText(/^Changes Between /)
    await expect(page).not.toHaveURL(/side=project/)
    await expect(row(page, 'src/index.ts')).toHaveClass(/st-modified/)
    await expect(page.locator('#tree .tr-file')).toHaveCount(6)

    // committed with the pull request's edits, to its branch
    await page.locator('#btn-commit').click()
    await expect(page.locator('#cmt-count')).toHaveText('2 modified')
    await page.locator('#cmt-msg').fill('Note the version')
    github.writes.length = 0
    await page.locator('#cmt-go').click()
    await expect(page.locator('#toasts')).toContainText('Committed c0ffee0')
    const posts = github.writes.filter((w) => w.method !== 'GET' && w.path !== '/graphql')
    expect(posts[0].body.tree).toEqual(expect.arrayContaining([expect.objectContaining({path: 'src/index.ts', content: 'export const version = 1 // edited\n'}),
        expect.objectContaining({path: FILE, content: expect.stringContaining('// checked')})]))
    expect(posts[0].body.tree).toHaveLength(2)
    expect(posts.at(-1)).toMatchObject({method: 'PATCH', path: `${R}/git/refs/heads/${pr.head.ref}`})
})

test('a link opens the Project tree at a file the pull request does not change', async ({page}) => {
    serve(page.github)
    await page.goto(`./?pr=${PR}&side=project&file=src/index.ts`)
    await expect(page.locator('#view-file')).toHaveClass(/active/)
    await expect(page.locator('#view-file .view-lines')).toContainText('export const version = 1')
    await expect(page.locator('#strip-project')).toHaveClass(/active/)
    await expect(row(page, 'src/index.ts')).toHaveClass(/sel/)
    await expect(page).toHaveURL(/side=project/)
    await expect(page).toHaveURL(/file=src%2Findex\.ts/)
})
