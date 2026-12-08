// jetdiff's MCP App's shell: what mcp/app.html (the ui:// resource of open_in_jetdiff, a bootstrap that stays the same
// from release to release, so the tool's definition does too) runs, loaded from jetdiff's origin by mcp/boot.js after
// the libraries' import map. It speaks the MCP Apps protocol with the chat (the handshake, the tool's input and result,
// the theme, display modes and size, links, the view's tools, Send, the model's context), draws the header bar, the
// outline while the viewer loads and what went wrong, and mounts the viewer (js/mcp-app.js).
//
// What it shows is the tool's GitHub link, or the files or patch the agent passed (the tool's input, which the chat
// sends here; the server only checks it). The user may edit the new side; the view's tools (js/mcp-tools.js) give the
// agent the edits, and Send writes the chat a message about them. Nothing is saved or pushed from here.
import {VERSION} from '../js/version.js'

const MARKUP = `
<div class="mv" id="mv" data-state="waiting" data-layout="inline">
    <header class="mv-bar">
        <svg class="mv-logo" viewBox="0 0 128 128" aria-hidden="true">
            <rect x="2" y="2" width="124" height="124" rx="29" fill="#1c242f" stroke="#3d4856"/>
            <g fill="#374452"><rect x="16" y="16" width="42" height="96" rx="9"/><rect x="70" y="16" width="42" height="96" rx="9"/></g>
            <path d="M26 31h18m-18 11h8m-8 54h17m36-65h19M79 96h18" fill="none" stroke="#6b7a8b" stroke-width="5" stroke-linecap="round"/>
            <path d="M16 60H38C52 60 56 71 70 72L67 79H16Z" fill="#fc9638"/>
            <path d="M43 79C63 79 66 62 79 51C86 45 92 43 101 43H112V79Z" fill="#2996f6"/>
        </svg>
        <div class="mv-what"><span class="mv-project" id="label" hidden></span><span class="mv-name"><span class="mv-ref" id="ref" hidden></span><span class="mv-title" id="title">jetdiff</span></span><span class="mv-pill" id="pill" hidden></span></div>
        <div class="mv-tools" id="tools"></div>
        <button type="button" class="mv-act send" id="send" hidden>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8l11-5.5-4 11-2-4.5z"/><path d="M7.5 9l6-6.5"/></svg>
            <span class="txt" id="send-text">Send to chat</span>
        </button>
        <button type="button" class="mv-act icon" id="open" hidden aria-label="Open on jetdiff.com">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/></svg>
        </button>
        <button type="button" class="mv-act icon" id="full" hidden aria-label="Full screen" title="Full screen">
            <svg id="full-on" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9"/></svg>
            <svg id="full-off" hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 6.5h-4v-4M9.5 6.5l4-4M2.5 9.5h4v4M6.5 9.5l-4 4"/></svg>
        </button>
    </header>
    <main class="mv-stage">
        <div class="mv-view" id="view"></div>
        <div class="mv-sk" aria-hidden="true">
            <div class="mv-sk-tree" id="sk-tree"></div>
            <div class="mv-sk-pane" id="sk-left"></div>
            <div class="mv-sk-pane" id="sk-right"></div>
        </div>
        <div class="mv-sk-card" aria-hidden="true">
            <span class="mv-sk-bar" style="width:78%;height:10px"></span>
            <span class="mv-sk-bar" style="width:46%"></span>
            <div class="mv-sk-rows" id="sk-rows"></div>
        </div>
        <div class="mv-status" id="status" role="status">Opening jetdiff…</div>
        <section class="mv-notice" id="notice" hidden role="alert">
            <div class="mv-notice-icon" id="notice-icon"></div>
            <h2 id="notice-title"></h2>
            <p id="notice-text"></p>
            <p class="hint" id="notice-hint" hidden></p>
            <div class="mv-notice-actions">
                <button type="button" class="mv-btn primary" id="notice-open" hidden></button>
                <button type="button" class="mv-btn" id="notice-retry" hidden>Try again</button>
            </div>
        </section>
    </main>
</div>`

