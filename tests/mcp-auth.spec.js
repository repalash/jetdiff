import crypto from 'node:crypto'
import {test, expect} from './fixture.js'
import {NO_LOCAL_NETWORK_CHECKS, openChat, shown} from './mcp-host.js'
import {CLIENT, FAKE_GITHUB, GITHUB_TOKEN, OLD_KEY, TEST_CLIENT_ID, TEST_CLIENTS, TEST_KEY, TEST_PORT, TEST_REDIRECT} from './oauth-env.js'
import {oauth, seal, unseal} from '../worker/oauth.js'

// GitHub sign-in on the MCP connector (worker/oauth.js, worker/github-read.js): the OAuth flow as Claude runs it, against
// the fake GitHub (tests/fake-github.mjs). The authorization server runs here, in Node, with GitHub's client set (the
// tests' Worker has none, as the site's sign-in is off there); its tokens are sealed with the tests' key for the tests'
// Worker's origin, so the MCP server at /mcp there takes them, and reads GitHub through the fake with them.
test.use(NO_LOCAL_NETWORK_CHECKS)

const ORIGIN = `http://localhost:${TEST_PORT}`
const RESOURCE = `${ORIGIN}/mcp`
const ENV = {MCP_TOKEN_KEY: TEST_KEY, GITHUB_CLIENT_ID: CLIENT.id, GITHUB_CLIENT_SECRET: CLIENT.secret, GITHUB_WEB_URL: FAKE_GITHUB,
    GITHUB_API_URL: `${FAKE_GITHUB}/api`, MCP_TEST_CLIENTS: TEST_CLIENTS}

/** The authorization server's answer to a request at `path` (GET, or `init`). */
function as(path, init = {}, env = ENV) {
    const url = new URL(path, ORIGIN)
    return oauth(new Request(url, init), env, url)
}

const pkce = () => {
    const verifier = crypto.randomBytes(32).toString('base64url')
    return {verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url')}
}

const authorizeUrl = (params) => `/oauth/authorize?${new URLSearchParams({client_id: TEST_CLIENT_ID, redirect_uri: TEST_REDIRECT, response_type: 'code',
    code_challenge_method: 'S256', state: 'st-1', resource: RESOURCE, ...params})}`

/** The consent page for these authorize parameters: {request (the sealed form field), nonce (the cookie), res}. */
async function consentPage(params) {
    const res = await as(authorizeUrl(params))
    const html = await res.text()
    return {res, html, request: /name="request" value="([^"]+)"/.exec(html)?.[1], nonce: /jd_oauth_nonce=([^;]+)/.exec(res.headers.get('set-cookie') || '')?.[1]}
}

const allow = (request, nonce, decision = 'allow', headers = {origin: ORIGIN}) => as('/oauth/authorize', {
    method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded', cookie: `jd_oauth_nonce=${nonce}`, ...headers},
    body: new URLSearchParams({request, decision}),
})

const tokenRequest = (params) => as('/oauth/token', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(params)})

/** The whole sign-in, as Claude runs it: {code, verifier, tokens} (tokens from the token endpoint). */
async function signIn() {
    const {verifier, challenge} = pkce()
    const {request, nonce} = await consentPage({code_challenge: challenge})
    const toGitHub = await allow(request, nonce)
    expect(toGitHub.status).toBe(303)
    // GitHub signs the user in and sends them back to jetdiff's callback
    const github = await fetch(toGitHub.headers.get('location'), {redirect: 'manual'})
    const cb = new URL(github.headers.get('location'))
    expect(cb.origin + cb.pathname).toBe(`${ORIGIN}/oauth/callback`)
    const back = new URL((await as(cb.pathname + cb.search)).headers.get('location'))
    expect(back.origin + back.pathname).toBe(TEST_REDIRECT)
    expect(back.searchParams.get('state')).toBe('st-1')
    expect(back.searchParams.get('iss')).toBe(ORIGIN)
    const code = back.searchParams.get('code')
    const res = await tokenRequest({grant_type: 'authorization_code', code, redirect_uri: TEST_REDIRECT, client_id: TEST_CLIENT_ID, code_verifier: verifier, resource: RESOURCE})
    expect(res.status).toBe(200)
    return {code, verifier, tokens: await res.json()}
}

