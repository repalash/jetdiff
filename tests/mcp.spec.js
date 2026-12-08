import {test, expect} from '@playwright/test'
import crypto from 'node:crypto'
import fs from 'node:fs'

// The MCP server at /mcp (worker/mcp.js), asked as a client asks it, on wrangler dev: both eras of the protocol, the
// tool, the MCP App's resource, and the transport's errors, CORS and Origin checks
const {version} = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
// the same from release to release: Claude keeps a user's Always allow for the tool as it is defined
const APP = 'ui://jetdiff/viewer.html'
const JSON_TYPES = {'content-type': 'application/json', accept: 'application/json, text/event-stream'}

/** POSTs `body` to /mcp; `version` sets MCP-Protocol-Version. */
const post = (request, body, headers = {}, version = '2025-11-25') => request.post('/mcp', {
    headers: {...JSON_TYPES, ...version && {'mcp-protocol-version': version}, ...headers},
    // a Buffer goes as it is (Playwright quotes a string that is not JSON)
    data: Buffer.isBuffer(body) ? body : JSON.stringify(body),
})
const rpc = async (request, method, params = {}, headers) => (await (await post(request, {jsonrpc: '2.0', id: 1, method, params}, headers)).json())
const call = async (request, args) => (await rpc(request, 'tools/call', {name: 'open_in_jetdiff', arguments: args})).result

/** A request of 2026-07-28: the version and the client in `_meta`, the method (and the name) in headers too. */
function modern(request, method, params = {}, {headers = {}, id = 1, version = '2026-07-28'} = {}) {
    const name = params.name ?? params.uri
    return request.post('/mcp', {
        headers: {...JSON_TYPES, 'mcp-protocol-version': version, 'mcp-method': method, ...name !== undefined && {'mcp-name': name}, ...headers},
        data: JSON.stringify({jsonrpc: '2.0', id, method, params: {...params, _meta: {'io.modelcontextprotocol/protocolVersion': version,
            'io.modelcontextprotocol/clientInfo': {name: 'test', version: '1'}, 'io.modelcontextprotocol/clientCapabilities': {}}}}),
    })
}

test('initialize: the version asked when supported, else the newest of that era; tools, resources and the MCP Apps extension', async ({request}) => {
    for (const [asked, answered] of [['2025-06-18', '2025-06-18'], ['2024-11-05', '2024-11-05'], ['2099-01-01', '2025-11-25']]) {
        const res = await post(request, {jsonrpc: '2.0', id: 'i', method: 'initialize', params: {protocolVersion: asked, capabilities: {}, clientInfo: {name: 'test', version: '1'}}}, {}, null)
        expect(res.status()).toBe(200)
        expect(res.headers()['content-type']).toContain('application/json')
        expect(res.headers()['mcp-session-id']).toBeUndefined()
        const {id, result} = await res.json()
        expect(id).toBe('i')
        expect(result.protocolVersion).toBe(answered)
        expect(result.capabilities).toEqual({tools: {listChanged: false}, resources: {listChanged: false}, extensions: {'io.modelcontextprotocol/ui': {}}})
        expect(result.serverInfo).toMatchObject({name: 'jetdiff', version})
        expect(result.instructions).toContain('open_in_jetdiff')
    }
})

test('notifications and a client\'s responses are accepted with 202 and no body; ping answers {}', async ({request}) => {
    for (const body of [{jsonrpc: '2.0', method: 'notifications/initialized'}, {jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: 1}}, {jsonrpc: '2.0', id: 5, result: {}}]) {
        const res = await post(request, body)
        expect(res.status()).toBe(202)
        expect(await res.text()).toBe('')
    }
    expect(await rpc(request, 'ping')).toEqual({jsonrpc: '2.0', id: 1, result: {}})
})

