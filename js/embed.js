// jetdiff framed by its MCP App (mcp/app.html, in a chat such as Claude): the app at /embed, a path of its own that its
// relative links keep (worker/index.js lets only the chat's pages frame it). The MCP App's page hands it a MessagePort,
// posted to this site's origin only; through it the page sends the chat's theme, and the app sends where it is (for Open
// on jetdiff.com) and the links to open, as a frame in the chat's sandbox cannot open a tab itself.

export const EMBEDDED = /\/embed$/.test(location.pathname)

const HOST_THEME = 'jd.hostTheme'
let port = null
let onTheme = null

/** The chat's theme, 'dark' or 'light' (from the link, kept for reloads in this tab), or null when not embedded. */
export function hostTheme() {
    if (!EMBEDDED) return null
    const asked = new URLSearchParams(location.search).get('theme')
    try {
        if (asked === 'dark' || asked === 'light') sessionStorage.setItem(HOST_THEME, asked)
        return sessionStorage.getItem(HOST_THEME)
    } catch {
        return asked === 'dark' || asked === 'light' ? asked : null
    }
}

/** Calls `fn('dark' | 'light')` when the chat's theme changes. */
export function onHostTheme(fn) { onTheme = fn }

/** The page's address on the site itself, as a tab opens it: /embed is the start page, `/`, and the chat's theme goes. */
export const siteUrl = (href = location.href) => {
    const u = new URL(href, location.href)
    if (u.origin === location.origin && /\/embed$/.test(u.pathname)) {
        u.pathname = u.pathname.replace(/embed$/, '')
        u.searchParams.delete('theme')
    }
    return u.href
}

/** Asks the chat to open `url` in a tab; false when no MCP App page is there to ask. */
export function openLink(url) {
    if (!port) return false
    port.postMessage({type: 'open-link', url: siteUrl(url)})
    return true
}

const say = () => port?.postMessage({type: 'location', url: siteUrl(), title: document.title})

if (EMBEDDED) {
    document.documentElement.toggleAttribute('data-embed', true)
    window.addEventListener('message', (e) => {
        if (e.source !== window.parent || e.data?.jetdiff !== 'connect' || !e.ports[0]) return
        port?.close()
        port = e.ports[0]
        port.onmessage = ({data}) => {
            if (data?.type === 'theme' && (data.theme === 'dark' || data.theme === 'light')) {
                try { sessionStorage.setItem(HOST_THEME, data.theme) } catch { /* kept for this page only */ }
                onTheme?.(data.theme)
            }
        }
        port.postMessage({type: 'hello'})
        say()
    })
    // where the app goes: its own navigations (pushState and replaceState too), Back and Forward, a new title
    window.navigation?.addEventListener('currententrychange', say)
    window.addEventListener('popstate', say)
    new MutationObserver(say).observe(document.querySelector('title'), {childList: true})
    // a link that would open a tab (target=_blank, ⌘/Ctrl or Shift held, the middle button) goes to the chat to open
    const opensTab = (e, a) => a.target === '_blank' || e.button === 1 || e.metaKey || e.ctrlKey || e.shiftKey
    const onLink = (e) => {
        const a = e.target.closest?.('a[href]')
        if (!a || e.defaultPrevented || e.button > 1 || !opensTab(e, a) || !/^https?:/.test(a.href)) return
        e.preventDefault()
        openLink(a.href)
    }
    document.addEventListener('click', onLink, true)
    document.addEventListener('auxclick', onLink, true)
}