// jetdiff's origin: where this module, the viewer and the libraries come from (the chat's sandbox is another origin)
const ORIGIN = new URL(import.meta.url).origin
document.body.innerHTML = MARKUP
const $ = (id) => document.getElementById(id)
const mv = $('mv'), root = document.documentElement
const ICONS = {
    info: '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7.2v4M8 4.9v.1"/></svg>',
    error: '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2l6.2 11H1.8z"/><path d="M8 6.6v3M8 11.4v.1"/></svg>',
}
// inline, a card as tall as it is; the viewer in its place (a chat with no full screen) gets the most the chat allows, up
// to this (less on a phone)
const INLINE_MAX = 600, PHONE_INLINE_MAX = 520, NOTICE_HEIGHT = 340, CARD_GUESS = 330
// how long the viewer's modules have to load
const LOAD_MS = 45000
// how long a call of the view's tools may take (MCP Apps suggests hosts give up after about 30 s)
const TOOL_MS = 25000
// the message Send writes holds the diff up to this many characters, else points to jetdiff_get_edits
const MESSAGE_MAX = 8000
// how long one read of GitHub through jetdiff's server may take (a large file's contents)
const GITHUB_MS = 60000
const GITHUB_TOOL = 'jetdiff_github_read'

const host = {capabilities: {}, context: {}, info: {}}
let input = null // the tool's arguments
let opened = null // what the tool opened: {url, label, kind, github?, githubApp?} or {content, label, kind}
let site = null // where the viewer is now, on jetdiff.com
let viewer = null, describe = null
let expanded = false // the card shown as the viewer, where the chat has no full screen
let cardHeight = 0, lastHeight = 0

// the viewer's modules start loading at once, while the chat calls the tool
const loading = import('../js/mcp-app.js')
loading.catch(() => {})

// ---- JSON-RPC with the chat (postMessage to the parent: the host, or its sandbox, which passes messages on)
let nextId = 1
const pending = new Map()
const send = (message) => window.parent.postMessage(message, '*')
const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, {resolve, reject})
    send({jsonrpc: '2.0', id, method, params})
})
const notify = (method, params = {}) => send({jsonrpc: '2.0', method, params})

window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return
    const m = e.data
    if (!m || m.jsonrpc !== '2.0') return
    if (m.method === undefined) {
        const p = pending.get(m.id)
        if (!p) return
        pending.delete(m.id)
        return m.error ? p.reject(m.error) : p.resolve(m.result)
    }
    if (m.id !== undefined) {
        if (m.method === 'ping') return send({jsonrpc: '2.0', id: m.id, result: {}})
        if (m.method === 'ui/resource-teardown') {
            viewer?.dispose()
            viewer = null
            return send({jsonrpc: '2.0', id: m.id, result: {}})
        }
        if (m.method === 'tools/list' || m.method === 'tools/call') return answerTools(m)
        return send({jsonrpc: '2.0', id: m.id, error: {code: -32601, message: `Method not found: ${m.method}`}})
    }
    const params = m.params || {}
    if (m.method === 'ui/notifications/tool-input') onInput(params.arguments || {}, true)
    else if (m.method === 'ui/notifications/tool-input-partial') onInput(params.arguments || {}, false)
    else if (m.method === 'ui/notifications/tool-result') onResult(params)
    else if (m.method === 'ui/notifications/tool-cancelled') onCancelled(params.reason)
    else if (m.method === 'ui/notifications/host-context-changed') applyContext(params)
})

// ---- the chat's context: theme, display mode, size, safe areas
function applyContext(changes) {
    const ctx = host.context = {...host.context, ...changes}
    if (changes.theme === 'dark' || changes.theme === 'light') {
        root.dataset.theme = changes.theme
        viewer?.setTheme(changes.theme)
    }
    const inset = ctx.safeAreaInsets || {}
    for (const side of ['top', 'right', 'bottom', 'left']) root.style.setProperty(`--safe-${side}`, `${+inset[side] || 0}px`)
    const full = ctx.displayMode === 'fullscreen'
    root.dataset.mode = full ? 'fullscreen' : 'inline'
    const modes = ctx.availableDisplayModes || []
    // the card has two actions, Show the diff and Open on jetdiff.com (MCP Apps' guidelines): no Full screen of its own
    $('full').hidden = !modes.includes(full ? 'inline' : 'fullscreen') || (mv.dataset.state === 'notice' && !full) || layoutName() === 'card'
    $('full-on').toggleAttribute('hidden', full)
    $('full-off').toggleAttribute('hidden', !full)
    $('full').setAttribute('aria-label', full ? 'Exit full screen' : 'Full screen')
    $('full').title = full ? 'Exit full screen' : 'Full screen'
    layout()
}

