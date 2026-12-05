import {test, expect, PR, ready} from './fixture.js'

// The MCP App (mcp/app.html), in a small chat of the tests' own: http://host.test renders the page from resources/read in a
// sandboxed frame on http://sandbox.test, with the Content Security Policy its metadata asks for (as Claude does), and
// speaks the MCP Apps protocol to it (ui/initialize, the tool's input and result, display modes, links). Both sites may
// frame jetdiff here (EMBED_ANCESTORS, playwright.config.js). As jetdiff is a local server in the tests, Chromium would
// ask before these public sites' frames reach it (Local Network Access): the tests' Chromium does not.
const HOST = 'http://host.test', SANDBOX = 'http://sandbox.test'
test.use({launchOptions: {args: ['--disable-features=LocalNetworkAccessChecks']}})

// the chat: the page in a frame, the protocol, and what the page asked for in window.received
function chat() {
    let frame, cfg
    window.received = []
    const send = (m) => frame.contentWindow.postMessage({jsonrpc: '2.0', ...m}, '*')
    window.toApp = send
    window.start = (c) => {
        cfg = c
        frame = document.createElement('iframe')
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms')
        frame.style.cssText = `display:block;width:${c.width}px;height:${c.height}px;border:0`
        frame.src = c.src
        document.body.append(frame)
    }
    window.addEventListener('message', (e) => {
        if (e.source !== frame.contentWindow) return
        const m = e.data
        window.received.push(m)
        if (m.method === 'ui/initialize') {
            send({id: m.id, result: {protocolVersion: '2026-01-26', hostInfo: {name: 'test chat', version: '1'}, hostCapabilities: cfg.capabilities, hostContext: cfg.context}})
        } else if (m.method === 'ui/notifications/initialized') {
            send({method: 'ui/notifications/tool-input', params: {arguments: cfg.args}})
            if (cfg.result) send({method: 'ui/notifications/tool-result', params: cfg.result})
        } else if (m.method === 'ui/open-link') send({id: m.id, result: {}})
        else if (m.method === 'ui/request-display-mode') {
            send({id: m.id, result: {mode: m.params.mode}})
            send({method: 'ui/notifications/host-context-changed', params: {displayMode: m.params.mode}})
        } else if (m.method === 'ui/notifications/size-changed') frame.style.height = m.params.height + 'px'
    })
}

const ALLOWED = (origin) => ({openLinks: {}, sandbox: {csp: {frameDomains: [origin]}}})

/**
 * Opens the chat with the tool called with `args` (its result from the server, or `result`): `theme`, `capabilities`
 * (default: links, and this server's site allowed in frames), `context` (more of the host's context).
 */
