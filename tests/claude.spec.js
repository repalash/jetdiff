import {test, expect} from './fixture.js'
import {CONTENT_SECURITY_POLICY} from '../worker/headers.js'

// jetdiff in AI apps, for people: the page /mcp-apps (static, indexed without running a script; /claude goes to its Claude
// part), the start page's Claude tab, and the MCP server's address opened in a browser

test('the page /mcp-apps: served with the policy, its own title, description, canonical URL and Open Graph tags, each app\'s steps in its HTML; in the sitemap; /claude goes to its Claude part', async ({page, baseURL}) => {
    const res = await page.request.get('./mcp-apps')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-security-policy']).toBe(CONTENT_SECURITY_POLICY)
    const html = await res.text()
    // what a search engine reads, with no script run
    expect(html).toContain('<link rel="canonical" href="https://jetdiff.com/mcp-apps">')
    expect(html).toContain('<meta property="og:image" content="https://jetdiff.com/og.png">')
    expect(html).toMatch(/<meta name="description" content="Add jetdiff to Claude, ChatGPT, VS Code, Cursor, Goose/)
    for (const id of ['claude', 'chatgpt', 'vscode', 'cursor', 'goose', 'codex', 'testing', 'link-only']) expect(html).toContain(`<h3 id="${id}">`)
    expect(html).toContain('"url": "https://jetdiff.com/mcp"')
    expect(html).toContain('<code class="url">https://jetdiff.com/mcp</code>')
    expect(html).toContain('Add custom connector')
    expect(html).toContain('Organization settings → Connectors')
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('mailto:palash@shaders.app')
    expect(await (await page.request.get('./sitemap.xml')).text()).toContain('<loc>https://jetdiff.com/mcp-apps</loc>')
    const old = await page.request.get('./claude', {maxRedirects: 0})
    expect(old.status()).toBe(301)
    expect(old.headers().location).toBe('/mcp-apps#claude')

    const problems = []
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
    page.on('requestfailed', (r) => problems.push(`${r.url()} ${r.failure()?.errorText}`))
    await page.goto('./mcp-apps')
    await expect(page).toHaveTitle(/^jetdiff in Claude, ChatGPT/)
    await expect(page.locator('h1')).toHaveText('jetdiff in your AI apps')
    for (const img of await page.locator('figure img').all()) await img.scrollIntoViewIfNeeded().then(() => expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(1000))
    expect(problems).toEqual([])
    expect(new URL(page.url()).origin).toBe(new URL(baseURL).origin)
})

test('the start page\'s Claude tab: the steps, the connector\'s URL with a copy button, a link to /claude; at ?tab=claude, the tab kept in the URL', async ({page, context, baseURL}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const origin = new URL(baseURL).origin
    // ?tab=mcp, the tab's name, opens it too
    await page.goto('./?tab=mcp')
    await expect(page.locator('#land-tab-claude')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#land-tab-claude')).toHaveText('MCP')
    await page.goto('./?tab=claude')
    await expect(page.locator('#land-tab-claude')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#land-claude')).toBeVisible()
    await expect(page.locator('#land-projects')).toBeHidden()
    await expect(page.locator('#land-mcp-url')).toHaveText(`${origin}/mcp`)
    await page.locator('#land-mcp-copy').click()
    await expect(page.locator('.toast')).toContainText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/mcp`)
    await expect(page.locator('#land-claude a[href="./mcp-apps"]')).toBeVisible()

    // the other tabs keep theirs in the URL, the Projects tab none
    await page.locator('#land-tab-learn').click()
    expect(new URL(page.url()).search).toBe('?tab=learn')
    await page.locator('#land-tab-projects').click()
    expect(new URL(page.url()).search).toBe('')
    await page.locator('#land-tab-claude').click()
    expect(new URL(page.url()).search).toBe('?tab=claude')
    await page.reload()
    await expect(page.locator('#land-claude')).toBeVisible()

    // /claude from the Projects tab's About, the Learn tab and the footer
    await page.locator('#land-tab-projects').click()
    await expect(page.locator('#land-projects a[href="./mcp-apps"]').first()).toBeVisible()
    await expect(page.locator('.land-foot a[href="./mcp-apps"]')).toBeVisible()
    await page.locator('#land-claude a[href="./mcp-apps"]').evaluate((a) => a.click())
    await expect(page).toHaveURL(/\/mcp-apps$/)
})

test('jetdiff.com/mcp in a browser goes to /mcp-apps; MCP clients\' requests are answered as before', async ({page}) => {
    await page.goto('./mcp')
    await expect(page).toHaveURL(/\/mcp-apps$/)
    await expect(page.locator('h1')).toHaveText('jetdiff in your AI apps')
    const html = await page.request.get('./mcp', {headers: {accept: 'text/html,application/xhtml+xml'}, maxRedirects: 0})
    expect(html.status()).toBe(302)
    expect(new URL(html.headers().location).pathname).toBe('/mcp-apps')
    // a client's GET asks for an event stream: no stream here, 405
    const stream = await page.request.get('./mcp', {headers: {accept: 'text/event-stream'}, maxRedirects: 0})
    expect(stream.status()).toBe(405)
    const plain = await page.request.get('./mcp', {headers: {accept: 'application/json, text/event-stream'}, maxRedirects: 0})
    expect(plain.status()).toBe(405)
    const init = await page.request.post('./mcp', {headers: {'content-type': 'application/json', accept: 'application/json, text/event-stream'},
        data: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'test', version: '1'}}})})
    expect(init.status()).toBe(200)
    expect((await init.json()).result.serverInfo.name).toBe('jetdiff')
})