const canFull = () => (host.context.availableDisplayModes || []).includes('fullscreen')

/**
 * Full screen fills the chat's area with the viewer; inline, the conversation gets a card (what is open, its files, Show
 * the diff), on a phone and a desktop alike, unless the chat has no full screen and the user asked for the viewer there.
 */
function layoutName() {
    if (host.context.displayMode === 'fullscreen') return 'full'
    return expanded ? 'inline' : 'card'
}

const isPhone = () => host.context.platform === 'mobile' || (matchMedia('(pointer: coarse)').matches && (host.context.containerDimensions?.width || innerWidth) < 760)

function layout() {
    const name = layoutName()
    if (mv.dataset.layout !== name) {
        mv.dataset.layout = name
        viewer?.setLayout(name)
    }
    size()
}

function size() {
    if (root.dataset.mode === 'fullscreen') return
    const ctx = host.context, dims = ctx.containerDimensions || {}
    const bar = mv.querySelector('.mv-bar').offsetHeight
    let h
    if (mv.dataset.state === 'notice') h = NOTICE_HEIGHT
    else if (mv.dataset.layout === 'card') h = bar + (cardHeight || CARD_GUESS)
    else {
        const most = isPhone() ? PHONE_INLINE_MAX : INLINE_MAX
        h = dims.height || Math.min(dims.maxHeight || most, most)
    }
    h = Math.round(dims.maxHeight ? Math.min(h, dims.maxHeight) : h)
    root.style.setProperty('--h', `${h}px`)
    if (h === lastHeight) return
    lastHeight = h
    notify('ui/notifications/size-changed', {width: Math.round(root.clientWidth), height: h})
}