test('tools/list: open_in_jetdiff, read-only, with its MCP App; the view\'s GitHub tool for the app only (a server that takes sign-in)', async ({request}) => {
    const {result: {tools}} = await rpc(request, 'tools/list')
    expect(tools.map((t) => [t.name, t._meta.ui.visibility])).toEqual([['open_in_jetdiff', ['model', 'app']], ['jetdiff_github_read', ['app']]])
    expect(tools[1].annotations).toMatchObject({readOnlyHint: true})
    const [tool] = tools
    expect(tool.description).toMatch(/side-by-side.*pull request/)
    // what the agent sends costs output tokens: a link first, a patch for a big change
    expect(tool.description).toMatch(/output tokens: prefer a link.*a patch for a big change.*whole files only for small/)
    expect(tool.description).toMatch(/jetdiff_get_edits.*commit and push/)
    expect(tool.inputSchema).toMatchObject({type: 'object', properties: {url: {type: 'string'}, patch: {type: 'string'}, files: {type: 'array', maxItems: 300},
        title: {type: 'string'}, path: {type: 'string'}, line: {type: 'integer'}}})
    expect(tool.inputSchema.required).toBeUndefined()
    expect(tool.annotations).toMatchObject({readOnlyHint: true, destructiveHint: false})
    expect(tool._meta.ui.resourceUri).toBe(APP)
    expect(tool._meta['ui/resourceUri']).toBe(APP)
    // nothing in the tools' definitions changes with a release, so Claude keeps the user's Always allow
    expect(JSON.stringify(tools)).not.toContain(version)
})

test('resources: the MCP App\'s page, which loads jetdiff from this server\'s origin and reads GitHub\'s API, nothing else; served by Claude from the origin its URL names', async ({request, baseURL}) => {
    const origin = new URL(baseURL).origin
    const sandbox = crypto.createHash('sha256').update(`${origin}/mcp`).digest('hex').slice(0, 32) + '.claudemcpcontent.com'
    const meta = {ui: {csp: {resourceDomains: [origin], connectDomains: ['https://api.github.com']}, domain: sandbox, prefersBorder: true}}
    const {result: {resources}} = await rpc(request, 'resources/list')
    expect(resources).toEqual([expect.objectContaining({uri: APP, mimeType: 'text/html;profile=mcp-app', _meta: meta})])
    expect((await rpc(request, 'resources/templates/list')).result).toEqual({resourceTemplates: []})
    const {result: {contents: [page]}} = await rpc(request, 'resources/read', {uri: APP})
    expect(page).toMatchObject({uri: APP, mimeType: 'text/html;profile=mcp-app', _meta: meta})
    expect(page.text).toMatch(/^<!doctype html>/)
    // a bootstrap that names nothing of a release (no version, no library's path): only the first script, at this
    // server's origin, as the chat writes the page into a document of its own origin
    expect(page.text).not.toContain('JETDIFF_')
    expect(page.text).not.toContain(version)
    expect(page.text).not.toContain('/vendor/')
    expect([...page.text.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1])).toEqual([`${origin}/mcp/boot.js`])
    expect(page.text).not.toMatch(/<iframe/)
    // the first script adds the libraries' import map (their versioned paths, relative to the site) and loads the shell
    const boot = await (await request.get('/mcp/boot.js')).text()
    const libraries = JSON.parse(boot.match(/var LIBRARIES = (.*)$/m)[1])
    expect(libraries.imports['monaco-editor/']).toMatch(/^\.\/vendor\/monaco-editor\/[\d.]+\/$/)
    expect(boot).toContain("at('mcp/shell.js')")
    // the site's files are revalidated on every load: a chat that kept the bootstrap gets the current shell and viewer
    for (const f of ['/mcp/boot.js', '/mcp/shell.js', '/mcp/shell.css', '/js/mcp-app.js']) {
        const res = await request.get(f)
        expect(res.status(), f).toBe(200)
        expect(res.headers()['cache-control'], f).toBe('public, max-age=0, must-revalidate')
        expect(res.headers()['etag'], f).toBeTruthy()
        expect(res.headers()['access-control-allow-origin'], f).toBe('*')
    }
    // the page itself is the Worker's to give, not a file of the site
    expect((await request.get('/mcp/app')).status()).toBe(404)
    expect((await request.get('/mcp/app.html')).status()).toBe(404)
    // a host that kept an older tools/list asks for the page by its older name
    expect((await rpc(request, 'resources/read', {uri: 'ui://jetdiff/viewer-0.0.1.html'})).result.contents[0].text).toBe(page.text)
    expect(await rpc(request, 'resources/read', {uri: 'ui://other/page.html'})).toMatchObject({error: {code: -32002, data: {uri: 'ui://other/page.html'}}})
})

