// The start page, as IntelliJ's Welcome screen: the link field, a first visit's welcome, the recents with a search, the
// tabs, the splash, a phone
import fs from 'node:fs'
import {test, expect, ready, PR} from './fixture.js'

test('typing a link, the field completes https://github.com/ and then the repositories opened before; Tab takes it', async ({page}) => {
    await page.goto('./')
    const input = page.locator('#open-input')
    await input.click()
    await page.keyboard.type('h')
    await expect(input).toHaveValue('https://github.com/')
    // the completion is selected: typing goes on over it
    await page.keyboard.type('tt')
    await expect(input).toHaveValue('https://github.com/')
    expect(await input.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([3, 19])
    await page.keyboard.press('Tab')
    await expect(input).toBeFocused()
    expect(await input.evaluate((el) => el.selectionStart)).toBe(19)
    const [owner, repo, number] = PR.split('/')
    await page.keyboard.type(`${owner}/${repo}/pull/${number}`)
    await page.keyboard.press('Enter')
    await ready(page)

    await page.goto('./')
    await input.click()
    await page.keyboard.type('github.com/r')
    await expect(input).toHaveValue(`github.com/${owner}/${repo}`)
    // a deletion is left as it is
    await page.keyboard.press('Backspace')
    await expect(input).toHaveValue('github.com/r')
    // a shorthand that is no prefix of a link is not completed
    await input.fill('')
    await page.keyboard.type(`${owner}/`)
    await expect(input).toHaveValue(`${owner}/`)
})

const RECENT = [
    {key: `pr=${PR}`, label: 'repalash/threepipe#193', title: 'Render targets: a depth texture'},
    {key: 'repo=microsoft/vscode', label: 'microsoft/vscode', title: ''},
    {key: 'branch=tokio-rs/tokio/master', label: 'tokio-rs/tokio:master', title: 'master'},
]
// the recents of a returning visitor, set once: a reload keeps what the page changed
const withRecents = (page) => page.addInitScript((list) => {
    if (sessionStorage.getItem('seeded')) return
    localStorage.setItem('jd.recent', JSON.stringify(list))
    sessionStorage.setItem('seeded', '1')
}, RECENT)

test('a first visit is welcomed: what jetdiff is, its three ways in, the screenshot; the version links the changelog', async ({page}) => {
    await page.goto('./')
    const projects = page.locator('#land-projects')
    await expect(projects.locator('h2')).toHaveText('Welcome to jetdiff')
    await expect(page.locator('#open-input')).toBeVisible()
    await expect(page.locator('#land-folder')).toBeVisible()
    await expect(page.locator('#land-compare')).toBeVisible()
    await expect(projects.locator('.land-art.art-dark')).toBeVisible()
    await expect(projects.locator('.land-art.art-light')).toBeHidden()
    await expect(projects.locator('.land-shot img')).toBeVisible()
    await expect(page.locator('#land-search')).toHaveCount(0)
    const {version} = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
    await expect(page.locator('#land-version')).toContainText(version)
    await expect(page.locator('#land-version a')).toHaveAttribute('href', /CHANGELOG\.md$/)
    // More Actions holds the rest
    await page.locator('#land-more').click()
    await expect(page.locator('#menu')).toContainText('Import Offline Pack')
})

test('the splash shows until the app\'s first view, then goes', async ({page}) => {
    let release
    const held = new Promise((r) => { release = r })
    await page.route('**/js/main.js', async (route) => { await held; await route.continue() })
    await page.goto('./', {waitUntil: 'commit'})
    await expect(page.locator('.splash')).toBeVisible()
    release()
    await expect(page.locator('#landing')).toBeVisible()
    await expect(page.locator('.splash')).toBeHidden()
})

test('the splash is light in a light theme, before the app runs', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.theme', '"vscode-light-modern"'))
    await page.route('**/js/main.js', () => {})
    await page.goto('./', {waitUntil: 'commit'})
    await expect(page.locator('.splash-prompt')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await page.locator('.splash').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
})

test('the recents as IntelliJ lists its projects: a badge, the name and the target, a search over them, the keys', async ({page}) => {
    await withRecents(page)
    await page.goto('./')
    const rows = page.locator('.land-group[data-group="recent"] .land-item')
    await expect(rows).toHaveCount(3)
    await expect(rows.first().locator('.li-title')).toHaveText('Render targets: a depth texture')
    await expect(rows.first().locator('.li-label')).toHaveText('repalash/threepipe#193')
    await expect(rows.locator('.land-badge')).toHaveText(['T', 'V', 'T'])

    const search = page.locator('#land-search')
    await search.fill('tokio')
    await expect(rows.locator('visible=true')).toHaveCount(1)
    await search.fill('nothing like it')
    await expect(page.locator('#land-nothing')).toBeVisible()
    await search.fill('')
    await expect(rows.locator('visible=true')).toHaveCount(3)

    // ↓ from the search into the list; Alt+Delete removes a recent, Undo brings it back
    await search.focus()
    await page.keyboard.press('ArrowDown')
    await expect(rows.first().locator('.land-open')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(1).locator('.land-open')).toBeFocused()
    await page.keyboard.press('Alt+Delete')
    await expect(rows).toHaveCount(2)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jd.recent')).map((r) => r.label))).toEqual(['repalash/threepipe#193', 'tokio-rs/tokio:master'])
    await page.locator('.toast-action').click()
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(1).locator('.li-label')).toHaveText('microsoft/vscode')

    // a row's menu, from a right-click
    await rows.nth(2).click({button: 'right'})
    await expect(page.locator('#menu .menu-item')).toContainText(['Open', 'Open in New Tab', 'Copy Link', 'Remove from Recent'])
    await page.keyboard.press('Escape')

    // Enter in the search opens what it found
    await search.fill('depth')
    await search.press('Enter')
    await ready(page)
    expect(new URL(page.url()).searchParams.get('pr')).toBe(PR)
})

