// Sign in with GitHub on the MCP connector: jetdiff's Worker is the authorization server of its MCP server (the MCP
// authorization spec, https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), chained to the
// GitHub App that Sign in with GitHub uses (auth.js). Claude signs the user in when the connector is added; the view
// then reads GitHub through the server's app-only tool (mcp.js) with the user's GitHub access, which never reaches the
// model.
//
// Nothing is stored. Every token is sealed with AES-256-GCM under a key from the Worker secret MCP_TOKEN_KEY (and
// MCP_TOKEN_KEY_PREVIOUS while keys rotate), with a key derived per kind of token and its audience in the authenticated
// data: the consent form's request, GitHub's `state`, the authorization code (GitHub's code inside, which GitHub takes
// once), the access token (GitHub's access token inside, expiring before it does) and the refresh token (GitHub's
// refresh token, which GitHub takes once). Only Claude's clients may sign in (CLIENTS), by their Client ID Metadata
// Documents, read only for the IDs allowed.
import {exchange, githubWeb, revoke} from './auth.js'

// the MCP servers that take a sign-in, by path: the one MCP server
export const SIGN_IN_PATHS = ['/mcp']

// Claude's OAuth clients (https://claude.com/docs/connectors/building/authentication), by their Client ID Metadata
// Document: claude.ai, Desktop, mobile and Cowork share the first, whose callback may move to claude.com; Claude Code's
// redirect is a loopback one on any port
const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']
export const CLIENTS = {
    'https://claude.ai/oauth/mcp-oauth-client-metadata': {redirects: CLAUDE_CALLBACKS},
    'https://claude.ai/oauth/claude-code-client-metadata': {loopback: true},
}
// the tests' clients in place of Claude's (MCP_TEST_CLIENTS, the same shape as JSON); never set where jetdiff is deployed
const clientsOf = (env) => (env.MCP_TEST_CLIENTS ? JSON.parse(env.MCP_TEST_CLIENTS) : CLIENTS)

const MINUTE = 60e3, HOUR = 60 * MINUTE
const CONSENT_TTL = 10 * MINUTE, STATE_TTL = 10 * MINUTE, CODE_TTL = 5 * MINUTE
// GitHub's lifetimes when it names none: an access token's 8 hours, a refresh token's 6 months
const GITHUB_ACCESS = 8 * HOUR, GITHUB_REFRESH = 15897600e3
// a token of ours ends before the GitHub token in it does
const MARGIN = MINUTE
const NONCE = 'jd_oauth_nonce'

const enc = new TextEncoder(), dec = new TextDecoder()
const b64u = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const random = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)))
const sha256 = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
const s256 = async (verifier) => b64u(await sha256(verifier))

/** Whether this deployment can check tokens (MCP_TOKEN_KEY), and sign users in (GitHub's client too). */
export const tokensOn = (env) => !!env.MCP_TOKEN_KEY
const signInOn = (env) => tokensOn(env) && !!env.GITHUB_CLIENT_ID && !!env.GITHUB_CLIENT_SECRET

// ---- sealing

const keyCache = new Map()

/** The key ring: [{kid, base}] (HKDF base keys), the current key first. */
async function keyRing(env) {
    const out = []
    for (const secret of [env.MCP_TOKEN_KEY, env.MCP_TOKEN_KEY_PREVIOUS]) {
        if (!secret) continue
        if (!keyCache.has(secret)) {
            const raw = unb64u(secret.trim().replace(/=+$/, ''))
            if (raw.length !== 32) throw new Error('MCP_TOKEN_KEY is 32 random bytes in base64')
            const kid = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', raw))).slice(0, 8)
            keyCache.set(secret, {kid, base: await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']), kinds: new Map()})
        }
        out.push(keyCache.get(secret))
    }
    return out
}

/** The AES-GCM key of `kind` derived from a base key: a token of one kind does not open as another. */
async function kindKey(entry, kind) {
    if (!entry.kinds.has(kind)) {
        entry.kinds.set(kind, await crypto.subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: enc.encode('jetdiff mcp tokens'), info: enc.encode(kind)},
            entry.base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']))
    }
    return entry.kinds.get(kind)
}

const aad = (kind, aud) => enc.encode(`jetdiff/1|${kind}|${aud}`)

/** `data` sealed as a token of `kind` for the audience `aud`, good for `ttl` ms: `jd1.<key id>.<iv and ciphertext>`. */
export async function seal(env, kind, aud, data, ttl) {
    const [entry] = await keyRing(env)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const plain = enc.encode(JSON.stringify({...data, exp: Date.now() + ttl}))
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: aad(kind, aud)}, await kindKey(entry, kind), plain))
    const out = new Uint8Array(12 + ct.length)
    out.set(iv)
    out.set(ct, 12)
    return `jd1.${entry.kid}.${b64u(out)}`
}

