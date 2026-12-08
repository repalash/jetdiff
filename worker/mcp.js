// The MCP server at /mcp: one tool, open_in_jetdiff, that shows a GitHub link, or files or a patch the agent gives, in
// jetdiff inside the conversation, as an MCP App (https://modelcontextprotocol.io/extensions/apps/overview). Its ui://
// resource is mcp/app.html, which draws jetdiff's viewer in the chat's own sandbox (js/mcp-app.js), with jetdiff's
// modules loaded from this server's origin and GitHub read from the user's browser. The agent's content reaches the view
// as the tool's input, from the chat; the server only checks it. The view's own tools (js/mcp-tools.js) give the agent
// the user's edits, which it commits and pushes itself.
//
// Streamable HTTP, stateless, every answer JSON. It speaks both eras of MCP: the initialize handshake (2024-11-05 to
// 2025-11-25), and the per-request metadata of 2026-07-28 (no handshake, server/discover, the Mcp-Method and Mcp-Name
// headers). Nothing is kept between requests, so a session is never minted, and there is no stream to GET.
import {labelForTarget, paramsToTarget, parseTarget, targetToParams} from '../js/targets.js'
import {parsePatch} from '../js/patch.js'
import {bearer, challenge, tokensOn} from './oauth.js'
import {GITHUB_TOOL, GITHUB_TOOL_DEF, readGitHub} from './github-read.js'
import pkg from '../package.json' with {type: 'json'}

const MODERN = ['2026-07-28']
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const SUPPORTED = [...MODERN, ...LEGACY]
const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
const UI_EXTENSION = 'io.modelcontextprotocol/ui'
export const APP_MIME = 'text/html;profile=mcp-app'

const SERVER_INFO = {name: 'jetdiff', title: 'jetdiff', version: pkg.version, websiteUrl: 'https://jetdiff.com'}
const INSTRUCTIONS = 'jetdiff shows code changes in an IDE-style side-by-side diff that the user can edit. Call open_in_jetdiff with a '
    + 'GitHub link (a pull request, commit, compare, branch, folder, file or repository), or with your own change as a patch or files, '
    + 'to show it to the user in the conversation where the host supports MCP Apps (a link opens as a link elsewhere). While the view '
    + 'is open, its tools (jetdiff_get_edits, jetdiff_get_view, jetdiff_show, jetdiff_update) give you the user\'s edits and let you '
    + 'show more; jetdiff saves and pushes nothing, so you apply the edits, commit and push yourself.'

const PARSE_ERROR = -32700
const INVALID_REQUEST = -32600
const METHOD_NOT_FOUND = -32601
const INVALID_PARAMS = -32602
const INTERNAL_ERROR = -32603
const RESOURCE_NOT_FOUND = -32002 // up to 2025-11-25; INVALID_PARAMS since 2026-07-28
const HEADER_MISMATCH = -32020
const UNSUPPORTED_VERSION = -32022

export const TOOL = 'open_in_jetdiff'
// the same from release to release: Claude keeps a user's "Always allow" for the tool as defined, its resourceUri
// included (its page, mcp/app.html, is a bootstrap that stays the same too); older names, which hosts may still have in
// a tools list they kept, read the same page
export const APP_URI = 'ui://jetdiff/viewer.html'
const APP_URIS = /^ui:\/\/jetdiff\/viewer(?:-[\w.-]+)?\.html$/
// how long a host may keep the lists and the page (2026-07-28's caching hints): until the next release, give or take
const TTL = 3600e3

// The agent's content, at most: its characters in all (files' text, the patch, paths), and its files. A model writes about
// 125k tokens in a call at most, about this many characters; reading and checking that much takes the Worker a few
// milliseconds of CPU (its limit is 10 ms a request on Cloudflare's free plan), far below its 100 MB limit on a request.
export const MAX_CONTENT = 500000, MAX_FILES = 300
const MAX_PATH = 1000, MAX_TITLE = 200

