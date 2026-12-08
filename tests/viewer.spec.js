import fs from 'node:fs'
import {test, expect, ready, recorded, fakePr, FIXTURE_DIR, PR} from './fixture.js'

const fileParam = (page) => new URL(page.url()).searchParams.get('file')
const tabParams = (page) => ['tabs', 'tab'].map((k) => new URL(page.url()).searchParams.get(k))

test('opens a pull request: the files, a diff, next difference and next file', async ({page}) => {
    await page.goto(`./?pr=${PR}&file=plugins/cloud/src/auth/CloudAuth.ts`)
    await ready(page)
    await expect(page.locator('#tree .tr-file')).toHaveCount(5)
    await expect(page.locator('#tree .tr-file.sel')).toHaveAttribute('data-file', 'plugins/cloud/src/auth/CloudAuth.ts')
    await expect(page.locator('.sbs-left .view-lines')).toBeVisible()
    await expect(page.locator('.sbs-right .view-lines')).toBeVisible()
    await expect(page.locator('#diff-count')).toHaveText(/^\d+ differences$/)
    await page.locator('#btn-next-diff').click()
    await expect(page.locator('#st-pos')).toHaveText(/^Difference 2 of \d+$/)
    await page.locator('#btn-prev-diff').click()
    await expect(page.locator('#st-pos')).toHaveText(/^Difference 1 of \d+$/)
    await page.locator('#btn-next-file').click()
    await ready(page)
    expect(fileParam(page)).not.toBe('plugins/cloud/src/auth/CloudAuth.ts')
})

test('switches to the unified viewer and back', async ({page}) => {
    await page.goto(`./?pr=${PR}&file=plugins/cloud/src/auth/CloudAuth.ts`)
    await ready(page)
    await page.locator('#btn-unified').click()
    await expect(page.locator('.monaco-diff-editor:visible')).toBeVisible()
    await page.locator('#btn-sbs').click()
    await expect(page.locator('.sbs-right .view-lines')).toBeVisible()
})

test('an added or a deleted file is one editor of its own lines, at full width, in the side-by-side and the unified view', async ({page}) => {
    const {url} = fakePr(page.github, 941, [{filename: 'old.txt', status: 'removed', old: 'a\nb\n', additions: 0, deletions: 2},
        {filename: 'new.txt', status: 'added', new: 'c\n', additions: 1, deletions: 0}])
    const check = async (file, one) => {
        await page.locator(`.tr-file[data-file="${file}"]`).click()
        await ready(page)
        await expect(page.locator('#view-sbs')).toHaveClass(/\bactive\b/)
        await expect(page.locator('.monaco-diff-editor:visible')).toHaveCount(0)
        await expect(page.locator('#view-sbs .sbs')).toHaveClass(new RegExp(`\\bone-${one}\\b`))
        await expect(page.locator('#diff-count')).toHaveText('1 difference')
        const [sbs, side] = await page.evaluate((s) => [document.querySelector('#view-sbs .sbs').clientWidth, document.querySelector(`#view-sbs .sbs-${s}`).clientWidth], one === 'L' ? 'left' : 'right')
        expect(side).toBeGreaterThan(sbs * 0.9)
        // the change is the file's lines, not the empty line after its last line break
        const lines = one === 'L' ? 2 : 1
        await expect(page.locator(`#view-sbs .sbs-${one === 'L' ? 'left' : 'right'} .view-overlays .dl-${one === 'L' ? 'del' : 'ins'}`)).toHaveCount(lines)
    }
    await page.goto(url)
    await ready(page)
    await check('old.txt', 'L')
    await check('new.txt', 'R')
    await page.locator('#btn-unified').click()
    await check('old.txt', 'L')
    await check('new.txt', 'R')
})

test('⌘S is never the browser\'s Save Page; the selection shows over a change\'s color, under the text', async ({page}) => {
    const {url} = fakePr(page.github, 942, [{filename: 'a.js', old: 'keep()\n', new: 'keep()\nadded()\n', additions: 1, deletions: 0}])
    await page.goto(url)
    await ready(page)
    const save = (target) => page.evaluate((t) => {
        const e = new KeyboardEvent('keydown', {key: 's', ctrlKey: true, metaKey: true, bubbles: true, cancelable: true})
        document.querySelector(t).dispatchEvent(e)
        return e.defaultPrevented
    }, target)
    expect(await save('body')).toBe(true)
    await page.locator('.sbs-right .view-line', {hasText: 'added()'}).click()
    expect(await save('.sbs-right textarea')).toBe(true)
    // the added line selected: Monaco's selection box above the line's band, the overlay a layer of its own below the text
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    const sel = page.locator('.sbs-right .view-overlays .selected-text').first()
    await expect(sel).toBeVisible()
    expect(await sel.evaluate((el) => [getComputedStyle(el).zIndex, getComputedStyle(el.closest('.view-overlays')).isolation])).toEqual(['1', 'isolate'])
})

