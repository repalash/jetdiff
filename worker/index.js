// Serves the static assets (dist/). Running first on every request but the libraries' (vendor/, see wrangler.jsonc)
// gives request logs (Workers Logs, without the query) and adds what the asset server does not: the www redirect,
// sign-in (auth.js), the MCP server (mcp.js), the security headers, with the Content Security Policy (headers.js), and
// CORS on the site's files, which the MCP App's page loads from the chat's own origin.
import {auth} from './auth.js'
import {PUBLIC_FILE_HEADERS, securityHeaders} from './headers.js'
import {mcp} from './mcp.js'

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        if (url.hostname.startsWith('www.')) {
            url.hostname = url.hostname.slice(4)
            return Response.redirect(url.href, 301)
        }
        const start = Date.now()
        const path = url.pathname
        let res
        if (path.startsWith('/auth/')) res = await auth(request, env, url)
        else if (path === '/mcp') res = await mcp(request, env, url)
        // the MCP App's page is read by the Worker only (mcp.js)
        else if (path.startsWith('/mcp/')) res = new Response('Not found', {status: 404, headers: {'content-type': 'text/plain; charset=utf-8'}})
        else res = await asset(request, env)
        const headers = securityHeaders(res.headers.get('content-type'), request.headers.get('sec-fetch-dest') === 'document')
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

// a GitHub-style path (/owner/repo/pull/1) names a repository, maybe a private one: logged as a link, not by name
function log(request, url, res, start) {
    const own = url.pathname.startsWith('/auth/') || url.pathname.startsWith('/mcp')
    const path = res.status === 404 && !own ? '/(github link)' : url.pathname
    console.log(JSON.stringify({method: request.method, path, status: res.status, ms: Date.now() - start}))
}