const TOOL_DEF = {
    name: TOOL,
    title: 'Open in jetdiff',
    description: 'Show code changes to the user in jetdiff, an IDE-style side-by-side diff (like IntelliJ\'s) inside the '
        + 'conversation, where they can review and edit them. Give either `url`, a GitHub pull request, commit, compare, '
        + 'branch, folder, file or repository (…/pull/123, …/commit/<sha>, …/compare/main...dev, …/tree/<branch>/<folder>, '
        + '…/blob/<branch>/<file>#L10, owner/repo#123, owner/repo, or a jetdiff.com link), which the user\'s browser reads '
        + 'from GitHub (public repositories; a private one opens on jetdiff.com); or your own change, as `patch` (a unified '
        + 'diff, git\'s format, many files: its hunks show, the unchanged lines between them folded) and/or `files` '
        + '([{path, before?, after?}], whole texts: no before is a new file, no after a deleted one). What you send costs output '
        + 'tokens: prefer a link when the change is on public GitHub, a patch for a big change, and whole files only for small '
        + 'ones. `path` and `line` open a file at a line. While the view is open, it gives you tools: jetdiff_get_edits (the '
        + 'user\'s edits as a patch), jetdiff_get_view, jetdiff_show and jetdiff_update (your follow-up as a diff). jetdiff '
        + 'saves and pushes nothing: you apply the edits, commit and push with your own access.',
    inputSchema: {
        type: 'object',
        properties: {
            url: {type: 'string', description: 'A GitHub link (pull request, commit, compare, tree, blob or repository), owner/repo#123, owner/repo, or a jetdiff.com link. Not with files or patch.'},
            patch: {type: 'string', description: 'Your change as a unified diff (git diff\'s output: diff --git, ---/+++ lines, @@ hunks), many files'},
            files: {
                type: 'array', maxItems: MAX_FILES,
                description: 'Your change as whole files: a path with its text before and after (no before: a new file; no after: a deleted one)',
                items: {
                    type: 'object',
                    properties: {path: {type: 'string', maxLength: MAX_PATH}, before: {type: 'string'}, after: {type: 'string'}},
                    required: ['path'],
                    additionalProperties: false,
                },
            },
            title: {type: 'string', maxLength: MAX_TITLE, description: 'What the change is, for the view\'s header (with patch or files)'},
            path: {type: 'string', description: 'A file to open, as a path in the repository (src/app.ts)'},
            line: {type: 'integer', minimum: 1, description: 'The line to show in that file (in a diff, the line in the new version)'},
        },
        additionalProperties: false,
    },
    outputSchema: {
        type: 'object',
        properties: {
            mode: {type: 'string', enum: ['link', 'content'], description: 'A GitHub link, or the content given'},
            url: {type: 'string', description: 'The jetdiff link, for a browser (the viewer opens what it names)'},
            label: {type: 'string'},
            kind: {type: 'string', enum: ['pull request', 'commit', 'compare', 'branch', 'folder', 'file', 'repository', 'changes']},
            files: {type: 'integer', description: 'The files of the content given'},
            path: {type: 'string'},
            line: {type: 'integer'},
        },
        required: ['mode', 'label', 'kind'],
    },
    annotations: {title: 'Open in jetdiff', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true},
    // the flat key is the MCP Apps draft's, which some hosts still read
    _meta: {ui: {resourceUri: APP_URI, visibility: ['model', 'app']}, 'ui/resourceUri': APP_URI},
}

// the tool on a server that takes sign-in: its result also says whether the view reads GitHub through the server
const SIGN_IN_TOOL_DEF = {...TOOL_DEF, outputSchema: {...TOOL_DEF.outputSchema, properties: {...TOOL_DEF.outputSchema.properties,
    github: {type: 'boolean', description: 'Whether the user signed in with GitHub on the connector (the view reads GitHub through the server)'},
    githubApp: {type: 'string', description: 'The slug of jetdiff\'s GitHub app, to install on a repository\'s owner'}}}}

const sha256Hex = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('')

/**
 * The origin Claude serves this server's views from, for its URL (the URL the connector was added with): the first 32 hex
 * digits of its SHA-256 under claudemcpcontent.com (https://claude.com/docs/connectors/building/mcp-apps/getting-started).
 */
async function claudeSandbox(serverUrl) {
    return `https://${(await sha256Hex(serverUrl)).slice(0, 32)}.claudemcpcontent.com`
}

// what the viewer reads GitHub from (js/github.js)
const GITHUB_API = 'https://api.github.com'

