import {test, expect, PR, PR_BRANCH, fakeBranch, recorded} from './fixture.js'
import {NO_LOCAL_NETWORK_CHECKS, callViewTool, openChat, received, shown} from './mcp-host.js'

// The MCP App (mcp/app.html with js/mcp-app.js): jetdiff's viewer drawn in the chat's own sandbox, in the tests' strict
// chat (tests/mcp-host.js): the page under the Content Security Policy its metadata asks for, written into a frame of
// the sandbox's origin, with no frames and (unless a test allows them) no workers. GitHub is the recorded pull request.
test.use(NO_LOCAL_NETWORK_CHECKS)
const URL_193 = `https://github.com/${PR.replace(/\/(\d+)$/, '/pull/$1')}`
const TITLE = recorded('/repos/repalash/threepipe/pulls/193').title


// the caret's line in the right side of the side-by-side viewer, or in the unified view
const caret = (frame, sel = '.sbs-right') => frame.evaluate((s) => window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest(s) && e.getModel())?.getPosition()?.lineNumber, sel)

test('a pull request shows in the chat itself, under the strictest policy (no frames, no workers): the header, its files and the side-by-side diff', async ({page}) => {
    const warnings = []
    page.on('console', (m) => warnings.push(m.text()))
    const chat = await openChat(page, {url: URL_193})
    expect(chat.policy).toContain("worker-src 'none'")
    expect(chat.policy).toContain("frame-src 'none'")
    const {app} = chat
    // inline, a card as tall as it is: what is open, its files, Show the diff
    await shown(chat, {open: false})
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'card')
    await expect(app.locator('.mv-card-title')).toHaveText(TITLE)
    // a few data points (the title, one line, up to five files) and two actions: Show the diff, Open on jetdiff.com
    await expect(app.locator('.mv-card-file')).toHaveCount(5)
    await expect(app.locator('.mv-card-more')).toHaveCount(0)
    await expect(app.locator('#full')).toBeHidden()
    await expect(app.locator('#open')).toBeVisible()
    await expect(app.locator('.mv-card-open')).toBeVisible()
    const height = (await received(page, 'ui/notifications/size-changed')).at(-1).params.height
    expect(height).toBeLessThan(600)
    expect(Math.abs(height - await app.locator('#mv').evaluate((el) => el.scrollHeight))).toBeLessThan(2)
    // Show the diff: the viewer, full screen
    const frame = await shown(chat)
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'full')
    await expect(app.locator('#title')).toHaveText(TITLE)
    await expect(app.locator('#pill')).toHaveText('Merged')
    // as jetdiff.com's title bar: the project, the number and title, the state
    await expect(app.locator('#label')).toHaveText('threepipe')
    await expect(app.locator('#ref')).toHaveText('#193')
    await expect(app.locator('.mv-count')).toHaveCount(0)
    await expect(app.locator('.mv-tree .tr-file')).toHaveCount(5)
    await expect(app.locator('.mv-tree .tr-file.sel .tn')).toHaveText('CloudAuth.ts')
    await expect(app.locator('.mv-pos')).toHaveText('1/5')
    await expect(app.locator('.mv-diff-count')).toHaveText(/^\d+ differences$/)
    // one bar: what is open, then the diff's tools, then the page's actions; the file's header one line, the head's
    // name in a tooltip
    await expect(app.locator('.mv-bar > .mv-tools .toolbar .mv-next-diff')).toBeVisible()
    expect(await app.locator('.mv-bar').evaluate((el) => el.getBoundingClientRect().height)).toBe(40)
    expect(await app.locator('.mv-view-sbs.active .sbs-head').evaluate((el) => el.getBoundingClientRect().height)).toBe(24)
    await expect(app.locator('.mv-view-sbs.active .sbs-head-right .sha')).toHaveAttribute('title', 'Head of the pull request')
    // the diff came from Monaco's worker code run on the page, and nothing is framed
    expect(warnings.some((w) => /Falling back to loading web worker code in main thread/.test(w))).toBe(true)
    expect(await frame.evaluate(() => document.querySelectorAll('iframe').length)).toBe(0)
    // the modules came from jetdiff's origin, by the import map, to a page of the sandbox's origin
    expect(await frame.evaluate(() => [location.origin, document.querySelector('script[type=importmap]').textContent.includes('/vendor/monaco-editor/')])).toEqual(['https://sandbox.test', true])
})