/** A JSON-RPC request to the tests' Worker's MCP server at `path`, with `token`: the HTTP response. */
const mcp = (request, method, params, {token, path = '/mcp'} = {}) => request.post(path, {
    headers: {'content-type': 'application/json', ...token && {authorization: `Bearer ${token}`}},
    data: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
})
const readGitHub = (request, token, args) => mcp(request, 'tools/call', {name: 'jetdiff_github_read', arguments: args}, {token})

test('discovery: the protected resource metadata of /mcp and the authorization server\'s, for Claude\'s CIMD clients with PKCE', async ({request}) => {
    const prm = await request.get('/.well-known/oauth-protected-resource/mcp')
    expect(await prm.json()).toEqual({resource: RESOURCE, authorization_servers: [ORIGIN], bearer_methods_supported: ['header'], resource_name: 'jetdiff'})
    const meta = await (await request.get('/.well-known/oauth-authorization-server')).json()
    expect(meta).toMatchObject({issuer: ORIGIN, authorization_endpoint: `${ORIGIN}/oauth/authorize`, token_endpoint: `${ORIGIN}/oauth/token`,
        code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true})
    expect(meta.registration_endpoint).toBeUndefined()
    // no other resource: none at the root, nor for a path that is no MCP server
    expect((await request.get('/.well-known/oauth-protected-resource')).status()).toBe(404)
    expect((await request.get('/.well-known/oauth-protected-resource/mcp-beta')).status()).toBe(404)
})

test('the sign-in as Claude runs it: consent, GitHub, the code for tokens with PKCE; the tokens open the view\'s GitHub tool at /mcp', async ({request}) => {
    const {verifier, challenge} = pkce()
    const page = await consentPage({code_challenge: challenge})
    expect(page.res.status).toBe(200)
    // the consent page names the client, what jetdiff reads, where it goes back to; no script, its form may go on to GitHub and the client
    expect(page.html).toContain('<strong>Test Claude</strong>')
    expect(page.html).toContain('It only reads')
    expect(page.html).toContain('After GitHub, you go back to 127.0.0.1')
    expect(page.html).not.toMatch(/<script/i)
    expect(page.res.headers.get('content-security-policy')).toBe(`default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${FAKE_GITHUB} ${FAKE_GITHUB}; frame-ancestors 'none'; base-uri 'none'`)
    expect(page.res.headers.get('set-cookie')).toMatch(/jd_oauth_nonce=[\w-]+; Path=\/oauth; Max-Age=600; HttpOnly; Secure; SameSite=Lax/)
    void verifier

    const {tokens} = await signIn()
    expect(tokens).toMatchObject({token_type: 'Bearer', expires_in: 28800 - 60})
    expect(tokens.access_token).toMatch(/^jd1\.[\w-]{8}\.[\w-]+$/)
    // GitHub's token is sealed inside: jetdiff kept nothing
    const access = await unseal(ENV, 'access', RESOURCE, tokens.access_token)
    expect(access.g).toMatch(/^ghu_/)
    expect(access.c).toBe(TEST_CLIENT_ID)

    // the MCP server: the view's GitHub tool is listed (for the app only), and reads a private repository with the token
    const list = await (await mcp(request, 'tools/list', {}, {token: tokens.access_token})).json()
    expect(list.result.tools.map((t) => [t.name, t._meta?.ui?.visibility])).toEqual([['open_in_jetdiff', ['model', 'app']], ['jetdiff_github_read', ['app']]])
    const read = await (await readGitHub(request, tokens.access_token, {path: '/repos/secret/repo/pulls/193', accept: 'application/vnd.github.full+json'})).json()
    expect(read.result.isError).toBeUndefined()
    expect(read.result.structuredContent.status).toBe(200)
    expect(JSON.parse(Buffer.from(read.result.structuredContent.body, 'base64').toString()).base.repo.full_name).toBe('secret/repo')
    // the model's tool says the view reads GitHub through the server
    const opened = await (await mcp(request, 'tools/call', {name: 'open_in_jetdiff', arguments: {url: 'secret/repo#193'}}, {token: tokens.access_token})).json()
    expect(opened.result.structuredContent.github).toBe(true)
})