/**
 * The ui:// resource's metadata: the page loads jetdiff's modules, styles, fonts and Monaco's worker from this server's
 * origin (resourceDomains: a test deployment at another host serves its own), and reads GitHub's API (connectDomains);
 * nothing else, and no frame. Claude serves it from the origin it derives from the server's URL.
 */
async function appMeta(serverUrl, origin) {
    return {ui: {csp: {resourceDomains: [origin], connectDomains: [GITHUB_API]}, domain: new URL(await claudeSandbox(serverUrl)).host, prefersBorder: true}}
}

const KINDS = {pr: 'pull request', commit: 'commit', compare: 'compare'}
const kindOf = (t) => KINDS[t.type] || (t.kind === 'repo' ? 'repository' : t.kind === 'tree' ? 'folder' : t.kind === 'blob' ? 'file' : 'branch')

const isLine = (n) => Number.isInteger(n) && n >= 1 && n <= 1e7
const JETDIFF_HOSTS = new Set(['jetdiff.com', 'www.jetdiff.com'])

/** What a link the tool was given names: {target, file, line}, or null. */
function readLink(input, origin) {
    const s = input.trim()
    let u = null
    try { u = new URL(s) } catch { /* owner/repo#12 */ }
    // a jetdiff link: the app's parameters (?pr=…&file=…&line=…), or a GitHub path with the host swapped
    if (u && (u.origin === origin || JETDIFF_HOSTS.has(u.hostname))) {
        const target = paramsToTarget(u.searchParams)
        if (target) return {target, file: u.searchParams.get('file'), line: +u.searchParams.get('line') || null}
        return u.pathname === '/' ? null : withLine(parseTarget('https://github.com' + u.pathname), u.hash)
    }
    return withLine(parseTarget(s), u?.hash)
}