// ---- what to open
const parseUrl = (s) => { try { return new URL(s) } catch { return null } }
const shortLink = (url) => String(url || '').trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/[?#].*$/, '')
const textOf = (result) => (result.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n')

const hasContent = (args) => !!args && (Array.isArray(args.files) || typeof args.patch === 'string')

/** The tool's arguments: the agent's content is taken from the complete ones only (a partial input is cut short). */
function onInput(args, complete) {
    if (opened) return
    if (complete) input = args
    if (hasContent(args)) {
        $('title').textContent = typeof args.title === 'string' && args.title.trim() ? args.title : 'Changes'
        status('Opening the changes…')
        return
    }
    if (typeof args.url !== 'string' || !args.url.trim()) return
    $('title').textContent = shortLink(args.url) || 'jetdiff'
    status(`Opening ${shortLink(args.url)}…`)
}

async function onResult(result) {
    if (opened) return
    if (result.isError) {
        return hasContent(input) ? showNotice('error', 'jetdiff cannot show these changes', textOf(result) || 'The tool refused them.')
            : showNotice('error', 'This link opens nothing', textOf(result) || 'jetdiff could not open it.', 'Ask again with a link to GitHub.')
    }
    const out = result.structuredContent || fromText(textOf(result))
    if (out?.mode === 'content' || (!out?.url && hasContent(input))) {
        if (!hasContent(input)) return showNotice('error', 'The changes did not reach the view', 'The chat did not pass the tool\'s input to it. Ask again.')
        opened = {content: input, label: out?.label || 'Changes', kind: 'changes'}
        $('title').textContent = opened.label
        return start()
    }
    const url = parseUrl(out?.url)
    if (!url || url.origin !== ORIGIN) {
        return showNotice('error', 'jetdiff did not say what to open', 'The tool\'s result has no jetdiff link. Ask again, or open the link on GitHub.')
    }
    // github: the connector takes GitHub sign-in (true: signed in, the view reads GitHub through the server)
    opened = {url: url.href, label: out.label || shortLink(url.href), kind: out.kind, github: out.github, githubApp: out.githubApp}
    // a link's view has no jetdiff_update
    notify('notifications/tools/list_changed')
    site = opened.url
    $('title').textContent = opened.label
    const name = url.host
    $('open').setAttribute('aria-label', `Open on ${name}`)
    $('open').title = `Open on ${name}`
    $('open').hidden = false
    start()
}

// a host that passes no structuredContent: the link is in the tool's text
function fromText(text) {
    const m = /https?:\/\/\S+?\/\?\S+/.exec(text || '')
    return m && {url: m[0]}
}

function onCancelled(reason) {
    if (opened) return
    showNotice('info', 'Not opened', reason ? `The tool call was cancelled: ${reason}` : 'The tool call was cancelled.')
}

// ---- the viewer
async function start() {
    setState('loading')
    status(opened.content ? 'Opening the changes…' : `Reading ${opened.label} from GitHub…`)
    let mod
    try {
        mod = await Promise.race([loading, new Promise((resolve, reject) => setTimeout(() => reject(new Error('timeout')), LOAD_MS))])
    } catch {
        return showNotice('error', 'jetdiff could not load here', `Its viewer did not load inside the chat. It opens in your browser instead, at the same place.`,
            'The chat may block what this view loads from jetdiff\'s site.')
    }
    describe = mod.describeError
    tools = mod
    viewer = mod.mountViewer($('view'), {
        bar: $('tools'),
        url: opened.url,
        content: opened.content,
        github: signedIn() ? readGitHub : undefined,
        sign: sign(),
        theme: root.dataset.theme === 'light' ? 'light' : 'dark',
        layout: mv.dataset.layout,
        host: {
            openLink,
            fullscreen: async () => {
                if (!canFull()) return false
                const r = await request('ui/request-display-mode', {mode: 'fullscreen'}).catch(() => null)
                if (r?.mode) applyContext({displayMode: r.mode})
                return r?.mode === 'fullscreen'
            },
            expandInline: () => { expanded = true; layout() },
            info: ({project, projectTitle, ref, title, state, stateLabel}) => {
                $('label').textContent = project
                $('label').title = projectTitle
                $('label').hidden = !project
                $('ref').textContent = ref
                $('ref').hidden = !ref
                $('title').textContent = title
                mv.dataset.source = project ? 'link' : 'content'
                $('pill').hidden = !state
                $('pill').dataset.state = state || ''
                $('pill').textContent = stateLabel || ''
            },
            where: (url) => { site = url },
            cardHeight: (h) => { cardHeight = h; size() },
            edited,
            context: host.capabilities.updateModelContext ? tellContext : undefined,
        },
    })
    load()
}

// ---- the user's edits: Send, and where they are for the chat's agent
function edited({files, additions, deletions}) {
    const b = $('send')
    b.hidden = !files || !host.capabilities.message
    b.disabled = false
    $('send-text').textContent = sendLabel()
    b.title = `Tell the chat about your edits: ${files} ${files === 1 ? 'file' : 'files'}, +${additions} −${deletions}`
}

const sendLabel = () => /claude/i.test(host.info.name || '') ? 'Send to Claude' : 'Send to chat'

async function sendEdits() {
    const b = $('send')
    if (!viewer || b.disabled) return
    b.disabled = true
    const text = await viewer.editsMessage(MESSAGE_MAX)
    if (!text) return
    const r = await request('ui/message', {role: 'user', content: [{type: 'text', text}]}).catch((e) => ({isError: true, error: e}))
    if (r?.isError) {
        b.disabled = false
        $('send-text').textContent = 'Not sent'
        b.title = `The chat did not take the message${r.error?.message ? `: ${r.error.message}` : ''}. Tap to send it again.`
    } else {
        $('send-text').textContent = 'Sent'
        b.title = 'Sent to the chat: edit again to send more'
    }
}

function tellContext(text) {
    request('ui/update-model-context', {content: [{type: 'text', text}]}).catch(() => { /* the chat keeps what it had */ })
}

// ---- GitHub through jetdiff's server, with the connector's sign-in (a private repository)
const signedIn = () => opened?.github === true && !!host.capabilities.serverTools
const sign = () => ({in: signedIn(), can: opened?.github === false, app: opened?.githubApp})

/** One GET of GitHub's API through the server's app-only tool: {status, headers, body} (base64), or a TypeError. */
async function readGitHub(path, accept) {
    let timer
    const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new TypeError('GitHub did not answer through jetdiff')), GITHUB_MS) })
    try {
        const r = await Promise.race([request('tools/call', {name: GITHUB_TOOL, arguments: {path, accept}}), late])
        if (r?.isError || !r?.structuredContent) throw new TypeError(textOf(r || {}) || 'jetdiff could not read GitHub')
        return r.structuredContent
    } catch (e) {
        throw e instanceof TypeError ? e : new TypeError(e?.message || 'jetdiff could not read GitHub')
    } finally {
        clearTimeout(timer)
    }
}

