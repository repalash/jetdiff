// A small chat of the tests' own for the MCP App (mcp/app.html), as strict as an MCP Apps host may be. https://host.test
// frames a sandbox proxy at https://sandbox.test, served with the Content Security Policy the resource's metadata asks for
// (built as the ext-apps basic-host builds it, without its allowances: no eval, no data: or blob: scripts, no frames, and
// no workers unless `workers`), which writes the page into a frame of its own (as basic-host and Claude do: the page's
// URLs resolve against the sandbox's origin) and passes the MCP Apps protocol through. The host speaks the protocol to
// the page (ui/initialize, the tool's input and result, display modes, links, sizes, messages, the model's context) and
// keeps what the page asked for in window.received; it asks the page for its tools as a chat does (askApp). As jetdiff is a local server in the tests, Chromium would ask before these public sites reach it
// (Local Network Access): the tests turn that off (test.use in the specs).
export const HOST = 'https://host.test', SANDBOX = 'https://sandbox.test'
export const NO_LOCAL_NETWORK_CHECKS = {launchOptions: {args: ['--disable-features=LocalNetworkAccessChecks']}}

/** The sandbox's policy for a ui:// resource's `csp` metadata; `workers`: Monaco's workers may start (blob: and the origins). */
export function sandboxPolicy(csp = {}, {workers = false} = {}) {
    const resources = (csp.resourceDomains || []).join(' '), connect = (csp.connectDomains || []).join(' ')
    return [
        "default-src 'none'",
        `script-src 'self' 'unsafe-inline' ${resources}`,
        `style-src 'self' 'unsafe-inline' ${resources}`,
        `img-src 'self' data: ${resources}`,
        `font-src 'self' ${resources}`,
        `media-src 'self' data: ${resources}`,
        `connect-src 'self' ${connect}`,
        `worker-src ${workers ? `'self' blob: ${resources}` : "'none'"}`,
        csp.frameDomains?.length ? `frame-src ${csp.frameDomains.join(' ')}` : "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
    ].join('; ')
}

// the sandbox proxy: the page written into its inner frame, messages passed both ways
const PROXY = `<!doctype html><style>html,body{margin:0;height:100%}iframe{display:block;width:100%;height:100%;border:0}</style><body><script>
    const inner = document.createElement('iframe')
    inner.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms')
    document.body.append(inner)
    addEventListener('message', (e) => {
        if (e.source === parent) {
            if (e.data?.method !== 'ui/notifications/sandbox-resource-ready') return inner.contentWindow.postMessage(e.data, '*')
            const doc = inner.contentDocument
            doc.open()
            doc.write(e.data.params.html)
            doc.close()
        } else if (e.source === inner.contentWindow) parent.postMessage(e.data, '*')
    })
    parent.postMessage({jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {}}, '*')
</script>`

// the chat's page: the proxy in a frame, the protocol, and what the page asked for in window.received
function chat() {
    let frame, cfg
    window.received = []
    const send = (m) => frame.contentWindow.postMessage({jsonrpc: '2.0', ...m}, '*')
    window.toApp = send
    // the chat's requests to the page (tools/list, tools/call), answered by id
    const asked = new Map()
    let nextId = 1000
    window.askApp = (method, params) => new Promise((resolve) => {
        const id = nextId++
        asked.set(id, resolve)
        send({id, method, params})
    })
    window.start = (c) => {
        cfg = c
        frame = document.createElement('iframe')
        frame.style.cssText = `display:block;width:${c.width}px;height:${c.height}px;border:0`
        frame.src = c.src
        document.body.append(frame)
    }
    window.setFrame = (width, height) => { frame.style.width = width + 'px'; frame.style.height = height + 'px' }
    window.addEventListener('message', (e) => {
        if (e.source !== frame.contentWindow) return
        const m = e.data
        if (m.method === 'ui/notifications/sandbox-proxy-ready') return send({method: 'ui/notifications/sandbox-resource-ready', params: {html: cfg.html}})
        if (m.method === undefined && asked.has(m.id)) {
            asked.get(m.id)(m)
            return asked.delete(m.id)
        }
        window.received.push(m)
        if (m.method === 'ui/initialize') {
            send({id: m.id, result: {protocolVersion: '2026-01-26', hostInfo: {name: cfg.hostName, version: '1'}, hostCapabilities: cfg.capabilities, hostContext: cfg.context}})
        } else if (m.method === 'ui/message' || m.method === 'ui/update-model-context') {
            send({id: m.id, result: {}})
        } else if (m.method === 'tools/call' && m.id !== undefined && cfg.capabilities.serverTools) {
            // the page's call of a server tool: passed to the MCP server with the connector's token, as a chat does
            window.jdServerCall(m.params).then((r) => send(r.error ? {id: m.id, error: r.error} : {id: m.id, result: r.result}))
        } else if (m.method === 'ui/notifications/initialized') {
            send({method: 'ui/notifications/tool-input', params: {arguments: cfg.args}})
            if (cfg.result) send({method: 'ui/notifications/tool-result', params: cfg.result})
        } else if (m.method === 'ui/open-link') send({id: m.id, result: {}})
        else if (m.method === 'ui/request-display-mode') {
            const mode = (cfg.context.availableDisplayModes || []).includes(m.params.mode) ? m.params.mode : cfg.context.displayMode
            cfg.context.displayMode = mode
            send({id: m.id, result: {mode}})
            if (mode === 'fullscreen') window.setFrame(cfg.full.width, cfg.full.height)
            send({method: 'ui/notifications/host-context-changed', params: {displayMode: mode,
                containerDimensions: mode === 'fullscreen' ? cfg.full : {width: cfg.width, maxHeight: cfg.maxHeight}}})
        } else if (m.method === 'ui/notifications/size-changed' && cfg.context.displayMode !== 'fullscreen') frame.style.height = m.params.height + 'px'
    })
}