// GitHub's link to a file's lines: …/blob/main/a.ts#L10 (or #L10-L20, #L10C3)
const withLine = (target, hash) => target && {target, file: null, line: +(hash || '').match(/^#L(\d+)/)?.[1] || null}

/**
 * The tool: the jetdiff link for its arguments, as a result for the model (the text, with the link for hosts that show no
 * app) and for the app (structuredContent); a link it cannot read is an error the model can correct.
 */
export function openInJetdiff(args, origin) {
    const fail = (text) => ({content: [{type: 'text', text}], isError: true})
    if (!args || typeof args !== 'object' || Array.isArray(args)) return fail('open_in_jetdiff takes {url} or {patch?, files?, title?}, with path? and line?.')
    const {url, path, line} = args
    if (path !== undefined && (typeof path !== 'string' || path.length > MAX_PATH)) return fail('`path` is a file\'s path in the repository, as in src/app.ts.')
    if (line !== undefined && !isLine(line)) return fail('`line` is a line number, 1 or more.')
    const content = args.files !== undefined || args.patch !== undefined
    if (content && url !== undefined) return fail('Give `url`, or your change as `patch` and/or `files`, not both.')
    if (content) return openContent(args, fail)
    if (typeof url !== 'string' || !url.trim() || url.length > 2000) {
        return fail('`url` is required, or your change as `patch` or `files`: a GitHub link, owner/repo#123, owner/repo or a jetdiff.com link.')
    }
    const link = readLink(url, origin)
    if (!link || link.target.type === 'folder') {
        return fail(`${url.trim()} is not a link jetdiff opens. It takes a GitHub pull request, commit, compare, tree, blob or repository `
            + 'URL (https://github.com/owner/repo/pull/123), owner/repo#123, owner/repo, or a jetdiff.com link.')
    }
    const {target} = link
    const params = targetToParams(target)
    const file = path?.replace(/^\.?\//, '') || link.file
    const at = line ?? (isLine(link.line) ? link.line : null)
    if (file) params.set('file', file)
    if (at) params.set('line', String(at))
    const label = labelForTarget(target), kind = kindOf(target)
    // slashes read better unescaped, and mean the same in a query
    const query = params.toString().replace(/%2F/gi, '/')
    const out = {mode: 'link', url: `${origin}/?${query}`, label, kind, ...file && {path: file}, ...at && {line: at}}
    const where = file ? `, at ${file}${at ? `:${at}` : ''}` : at ? `, at line ${at}` : ''
    return {
        content: [{type: 'text', text: `Opened the ${kind} ${label} in jetdiff${where}: ${out.url}\n`
            + 'The user sees it in an IDE-style diff viewer (or, where the viewer cannot show it, can open the link). jetdiff reads the '
            + 'code from GitHub in their browser: its contents are not part of this result.\n' + VIEW_TOOLS}],
        structuredContent: out,
    }
}

const VIEW_TOOLS = 'The user can edit the new side in the view. While it is open, it gives you tools (the host may ask the user to allow '
    + 'them): jetdiff_get_edits returns their edits as a unified diff (or says there are none); jetdiff_get_view what is shown and selected; '
    + 'jetdiff_show a file at a line. jetdiff saves and pushes nothing: apply the edits, commit and push yourself.'

/**
 * The tool with the agent's change ({patch?, files?, title?, path?, line?}): checked here, shown by the view from the
 * tool's input, which the chat passes to it; the result says what it holds, not the content again.
 */
function openContent(args, fail) {
    const {files = [], patch, title, path, line} = args
    if (title !== undefined && (typeof title !== 'string' || title.length > MAX_TITLE)) return fail(`\`title\` is a string of at most ${MAX_TITLE} characters.`)
    if (!Array.isArray(files)) return fail('`files` is a list of {path, before?, after?}.')
    if (patch !== undefined && typeof patch !== 'string') return fail('`patch` is a unified diff, as text.')
    if (!files.length && !patch) return fail('Give your change as `patch` (a unified diff) or `files` ([{path, before?, after?}]), or a GitHub `url`.')
    const paths = new Set()
    let size = (patch || '').length + (title || '').length
    for (const [i, f] of files.entries()) {
        if (!f || typeof f !== 'object' || Array.isArray(f)) return fail(`files[${i}] is not an object: {path, before?, after?}.`)
        if (typeof f.path !== 'string' || !f.path.trim() || f.path.length > MAX_PATH || f.path.includes('\0')) return fail(`files[${i}].path is a file's path in the repository, as in src/app.ts.`)
        for (const side of ['before', 'after']) {
            if (f[side] !== undefined && f[side] !== null && typeof f[side] !== 'string') return fail(`files[${i}].${side} is the file's text, a string (or left out).`)
        }
        if (typeof f.before !== 'string' && typeof f.after !== 'string') return fail(`files[${i}] (${f.path}) has neither before nor after.`)
        if (paths.has(f.path)) return fail(`${f.path} is in files twice.`)
        paths.add(f.path)
        size += f.path.length + (f.before?.length || 0) + (f.after?.length || 0)
    }
    if (size > MAX_CONTENT) return fail(`The change is too big for jetdiff: ${size} characters, ${MAX_CONTENT} at most. Send a patch rather than whole files, or a GitHub link.`)
    let parsed = []
    if (patch) {
        try {
            parsed = parsePatch(patch)
        } catch (e) {
            return fail(`The patch cannot be read: ${e.message}.`)
        }
        for (const p of parsed) {
            if (paths.has(p.path)) return fail(`${p.path} is in both files and patch: give it once.`)
            paths.add(p.path)
        }
    }
    if (paths.size > MAX_FILES) return fail(`The change has ${paths.size} files; jetdiff shows ${MAX_FILES} at most. Send a GitHub link for more.`)
    const file = path?.replace(/^\.?\//, '')
    if (file && !paths.has(file)) return fail(`\`path\` ${file} is not a file of the change.`)
    const label = title?.trim() || `${paths.size} changed ${paths.size === 1 ? 'file' : 'files'}`
    const out = {mode: 'content', label, kind: 'changes', files: paths.size, ...file && {path: file}, ...line && {line}}
    return {
        content: [{type: 'text', text: `Showing ${label} in jetdiff: ${paths.size} ${paths.size === 1 ? 'file' : 'files'}${file ? `, at ${file}${line ? `:${line}` : ''}` : ''}. `
            + 'Where the host draws no MCP App, the user sees nothing of it: show the change another way there.\n' + VIEW_TOOLS
            + ' jetdiff_update puts a new version of your files in, which the user sees as a diff from what they have.'}],
        structuredContent: out,
    }
}

// DNS rebinding is a page on another site whose name is pointed at a private address, to reach a server there. This
// endpoint keeps nothing and takes no credentials, so pages may call it (with CORS) from any https site, and from a local
// development page (basic-host, the MCP Inspector). Refused: a page over plain http from elsewhere, which is how a
// rebinding page is served (its certificate could not match the private address), and, on a server that runs locally, any
// page but a local one.
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])
export function allowedOrigin(origin, url) {
    let o
    try { o = new URL(origin) } catch { return false }
    if (o.origin !== origin) return false
    if (LOCAL.has(url.hostname)) return LOCAL.has(o.hostname)
    return o.protocol === 'https:' || (o.protocol === 'http:' && LOCAL.has(o.hostname))
}

const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
    // `*` covers every header of a request without credentials, but Authorization, which is named
    'access-control-allow-headers': '*, authorization',
    'access-control-expose-headers': 'mcp-protocol-version',
    'access-control-max-age': '86400',
}

const json = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {...CORS, 'cache-control': 'no-store', ...body !== null && {'content-type': 'application/json'}, ...headers},
})
const rpcError = (id, code, message, data) => ({jsonrpc: '2.0', id, error: {code, message, ...data !== undefined && {data}}})
const rpcResult = (id, result) => ({jsonrpc: '2.0', id, result})