async function openChat(page, baseURL, args, {theme = 'dark', capabilities, context = {}, result, height = 700} = {}) {
    const base = new URL(baseURL)
    const mcp = async (method, params) => (await (await page.request.post('/mcp', {headers: {'content-type': 'application/json'},
        data: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})})).json()).result
    const {contents: [res]} = await mcp('resources/read', {uri: (await mcp('tools/list')).tools[0]._meta.ui.resourceUri})
    const csp = `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; `
        + `frame-src ${res._meta.ui.csp.frameDomains.join(' ')}; object-src 'none'; base-uri 'self'`
    await page.route(`${SANDBOX}/app`, (r) => r.fulfill({contentType: 'text/html', headers: {'content-security-policy': csp}, body: res.text}))
    await page.route(`${HOST}/`, (r) => r.fulfill({contentType: 'text/html', body: `<!doctype html><body style="margin:0"><script>(${chat})()</script>`}))
    await page.goto(`${HOST}/`)
    const toolResult = result ?? await mcp('tools/call', {name: 'open_in_jetdiff', arguments: args})
    await page.evaluate((c) => window.start(c), {src: `${SANDBOX}/app`, args, result: toolResult, width: 1100, height,
        capabilities: capabilities ?? ALLOWED(base.origin),
        context: {theme, displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'], containerDimensions: {width: 1100, maxHeight: 900}, platform: 'web', ...context}})
    return {app: page.frameLocator('iframe'), origin: base.origin}
}

const received = (page, method) => page.evaluate((m) => window.received.filter((x) => x.method === m), method)
const jetdiff = (page) => page.frames().find((f) => new URL(f.url()).pathname === '/embed')

test('the pull request opens in jetdiff in the chat, in the chat\'s theme, which follows the chat and is not stored', async ({page, baseURL}) => {
    const {app} = await openChat(page, baseURL, {url: `https://github.com/${PR.replace(/\/(\d+)$/, '/pull/$1')}`})
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'ready')
    await expect(app.locator('#label')).toHaveText('repalash/threepipe#193')
    await expect(app.locator('#sub')).toHaveText('Pull request')
    const frame = jetdiff(page)
    const asked = new URL(frame.url()).searchParams
    expect([asked.get('pr'), asked.get('theme')]).toEqual(['repalash/threepipe/193', 'dark'])
    await ready(frame)
    // embedded, in IntelliJ Dark for the chat's dark
    expect(await frame.evaluate(() => document.documentElement.hasAttribute('data-embed'))).toBe(true)
    const bg = () => frame.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const dark = await bg()
    await page.evaluate(() => window.toApp({method: 'ui/notifications/host-context-changed', params: {theme: 'light'}}))
    await expect.poll(bg).not.toBe(dark)
    await expect(app.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await frame.evaluate(() => [localStorage.getItem('jd.theme'), sessionStorage.getItem('jd.hostTheme')])).toEqual([null, 'light'])
    // inline, as tall as an IDE needs and the chat allows
    expect((await received(page, 'ui/notifications/size-changed')).at(-1).params.height).toBe(640)
})

test('a light chat opens jetdiff light; a file at a line', async ({page, baseURL}) => {
    const {app} = await openChat(page, baseURL, {url: 'repalash/threepipe#193', path: 'plugins/cloud/src/auth/CloudAuth.ts', line: 60}, {theme: 'light'})
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'ready')
    const frame = jetdiff(page)
    await ready(frame)
    expect(await frame.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
    await expect.poll(() => frame.evaluate(() => window.monaco?.editor.getEditors().find((e) => e.getContainerDomNode().closest('.sbs-right'))?.getPosition()?.lineNumber)).toBe(60)
})

test('Open on jetdiff.com asks the chat to open where jetdiff is now, on the site itself; a link inside jetdiff goes to the chat too', async ({page, baseURL}) => {
    const {app, origin} = await openChat(page, baseURL, {url: 'repalash/threepipe#193'})
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'ready')
    await expect(app.locator('#open')).toHaveText(`Open on ${new URL(origin).host}`)
    const frame = jetdiff(page)
    await ready(frame)
    await frame.locator('#tree .tr-file[data-file="plugins/cloud/tests/auth.test.ts"]').click()
    await expect.poll(() => frame.url()).toContain('file=')
    await app.locator('#open').click()
    await expect.poll(async () => (await received(page, 'ui/open-link')).length).toBe(1)
    const [opened] = await received(page, 'ui/open-link')
    const url = new URL(opened.params.url)
    expect(url.origin + url.pathname).toBe(`${origin}/`)
    expect([url.searchParams.get('pr'), url.searchParams.get('file'), url.searchParams.get('theme')]).toEqual(['repalash/threepipe/193', 'plugins/cloud/tests/auth.test.ts', null])
    // a frame in the chat's sandbox opens no tab: the GitHub link goes to the chat
    await frame.locator('#pr-link').click()
    await expect.poll(async () => (await received(page, 'ui/open-link')).at(-1).params.url).toBe('https://github.com/repalash/threepipe/pull/193')
})