// ---- the view's tools, for the chat's agent
let tools = null // the viewer's module, which has them
async function answerTools(m) {
    const reply = (result) => send({jsonrpc: '2.0', id: m.id, result})
    if (m.method === 'tools/list') {
        const mod = tools || await loading.catch(() => null)
        return reply({tools: mod ? mod.listTools(opened) : []})
    }
    const {name, arguments: args} = m.params || {}
    if (!tools?.listTools(opened).some((t) => t.name === name)) {
        return send({jsonrpc: '2.0', id: m.id, error: {code: -32602, message: `Unknown tool: ${name}`}})
    }
    if (!viewer) return reply({content: [{type: 'text', text: 'The jetdiff view has not loaded yet.'}], isError: true})
    let timer
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve({content: [{type: 'text', text: `The jetdiff view did not answer in ${TOOL_MS / 1000} s.`}], isError: true}), TOOL_MS) })
    const result = await Promise.race([tools.callTool(viewer, name, args || {}), late])
    clearTimeout(timer)
    reply(result)
}

async function load() {
    setState('loading')
    try {
        await viewer.load()
        setState('ready')
    } catch (e) {
        console.warn(e)
        const d = describe(e, opened.label, sign())
        showNotice('error', d.title, d.text, d.hint, d.retry)
    }
}

// ---- states
function setState(s) {
    mv.dataset.state = s
    $('notice').hidden = s !== 'notice'
    applyContext({})
}

const status = (text) => { $('status').textContent = text }

function showNotice(kind, title, text, hint, retry) {
    setState('notice')
    const n = $('notice')
    n.dataset.kind = kind
    $('notice-icon').innerHTML = ICONS[kind]
    $('notice-title').textContent = title
    $('notice-text').textContent = text
    $('notice-hint').textContent = hint || ''
    $('notice-hint').hidden = !hint
    $('notice-open').hidden = !opened
    $('notice-open').textContent = opened ? `Open on ${parseUrl(opened.url).host}` : ''
    $('notice-retry').hidden = !retry || !viewer
}

// ---- actions
function openLink(url) {
    request('ui/open-link', {url}).catch(() => { /* declined by the user, or the chat cannot open links */ })
}

$('send').addEventListener('click', sendEdits)
$('open').addEventListener('click', () => openLink(site || opened.url))
$('notice-open').addEventListener('click', () => openLink(site || opened.url))
$('notice-retry').addEventListener('click', () => viewer && load())
$('full').addEventListener('click', async () => {
    const want = host.context.displayMode === 'fullscreen' ? 'inline' : 'fullscreen'
    const r = await request('ui/request-display-mode', {mode: want}).catch(() => null)
    if (r?.mode) applyContext({displayMode: r.mode})
})

// ---- the outline jetdiff's layout shows while it loads
{
    const bars = (n, seed, marks) => Array.from({length: n}, (_, i) => `<div class="mv-sk-row${marks[i] ? ' ' + marks[i] : ''}"><span class="mv-sk-bar mv-sk-num"></span><span class="mv-sk-bar" style="width:${18 + (i * seed * 37) % 62}%"></span></div>`).join('')
    $('sk-tree').innerHTML = Array.from({length: 12}, (_, i) => `<div class="mv-sk-row" style="padding-left:${12 + (i % 3) * 12}px"><span class="mv-sk-bar" style="width:${40 + (i * 29) % 45}%"></span></div>`).join('')
    $('sk-left').innerHTML = bars(26, 3, {6: 'changed', 7: 'changed', 15: 'changed'})
    $('sk-right').innerHTML = bars(26, 3, {6: 'changed', 7: 'changed', 11: 'added', 12: 'added', 13: 'added', 15: 'changed'})
    $('sk-rows').innerHTML = Array.from({length: 5}, (_, i) => `<div class="mv-sk-row"><span class="mv-sk-bar" style="width:${30 + (i * 23) % 40}%"></span></div>`).join('')
}

// ---- the handshake
request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: {name: 'jetdiff', version: VERSION},
    appCapabilities: {availableDisplayModes: ['inline', 'fullscreen'], tools: {listChanged: true}},
}).then((r) => {
    host.capabilities = r.hostCapabilities || {}
    host.info = r.hostInfo || {}
    notify('ui/notifications/initialized')
    applyContext(r.hostContext || {})
}).catch(() => {
    showNotice('error', 'jetdiff could not start', 'The chat did not answer its handshake.')
})
window.addEventListener('resize', size)