// a 401 of a server that takes sign-in, its challenge readable by a page
const withCors = (res) => {
    for (const [k, v] of Object.entries({...CORS, 'access-control-expose-headers': 'mcp-protocol-version, www-authenticate'})) res.headers.set(k, v)
    return res
}

// a request that calls the view's GitHub tool (in a batch too)
const asksGitHub = (msg) => (Array.isArray(msg) ? msg : [msg]).some((m) => m?.method === 'tools/call' && m.params?.name === GITHUB_TOOL)

/**
 * The MCP endpoint: POST only (OPTIONS for CORS); one JSON-RPC message per request (a batch, from 2025-03-26, too).
 * `signIn`: this server takes GitHub sign-in (oauth.js). A request without a token works as on a server without it; one
 * with a token not valid here is refused with 401 (the client refreshes); a valid one unlocks the view's GitHub tool.
 */
export async function mcp(request, env, url, {signIn = false} = {}) {
    // the address opened in a browser: the page on adding jetdiff to Claude. A client's GET asks for an event stream,
    // which gets the 405 the spec allows (Streamable HTTP: a server that offers no stream to GET)
    if (request.method === 'GET' && opensPage(request)) return new Response(null, {status: 302, headers: {location: `${url.origin}/mcp-apps`}})
    const origin = request.headers.get('origin')
    if (origin !== null && !allowedOrigin(origin, url)) return json(rpcError(null, INVALID_REQUEST, 'Forbidden: this Origin may not call the server'), 403)
    if (request.method === 'OPTIONS') return json(null, 204)
    if (request.method !== 'POST') return json(rpcError(null, INVALID_REQUEST, 'Method Not Allowed: the MCP endpoint takes POST (no stream to GET, no session to DELETE)'), 405, {allow: 'POST, OPTIONS'})
    if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json(rpcError(null, INVALID_REQUEST, 'Unsupported Media Type: send application/json'), 415)
    const accept = request.headers.get('accept')
    if (accept && !/application\/json|application\/\*|\*\/\*/i.test(accept)) return json(rpcError(null, INVALID_REQUEST, 'Not Acceptable: the answers are application/json'), 406)
    const auth = signIn && tokensOn(env)
    let github = null
    if (auth) {
        const b = await bearer(request, env, url.origin, url.pathname)
        if (b.refused) return withCors(b.refused)
        github = b.github || null
    }
    let msg
    try { msg = JSON.parse(await request.text()) } catch { return json(rpcError(null, PARSE_ERROR, 'Parse error'), 400) }
    // the view's GitHub reads need the sign-in: the 401 lets the client sign in
    if (auth && !github && asksGitHub(msg)) return withCors(challenge(url.origin, url.pathname, 'Sign in to read GitHub through jetdiff'))

    const ctx = {url, origin: url.origin, serverUrl: request.url, headers: request.headers, app: () => appPage(env, url), env, auth, github}
    const header = request.headers.get('mcp-protocol-version')
    if (header !== null && !SUPPORTED.includes(header)) {
        return json(rpcError(msg?.id ?? null, UNSUPPORTED_VERSION, 'Unsupported protocol version', {supported: SUPPORTED, requested: header}), 400)
    }
    const modern = !Array.isArray(msg) && (msg?.params?._meta?.[META_VERSION] !== undefined || MODERN.includes(header))
    if (modern) return modernRequest(msg, ctx)
    if (Array.isArray(msg)) {
        if (!msg.length) return json(rpcError(null, INVALID_REQUEST, 'Invalid Request: an empty batch'), 400)
        const out = (await Promise.all(msg.map((m) => legacyMessage(m, ctx)))).filter(Boolean)
        const refused = out.find((o) => o.response)
        if (refused) return withCors(refused.response)
        return out.length ? json(out.map((o) => o.body)) : json(null, 202)
    }
    const out = await legacyMessage(msg, ctx)
    if (out?.response) return withCors(out.response)
    return out ? json(out.body, out.status) : json(null, 202)
}