test('refresh: a new pair from GitHub\'s single-use refresh token; the old refresh token, and the old access token\'s GitHub token, no longer work', async ({request}) => {
    const {tokens} = await signIn()
    const refresh = (t, client = TEST_CLIENT_ID) => tokenRequest({grant_type: 'refresh_token', refresh_token: t, client_id: client, resource: RESOURCE})
    const res = await refresh(tokens.refresh_token)
    expect(res.status).toBe(200)
    const next = await res.json()
    expect(next.access_token).not.toBe(tokens.access_token)
    expect((await unseal(ENV, 'access', RESOURCE, next.access_token)).g).not.toBe((await unseal(ENV, 'access', RESOURCE, tokens.access_token)).g)
    // used once: GitHub refuses its refresh token again
    const again = await refresh(tokens.refresh_token)
    expect(again.status).toBe(400)
    expect(await again.json()).toMatchObject({error: 'invalid_grant'})
    // the old access token is still ours, but GitHub refuses the token in it: a 401 that sends Claude to refresh
    const old = await readGitHub(request, tokens.access_token, {path: '/repos/secret/repo'})
    expect(old.status()).toBe(401)
    expect(old.headers()['www-authenticate']).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`)
    expect((await readGitHub(request, next.access_token, {path: '/repos/secret/repo'})).status()).toBe(200)
    // a refresh token is the client's own; without a resource, the server finds it
    expect((await refresh(next.refresh_token, 'https://claude.ai/oauth/mcp-oauth-client-metadata')).status).toBe(400)
    const noResource = await tokenRequest({grant_type: 'refresh_token', refresh_token: next.refresh_token, client_id: TEST_CLIENT_ID})
    expect(noResource.status).toBe(200)
})

test('tokens refused at /mcp with a 401 that points to the metadata: altered, another audience, another kind, expired, another key; the previous key still opens while keys rotate', async ({request}) => {
    const good = await seal(ENV, 'access', RESOURCE, {g: GITHUB_TOKEN, c: TEST_CLIENT_ID}, 60e3)
    expect((await readGitHub(request, good, {path: '/repos/secret/repo'})).status()).toBe(200)
    const flip = good.slice(0, -2) + (good.at(-2) === 'A' ? 'B' : 'A') + good.at(-1)
    const refused = {
        altered: flip,
        'another audience': await seal(ENV, 'access', `${ORIGIN}/mcp-other`, {g: GITHUB_TOKEN}, 60e3),
        'another origin': await seal(ENV, 'access', 'https://jetdiff.com/mcp', {g: GITHUB_TOKEN}, 60e3),
        'a refresh token': await seal(ENV, 'refresh', RESOURCE, {g: GITHUB_TOKEN}, 60e3),
        expired: await seal(ENV, 'access', RESOURCE, {g: GITHUB_TOKEN}, -1),
        'another key': await seal({MCP_TOKEN_KEY: OLD_KEY}, 'access', RESOURCE, {g: GITHUB_TOKEN}, 60e3),
        'not ours': 'ghu_tests',
    }
    for (const [what, token] of Object.entries(refused)) {
        const res = await mcp(request, 'tools/list', {}, {token})
        expect(res.status(), what).toBe(401)
        expect(res.headers()['www-authenticate'], what).toBe(`Bearer error="invalid_token", error_description="The token is not valid here", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`)
        expect(res.headers()['access-control-expose-headers']).toContain('www-authenticate')
    }
    // rotation: a token sealed with the previous key opens while MCP_TOKEN_KEY_PREVIOUS holds it; new tokens use the new key
    const old = await seal({MCP_TOKEN_KEY: OLD_KEY}, 'access', RESOURCE, {g: 'x'}, 60e3)
    expect(await unseal({MCP_TOKEN_KEY: TEST_KEY, MCP_TOKEN_KEY_PREVIOUS: OLD_KEY}, 'access', RESOURCE, old)).toMatchObject({g: 'x'})
    expect((await seal({MCP_TOKEN_KEY: TEST_KEY, MCP_TOKEN_KEY_PREVIOUS: OLD_KEY}, 'access', RESOURCE, {}, 1e3)).split('.')[1]).toBe(good.split('.')[1])
})

test('sign-in stays optional: without a token /mcp works as before 0.7.0, and only the view\'s GitHub tool asks for the sign-in', async ({request}) => {
    const list = await mcp(request, 'tools/list', {})
    expect(list.status()).toBe(200)
    const opened = await (await mcp(request, 'tools/call', {name: 'open_in_jetdiff', arguments: {url: 'repalash/threepipe#193'}})).json()
    expect(opened.result.structuredContent).toMatchObject({mode: 'link', github: false})
    const ask = await readGitHub(request, null, {path: '/repos/secret/repo'})
    expect(ask.status()).toBe(401)
    expect(ask.headers()['www-authenticate']).toContain('Sign in to read GitHub through jetdiff')
    // the model's tool and the page, as before, for a connector added without sign-in
    const read = await mcp(request, 'resources/read', {uri: (await list.json()).result.tools[0]._meta.ui.resourceUri})
    expect(read.status()).toBe(200)
})

test('a deployment without MCP_TOKEN_KEY takes no sign-in: /mcp as before 0.7.0, no metadata, no GitHub tool', async () => {
    const {mcp: serve} = await import('../worker/mcp.js').catch(() => ({}))
    // worker/mcp.js imports package.json as JSON, which the tests' loader may not take: the Worker's own answer then
    test.skip(!serve, 'worker/mcp.js does not load here')
    const url = new URL(`${ORIGIN}/mcp`)
    const post = (body, headers = {}) => serve(new Request(url, {method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: JSON.stringify(body)}), {}, url, {signIn: true})
    const list = await (await post({jsonrpc: '2.0', id: 1, method: 'tools/list'}, {authorization: 'Bearer anything'})).json()
    expect(list.result.tools.map((t) => t.name)).toEqual(['open_in_jetdiff'])
    expect((await as('/.well-known/oauth-protected-resource/mcp', {}, {})).status).toBe(404)
})

test('the view\'s GitHub tool reads only what the view reads: GET, GitHub\'s API, the allowed paths, no redirects, up to the size cap', async ({request}) => {
    const token = await seal(ENV, 'access', RESOURCE, {g: GITHUB_TOKEN, c: TEST_CLIENT_ID}, 60e3)
    const refused = async (args, said) => {
        const r = await (await readGitHub(request, token, args)).json()
        expect(r.result?.isError, JSON.stringify(args)).toBe(true)
        expect(r.result.content[0].text).toContain(said)
    }
    for (const path of ['/user', '/repos/a/b/issues', '/repos/a/b/pulls/1/reviews', '/search/code?q=x', '/repos/a/b/contents/../../../user', '/repos/a/b/contents/%2e%2e/x',
        '/repos/a/b/git/trees/main', 'https://example.com/repos/a/b', '//example.com/repos/a/b', '/repos/a/b/contents/x?ref=main&q=1']) {
        await refused({path}, 'jetdiff\'s view does not read this')
    }
    // GET only: the tool has no method, and takes nothing more
    await refused({path: '/repos/secret/repo', method: 'POST'}, 'it only reads')
    await refused({path: '/repos/secret/repo', body: '{}'}, 'it only reads')
    await refused({path: '/repos/secret/repo', accept: 'text/html'}, 'accept is one of')
    // the paths the view reads go through, a redirect and a file past the cap do not
    expect((await (await readGitHub(request, token, {path: '/repos/secret/repo/pulls/193/files?per_page=100&page=1'})).json()).result.structuredContent.status).toBe(200)
    expect((await (await readGitHub(request, token, {path: '/repos/secret/repo/contents/CHANGELOG.md?ref=c2df7d7a26f86dd3cad9cd13603aa9ad99fde215',
        accept: 'application/vnd.github.raw+json'})).json()).result.structuredContent.status).toBe(200)
    // a path GitHub does not know is GitHub's 404, for the view to say so
    expect((await (await readGitHub(request, token, {path: '/repos/secret/repo/pulls/999'})).json()).result.structuredContent.status).toBe(404)
})

test('the view\'s GitHub tool follows no redirect and reads no answer past the size cap', async () => {
    // the fake's paths for these are not on the allowlist, so the tool's fetch is checked here with an allowed path's shape
    const {readGitHub: read} = await import('../worker/github-read.js')
    const env = {GITHUB_API_URL: `${FAKE_GITHUB}/api`}
    const swap = async (from, to, args) => {
        const real = globalThis.fetch
        globalThis.fetch = (url, init) => real(String(url).replace(from, to), init)
        try { return await read(args, GITHUB_TOKEN, env) } finally { globalThis.fetch = real }
    }
    const redirect = await swap('/repos/secret/repo/branches/x', '/repos/secret/repo/redirect', {path: '/repos/secret/repo/branches/x'})
    expect(redirect.result).toMatchObject({isError: true, content: [{text: expect.stringContaining('redirect (301), which jetdiff does not follow')}]})
    const big = await swap('/repos/secret/repo/branches/x', '/repos/secret/repo/big', {path: '/repos/secret/repo/branches/x'})
    expect(big.result).toMatchObject({isError: true, content: [{text: expect.stringContaining('larger than 10 MB')}]})
})

test('authorize refuses what is not Claude\'s: another client, a redirect it does not list, a document that lies; the rest goes back to the client with iss', async () => {
    const {challenge} = pkce()
    const page = async (params) => {
        const res = await as(authorizeUrl({code_challenge: challenge, ...params}))
        return {status: res.status, text: await res.text(), location: res.headers.get('location')}
    }
    // not on the allowlist: its document is not even read
    expect(await page({client_id: 'https://evil.example/client.json'})).toMatchObject({status: 400, text: expect.stringContaining('jetdiff takes sign-ins from Claude only')})
    expect(await page({client_id: 'https://claude.ai/oauth/other'})).toMatchObject({status: 400})
    expect(await page({client_id: '__proto__'})).toMatchObject({status: 400})
    // allowed, but the redirect is not its own
    expect(await page({redirect_uri: `${FAKE_GITHUB}/elsewhere`})).toMatchObject({status: 400, text: expect.stringContaining('does not list')})
    expect(await page({redirect_uri: 'https://claude.ai/api/mcp/auth_callback'})).toMatchObject({status: 400})
    // a loopback client: any port, its own path only
    const loop = `${FAKE_GITHUB}/loopback.json`
    expect((await page({client_id: loop, redirect_uri: 'http://127.0.0.1:53111/callback'})).status).toBe(200)
    expect((await page({client_id: loop, redirect_uri: 'http://localhost:1/callback'})).status).toBe(200)
    expect((await page({client_id: loop, redirect_uri: 'http://localhost:1/other'})).status).toBe(400)
    expect((await page({client_id: loop, redirect_uri: 'https://evil.example/callback'})).status).toBe(400)
    // a document whose client_id is not its URL
    const liar = {...ENV, MCP_TEST_CLIENTS: JSON.stringify({[`${FAKE_GITHUB}/liar.json`]: {redirects: [TEST_REDIRECT]}})}
    const res = await as(authorizeUrl({client_id: `${FAKE_GITHUB}/liar.json`, code_challenge: challenge}), {}, liar)
    expect(res.status).toBe(502)
    // with a client and redirect checked, errors go back to it, with the state and the issuer
    const back = (r) => Object.fromEntries(new URL(r.location).searchParams)
    expect(back(await page({code_challenge: ''}))).toMatchObject({error: 'invalid_request', state: 'st-1', iss: ORIGIN})
    expect(back(await page({code_challenge_method: 'plain'}))).toMatchObject({error: 'invalid_request'})
    expect(back(await page({response_type: 'token'}))).toMatchObject({error: 'unsupported_response_type'})
    expect(back(await page({resource: `${ORIGIN}/mcp-beta`}))).toMatchObject({error: 'invalid_target'})
    expect(back(await page({resource: ''}))).toMatchObject({error: 'invalid_target'})
})

test('consent is this browser\'s own: another origin, no cookie, an expired or altered request are refused; Cancel goes back with access_denied', async () => {
    const {challenge} = pkce()
    const {request, nonce} = await consentPage({code_challenge: challenge})
    expect((await allow(request, nonce, 'allow', {origin: 'https://evil.example'})).status).toBe(403)
    expect((await allow(request, nonce, 'allow', {})).status).toBe(403)
    expect((await allow(request, 'another-nonce')).status).toBe(400)
    expect((await allow(request.slice(0, -2) + 'AA', nonce)).status).toBe(400)
    const expired = await seal(ENV, 'consent', ORIGIN, {c: TEST_CLIENT_ID, r: TEST_REDIRECT, cc: challenge, s: 'st-1', rs: RESOURCE, n: nonce}, -1)
    expect((await allow(expired, nonce)).status).toBe(400)
    const cancel = await allow(request, nonce, 'cancel')
    expect(cancel.status).toBe(302)
    expect(Object.fromEntries(new URL(cancel.headers.get('location')).searchParams)).toMatchObject({error: 'access_denied', state: 'st-1', iss: ORIGIN})
    expect(cancel.headers.get('set-cookie')).toContain('Max-Age=0')
    // GitHub's callback with a state not jetdiff's
    expect((await as('/oauth/callback?code=x&state=forged')).status).toBe(400)
})

test('the code: once only, for its client, redirect and verifier', async () => {
    const {verifier, challenge} = pkce()
    const {request, nonce} = await consentPage({code_challenge: challenge})
    const github = await fetch((await allow(request, nonce)).headers.get('location'), {redirect: 'manual'})
    const cb = new URL(github.headers.get('location'))
    const code = new URL((await as(cb.pathname + cb.search)).headers.get('location')).searchParams.get('code')
    const exchange = (over) => tokenRequest({grant_type: 'authorization_code', code, redirect_uri: TEST_REDIRECT, client_id: TEST_CLIENT_ID, code_verifier: verifier, ...over})
    const refusedWith = async (over, error) => {
        const res = await exchange(over)
        expect(res.status, JSON.stringify(over)).toBe(400)
        expect((await res.json()).error).toBe(error)
    }
    await refusedWith({code_verifier: pkce().verifier}, 'invalid_grant')
    await refusedWith({client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata'}, 'invalid_grant')
    await refusedWith({redirect_uri: `${FAKE_GITHUB}/elsewhere`}, 'invalid_grant')
    await refusedWith({resource: `${ORIGIN}/other`}, 'invalid_target')
    await refusedWith({code: 'jd1.forged.code'}, 'invalid_grant')
    expect((await exchange({})).status).toBe(200)
    // GitHub takes its code once: the same code again fails there
    await refusedWith({}, 'invalid_grant')
    expect((await tokenRequest({grant_type: 'password', username: 'a'})).status).toBe(400)
    const json = await as('/oauth/token', {method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'})
    expect(json.status).toBe(400)
})

test('revocation: an access token\'s GitHub token is revoked at GitHub, and the view\'s reads with it stop', async ({request}) => {
    const {tokens} = await signIn()
    expect((await readGitHub(request, tokens.access_token, {path: '/repos/secret/repo'})).status()).toBe(200)
    const res = await as('/oauth/revoke', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({token: tokens.access_token})})
    expect(res.status).toBe(200)
    expect((await readGitHub(request, tokens.access_token, {path: '/repos/secret/repo'})).status()).toBe(401)
})

test('signed in, the view opens a private repository through the server\'s GitHub tool, in the strict chat; signed out, it says how to sign in', async ({page}) => {
    const token = await seal(ENV, 'access', RESOURCE, {g: GITHUB_TOKEN, c: TEST_CLIENT_ID}, 60e3)
    const chat = await openChat(page, {url: 'https://github.com/secret/repo/pull/193'}, {token, capabilities: {serverTools: {}}})
    const {app} = chat
    // the card lists the private repository's files, read through the server; Show the diff shows them
    await shown(chat, {open: false})
    await expect(app.locator('.mv-card-file')).toHaveCount(4)
    await shown(chat)
    await expect(app.locator('#label')).toHaveText('repo')
    await expect(app.locator('.mv-tree .tr-file')).toHaveCount(5)
    await expect(app.locator('.mv-diff-count')).toHaveText(/^\d+ differences$/)

    // signed out, the same link: GitHub (here, the browser's fixture) shows no such repository, and the view says to sign in
    const other = await page.context().newPage()
    const out = await openChat(other, {url: 'https://github.com/secret/repo/pull/193'}, {capabilities: {serverTools: {}}})
    await expect(out.app.locator('#notice')).toBeVisible({timeout: 30000})
    await expect(out.app.locator('#notice-hint')).toContainText('Sign in to GitHub in this chat\'s jetdiff connector settings')
})
