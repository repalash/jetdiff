import fs from 'node:fs'
import {test as base, expect} from '@playwright/test'

const dir = new URL('./fixture/', import.meta.url)
const index = JSON.parse(fs.readFileSync(new URL('index.json', dir)))
const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*'}

export const PR = 'repalash/threepipe/193'
export const HEAD = 'c2df7d7a26f86dd3cad9cd13603aa9ad99fde215'
export const FIXTURE_DIR = dir

/** A recorded response, parsed. */
export const recorded = (path) => JSON.parse(fs.readFileSync(new URL(index[path].file, dir)))

/**
 * `github`: api.github.com answered from tests/fixture (threepipe PR 193, recorded with tools/record-snapshot.cjs).
 * Writes are recorded in `github.writes` and answered by `github.handle(fn)` handlers ({raw} for a file's bytes, {status,
 * headers, body} for an error), else refused. `github.alias`
 * {sha: fixture sha}: a commit made in a test reads as the fixture's.
 * `token`: a GitHub token in the page's storage, so edits and commits are offered.
 */
export const test = base.extend({
    token: [false, {option: true}],
    github: async ({context, token}, use) => {
        const github = {writes: [], handlers: [], alias: {}, handle(fn) { this.handlers.push(fn) }}
        if (token) await context.addInitScript(() => localStorage.setItem('jd.token', 'test-token'))
        await context.route('https://api.github.com/**', async (route) => {
            const req = route.request()
            const url = new URL(req.url())
            const json = (body, status = 200) => route.fulfill({status, headers: {...cors, 'content-type': 'application/json'}, body: JSON.stringify(body)})
            if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors})
            if (req.method() !== 'GET' || url.pathname.startsWith('/repos/repalash/threepipe/git/') || url.pathname === '/graphql') {
                const write = {method: req.method(), path: url.pathname + url.search, body: req.postDataJSON?.() ?? null}
                github.writes.push(write)
                for (const h of github.handlers) {
                    const out = h(write)
                    if (out?.status) return json(out.body ?? {}, out.status)
                    if (out) return json(out)
                }
                return url.pathname === '/graphql' ? json({data: null}) : json({message: 'Not mocked'}, 501)
            }
            for (const h of github.handlers) {
                const out = h({method: 'GET', path: url.pathname + url.search, headers: req.headers()})
                if (out?.raw !== undefined) return route.fulfill({status: 200, headers: {...cors, 'content-type': 'application/octet-stream'}, body: out.raw})
                if (out?.status) return route.fulfill({status: out.status, headers: {...cors, 'content-type': 'application/json', ...out.headers}, body: JSON.stringify(out.body ?? {})})
                if (out) return json(out)
            }
            const key = Object.entries(github.alias).reduce((k, [from, to]) => k.replaceAll(from, to), url.pathname + url.search)
            const hit = index[key]
            if (!hit) return json({message: 'Not in the fixture'}, 404)
            route.fulfill({status: hit.status, headers: {...cors, 'content-type': hit.type}, body: fs.readFileSync(new URL(hit.file, dir))})
        })
        await use(github)
    },
    page: async ({page, github}, use) => {
        const errors = []
        // the stack too: Monaco rethrows a listener's error with the original's stack folded into its message, frames cut
        page.on('pageerror', (e) => errors.push(e.stack || e.message))
        page.github = github
        await use(page)
        expect(errors.filter((m) => !/Canceled/.test(m))).toEqual([])
    },
})

/** A made-up 40-character sha whose first 8 characters are `n` in hex. */
export const fakeSha = (n) => n.toString(16).padStart(8, '0').padEnd(40, 'e')
const segments = (path) => path.split('/').map(encodeURIComponent).join('/')

/** The page of `list` that a request's `per_page` and `page` ask for, as GitHub gives it. */
export function pageOf(path, list) {
    const q = new URLSearchParams(path.split('?')[1])
    const size = +q.get('per_page') || 30, n = +q.get('page') || 1
    return list.slice((n - 1) * size, n * size)
}

/**
 * A made-up pull request `number` of repalash/threepipe, answered by `github.handle`. `files`: [{filename, status?,
 * previous_filename?, old?, new?}], `old` and `new` the text at the base and at the head. `pr` overrides the PR's fields.
 * Returns {base, head, url}.
 */