test('.NET files have their languages: MSBuild projects as XML, Visual Basic, Razor, and a .fs as F# or, with a shader\'s marks, GLSL', async ({page}) => {
    const files = {
        'App.csproj': ['<Project Sdk="Microsoft.NET.Sdk">\n</Project>\n', 'XML'],
        'Program.fs': ['module Program\n[<EntryPoint>]\nlet main args = 0\n', 'F#'],
        'shaders/blur.fs': ['#version 300 es\nprecision highp float;\nvoid main() {}\n', 'GLSL'],
        'Module1.vb': ['Module Module1\nEnd Module\n', 'Visual Basic'],
        'Pages/Index.razor': ['@page "/"\n<h1>Hi</h1>\n', 'Razor'],
    }
    const {url} = fakePr(page.github, 943, Object.entries(files).map(([filename, [text]]) => ({filename, status: 'added', new: text, additions: 2, deletions: 0})))
    await page.goto(url)
    await ready(page)
    for (const [path, [, name]] of Object.entries(files)) {
        await page.locator(`.tr-file[data-file="${path}"]`).click()
        await ready(page)
        await expect(page.locator('#st-lang > span:last-child')).toHaveText(name)
    }
})

test('shows a changed Markdown file as a rich diff, and as code', async ({page}) => {
    await page.goto(`./?pr=${PR}&file=website/package/plugin-cloud.md`)
    await ready(page)
    await expect(page.locator('.mdp.two')).toBeVisible()
    await expect(page.locator('.mdp-new .md-ins').first()).toBeVisible()
    await expect(page.locator('.mdp-div')).toBeVisible()
    await page.locator('#btn-md-code').click()
    await expect(page.locator('.mdp')).toBeHidden()
    await expect(page.locator('.sbs-right .view-lines')).toBeVisible()
})

test('selecting a commit in the log shows only its changes', async ({page}) => {
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    await page.locator('#tab-log').click()
    await expect(page.locator('#log-count')).toHaveText('3 commits')
    await page.locator('.lr[data-i="2"]').dblclick()
    await expect(page.locator('#tab-changes')).toHaveClass(/active/)
    await ready(page)
    await expect(page.locator('#pr-clear')).toBeVisible()
    const files = await page.locator('#tree .tr-file').count()
    expect(files).toBeLessThan(5)
    await page.locator('#pr-clear').click()
    await ready(page)
    await expect(page.locator('#tree .tr-file')).toHaveCount(5)
})

test('the timeline shows the description and the conversation', async ({page}) => {
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    await page.locator('#pr-timeline').click()
    await expect(page.locator('#tab-timeline')).toHaveClass(/active/)
    await expect(page.locator('#timeline-host .md').first()).toContainText('sandboxed')
    // the recorded comment has none, and the recording has no reactions to the description
    await expect(page.locator('.tl-react')).toHaveCount(0)
})

test('the timeline shows the reactions to the description, the comments and the inline comments', async ({page}) => {
    const R = '/repos/repalash/threepipe', [comment] = recorded(`${R}/issues/193/comments?per_page=100&page=1`)
    const at = comment.created_at
    page.github.handle(({path}) => ({
        [`${R}/issues/193`]: {number: 193, reactions: {total_count: 2, '+1': 1, eyes: 1, heart: 0}},
        [`${R}/issues/193/comments?per_page=100&page=1`]: [{...comment, reactions: {total_count: 3, '+1': 3}}],
        [`${R}/pulls/193/reviews?per_page=100&page=1`]: [{id: 7, user: comment.user, state: 'COMMENTED', body: '', submitted_at: at}],
        [`${R}/pulls/193/comments?per_page=100&page=1`]: [{id: 8, pull_request_review_id: 7, user: comment.user, path: 'CHANGELOG.md', line: 3,
            diff_hunk: '', body_html: '<p>Inline</p>', created_at: at, reactions: {total_count: 1, rocket: 1}}],
    })[path])
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    await page.locator('#pr-timeline').click()
    await expect(page.locator('.tl-desc .tl-react')).toHaveText(['👍1', '👀1'])
    await expect(page.locator('.tl-desc .tl-react').first()).toHaveAttribute('title', '1 person reacted with thumbs up')
    await expect(page.locator('.tl-card:not(.tl-desc, .tl-review) .tl-react')).toHaveText(['👍3'])
    await expect(page.locator('.tl-reply .tl-react')).toHaveText(['🚀1'])
})