test('the tool: any GitHub link, owner/repo#123 or jetdiff link, with a file and a line; the link for the model and the app', async ({request, baseURL}) => {
    const origin = new URL(baseURL).origin
    const opens = async (args, query, label, kind) => {
        const r = await call(request, args)
        expect(r.isError, JSON.stringify(r)).toBeFalsy()
        expect(r.structuredContent).toEqual(expect.objectContaining({url: `${origin}/?${query}`, label, kind}))
        expect(r.structuredContent.embed).toBeUndefined()
        expect(r.content[0].text).toContain(`${origin}/?${query}`)
    }
    await opens({url: 'https://github.com/repalash/threepipe/pull/193'}, 'pr=repalash/threepipe/193', 'repalash/threepipe#193', 'pull request')
    await opens({url: 'repalash/threepipe#193', path: '/src/a.ts', line: 12}, 'pr=repalash/threepipe/193&file=src/a.ts&line=12', 'repalash/threepipe#193', 'pull request')
    await opens({url: 'https://github.com/o/r/pull/5/commits/abc1234'}, 'pr=o/r/5&commit=abc1234', 'o/r#5', 'pull request')
    await opens({url: 'https://github.com/o/r/commit/0123456789abcdef'}, 'commit=o/r/0123456789abcdef', 'o/r@01234567', 'commit')
    await opens({url: 'https://github.com/o/r/compare/main...feature'}, 'compare=o/r/main...feature', 'o/r main...feature', 'compare')
    await opens({url: 'https://github.com/o/r/tree/main/src'}, 'tree=o/r/main/src', 'o/r/tree/main/src', 'folder')
    await opens({url: 'https://github.com/o/r/blob/main/src/a.ts#L42-L50'}, 'blob=o/r/main/src/a.ts&line=42', 'o/r/blob/main/src/a.ts', 'file')
    await opens({url: 'https://github.com/o/r', path: 'README.md'}, 'repo=o/r&file=README.md', 'o/r', 'repository')
    await opens({url: 'https://jetdiff.com/?pr=o/r/7&file=a.ts&line=3'}, 'pr=o/r/7&file=a.ts&line=3', 'o/r#7', 'pull request')
    await opens({url: 'https://jetdiff.com/o/r/pull/8'}, 'pr=o/r/8', 'o/r#8', 'pull request')
    await opens({url: `${origin}/?branch=o/r/dev`}, 'branch=o/r/dev', 'o/r:dev', 'branch')
})

test('the tool: a link it cannot read, or wrong arguments, is a result the model can correct; an unknown tool an error', async ({request}) => {
    for (const args of [{url: 'https://example.com/x'}, {url: 'https://jetdiff.com/'}, {url: 'https://jetdiff.com/?folder=x'}, {url: ''}, {},
        {url: 'o/r#1', line: 0}, {url: 'o/r#1', line: 1.5}, {url: 'o/r#1', path: 3}]) {
        const r = await call(request, args)
        expect(r.isError, JSON.stringify(args)).toBe(true)
        expect(r.content[0].text).toBeTruthy()
        expect(r.structuredContent).toBeUndefined()
    }
    expect((await call(request, {url: 'https://example.com/x'})).content[0].text).toContain('is not a link jetdiff opens')
    expect(await rpc(request, 'tools/call', {name: 'other', arguments: {}})).toMatchObject({error: {code: -32602, message: 'Unknown tool: other'}})
})

const PATCH = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n'

test('the tool with the agent\'s change: files and a patch, checked here, shown by the view from the tool\'s input; the result says so and names the view\'s tools', async ({request}) => {
    const r = await call(request, {title: 'Fix the parser', patch: PATCH, files: [{path: 'b.txt', after: 'new\n'}, {path: 'c.txt', before: 'old\n'}], path: 'src/a.js', line: 2})
    expect(r.isError, JSON.stringify(r)).toBeFalsy()
    expect(r.structuredContent).toEqual({mode: 'content', label: 'Fix the parser', kind: 'changes', files: 3, path: 'src/a.js', line: 2})
    const text = r.content[0].text
    expect(text).toContain('Showing Fix the parser in jetdiff: 3 files, at src/a.js:2')
    expect(text).toMatch(/jetdiff_get_edits.*jetdiff_get_view.*jetdiff_show.*commit and push yourself.*jetdiff_update/s)
    // the content is not echoed back: it costs tokens, and the view has it from the tool's input
    expect(text).not.toContain('TWO')
    expect((await call(request, {files: [{path: 'x', before: 'a', after: 'b'}]})).structuredContent.label).toBe('1 changed file')
    // a link's result names the view's tools too
    expect((await call(request, {url: 'o/r#1'})).content[0].text).toContain('jetdiff_get_edits')
})