test('Full screen asks the chat, and the page fills it; Exit goes back inline', async ({page, baseURL}) => {
    const {app} = await openChat(page, baseURL, {url: 'repalash/threepipe#193'})
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'ready')
    await app.locator('#full').click()
    await expect(app.locator('html')).toHaveAttribute('data-mode', 'fullscreen')
    await expect(app.locator('#full')).toHaveAttribute('aria-label', 'Exit full screen')
    expect((await received(page, 'ui/request-display-mode')).map((m) => m.params.mode)).toEqual(['fullscreen'])
    await app.locator('#full').click()
    await expect(app.locator('html')).toHaveAttribute('data-mode', 'inline')
    // a chat without full screen gets no button
    const other = await page.context().newPage()
    const {app: app2} = await openChat(other, baseURL, {url: 'repalash/threepipe#193'}, {context: {availableDisplayModes: ['inline']}})
    await expect(app2.locator('#app')).toHaveAttribute('data-state', 'ready')
    await expect(app2.locator('#full')).toBeHidden()
})

test('a link the tool cannot read shows why, with no frame', async ({page, baseURL}) => {
    const {app} = await openChat(page, baseURL, {url: 'https://example.com/x'})
    await expect(app.locator('#notice')).toBeVisible()
    await expect(app.locator('#notice-title')).toHaveText('This link opens nothing')
    await expect(app.locator('#notice-text')).toContainText('https://example.com/x is not a link jetdiff opens')
    await expect(app.locator('#open')).toBeHidden()
    await expect(app.locator('#full')).toBeHidden()
    expect(await app.locator('#frame').getAttribute('src')).toBeNull()
    expect((await received(page, 'ui/notifications/size-changed')).at(-1).params.height).toBe(340)
})

test('a chat that does not allow the site in frames: jetdiff is offered in the browser instead', async ({page, baseURL}) => {
    const {app, origin} = await openChat(page, baseURL, {url: 'repalash/threepipe#193'}, {capabilities: {openLinks: {}, sandbox: {csp: {frameDomains: []}}}})
    await expect(app.locator('#notice-title')).toHaveText('jetdiff cannot show inside this chat')
    expect(await app.locator('#frame').getAttribute('src')).toBeNull()
    await app.locator('#notice-open').click()
    await expect.poll(async () => (await received(page, 'ui/open-link')).map((m) => m.params.url)).toEqual([`${origin}/?pr=repalash/threepipe/193`])
})

test('jetdiff that does not answer in its frame (refused, or not loaded): a notice, with Open and Try again', async ({page, baseURL}) => {
    await page.clock.install()
    await page.route('**/embed?**', (r) => r.fulfill({contentType: 'text/html', body: '<!doctype html><title>not jetdiff</title>'}))
    const {app} = await openChat(page, baseURL, {url: 'repalash/threepipe#193'})
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'loading')
    await expect(app.locator('#status')).toHaveText('Opening repalash/threepipe#193 in jetdiff…')
    await page.clock.fastForward(11000)
    await expect(app.locator('#notice-title')).toHaveText('jetdiff did not open here')
    await expect(app.locator('#notice-open')).toBeVisible()
    await page.unroute('**/embed?**')
    await app.locator('#notice-retry').click()
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'ready')
})

test('the start page embedded: the Projects tab alone, no sidebar; no Sign in with GitHub in the frame', async ({page, baseURL}) => {
    const {app} = await openChat(page, baseURL, {url: 'repalash/threepipe#193'})
    await expect(app.locator('#app')).toHaveAttribute('data-state', 'ready')
    const frame = jetdiff(page)
    await ready(frame)
    await frame.evaluate(() => { history.pushState(null, '', location.pathname); dispatchEvent(new PopStateEvent('popstate')) })
    await expect(frame.locator('#landing')).toBeVisible()
    await expect(frame.locator('.land-side')).toBeHidden()
    await expect(frame.locator('#open-input')).toBeVisible()
    await frame.locator('#land-more').click()
    await frame.getByRole('button', {name: 'Add a GitHub Token…'}).click()
    await expect(frame.locator('#dialog')).toContainText('Inside a chat, jetdiff has storage of its own')
    await expect(frame.locator('#tok-app')).toBeHidden()
})