/** What a token of `kind` for `aud` holds, or null: not ours, another kind or audience, altered, or expired. */
export async function unseal(env, kind, aud, token) {
    if (typeof token !== 'string' || token.length > 8192) return null
    const [v, kid, body] = token.split('.')
    if (v !== 'jd1' || !body) return null
    const entry = (await keyRing(env)).find((k) => k.kid === kid)
    if (!entry) return null
    try {
        const bytes = unb64u(body)
        const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: aad(kind, aud)}, await kindKey(entry, kind), bytes.slice(12))
        const data = JSON.parse(dec.decode(plain))
        return typeof data.exp === 'number' && data.exp > Date.now() ? data : null
    } catch {
        return null
    }
}

// ---- the protected resources

/** The resource identifier of the MCP server at `path`: its URL, as the user adds it in Claude. */
const resourceOf = (origin, path) => `${origin}${path}`
const metadataUrl = (origin, path) => `${origin}/.well-known/oauth-protected-resource${path}`

/** The 401 that sends Claude to refresh or sign in (RFC 9728's challenge, as RFC 6750 writes it). */
export function challenge(origin, path, description = 'The token is not valid here') {
    return new Response(JSON.stringify({error: 'invalid_token', error_description: description}), {
        status: 401,
        headers: {
            'content-type': 'application/json',
            'www-authenticate': `Bearer error="invalid_token", error_description="${description}", resource_metadata="${metadataUrl(origin, path)}"`,
        },
    })
}

/**
 * The bearer token of a request to the MCP server at `path`: {none: true} without one, {github} (the user's GitHub
 * access token) for a valid one, or {refused: Response} (401) for one not valid here.
 */
export async function bearer(request, env, origin, path) {
    const header = request.headers.get('authorization')
    if (!header) return {none: true}
    const m = /^Bearer\s+(\S+)$/i.exec(header)
    const data = m && await unseal(env, 'access', resourceOf(origin, path), m[1])
    return data ? {github: data.g} : {refused: challenge(origin, path)}
}

// ---- the endpoints

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store', ...headers}})
const oauthError = (error, description, status = 400) => json({error, error_description: description}, status)

/** /.well-known/… and /oauth/…: the metadata, the consent page, GitHub's callback, the token endpoint and revocation. */
export async function oauth(request, env, url) {
    const origin = url.origin, path = url.pathname
    if (!tokensOn(env)) return new Response('Sign-in is not set up here', {status: 404, headers: {'content-type': 'text/plain; charset=utf-8'}})
    const prm = '/.well-known/oauth-protected-resource'
    if (path.startsWith(prm)) {
        const resource = path.slice(prm.length)
        if (!SIGN_IN_PATHS.includes(resource)) return json({error: 'not_found'}, 404)
        return json({resource: resourceOf(origin, resource), authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'jetdiff'}, 200, CORS)
    }
    if (path === '/.well-known/oauth-authorization-server') return json(authorizationServer(origin), 200, CORS)
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS})
    if (!signInOn(env)) return page(404, 'Sign-in is not set up here', 'This jetdiff has no GitHub app to sign in with.')
    try {
        if (path === '/oauth/authorize' && request.method === 'GET') return await authorize(request, env, url)
        if (path === '/oauth/authorize' && request.method === 'POST') return await consent(request, env, url)
        if (path === '/oauth/callback' && request.method === 'GET') return await callback(env, url)
        if (path === '/oauth/token' && request.method === 'POST') return await token(request, env, url)
        if (path === '/oauth/revoke' && request.method === 'POST') return await revocation(request, env, url)
    } catch (e) {
        console.error(e)
        return oauthError('server_error', 'jetdiff could not complete the sign-in', 500)
    }
    return new Response('Not found', {status: 404, headers: {'content-type': 'text/plain; charset=utf-8'}})
}

// the metadata and the token endpoint answer the clients' own requests; a page of another site has nothing to gain
const CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS'}