/** A browser's navigation (a page, in HTML), not an MCP client's request (JSON, or an event stream). */
function opensPage(request) {
    const accept = request.headers.get('accept') || ''
    if (/text\/event-stream/i.test(accept)) return false
    return request.headers.get('sec-fetch-dest') === 'document' || /text\/html/i.test(accept)
}

const isRequest = (m) => m && typeof m === 'object' && m.jsonrpc === '2.0' && typeof m.method === 'string'
const validId = (id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))

/**
 * One message of the initialize era: {body, status} for a request, {response} for one answered at the HTTP level (a 401),
 * null for a notification or a client's response.
 */
async function legacyMessage(m, ctx) {
    if (m && typeof m === 'object' && m.jsonrpc === '2.0' && !('method' in m) && ('result' in m || 'error' in m)) return null
    if (!isRequest(m) || ('id' in m && !validId(m.id))) return {body: rpcError(validId(m?.id) ? m.id : null, INVALID_REQUEST, 'Invalid Request'), status: 400}
    if (!('id' in m)) return null
    const {id, method, params = {}} = m
    if (method === 'initialize') {
        const asked = params?.protocolVersion
        return {body: rpcResult(id, {
            protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0],
            capabilities: capabilities(),
            serverInfo: SERVER_INFO,
            instructions: INSTRUCTIONS,
        }), status: 200}
    }
    if (method === 'ping') return {body: rpcResult(id, {}), status: 200}
    const r = await call(method, params, ctx, false)
    if (r.response) return {response: r.response}
    return {body: r.error ? rpcError(id, ...r.error) : rpcResult(id, r.result), status: 200}
}

const capabilities = () => ({tools: {listChanged: false}, resources: {listChanged: false}, extensions: {[UI_EXTENSION]: {}}})

// a header's value in 2026-07-28's sentinel form, `=?base64?…?=`, is the UTF-8 text it encodes
function headerValue(v) {
    const m = v?.match(/^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/)
    if (!m) return v
    try { return new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0))) } catch { return null }
}

const NAMED = {'tools/call': 'name', 'resources/read': 'uri', 'prompts/get': 'name'}

/** A request of 2026-07-28: its version and identity in `_meta`, mirrored into headers that must match the body. */
async function modernRequest(m, ctx) {
    const id = validId(m?.id) ? m.id : null
    if (!isRequest(m) || ('id' in m && !validId(m.id))) return json(rpcError(id, INVALID_REQUEST, 'Invalid Request'), 400)
    const asked = m.params?._meta?.[META_VERSION]
    const header = ctx.headers.get('mcp-protocol-version')
    const mismatch = (what) => json(rpcError(id, HEADER_MISMATCH, `Header mismatch: ${what}`), 400)
    if (typeof asked !== 'string') return mismatch(`MCP-Protocol-Version is ${header} but the request's _meta names no ${META_VERSION}`)
    if (header !== asked) return mismatch(header === null ? 'MCP-Protocol-Version is missing' : `MCP-Protocol-Version ${header} is not the _meta's ${asked}`)
    if (!MODERN.includes(asked)) return json(rpcError(id, UNSUPPORTED_VERSION, 'Unsupported protocol version', {supported: SUPPORTED, requested: asked}), 400)
    const method = ctx.headers.get('mcp-method')
    if (method !== m.method) return mismatch(method === null ? 'Mcp-Method is missing' : `Mcp-Method ${method} is not the body's ${m.method}`)
    const field = NAMED[m.method]
    if (field) {
        const name = ctx.headers.get('mcp-name')
        if (name === null) return mismatch('Mcp-Name is missing')
        if (headerValue(name) !== m.params?.[field]) return mismatch(`Mcp-Name does not match the body's ${field}`)
    }
    if (!('id' in m)) return json(null, 202)
    const meta = {'io.modelcontextprotocol/serverInfo': SERVER_INFO}
    if (m.method === 'server/discover') {
        return json(rpcResult(id, {resultType: 'complete', supportedVersions: SUPPORTED, capabilities: capabilities(), instructions: INSTRUCTIONS,
            _meta: meta, ttlMs: TTL, cacheScope: 'public'}))
    }
    const r = await call(m.method, m.params || {}, ctx, true)
    if (r.response) return withCors(r.response)
    if (r.error) return json(rpcError(id, ...r.error), r.error[0] === METHOD_NOT_FOUND ? 404 : 200)
    const cacheable = m.method !== 'tools/call'
    return json(rpcResult(id, {resultType: 'complete', ...r.result, _meta: {...r.result._meta, ...meta}, ...cacheable && {ttlMs: TTL, cacheScope: 'public'}}))
}