test('the open tabs and the active one are kept in the URL, in place: a reload shows them again', async ({page}) => {
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    expect(tabParams(page)).toEqual([null, null])
    const entries = await page.evaluate(() => history.length)
    await page.locator('#pr-timeline').click()
    expect(tabParams(page)).toEqual(['log,timeline', 'timeline'])
    await page.reload()
    await expect(page.locator('#tab-timeline')).toHaveClass(/active/)
    await expect(page.locator('#timeline-host .md').first()).toContainText('sandboxed')
    await page.locator('#tab-log .tab-x').click()
    await page.locator('#tab-changes').click()
    expect(tabParams(page)).toEqual(['timeline', null])
    expect(await page.evaluate(() => history.length)).toBe(entries)
    await page.reload()
    await ready(page)
    await expect(page.locator('#tab-log')).toBeHidden()
    await expect(page.locator('#tab-changes')).toHaveClass(/active/)
    // a Timeline tab from the URL loads once shown
    await page.locator('#tab-timeline').click()
    await expect(page.locator('#timeline-host .md').first()).toContainText('sandboxed')
})

test('Search Everywhere opens a file', async ({page}) => {
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    await page.locator('body').click({position: {x: 5, y: 5}})
    await page.keyboard.press('Shift')
    await page.keyboard.press('Shift')
    await page.keyboard.type('auth.test')
    await page.keyboard.press('Enter')
    await ready(page)
    expect(fileParam(page)).toBe('plugins/cloud/tests/auth.test.ts')
})

test('a phone shows the files in a drawer and the diff fits the screen @phone', async ({page}) => {
    await page.goto(`./?pr=${PR}`)
    await ready(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.locator('#btn-drawer').click()
    await page.locator('#tree .tr-file[data-file="CHANGELOG.md"]').click()
    await ready(page)
    expect(fileParam(page)).toBe('CHANGELOG.md')
    await expect(page.locator('#tree')).not.toBeInViewport()
})

test('a snapshot link opens recorded pull requests without a token, read-only', async ({page, context}) => {
    await context.route('https://other.example/snap/**', (route) => route.fulfill({headers: {'access-control-allow-origin': '*'},
        body: fs.readFileSync(new URL(new URL(route.request().url()).pathname.split('/snap/')[1], FIXTURE_DIR))}))
    await context.route('https://api.github.com/**', (route) => route.abort())
    await page.goto(`./?snap=${encodeURIComponent('https://other.example/snap/')}&pr=${PR}`)
    await page.locator('#rec-open').click()
    await ready(page)
    await expect(page.locator('#tree .tr-file')).toHaveCount(5)
    await expect(page.locator('#btn-edit')).toBeHidden()
})

test('the start page opens a pasted GitHub URL', async ({page}) => {
    await page.goto('./')
    await expect(page.locator('.land-brand img')).toBeVisible()
    await expect(page.locator('#land-projects .land-example')).toHaveCount(4)
    await page.locator('#open-input').fill(`https://github.com/${PR.replace(/\/(\d+)$/, '/pull/$1')}/files`)
    await page.locator('#open-form button').click()
    await ready(page)
    expect(new URL(page.url()).searchParams.get('pr')).toBe(PR)
})

test('a GitHub link with the host swapped opens the same pull request', async ({page}) => {
    await page.goto(`./${PR.replace(/\/(\d+)$/, '/pull/$1')}/files`)
    await ready(page)
    expect(new URL(page.url()).searchParams.get('pr')).toBe(PR)
})

test('the start page offers a line for an agent\'s instructions file, and copies it', async ({page, context}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('./')
    await page.locator('#land-tab-learn').click()
    await expect(page.locator('#land-agent-line')).toContainText('jetdiff.com')
    await page.locator('#land-agent-copy').click()
    await expect(page.locator('#toasts')).toContainText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('replaced by `jetdiff.com`')
})

test('a browser too old for the app is told so instead of a blank page', async ({page, context}) => {
    const current = await context.newPage()
    await current.goto('./')
    await expect(current.locator('#landing')).toBeVisible()
    await expect(current.locator('#unsupported')).toBeHidden()
    await page.addInitScript(() => { HTMLScriptElement.supports = () => false })
    await page.goto('./')
    await expect(page.locator('#unsupported')).toBeVisible()
    await expect(page.locator('#unsupported')).toContainText('jetdiff needs a newer browser')
})