/** RFC 8414's metadata: Claude's CIMD clients (public, PKCE S256), the issuer named in every answer (RFC 9207). */
function authorizationServer(origin) {
    return {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
    }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
const isLoopback = (u) => u.protocol === 'http:' && LOOPBACK.has(u.hostname)

/** A client's metadata document, for an allowed ID only: {client_id, client_name, redirect_uris}, or null. */
async function clientDocument(id) {
    try {
        // no redirect followed (a Worker's fetch has no redirect: 'error'): the document is at its URL, or none
        const res = await fetch(id, {headers: {accept: 'application/json'}, redirect: 'manual', signal: AbortSignal.timeout(5000), cf: {cacheTtl: 3600, cacheEverything: true}})
        if (res.status !== 200) return null
        const text = await res.text()
        if (text.length > 65536) return null
        const doc = JSON.parse(text)
        return doc?.client_id === id && Array.isArray(doc.redirect_uris) ? doc : null
    } catch {
        return null
    }
}

/**
 * Whether `redirect` may receive the client's code: listed in its document (a loopback one on any port, as RFC 8252
 * says) and allowed for that client here.
 */
function redirectAllowed(allowed, doc, redirect) {
    let u
    try { u = new URL(redirect) } catch { return false }
    if (u.hash || u.username || u.password) return false
    if ((allowed.redirects || []).includes(redirect) && doc.redirect_uris.includes(redirect)) return true
    if (isLoopback(u) && allowed.loopback) {
        return doc.redirect_uris.some((r) => {
            try {
                const d = new URL(r)
                return isLoopback(d) && d.hostname === u.hostname && d.pathname === u.pathname && d.search === u.search
            } catch { return false }
        })
    }
    return false
}

/** The client's redirect with `params` (and the issuer, RFC 9207). */
function back(redirect, params, origin) {
    const u = new URL(redirect)
    for (const [k, v] of Object.entries({...params, iss: origin})) if (v) u.searchParams.set(k, v)
    return new Response(null, {status: 302, headers: {location: u.href, 'cache-control': 'no-store'}})
}

const cookie = (value, maxAge) => `${NONCE}=${value}; Path=/oauth; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`
const cookieOf = (request) => /(?:^|;\s*)jd_oauth_nonce=([A-Za-z0-9_-]+)/.exec(request.headers.get('cookie') || '')?.[1]

/** GET /oauth/authorize: the client and its redirect checked, then jetdiff's consent page. */
async function authorize(request, env, url) {
    const p = url.searchParams, origin = url.origin
    const id = p.get('client_id') || '', redirect = p.get('redirect_uri') || ''
    const allowed = Object.hasOwn(clientsOf(env), id) ? clientsOf(env)[id] : null
    if (!allowed) return page(400, 'This app cannot sign in to jetdiff', 'jetdiff takes sign-ins from Claude only.')
    const doc = await clientDocument(id)
    if (!doc) return page(502, 'jetdiff could not check the app', 'Its description could not be read. Try again in a moment.')
    if (!redirectAllowed(allowed, doc, redirect)) return page(400, 'This sign-in goes somewhere jetdiff does not send it', 'The app asked to be answered at an address it does not list.')
    // from here, what is wrong goes back to the client (RFC 6749 4.1.2.1)
    const state = (p.get('state') || '').slice(0, 2048)
    const fail = (error, description) => back(redirect, {error, error_description: description, state}, origin)
    if (p.get('response_type') !== 'code') return fail('unsupported_response_type', 'jetdiff gives codes only')
    const codeChallenge = p.get('code_challenge') || ''
    if (p.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) return fail('invalid_request', 'PKCE with S256 is required')
    const resource = (p.get('resource') || '').replace(/\/$/, '')
    const path = SIGN_IN_PATHS.find((s) => resourceOf(origin, s) === resource)
    if (!path) return fail('invalid_target', 'resource names no MCP server of jetdiff that takes a sign-in')
    const nonce = random(16)
    const name = typeof doc.client_name === 'string' && doc.client_name.trim() ? doc.client_name.trim().slice(0, 80) : new URL(id).host
    const req = await seal(env, 'consent', origin, {c: id, r: redirect, cc: codeChallenge, s: state, rs: resource, n: nonce}, CONSENT_TTL)
    return consentPage({name, clientHost: new URL(id).host, redirectHost: new URL(redirect).host, req, redirect, env, nonce})
}

/** POST /oauth/authorize: Allow (on to GitHub) or Cancel, from this browser's own consent page only. */
async function consent(request, env, url) {
    const origin = url.origin
    if (request.headers.get('origin') !== origin) return page(403, 'This sign-in was not started here', 'Start it again from Claude.')
    const form = await request.formData()
    const req = await unseal(env, 'consent', origin, form.get('request'))
    if (!req || cookieOf(request) !== req.n) return page(400, 'This sign-in expired or was started elsewhere', 'Start it again from Claude.')
    const clear = {'set-cookie': cookie('', 0)}
    if (form.get('decision') !== 'allow') {
        const res = back(req.r, {error: 'access_denied', error_description: 'The user did not allow jetdiff', state: req.s}, origin)
        res.headers.set('set-cookie', clear['set-cookie'])
        return res
    }
    const verifier = random()
    const state = await seal(env, 'state', origin, {c: req.c, r: req.r, cc: req.cc, s: req.s, rs: req.rs, v: verifier}, STATE_TTL)
    const to = new URL(`${githubWeb(env)}/login/oauth/authorize`)
    to.searchParams.set('client_id', env.GITHUB_CLIENT_ID)
    to.searchParams.set('redirect_uri', `${origin}/oauth/callback`)
    to.searchParams.set('state', state)
    to.searchParams.set('code_challenge', await s256(verifier))
    to.searchParams.set('code_challenge_method', 'S256')
    return new Response(null, {status: 303, headers: {location: to.href, 'cache-control': 'no-store', ...clear}})
}

/** GET /oauth/callback: GitHub's answer, turned into jetdiff's code for the client (GitHub's code sealed in it). */
async function callback(env, url) {
    const origin = url.origin, p = url.searchParams
    const req = await unseal(env, 'state', origin, p.get('state'))
    if (!req) return page(400, 'This sign-in expired or was started elsewhere', 'Start it again from Claude.')
    if (p.get('error') || !p.get('code')) return back(req.r, {error: 'access_denied', error_description: 'GitHub did not sign you in', state: req.s}, origin)
    const code = await seal(env, 'code', origin, {g: p.get('code'), v: req.v, c: req.c, r: req.r, cc: req.cc, rs: req.rs}, CODE_TTL)
    return back(req.r, {code, state: req.s}, origin)
}

/** POST /oauth/token: a code or a refresh token for jetdiff's tokens, with GitHub's tokens sealed in them. */
async function token(request, env, url) {
    const origin = url.origin
    if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get('content-type') || '')) return oauthError('invalid_request', 'Send the form as application/x-www-form-urlencoded')
    const f = new URLSearchParams(await request.text())
    const client = f.get('client_id')
    if (f.get('grant_type') === 'authorization_code') {
        const c = await unseal(env, 'code', origin, f.get('code'))
        if (!c || client !== c.c || f.get('redirect_uri') !== c.r) return oauthError('invalid_grant', 'The code is not valid')
        if (f.has('resource') && f.get('resource').replace(/\/$/, '') !== c.rs) return oauthError('invalid_target', 'The code is for another resource')
        if (await s256(f.get('code_verifier') || '') !== c.cc) return oauthError('invalid_grant', 'The code verifier does not match')
        // GitHub takes its code once: a second use of this code fails there
        const gh = await github(env, {code: c.g, redirect_uri: `${origin}/oauth/callback`, code_verifier: c.v})
        return gh.answer || issue(env, c.rs, c.c, gh.tokens)
    }
    if (f.get('grant_type') === 'refresh_token') {
        const asked = f.has('resource') ? [f.get('resource').replace(/\/$/, '')] : SIGN_IN_PATHS.map((s) => resourceOf(origin, s))
        let r = null, resource
        for (const a of asked) if ((r = await unseal(env, 'refresh', a, f.get('refresh_token')))) { resource = a; break }
        if (!r || client !== r.c) return oauthError('invalid_grant', 'The refresh token is not valid')
        // GitHub takes its refresh token once: the old pair ends here
        const gh = await github(env, {grant_type: 'refresh_token', refresh_token: r.g})
        return gh.answer || issue(env, resource, r.c, gh.tokens)
    }
    return oauthError('unsupported_grant_type', 'jetdiff takes authorization_code and refresh_token')
}