test('the agent\'s change, refused with what to fix: with a url, nothing in it, a side missing, twice the same path, a patch that cannot be read, too big', async ({request}) => {
    const refused = async (args, said) => {
        const r = await call(request, args)
        expect(r.isError, JSON.stringify(args).slice(0, 200)).toBe(true)
        expect(r.content[0].text).toContain(said)
        expect(r.structuredContent).toBeUndefined()
    }
    await refused({url: 'o/r#1', patch: PATCH}, 'not both')
    await refused({files: []}, 'Give your change')
    await refused({files: [{path: 'a'}]}, 'has neither before nor after')
    await refused({files: [{path: 'a', after: 3}]}, 'files[0].after is the file\'s text')
    await refused({files: [{path: ''}]}, 'files[0].path')
    await refused({files: [{path: 'a', after: 'x'}, {path: 'a', before: 'y'}]}, 'a is in files twice')
    await refused({files: [{path: 'src/a.js', after: 'x'}], patch: PATCH}, 'in both files and patch')
    await refused({patch: '@@ -1 +1 @@\n-a\n+b\n'}, 'The patch cannot be read: line 1: a hunk with no file header')
    await refused({patch: 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n a\n-b\n'}, 'ends before its lines do')
    await refused({patch: PATCH, title: 'x'.repeat(201)}, '`title`')
    await refused({files: [{path: 'a', after: 'x'.repeat(500001)}]}, 'too big for jetdiff')
    await refused({files: Array.from({length: 301}, (_, i) => ({path: `f${i}`, after: ''}))}, '300 at most')
    await refused({patch: PATCH, path: 'other.js'}, 'not a file of the change')
})

test('the transport\'s errors: POST JSON only, valid JSON-RPC, a known method and protocol version', async ({request}) => {
    for (const method of ['get', 'delete']) {
        const res = await request[method]('/mcp')
        expect(res.status()).toBe(405)
        expect(res.headers().allow).toBe('POST, OPTIONS')
    }
    expect((await request.post('/mcp', {headers: {'content-type': 'text/plain'}, data: '{}'})).status()).toBe(415)
    expect((await post(request, {jsonrpc: '2.0', id: 1, method: 'ping'}, {accept: 'text/event-stream'})).status()).toBe(406)
    const bad = await post(request, Buffer.from('{"jsonrpc": '))
    expect(bad.status()).toBe(400)
    expect((await bad.json()).error.code).toBe(-32700)
    for (const body of [{id: 1, method: 'ping'}, {jsonrpc: '2.0', id: {}, method: 'ping'}, {jsonrpc: '2.0', id: 1}, []]) {
        const res = await post(request, body)
        expect(res.status(), JSON.stringify(body)).toBe(400)
        expect((await res.json()).error.code).toBe(-32600)
    }
    expect(await rpc(request, 'prompts/list')).toMatchObject({error: {code: -32601}})
    const old = await post(request, {jsonrpc: '2.0', id: 1, method: 'tools/list'}, {}, '2020-01-01')
    expect(old.status()).toBe(400)
    expect((await old.json()).error).toMatchObject({code: -32022, data: {requested: '2020-01-01', supported: expect.arrayContaining(['2026-07-28', '2025-11-25', '2024-11-05'])}})
    // no header: a client of 2025-03-26 or before
    expect((await (await post(request, {jsonrpc: '2.0', id: 1, method: 'ping'}, {}, null)).json()).result).toEqual({})
})

test('a batch (2025-03-26): one answer per request, none for its notifications', async ({request}) => {
    const res = await post(request, [{jsonrpc: '2.0', id: 1, method: 'ping'}, {jsonrpc: '2.0', method: 'notifications/initialized'}, {jsonrpc: '2.0', id: 2, method: 'nope'}], {}, '2025-03-26')
    expect(await res.json()).toEqual([{jsonrpc: '2.0', id: 1, result: {}}, {jsonrpc: '2.0', id: 2, error: {code: -32601, message: 'Method not found: nope'}}])
    expect((await post(request, [{jsonrpc: '2.0', method: 'notifications/initialized'}], {}, '2025-03-26')).status()).toBe(202)
})

test('2026-07-28: server/discover, results with their type, identity and caching hints, the headers checked against the body', async ({request}) => {
    const discover = await (await modern(request, 'server/discover')).json()
    expect(discover.result).toMatchObject({resultType: 'complete', supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']),
        capabilities: {tools: {}, resources: {}, extensions: {'io.modelcontextprotocol/ui': {}}}, ttlMs: expect.any(Number), cacheScope: 'public',
        _meta: {'io.modelcontextprotocol/serverInfo': {name: 'jetdiff', version}}})
    const list = await (await modern(request, 'tools/list')).json()
    expect(list.result).toMatchObject({resultType: 'complete', tools: [{name: 'open_in_jetdiff'}, {name: 'jetdiff_github_read'}], cacheScope: 'public'})
    const called = await (await modern(request, 'tools/call', {name: 'open_in_jetdiff', arguments: {url: 'o/r#1'}})).json()
    expect(called.result).toMatchObject({resultType: 'complete', structuredContent: {label: 'o/r#1'}, _meta: {'io.modelcontextprotocol/serverInfo': {name: 'jetdiff'}}})
    expect(called.result.ttlMs).toBeUndefined()
    // a name outside plain ASCII header values comes in 2026-07-28's base64 form
    const read = await modern(request, 'resources/read', {uri: APP}, {headers: {'mcp-name': `=?base64?${Buffer.from(APP).toString('base64')}?=`}})
    expect((await read.json()).result.contents[0].mimeType).toBe('text/html;profile=mcp-app')
    expect((await (await modern(request, 'resources/read', {uri: 'ui://x'})).json()).error.code).toBe(-32602)

    const mismatch = async (res) => {
        expect(res.status()).toBe(400)
        expect((await res.json()).error.code).toBe(-32020)
    }
    await mismatch(await modern(request, 'tools/list', {}, {headers: {'mcp-method': 'tools/call'}}))
    await mismatch(await modern(request, 'tools/call', {name: 'open_in_jetdiff', arguments: {url: 'o/r#1'}}, {headers: {'mcp-name': 'other'}}))
    await mismatch(await modern(request, 'tools/list', {}, {headers: {'mcp-protocol-version': '2025-11-25'}}))
    await mismatch(await request.post('/mcp', {headers: {...JSON_TYPES, 'mcp-protocol-version': '2026-07-28'}, data: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'})}))
    const unknown = await modern(request, 'ping')
    expect(unknown.status()).toBe(404)
    expect((await unknown.json()).error.code).toBe(-32601)
    const later = await modern(request, 'tools/list', {}, {version: '2099-01-01'})
    expect(later.status()).toBe(400)
    expect((await later.json()).error).toMatchObject({code: -32022, data: {requested: '2099-01-01'}})
})

test('CORS: a preflight, and the answers readable by a page; a local server answers local pages only', async ({request}) => {
    const pre = await request.fetch('/mcp', {method: 'OPTIONS', headers: {origin: 'http://localhost:8080', 'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type, mcp-protocol-version'}})
    expect(pre.status()).toBe(204)
    expect(pre.headers()).toMatchObject({'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS'})
    expect(pre.headers()['access-control-allow-headers']).toContain('*')
    expect((await post(request, {jsonrpc: '2.0', id: 1, method: 'ping'}, {origin: 'http://localhost:8080'})).headers()['access-control-allow-origin']).toBe('*')
    for (const origin of ['https://claude.ai', 'http://evil.example', 'null']) {
        const res = await post(request, {jsonrpc: '2.0', id: 1, method: 'ping'}, {origin})
        expect(res.status(), origin).toBe(403)
    }
})