test('Monaco\'s worker starts where the policy allows workers from blob:', async ({page}) => {
    const warnings = []
    page.on('console', (m) => warnings.push(m.text()))
    await shown(await openChat(page, {url: URL_193}, {workers: true}))
    expect(warnings.filter((w) => /web worker|Content Security Policy/i.test(w))).toEqual([])
})

test('the chat\'s theme: IntelliJ Dark or Light, which follows the chat', async ({page}) => {
    const chat = await openChat(page, {url: URL_193}, {theme: 'light'})
    const frame = await shown(chat)
    const colors = () => frame.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.querySelector('.mv')).backgroundColor,
        getComputedStyle(document.querySelector('.sbs-right .monaco-editor-background')).backgroundColor])
    expect(await colors()).toEqual(['light', 'rgb(247, 248, 250)', 'rgb(255, 255, 255)'])
    await page.evaluate(() => window.toApp({method: 'ui/notifications/host-context-changed', params: {theme: 'dark'}}))
    await expect.poll(colors).toEqual(['dark', 'rgb(43, 45, 48)', 'rgb(30, 31, 34)'])
})

test('files switch from the tree and the arrows; F7 steps through the differences and, pressed again at the last, into the next file', async ({page}) => {
    const chat = await openChat(page, {url: URL_193})
    const frame = await shown(chat)
    const {app} = chat
    await app.locator('.mv-tree .tr-file[data-file="plugins/cloud/tests/auth.test.ts"]').click()
    await expect(app.locator('.mv-view-sbs.active .sbs-head-left .path')).toHaveText('plugins/cloud/tests/auth.test.ts')
    await expect(app.locator('.mv-pos')).toHaveText('2/5')
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    const count = +(await app.locator('.mv-diff-count').textContent()).split(' ')[0]
    const lines = [await caret(frame)]
    // the keys go to the view's page
    await app.locator('.mv-pos').click()
    for (let i = 1; i < count; i++) {
        await page.keyboard.press('F7')
        await expect.poll(() => caret(frame)).not.toBe(lines.at(-1))
        lines.push(await caret(frame))
    }
    expect(lines).toEqual([...lines].sort((a, b) => a - b))
    // past the last: a tip, then the next file at its first difference
    await page.keyboard.press('F7')
    await expect(app.locator('.tip-point')).toHaveText('Press again to go to the next file')
    await page.keyboard.press('F7')
    await expect(app.locator('.mv-pos')).toHaveText('3/5')
    await app.locator('.mv-prev-file').click()
    await expect(app.locator('.mv-pos')).toHaveText('2/5')
    await app.locator('.mv-uni-btn').click()
    await expect(app.locator('.mv-view-uni.active .uni-head')).toContainText('plugins/cloud/tests/auth.test.ts')
    await expect(app.locator('.mv-diff-count')).toHaveText(`${count} differences`)
})

test('a file at a line; Open on jetdiff.com asks the chat to open where the viewer is', async ({page, baseURL}) => {
    const chat = await openChat(page, {url: 'repalash/threepipe#193', path: 'plugins/cloud/src/auth/CloudAuth.ts', line: 60})
    const frame = await shown(chat)
    expect(await caret(frame)).toBe(60)
    const {app} = chat
    const origin = new URL(baseURL).origin
    await expect(app.locator('#open')).toHaveAttribute('aria-label', `Open on ${new URL(origin).host}`)
    await app.locator('.mv-tree .tr-file[data-file="plugins/cloud/tests/auth.test.ts"]').click()
    await app.locator('#open').click()
    await expect.poll(async () => (await received(page, 'ui/open-link')).map((m) => m.params.url)).toEqual([`${origin}/?pr=repalash/threepipe/193&file=plugins/cloud/tests/auth.test.ts`])
    await app.locator('.mv-github').click()
    await expect.poll(async () => (await received(page, 'ui/open-link')).at(-1).params.url).toBe('https://github.com/repalash/threepipe/pull/193')
})