/**
 * Opens the chat with the tool called with `args` (its result from the server, or `result`). `theme`, `width` and
 * `maxHeight` of the conversation's column, `full` the size full screen has, `platform`, `modes` (the display modes the
 * chat has), `workers` (Monaco's workers may start), `context` (more of the host's context), `capabilities` (more of the
 * host's: message, updateModelContext, serverTools, which it answers), `hostName`; `server`, the MCP server's path, and
 * `token`, the connector's sign-in, which the chat sends with every request to it (the page's server tool calls too). Returns {app, view}: the page as a FrameLocator, and
 * a function for its Frame (to evaluate in).
 */
export async function openChat(page, args, {theme = 'dark', width = 1100, maxHeight = 900, full = {width: 1100, height: 760}, platform = 'web',
    modes = ['inline', 'fullscreen'], workers = false, context = {}, result, capabilities = {}, hostName = 'test chat', server = '/mcp', token} = {}) {
    const post = async (method, params) => {
        const res = await page.request.post(server, {headers: {'content-type': 'application/json', ...token && {authorization: `Bearer ${token}`}},
            data: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})})
        return res.status() === 200 ? res.json() : {error: {code: -32001, message: `HTTP ${res.status()}`}}
    }
    const mcp = async (method, params) => (await post(method, params)).result
    await page.exposeFunction('jdServerCall', (params) => post('tools/call', params))
    const {contents: [res]} = await mcp('resources/read', {uri: (await mcp('tools/list')).tools[0]._meta.ui.resourceUri})
    const policy = sandboxPolicy(res._meta.ui.csp, {workers})
    await page.route(`${SANDBOX}/sandbox`, (r) => r.fulfill({contentType: 'text/html', headers: {'content-security-policy': policy}, body: PROXY}))
    await page.route(`${HOST}/`, (r) => r.fulfill({contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0;background:#888"><script>(${chat})()</script>`}))
    await page.goto(`${HOST}/`)
    const toolResult = result ?? await mcp('tools/call', {name: 'open_in_jetdiff', arguments: args})
    await page.evaluate((c) => window.start(c), {src: `${SANDBOX}/sandbox`, html: res.text, args, result: toolResult, width, height: 400, maxHeight, full,
        capabilities: {openLinks: {}, ...capabilities}, hostName,
        context: {theme, displayMode: 'inline', availableDisplayModes: modes, containerDimensions: {width, maxHeight}, platform, ...context}})
    const app = page.frameLocator('iframe').frameLocator('iframe')
    const view = () => page.frames().find((f) => f.parentFrame() && f.parentFrame() !== page.mainFrame())
    return {app, view, policy}
}

export const received = (page, method) => page.evaluate((m) => window.received.filter((x) => x.method === m), method)

/** The chat's request `method` to the page: its JSON-RPC answer ({result} or {error}). */
export const askApp = (page, method, params = {}) => page.evaluate(([m, p]) => window.askApp(m, p), [method, params])

/** A tool of the view called by the chat: the result's text, and whether it is an error ({text, isError, error}). */
export async function callViewTool(page, name, args = {}) {
    const r = await askApp(page, 'tools/call', {name, arguments: args})
    return {text: r.result?.content?.map((c) => c.text).join('\n'), isError: !!r.result?.isError, error: r.error}
}

/**
 * Waits until the view shows what the tool opened, and returns its Frame. Inline, that is the card: `open` presses Show
 * the diff (the viewer full screen, or in the card's place in a chat without full screen) and waits for the viewer's file.
 */
export async function shown({app, view}, {open = true} = {}) {
    await app.locator('#mv[data-state="ready"]').waitFor({timeout: 30000})
    if (open && await app.locator('#mv').getAttribute('data-layout') === 'card') {
        await app.locator('.mv-card-open').click()
        await app.locator('.mv-ide:not([hidden]) .view.active').waitFor({timeout: 30000})
    }
    await app.locator('.mv-loading.on').waitFor({state: 'hidden'})
    return view()
}