/** The methods both eras share: {result}, {error: [code, message, data?]}, or {response} (an HTTP answer, a 401). */
async function call(method, params, ctx, modern) {
    if (params === null || typeof params !== 'object' || Array.isArray(params)) return {error: [INVALID_PARAMS, 'Invalid params: an object']}
    switch (method) {
        case 'tools/list':
            return {result: {tools: ctx.auth ? [SIGN_IN_TOOL_DEF, GITHUB_TOOL_DEF] : [TOOL_DEF]}}
        case 'tools/call': {
            if (params.name === GITHUB_TOOL && ctx.auth) {
                const r = await readGitHub(params.arguments, ctx.github, ctx.env)
                return r.unauthorized ? {response: challenge(ctx.origin, ctx.url.pathname, 'GitHub refused the sign-in')} : {result: r.result}
            }
            if (params.name !== TOOL) return {error: [INVALID_PARAMS, `Unknown tool: ${params.name}`]}
            const result = openInJetdiff(params.arguments ?? {}, ctx.origin)
            // the view reads GitHub through the server with the user's sign-in (private repositories too), or itself
            if (ctx.auth && !result.isError && result.structuredContent.mode === 'link') {
                result.structuredContent.github = !!ctx.github
                if (ctx.github && ctx.env.GITHUB_APP_SLUG) result.structuredContent.githubApp = ctx.env.GITHUB_APP_SLUG
            }
            return {result}
        }
        case 'resources/list':
            return {result: {resources: [{...appResource(), _meta: await appMeta(ctx.serverUrl, ctx.origin)}]}}
        case 'resources/templates/list':
            return {result: {resourceTemplates: []}}
        case 'resources/read': {
            if (typeof params.uri !== 'string' || !APP_URIS.test(params.uri)) {
                return {error: modern ? [INVALID_PARAMS, 'Resource not found', {uri: params.uri}] : [RESOURCE_NOT_FOUND, 'Resource not found', {uri: params.uri}]}
            }
            let page
            try { page = await ctx.app() } catch (e) {
                console.error(e)
                return {error: [INTERNAL_ERROR, 'Internal error: the page could not be read']}
            }
            return {result: {contents: [{uri: params.uri, mimeType: APP_MIME, text: page, _meta: await appMeta(ctx.serverUrl, ctx.origin)}]}}
        }
        default:
            return {error: [METHOD_NOT_FOUND, `Method not found: ${method}`]}
    }
}

/**
 * The app's page, mcp/app.html, from the static assets (at /mcp/app: the asset server drops .html), with
 * this server's origin, where its modules, styles and libraries are.
 */
async function appPage(env, url) {
    const res = await env.ASSETS.fetch(new Request(new URL('/mcp/app', url)))
    if (!res.ok) throw new Error(`mcp/app.html: ${res.status}`)
    return (await res.text()).replaceAll('JETDIFF_ORIGIN', url.origin)
}

function appResource() {
    return {uri: APP_URI, name: 'jetdiff', title: 'jetdiff viewer', mimeType: APP_MIME,
        description: 'jetdiff\'s IDE-style side-by-side diff of what open_in_jetdiff opened, its new side editable; it gives the agent the user\'s edits'}
}
