// The MCP server's app-only tool (visibility ["app"]: the host lists it to the view, never to the model): one GET of
// GitHub's REST API with the user's GitHub access (the connector's sign-in, oauth.js), for jetdiff's view in the chat,
// which reads a private repository this way (js/github.js's request(), through mcp/app.html). It is no proxy: GET only,
// to api.github.com only, no redirects followed, the paths github.js reads and nothing else, and a size cap.
import {githubApi} from './auth.js'

export const GITHUB_TOOL = 'jetdiff_github_read'

// what github.js asks for: JSON, a pull request with its body rendered, a file's bytes
const ACCEPTS = ['application/vnd.github+json', 'application/vnd.github.full+json', 'application/vnd.github.raw+json']

export const GITHUB_TOOL_DEF = {
    name: GITHUB_TOOL,
    title: 'Read GitHub for jetdiff\'s view',
    description: 'For jetdiff\'s view only: one GET of GitHub\'s REST API with the user\'s GitHub sign-in, for the diff it shows.',
    inputSchema: {
        type: 'object',
        properties: {
            path: {type: 'string', maxLength: 2048, description: 'A path of GitHub\'s REST API that jetdiff\'s view reads, with its query'},
            accept: {type: 'string', enum: ACCEPTS},
        },
        required: ['path'],
        additionalProperties: false,
    },
    annotations: {title: 'Read GitHub for jetdiff\'s view', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true},
    _meta: {ui: {visibility: ['app']}},
}

// a file of up to this many bytes (a pull request's page of 100 files is far less); the view says a larger one is too large
export const MAX_BYTES = 10 * 1024 * 1024

const NAME = '[A-Za-z0-9_.-]+', SEG = '[^/?#]+', SHA = '(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})'
const R = `/repos/${NAME}/${NAME}`
// github.js's reads (loadChangeSet, getRepo, loadBranch, getTreeFiles, resolveBranchSpec, findPullRequest, loadCommit,
// getCommitFiles, getFileContent, listBranches), and only those
const PATHS = [
    `${R}`,
    `${R}/pulls`,
    `${R}/pulls/\\d+`,
    `${R}/pulls/\\d+/(?:files|commits)`,
    `${R}/compare/${SEG}`,
    `${R}/commits/${SEG}`,
    `${R}/branches`,
    `${R}/branches(?:/${SEG})+`,
    `${R}/git/trees/${SHA}`,
    `${R}/git/matching-refs/heads/${SEG}`,
    `${R}/contents(?:/${SEG})+`,
].map((p) => new RegExp(`^${p}$`))
const QUERY = {per_page: /^\d{1,3}$/, page: /^\d{1,4}$/, recursive: /^1$/, state: /^(?:open|closed|all)$/, ref: /^.{1,1024}$/s, head: /^.{1,1024}$/s}

/** Why `path` is not one jetdiff's view reads, or '' when it is. */
export function refusePath(path) {
    if (typeof path !== 'string' || !path.startsWith('/repos/')) return 'a path of a repository, as /repos/owner/name/…'
    if (/[\\#\s]/.test(path) || path.includes('//')) return 'a plain path'
    const [pathname, query = ''] = path.split(/\?(.*)/s)
    // a dot segment, written or encoded, would leave the repository
    for (const seg of pathname.split('/').slice(1)) {
        let d
        try { d = decodeURIComponent(seg) } catch { return 'a path that decodes' }
        if (d === '.' || d === '..' || d.includes('/') || d.includes('\\')) return 'no dot segments'
    }
    if (!PATHS.some((re) => re.test(pathname))) return 'one of the paths jetdiff\'s view reads'
    for (const [k, v] of new URLSearchParams(query)) if (!Object.hasOwn(QUERY, k) || !QUERY[k].test(v)) return `no query parameter ${k} as given`
    return ''
}

const b64 = (bytes) => {
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
    return btoa(s)
}

const fail = (text) => ({result: {content: [{type: 'text', text}], isError: true}})

/**
 * The tool's call with the user's GitHub token `token`: {result} (GitHub's answer for the view: {status, headers, body}
 * in structuredContent, the body in base64), or {unauthorized: true} when GitHub refused the token (revoked or expired:
 * the client refreshes or signs in again).
 */
export async function readGitHub(args, token, env) {
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some((k) => k !== 'path' && k !== 'accept')) {
        return fail('jetdiff_github_read takes {path, accept?}: it only reads.')
    }
    const why = refusePath(args.path)
    if (why) return fail(`jetdiff's view does not read this: it takes ${why}.`)
    const accept = args.accept ?? ACCEPTS[0]
    if (!ACCEPTS.includes(accept)) return fail(`accept is one of ${ACCEPTS.join(', ')}.`)
    const base = new URL(githubApi(env))
    const url = new URL(`${base.href.replace(/\/$/, '')}${args.path}`)
    if (url.origin !== base.origin) return fail('jetdiff\'s view reads GitHub\'s API only.')
    let res
    try {
        res = await fetch(url, {
            method: 'GET',
            redirect: 'manual',
            headers: {authorization: `Bearer ${token}`, accept, 'user-agent': 'jetdiff', 'x-github-api-version': '2022-11-28'},
        })
    } catch {
        return fail('GitHub could not be reached.')
    }
    if (res.status === 401) return {unauthorized: true}
    if (res.status >= 300 && res.status < 400) return fail(`GitHub answered with a redirect (${res.status}), which jetdiff does not follow.`)
    // read up to the cap, and no further
    const chunks = []
    let size = 0
    if (res.body) {
        for (const reader = res.body.getReader(); ;) {
            const {done, value} = await reader.read()
            if (done) break
            size += value.length
            if (size > MAX_BYTES) {
                reader.cancel()
                return fail(`GitHub's answer is larger than ${MAX_BYTES / 1024 / 1024} MB, which jetdiff's view does not read.`)
            }
            chunks.push(value)
        }
    }
    const body = new Uint8Array(size)
    let at = 0
    for (const c of chunks) { body.set(c, at); at += c.length }
    const headers = {}
    for (const h of ['content-type', 'link', 'etag', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after']) if (res.headers.has(h)) headers[h] = res.headers.get(h)
    return {result: {
        content: [{type: 'text', text: `GitHub answered ${res.status} (${size} bytes, for jetdiff's view).`}],
        structuredContent: {status: res.status, headers, body: b64(body)},
    }}
}