/** GitHub's tokens for a code or a refresh token: {tokens}, or {answer} (the OAuth error to give). */
async function github(env, params) {
    let tokens
    try {
        tokens = await exchange(env, params)
    } catch {
        return {answer: oauthError('temporarily_unavailable', 'GitHub could not be reached', 503)}
    }
    if (tokens.access_token) return {tokens}
    if (tokens.error === 'unavailable') return {answer: oauthError('temporarily_unavailable', tokens.error_description, 503)}
    return {answer: oauthError('invalid_grant', `GitHub did not give a token: ${tokens.error_description || tokens.error || 'no token'}`)}
}

/** jetdiff's tokens for the resource, holding GitHub's: an access token that ends before GitHub's, and a refresh token. */
async function issue(env, resource, client, gh) {
    const life = Math.min((+gh.expires_in || 0) * 1000 || GITHUB_ACCESS, GITHUB_ACCESS) - MARGIN
    const out = {access_token: await seal(env, 'access', resource, {g: gh.access_token, c: client}, life), token_type: 'Bearer', expires_in: Math.floor(life / 1000)}
    if (gh.refresh_token) out.refresh_token = await seal(env, 'refresh', resource, {g: gh.refresh_token, c: client}, (+gh.refresh_token_expires_in || 0) * 1000 || GITHUB_REFRESH)
    return json(out)
}