test('Show the diff asks the chat for full screen, and the viewer fills it; Exit goes back to the card; a chat without full screen has no button, and shows the viewer in the card\'s place', async ({page}) => {
    const chat = await openChat(page, {url: URL_193})
    await shown(chat, {open: false})
    const {app} = chat
    await app.locator('.mv-card-open').click()
    await expect(app.locator('html')).toHaveAttribute('data-mode', 'fullscreen')
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'full')
    await expect(app.locator('#full')).toHaveAttribute('aria-label', 'Exit full screen')
    expect(await app.locator('#mv').evaluate((el) => el.getBoundingClientRect().height)).toBe(760)
    await expect(app.locator('.mv-view-sbs.active')).toBeVisible()
    await app.locator('#full').click()
    await expect(app.locator('html')).toHaveAttribute('data-mode', 'inline')
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'card')
    expect((await received(page, 'ui/request-display-mode')).map((m) => m.params.mode)).toEqual(['fullscreen', 'inline'])
    const other = await page.context().newPage()
    const chat2 = await openChat(other, {url: URL_193}, {modes: ['inline']})
    await shown(chat2)
    await expect(chat2.app.locator('#full')).toBeHidden()
    await expect(chat2.app.locator('#mv')).toHaveAttribute('data-layout', 'inline')
    await expect(chat2.app.locator('.mv-view-sbs.active')).toBeVisible()
    expect((await received(other, 'ui/notifications/size-changed')).at(-1).params.height).toBe(600)
})

test('inline on a phone, a card: what the link opened and its files; Show the diff goes full screen, unified, the files in a drawer @phone', async ({page}) => {
    const chat = await openChat(page, {url: URL_193}, {width: 390, maxHeight: 700, full: {width: 390, height: 700}, platform: 'mobile'})
    await shown(chat, {open: false})
    const {app} = chat
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'card')
    await expect(app.locator('.mv-card-title')).toHaveText(TITLE)
    // the header is what is open, the card its details
    await expect(app.locator('#label')).toHaveText('threepipe')
    await expect(app.locator('#ref')).toHaveText('#193')
    await expect(app.locator('#title')).toBeHidden()
    await expect(app.locator('.mv-card-meta')).not.toContainText('#193')
    await expect(app.locator('.mv-card-meta')).toContainText('5 files changed')
    await expect(app.locator('.mv-card-file')).toHaveCount(5)
    // as tall as the card, under the chat's cap; nothing wider than the phone
    const height = (await received(page, 'ui/notifications/size-changed')).at(-1).params.height
    expect(height).toBeLessThan(700)
    expect(Math.abs(height - await app.locator('#mv').evaluate((el) => el.scrollHeight))).toBeLessThan(2)
    expect(await app.locator('html').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(390)
    await app.locator('.mv-card-file[data-file="plugins/cloud/tests/auth.test.ts"]').click()
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'full')
    await expect(app.locator('.mv-view-uni.active .uni-head')).toContainText('plugins/cloud/tests/auth.test.ts')
    await expect(app.locator('.mv-loading')).not.toHaveClass(/\bon\b/)
    // two rows (what is open with the actions, then the tools, 44px touch targets), the file's header one line: the
    // code starts under 128px; the title is in the files' drawer
    await expect(app.locator('#title')).toBeHidden()
    expect(await app.locator('.mv-view-uni.active .monaco-editor').first().evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(128)
    for (const sel of ['.mv-next-diff', '#full', '.mv-drawer']) expect(await app.locator(sel).evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    await app.locator('.mv-drawer').click()
    await expect(app.locator('.mv-side')).toBeInViewport()
    await expect(app.locator('.mv-side-what')).toHaveText(`#193 ${TITLE}`)
    for (const sel of ['.mv-tree .tr-file', '.mv-drawer-close', '.mv-expand']) expect(await app.locator(sel).first().evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    await app.locator('.mv-tree .tr-file[data-file="plugins/cloud/CHANGELOG.md"]').click()
    await expect(app.locator('.mv-side')).not.toBeInViewport()
    await expect(app.locator('.mv-pos')).toHaveText('3/5')
    // back in the conversation, the card; another of its files opens that one
    await app.locator('#full').click()
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'card')
    await app.locator('.mv-card-file[data-file="plugins/cloud/src/auth/CloudAuth.ts"]').click()
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'full')
    await expect(app.locator('.mv-pos')).toHaveText('1/5')
})

