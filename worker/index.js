// Serves the static assets (dist/). Running first on every request but the libraries' (vendor/, see wrangler.jsonc)
// gives request logs (Workers Logs, without the query) and adds what the asset server does not: the www redirect,
// sign-in (auth.js), the MCP server (mcp.js), the app framed by its MCP App (/embed), the security headers, with the
// Content Security Policy (headers.js), and CORS on the site's files, which the MCP App's page loads from the chat's
// own origin.
import {auth} from './auth.js'
import {PUBLIC_FILE_HEADERS, securityHeaders} from './headers.js'
import {claudeSandbox, mcp} from './mcp.js'

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        if (url.hostname.startsWith('www.')) {
            url.hostname = url.hostname.slice(4)
            return Response.redirect(url.href, 301)
        }
        const start = Date.now()
        const path = url.pathname
        let res, ancestors = null
        if (path.startsWith('/auth/')) res = await auth(request, env, url)
        else if (path === '/mcp') res = await mcp(request, env, url)
        // the MCP App's page is read by the Worker only (mcp.js)
        else if (path.startsWith('/mcp/')) res = new Response('Not found', {status: 404, headers: {'content-type': 'text/plain; charset=utf-8'}})
        else if (path === '/embed') ({res, ancestors} = await embed(request, env, url))
        else res = await asset(request, env)
        const document = request.headers.get('sec-fetch-dest') === 'document' || !!ancestors
        const headers = securityHeaders(res.headers.get('content-type'), document, ancestors)
        for (const [k, v] of Object.entries(headers)) res.headers.set(k, v)
        log(request, url, res, start)
        return res
    },
}

async function asset(request, env) {
    const got = await env.ASSETS.fetch(request)
    const res = new Response(got.body, got)
    for (const [k, v] of Object.entries(PUBLIC_FILE_HEADERS)) res.headers.set(k, v)
    return res
}

// an origin as a frame-ancestors source: a scheme, a host (or *. and a domain), maybe a port; nothing that could end the
// directive
const ORIGIN_SOURCE = /^https?:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?$/i

/**
 * The pages that may frame the app at /embed: Claude (claude.ai, and the origin Claude serves this server's MCP App from,
 * which it derives from the server's URL), and the origins EMBED_ANCESTORS lists, space-separated (another MCP Apps host,
 * a local test host). Every other page of the site may be framed by none.
 */
export async function embedAncestors(env, url) {
    const extra = (env.EMBED_ANCESTORS || '').split(/\s+/).filter((o) => ORIGIN_SOURCE.test(o))
    return ['https://claude.ai', await claudeSandbox(`${url.origin}/mcp`), ...extra]
}

/**
 * The app, framed by the MCP App's page (mcp/app.html): index.html, at a path of its own, which the app keeps as it moves
 * (its links are relative: ?pr=…), and which says the app is embedded (js/embed.js). Opened as a page of its own, it is
 * the app's usual URL.
 */
async function embed(request, env, url) {
    if (request.headers.get('sec-fetch-dest') === 'document') return {res: new Response(null, {status: 302, headers: {location: `/${url.search}`}}), ancestors: null}
    const page = await env.ASSETS.fetch(new Request(new URL('/', url), request))
    return {res: new Response(page.body, page), ancestors: await embedAncestors(env, url)}
}

// a GitHub-style path (/owner/repo/pull/1) names a repository, maybe a private one: logged as a link, not by name
function log(request, url, res, start) {
    const own = url.pathname.startsWith('/auth/') || url.pathname.startsWith('/mcp') || url.pathname === '/embed'
    const path = res.status === 404 && !own ? '/(github link)' : url.pathname
    console.log(JSON.stringify({method: request.method, path, status: res.status, ms: Date.now() - start}))
}