/** POST /oauth/revoke (RFC 7009): an access token's GitHub token revoked at GitHub; always 200, as the RFC says. */
async function revocation(request, env, url) {
    const f = new URLSearchParams(await request.text())
    for (const path of SIGN_IN_PATHS) {
        const data = await unseal(env, 'access', resourceOf(url.origin, path), f.get('token'))
        if (data) {
            await revoke(env, data.g)
            break
        }
    }
    return new Response(null, {status: 200, headers: {'cache-control': 'no-store'}})
}

// ---- pages

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c])

// jetdiff's look (IntelliJ's colors, as mcp/app.html's shell), light or dark as the device is; no script
const STYLE = `
    :root { color-scheme: light dark; --bg: #f7f8fa; --panel: #ffffff; --border: #dfe1e5; --fg: #000000; --dim: #6c707e; --accent: #3574f0; }
    @media (prefers-color-scheme: dark) { :root { --bg: #1e1f22; --panel: #2b2d30; --border: #43454a; --fg: #dfe1e5; --dim: #8c8f96; } }
    html, body { margin: 0; min-height: 100%; background: var(--bg); color: var(--fg); font: 14px/1.5 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    main { box-sizing: border-box; max-width: 480px; margin: 48px auto; padding: 24px; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; }
    h1 { margin: 0 0 12px; font-size: 18px; font-weight: 600; line-height: 1.3; }
    p, li { margin: 0 0 10px; }
    ul { margin: 0 0 16px; padding-left: 20px; }
    .dim { color: var(--dim); font-size: 13px; }
    .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 20px; }
    button { font: inherit; height: 32px; padding: 0 16px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer; }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 500; }
    @media (max-width: 520px) { main { margin: 0; border-radius: 0; border-width: 0 0 1px; } }`

const html = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · jetdiff</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`

function page(status, title, text) {
    return new Response(html(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>`), {status, headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}})
}

/**
 * The consent page: which app asks, what jetdiff reads and why, Allow and Cancel. The form posts back here with the
 * request sealed in it and a nonce cookie of this browser's, and may go on to GitHub and to the client's redirect
 * (form-action follows the redirects of a form).
 */
function consentPage({name, clientHost, redirectHost, req, redirect, env, nonce}) {
    const body = `
        <h1>Sign in to jetdiff with GitHub</h1>
        <p><strong>${esc(name)}</strong> <span class="dim">(${esc(clientHost)})</span> asks to open your GitHub repositories in jetdiff's viewer, private ones included.</p>
        <ul>
            <li>jetdiff reads, with your GitHub access, what you open in its viewer: pull requests, commits, compares, branches and files, from the repositories its GitHub app is installed on.</li>
            <li>It only reads: it writes and pushes nothing. ${esc(name)} keeps its own GitHub access for that, and does not see what jetdiff reads.</li>
            <li>jetdiff keeps nothing: your GitHub access is sealed into the token ${esc(name)} holds. Revoke it any time on GitHub, in Settings, Applications, Authorized GitHub Apps.</li>
        </ul>
        <p class="dim">After GitHub, you go back to ${esc(redirectHost)}.</p>
        <form method="post" action="/oauth/authorize">
            <input type="hidden" name="request" value="${esc(req)}">
            <div class="actions">
                <button type="submit" name="decision" value="cancel">Cancel</button>
                <button type="submit" name="decision" value="allow" class="primary">Allow</button>
            </div>
        </form>`
    return new Response(html('Sign in', body), {
        status: 200,
        headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy': consentPolicy(githubWeb(env), new URL(redirect).origin),
            'set-cookie': cookie(nonce, CONSENT_TTL / 1000),
        },
    })
}

/** The page's Content Security Policy: no script, its own style, and a form that may go on to GitHub and the client. */
const consentPolicy = (github, client) => [
    "default-src 'none'", "style-src 'unsafe-inline'", `form-action 'self' ${new URL(github).origin} ${client}`,
    "frame-ancestors 'none'", "base-uri 'none'",
].join('; ')