test('a phone chat without full screen shows the viewer in the card\'s place @phone', async ({page}) => {
    const chat = await openChat(page, {url: URL_193}, {width: 390, maxHeight: 700, platform: 'mobile', modes: ['inline']})
    await shown(chat, {open: false})
    const {app} = chat
    await app.locator('.mv-card-open').click()
    await expect(app.locator('#mv')).toHaveAttribute('data-layout', 'inline')
    await expect(app.locator('.mv-view-uni.active')).toBeVisible()
    expect((await received(page, 'ui/notifications/size-changed')).at(-1).params.height).toBe(520)
})

test('a branch\'s file from a GitHub link shows on its own, at its line, in the branch\'s Project tree', async ({page}) => {
    fakeBranch(page.github)
    const chat = await openChat(page, {url: `https://github.com/repalash/threepipe/blob/${PR_BRANCH}/src/index.ts#L1`})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('#label')).toHaveText('threepipe')
    await expect(app.locator('#title')).toHaveText(PR_BRANCH)
    await expect(app.locator('.mv-side-title')).toHaveText('Project')
    await expect(app.locator('.mv-view-file.active .mv-file-head')).toContainText('src/index.ts')
    expect(await frame.evaluate(() => window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('.mv-file-ed')).getModel().getValue())).toBe('export const version = 1\n')
    await expect(app.locator('.mv-prev-diff')).toBeHidden()
})

test('a link the tool cannot read shows why, with no viewer', async ({page}) => {
    const {app} = await openChat(page, {url: 'https://example.com/x'})
    await expect(app.locator('#notice')).toBeVisible()
    await expect(app.locator('#notice-title')).toHaveText('This link opens nothing')
    await expect(app.locator('#notice-text')).toContainText('https://example.com/x is not a link jetdiff opens')
    await expect(app.locator('#open')).toBeHidden()
    await expect(app.locator('#full')).toBeHidden()
    expect((await received(page, 'ui/notifications/size-changed')).at(-1).params.height).toBe(340)
})

