// A fake GitHub for the MCP connector's sign-in tests (playwright.config.js starts it at TEST_PORT + 5): GitHub's web
// flow (authorize, the token endpoint with PKCE, single-use codes and refresh tokens), the API with the user's token
// (the recorded pull request, as the private repository secret/repo too), app token revocation, and the tests' MCP
// clients' metadata documents.
import fs from 'node:fs'
import http from 'node:http'
import crypto from 'node:crypto'

const port = +process.argv[2]
const ORIGIN = `http://127.0.0.1:${port}`
const CLIENT = {id: 'test-client', secret: 'test-secret'}
const dir = new URL('./fixture/', import.meta.url)
const index = JSON.parse(fs.readFileSync(new URL('index.json', dir)))

const codes = new Map() // code -> {challenge, used}
const access = new Set(['ghu_tests']) // access tokens GitHub takes
const refresh = new Map() // refresh token -> its access token (removed once used)
const s256 = (v) => crypto.createHash('sha256').update(v).digest('base64url')
const rand = (p) => p + crypto.randomBytes(12).toString('hex')
let lastRefresh = null

function pair() {
    const at = rand('ghu_'), rt = rand('ghr_')
    access.add(at)
    refresh.set(rt, at)
    return {access_token: at, token_type: 'bearer', scope: '', expires_in: 28800, refresh_token: rt, refresh_token_expires_in: 15897600}
}

const send = (res, status, body, headers = {}) => {
    res.writeHead(status, {'content-type': 'application/json', ...headers})
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

const read = (req) => new Promise((resolve) => {
    let s = ''
    req.on('data', (c) => { s += c })
    req.on('end', () => resolve(s))
})

http.createServer(async (req, res) => {
    const url = new URL(req.url, ORIGIN)
    const p = url.pathname
    if (p === '/health') return send(res, 200, {ok: true})
    // the tests' MCP clients
    if (p === '/client.json') return send(res, 200, {client_id: `${ORIGIN}/client.json`, client_name: 'Test Claude', redirect_uris: [`${ORIGIN}/callback`], token_endpoint_auth_method: 'none'})
    if (p === '/loopback.json') return send(res, 200, {client_id: `${ORIGIN}/loopback.json`, client_name: 'Test Code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback']})
    if (p === '/liar.json') return send(res, 200, {client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata', redirect_uris: [`${ORIGIN}/callback`]})
    // the web flow: GitHub signs the user in at once and answers the app's callback
    if (p === '/login/oauth/authorize') {
        const q = url.searchParams
        if (q.get('client_id') !== CLIENT.id || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) return send(res, 400, {error: 'bad request'})
        const code = rand('ghc_')
        codes.set(code, {challenge: q.get('code_challenge'), redirect: q.get('redirect_uri'), used: false})
        const to = new URL(q.get('redirect_uri'))
        to.searchParams.set('code', code)
        to.searchParams.set('state', q.get('state'))
        res.writeHead(302, {location: to.href})
        return res.end()
    }
    if (p === '/login/oauth/access_token' && req.method === 'POST') {
        const b = JSON.parse(await read(req) || '{}')
        if (b.client_id !== CLIENT.id || b.client_secret !== CLIENT.secret) return send(res, 200, {error: 'incorrect_client_credentials'})
        if (b.grant_type === 'refresh_token') {
            lastRefresh = b.refresh_token
            if (!refresh.has(b.refresh_token)) return send(res, 200, {error: 'bad_refresh_token', error_description: 'The refresh token passed is incorrect or expired.'})
            // single use: the old pair ends
            access.delete(refresh.get(b.refresh_token))
            refresh.delete(b.refresh_token)
            return send(res, 200, pair())
        }
        const c = codes.get(b.code)
        if (!c || c.used || c.redirect !== b.redirect_uri || s256(b.code_verifier || '') !== c.challenge) return send(res, 200, {error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.'})
        c.used = true
        return send(res, 200, pair())
    }
    // what the tests ask of the fake: the refresh token GitHub was last given
    if (p === '/_test/last-refresh') return send(res, 200, {token: lastRefresh})
    if (!p.startsWith('/api/')) return send(res, 404, {message: 'Not Found'})
    const api = p.slice(4) + url.search
    if (req.method === 'DELETE' && api === `/applications/${CLIENT.id}/token`) {
        const b = JSON.parse(await read(req) || '{}')
        access.delete(b.access_token)
        res.writeHead(204)
        return res.end()
    }
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1]
    if (!access.has(token)) return send(res, 401, {message: 'Bad credentials'})
    if (req.method !== 'GET') return send(res, 405, {message: 'The fake takes GET'})
    if (api === '/repos/secret/repo/redirect') return send(res, 301, {message: 'Moved Permanently'}, {location: 'https://example.com/'})
    if (api === '/repos/secret/repo/big') return send(res, 200, Buffer.alloc(11 * 1024 * 1024, 97), {'content-type': 'application/octet-stream'})
    // the recorded pull request, as itself and as a private repository
    const hit = index[api.replace(/^\/repos\/secret\/repo\//, '/repos/repalash/threepipe/').replace(/^\/repos\/secret\/repo$/, '/repos/repalash/threepipe')]
    if (!hit) return send(res, 404, {message: 'Not Found'})
    let body = fs.readFileSync(new URL(hit.file, dir))
    if (api.startsWith('/repos/secret/repo')) body = Buffer.from(body.toString('latin1').replaceAll('repalash/threepipe', 'secret/repo'), 'latin1')
    send(res, hit.status, body, {'content-type': hit.type, 'x-ratelimit-remaining': '4999'})
}).listen(port, '127.0.0.1')