export function fakePr(github, number, files, pr = {}) {
    const R = '/repos/repalash/threepipe'
    const base = fakeSha(0xba5e), head = fakeSha(0xbead)
    const tpl = recorded(`${R}/pulls/193`)
    // as GitHub lists them (a test may change `files` meanwhile)
    const listed = () => files.map((f) => ({status: 'modified', additions: 1, deletions: 1, sha: fakeSha(1), ...f, old: undefined, new: undefined}))
    github.handle(({method, path, body}) => {
        // GitHub's Viewed states: none viewed
        if (path === '/graphql' && body?.query.includes('viewerViewedState') && body.variables.n === number)
            return {data: {repository: {pullRequest: {id: `PR_${number}`, files: {pageInfo: {hasNextPage: false}, nodes: []}}}}}
        if (method !== 'GET') return
        if (path === `${R}/pulls/${number}`) return {...tpl, number, title: 'A made-up pull request', state: 'open', changed_files: files.length, commits: 1,
            head: {...tpl.head, sha: head}, base: {...tpl.base, sha: base}, ...pr}
        const commit = {sha: head, parents: [{sha: base}], author: null, html_url: `https://github.com${R}/commit/${head}`,
            commit: {message: 'Change', author: {name: 'A', date: '2026-01-01T00:00:00Z'}, committer: {name: 'A', date: '2026-01-01T00:00:00Z'}}}
        if (path.startsWith(`${R}/pulls/${number}/commits?`)) return [commit]
        if (path.startsWith(`${R}/commits/${head}?`)) return {...commit, files: pageOf(path, listed())}
        if (path.startsWith(`${R}/pulls/${number}/files?`)) return pageOf(path, listed())
        if (path === `${R}/compare/${base}...${head}?per_page=1`) return {merge_base_commit: {sha: base}, base_commit: {sha: base}}
        for (const f of files) {
            if (path === `${R}/contents/${segments(f.previous_filename || f.filename)}?ref=${base}`) return {raw: f.old ?? ''}
            if (path === `${R}/contents/${segments(f.filename)}?ref=${head}`) return {raw: f.new ?? ''}
        }
    })
    return {base, head, url: `./?pr=repalash/threepipe/${number}`}
}

/** The head branch of the recorded pull request. */
export const PR_BRANCH = 'fix/release-review-next0'
const BRANCH_TEXT = {
    'README.md': '# threepipe\n\nA 3D viewer framework.\n',
    'package.json': '{"name": "threepipe"}\n',
    'src/index.ts': 'export const version = 1\n',
    'src/viewer/Viewer.ts': 'export class Viewer {}\n',
}
export const BRANCH_FILES = [...Object.keys(BRANCH_TEXT), 'plugins/cloud/src/auth/CloudAuth.ts', 'plugins/cloud/tests/auth.test.ts']

/**
 * A branch `name` of repalash/threepipe, answered by `github.handle`, at `b.head` (the recorded head, whose files the
 * recording has; a commit made reads as it, and moves the branch). `files`: its paths (BRANCH_TEXT or the recording
 * has their text, `text` more); `branches`: the repository's; `push`: whether the token may push; `protect`: protected;
 * `truncated`: GitHub cuts the recursive tree short. Returns `b`, which the test may change; `b.created`: the branches
 * made ({ref, sha}).
 */