test('GitHub\'s errors: what it does not show (public repositories only, signed out), and its hourly limit, with Try again', async ({page, baseURL}) => {
    const missing = await openChat(page, {url: 'repalash/threepipe#999'})
    await expect(missing.app.locator('#notice-title')).toHaveText('jetdiff cannot read repalash/threepipe#999')
    await expect(missing.app.locator('#notice-text')).toContainText('shows public repositories only')
    await expect(missing.app.locator('#notice-retry')).toBeHidden()
    await missing.app.locator('#notice-open').click()
    await expect.poll(async () => (await received(page, 'ui/open-link')).map((m) => m.params.url)).toEqual([`${new URL(baseURL).origin}/?pr=repalash/threepipe/999`])

    const other = await page.context().newPage()
    let limited = true
    page.github.handle(({path}) => limited && path === '/repos/repalash/threepipe/pulls/193'
        ? {status: 403, headers: {'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600)}, body: {message: 'API rate limit exceeded'}} : undefined)
    const chat = await openChat(other, {url: URL_193})
    await expect(chat.app.locator('#notice-title')).toHaveText('GitHub\'s limit for this hour is used up')
    await expect(chat.app.locator('#notice-text')).toContainText('60 times an hour')
    limited = false
    await chat.app.locator('#notice-retry').click()
    await shown(chat)
})

test('while it loads, jetdiff\'s outline; a viewer that cannot load says so and offers jetdiff.com', async ({page}) => {
    let release
    const held = new Promise((resolve) => { release = resolve })
    await page.context().route('https://api.github.com/repos/repalash/threepipe/pulls/193', async (route) => { await held; await route.fallback() })
    const chat = await openChat(page, {url: URL_193})
    await expect(chat.app.locator('#mv')).toHaveAttribute('data-state', 'loading')
    await expect(chat.app.locator('.mv-sk-card')).toBeVisible()
    await expect(chat.app.locator('#status')).toHaveText('Reading repalash/threepipe#193 from GitHub…')
    release()
    await shown(chat)

    const other = await page.context().newPage()
    await other.route('**/js/mcp-app.js', (route) => route.abort())
    const blocked = await openChat(other, {url: URL_193})
    await expect(blocked.app.locator('#notice-title')).toHaveText('jetdiff could not load here')
    await expect(blocked.app.locator('#notice-open')).toBeVisible()
    await expect(blocked.app.locator('#notice-retry')).toBeHidden()

    // the bootstrap's first script blocked: the bootstrap says so itself
    const third = await page.context().newPage()
    await third.route('**/mcp/boot.js', (route) => route.abort())
    const none = await openChat(third, {url: URL_193})
    await expect(none.app.locator('#boot')).toHaveText(/^jetdiff could not load here/)
})

test('a card of more than five files lists four and how many more', async ({page}) => {
    const files = Array.from({length: 7}, (_, i) => ({path: `src/f${i}.js`, before: 'a\n', after: 'b\n'}))
    const chat = await openChat(page, {title: 'Seven files', files})
    await expect(chat.app.locator('#mv')).toHaveAttribute('data-layout', 'card', {timeout: 30000})
    await expect(chat.app.locator('.mv-card-file')).toHaveCount(4)
    await expect(chat.app.locator('.mv-card-more')).toHaveText('and 3 more files')
})

test('a pull request\'s Project tree in the view: its branch\'s files, its changes marked; a file it does not change edited on its own, among the edits', async ({page}) => {
    const R = '/repos/repalash/threepipe', HEAD = recorded(`${R}/pulls/193`).head.sha
    const tree = ['plugins/cloud/src/auth/CloudAuth.ts', 'plugins/cloud/tests/auth.test.ts', 'plugins/cloud/CHANGELOG.md', 'website/package/plugin-cloud.md', 'CHANGELOG.md', 'src/index.ts']
    page.github.handle(({path}) => {
        if (path === `${R}/git/trees/${HEAD}?recursive=1`) return {sha: 'root', truncated: false, tree: [
            ...['plugins', 'plugins/cloud', 'plugins/cloud/src', 'plugins/cloud/src/auth', 'plugins/cloud/tests', 'website', 'website/package', 'src'].map((p) => ({path: p, type: 'tree', mode: '040000', sha: `t-${p}`})),
            ...tree.map((p) => ({path: p, type: 'blob', mode: '100644', sha: `b-${p}`}))]}
        if (path === `${R}/contents/src/index.ts?ref=${HEAD}`) return {raw: 'export const version = 1\n'}
    })
    const chat = await openChat(page, {url: URL_193})
    const frame = await shown(chat)
    const {app} = chat
    await expect(app.locator('.mv-side-seg')).toBeVisible()
    await expect(app.locator('.mv-seg-changes')).toHaveClass(/\bon\b/)
    await app.locator('.mv-seg-project').click()
    await expect(app.locator('.mv-seg-project')).toHaveClass(/\bon\b/)
    await expect(app.locator('.mv-side-title')).toHaveText('Project')
    await expect(app.locator('.mv-tree .tr-file[data-file="CHANGELOG.md"]')).toHaveClass(/st-modified/)
    await expect(app.locator('.mv-tree .tr-file.sel')).toHaveAttribute('data-file', 'plugins/cloud/src/auth/CloudAuth.ts')
    await expect(app.locator('.mv-pos')).toHaveText('1/5')
    await app.locator('.mv-tree .tr-dir', {has: app.locator('.tn:text-is("src")')}).click()
    await app.locator('.mv-tree .tr-file[data-file="src/index.ts"]').click()
    await expect(app.locator('.mv-view-file.active')).toBeVisible()
    await expect(app.locator('.mv-file-head')).toContainText('not changed')
    await expect(app.locator('.mv-pos')).toHaveText('')
    await frame.evaluate(() => {
        const ed = window.monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('.mv-view-file') && e.getModel())
        ed.setPosition({lineNumber: 1, column: 25})
        ed.focus()
    })
    await page.keyboard.type(' // edited')
    // its edit is among the edits the agent reads, against the pull request's head
    await expect.poll(async () => (await callViewTool(page, 'jetdiff_get_edits')).text).toContain('+export const version = 1 // edited')
    expect((await callViewTool(page, 'jetdiff_get_edits')).text).toContain('diff --git a/src/index.ts b/src/index.ts')
    // and in the changes, as a modified file
    await app.locator('.mv-seg-changes').click()
    await expect(app.locator('.mv-tree .tr-file')).toHaveCount(6)
    await expect(app.locator('.mv-tree .tr-file[data-file="src/index.ts"]')).toHaveClass(/st-modified/)
})