test('signed in, your open pull requests are listed with the recents', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.token', 'test-token'))
    page.github.handle(({path}) => path.startsWith('/search/issues') && {total_count: 1, items: [
        {number: 7, title: 'Welcome screen', repository_url: 'https://api.github.com/repos/repalash/jetdiff', user: {login: 'me'}, draft: true},
    ]})
    await page.goto('./')
    const mine = page.locator('.land-group[data-group="mine"]')
    await expect(mine.locator('h3')).toHaveText('Your open pull requests')
    await expect(mine.locator('.li-label')).toHaveText(['repalash/jetdiff#7'])
    await expect(mine.locator('.li-status')).toHaveText('draft')
    await expect(page.locator('.land-who')).toContainText('GitHub token saved')
})

test('signed in, your repositories are listed too: each opens its Project tree; the search finds them', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.token', 'test-token'))
    const asked = []
    page.github.handle(({path}) => {
        if (path.startsWith('/search/issues')) return {total_count: 0, items: []}
        if (!path.startsWith('/user/repos')) return
        asked.push(path)
        return [
            {name: 'jetdiff', owner: {login: 'repalash'}, private: false, fork: false, default_branch: 'main', pushed_at: '2026-12-01T00:00:00Z'},
            {name: 'secret-tool', owner: {login: 'me'}, private: true, fork: false, default_branch: 'dev', pushed_at: '2026-11-01T00:00:00Z'},
            {name: 'three.js', owner: {login: 'me'}, private: false, fork: true, default_branch: 'master', pushed_at: '2026-10-01T00:00:00Z'},
        ]
    })
    await page.goto('./')
    const repos = page.locator('.land-group[data-group="repos"]')
    await expect(repos.locator('h3')).toHaveText('Your repositories 3')
    await expect(repos.locator('.li-title')).toHaveText(['jetdiff', 'secret-tool', 'three.js'])
    await expect(repos.locator('.land-open').first()).toHaveAttribute('href', '?repo=repalash/jetdiff')
    await expect(repos.locator('.land-item').nth(1).locator('.li-tag')).toHaveText(['dev', 'private'])
    await expect(repos.locator('.land-item').nth(2).locator('.li-tag')).toHaveText(['master', 'fork'])
    expect(new URLSearchParams(asked[0].split('?')[1]).get('sort')).toBe('pushed')
    await page.locator('#land-search').fill('secret')
    await expect(repos.locator('.land-item:visible')).toHaveCount(1)
    await expect(repos.locator('.land-item:visible .li-title')).toHaveText('secret-tool')
})

test('without a token, no repositories are listed', async ({page}) => {
    await page.goto('./')
    await expect(page.locator('#land-body')).toBeVisible()
    await expect(page.locator('.land-group[data-group="repos"]')).toHaveCount(0)
})

test('the tabs: Projects, Customize, Learn and Claude, with the arrow keys; Customize sets the theme', async ({page}) => {
    await page.goto('./')
    await page.locator('#land-tab-projects').focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('#land-tab-customize')).toBeFocused()
    await expect(page.locator('#land-tab-customize')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#land-customize')).toBeVisible()
    await expect(page.locator('#land-projects')).toBeHidden()
    await page.locator('#land-theme').selectOption('intellij-light')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await page.evaluate(() => localStorage.getItem('jd.theme'))).toBe('"intellij-light"')
    await page.locator('#land-tab-customize').focus()
    await page.keyboard.press('End')
    await expect(page.locator('#land-claude')).toBeVisible()
    await page.keyboard.press('ArrowUp')
    await expect(page.locator('#land-learn')).toBeVisible()
    expect(new URL(page.url()).search).toBe('?tab=learn')
})

test('on a phone the sidebar folds into a row of tabs over the page, with nothing wider than the screen @phone', async ({page}) => {
    await withRecents(page)
    await page.goto('./')
    const tops = (sel) => page.locator(sel).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
    expect(new Set(await tops('.land-tab')).size).toBe(1)
    await expect(page.locator('.land-item')).toHaveCount(3)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    // the actions in one row under the link field
    expect(new Set(await tops('.land-actions > *')).size).toBe(1)
})

test('a returning visit, with recents, still says what jetdiff is and shows how it looks', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('jd.recent', JSON.stringify([{key: 'repo=tokio-rs/tokio', label: 'tokio-rs/tokio', title: ''}])))
    await page.goto('./')
    await expect(page.locator('#land-lists .land-item')).toHaveCount(1)
    await expect(page.locator('.land-about h2')).toHaveText('Code changes in an IDE-style side-by-side diff')
    await expect(page.locator('.land-about .land-shot img')).toHaveAttribute('alt', /A pull request in jetdiff/)
})