export function fakeBranch(github, {name = PR_BRANCH, files = BRANCH_FILES, text = {}, push = true, protect = false, truncated = false,
    branches = ['dev', PR_BRANCH]} = {}) {
    const R = '/repos/repalash/threepipe'
    const tpl = recorded(`${R}/pulls/193`)
    const b = {name, head: HEAD, files, branches, push, protect, truncated, text: {...BRANCH_TEXT, ...text}, created: []}
    const made = 'c0ffee'.padEnd(40, '0')
    github.alias[made] = HEAD
    const entries = (dir = null) => {
        const dirs = new Set(b.files.flatMap((p) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))
        const all = [...[...dirs].map((path) => ({path, type: 'tree', mode: '040000', sha: `tree-${path}`})),
            ...b.files.map((path) => ({path, type: 'blob', mode: '100644', sha: `blob-${path}`}))]
        if (dir === null) return all
        const pre = dir ? dir + '/' : ''
        return all.filter((e) => e.path.startsWith(pre) && !e.path.slice(pre.length).includes('/')).map((e) => ({...e, path: e.path.slice(pre.length)}))
    }
    github.handle(({method, path, body}) => {
        if (path === R) return {...tpl.base.repo, default_branch: 'dev', fork: false, permissions: {admin: false, push: b.push, pull: true}}
        if (path === `${R}/branches/${segments(b.name)}`)
            return {name: b.name, protected: b.protect, commit: {sha: b.head, commit: {message: 'The head commit\n\nIts body', tree: {sha: `root-${b.head}`}}}}
        if (path === `${R}/git/trees/root-${b.head}?recursive=1`) return {sha: 'root', truncated: b.truncated, tree: b.truncated ? entries().slice(0, 2) : entries()}
        if (path === `${R}/git/trees/root-${b.head}`) return {sha: 'root', tree: entries('')}
        if (method === 'GET' && path.startsWith(`${R}/git/trees/tree-`)) return {tree: entries(decodeURIComponent(path.slice(`${R}/git/trees/tree-`.length)))}
        if (path.startsWith(`${R}/branches?`)) return pageOf(path, b.branches.map((n) => ({name: n, commit: {sha: n === b.name ? b.head : fakeSha(n.length)}, protected: n === 'dev'})))
        if (path.startsWith(`${R}/git/matching-refs/heads/`)) {
            const first = decodeURIComponent(path.slice(`${R}/git/matching-refs/heads/`.length))
            return b.branches.filter((n) => n.startsWith(first)).map((n) => ({ref: `refs/heads/${n}`, object: {sha: fakeSha(n.length)}}))
        }
        for (const [p, text] of Object.entries(b.text)) if (path === `${R}/contents/${segments(p)}?ref=${b.head}`) return {raw: text}
        // the Git data API, for commits
        if (method === 'GET' && path.includes('/git/ref/')) return {object: {sha: b.head}}
        if (method === 'GET' && path.includes('/git/commits/')) return {sha: b.head, message: 'The head commit', tree: {sha: 'tree0'}, parents: [{sha: 'parent0'}]}
        if (method === 'GET' && path.includes('/git/trees/')) {
            const dir = decodeURIComponent(path.split('/git/trees/')[1]).split(':')[1] || ''
            const inDir = entries(dir)
            return dir && !inDir.length ? {status: 404, body: {message: 'Not Found'}} : {tree: inDir}
        }
        if (method === 'POST' && path.endsWith('/git/trees')) return {sha: 'tree1'}
        if (method === 'POST' && path.endsWith('/git/commits')) return {sha: made}
        if (method === 'POST' && path.endsWith('/git/refs')) return (b.created.push(body), {ref: body.ref, object: {sha: body.sha}})
        if (method === 'PATCH') return (b.head = body.sha, {})
    })
    return b
}

/** Waits until the change set is loaded and a file's diff is shown. */
export async function ready(page) {
    await expect(page.locator('#diff-count')).not.toBeEmpty({timeout: 30000})
    await expect(page.locator('#loading-bar')).not.toHaveClass(/\bon\b/)
}

/** The text of the side `side` ('L' or 'R') of the side-by-side viewer. */
export const sideText = (page, side) => page.evaluate((s) => {
    const ed = window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest(s === 'L' ? '.sbs-left' : '.sbs-right'))
    return ed.getModel().getValue()
}, side)

/**
 * Clicks the arrow into the side `to` of the change that starts at the 0-based line `line` of the side it applies from (a
 * side with no lines of it: the line after them), in the side-by-side viewer at the top of its scroll.
 */
export async function clickArrow(page, to, line, {modifiers = []} = {}) {
    const box = await page.locator('#view-sbs .sbs-divider').boundingBox()
    // the 18px icon column outside the line numbers of the side the change applies from (sbs.js), on the line of that
    // side the change starts at
    const x = to === 'R' ? 9 : box.width - 9
    const y = line * 20 + 10
    await page.mouse.move(box.x + x, box.y + y)
    await page.mouse.click(box.x + x, box.y + y, {modifiers})
}

export {expect}
