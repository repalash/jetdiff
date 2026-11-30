#!/usr/bin/env node
// Generates js/ide-themes.js: IntelliJ's own themes (Dark and Light of its New UI, and High Contrast) and VS Code's
// Dark Modern and Light Modern, read from their sources at the versions pinned below, in the shape of js/themes.js.
//   npm run ide-themes
//
// IntelliJ (JetBrains/intellij-community, Apache 2.0): the page's colors from its UI themes (themes/*.theme.json), the
// editor's, the diff's and the code's from the editor color schemes those themes name (XML), and the code's colors
// mapped to TextMate scopes as IntelliJ's own TextMate support maps them (its textmate plugin), then by the scopes of
// tools/scheme-scopes.mjs for what IntelliJ's own language support colors and its TextMate table does not name.
// VS Code (microsoft/vscode, MIT): the themes of its theme-defaults extension, with VS Code's default colors (its color
// registry) for what a theme leaves out, the diff's included, and the file status colors of its git extension.

import fs from 'node:fs'
import {SYNTAX} from './scheme-scopes.mjs'

const INTELLIJ = {repo: 'JetBrains/intellij-community', ref: 'idea/262.12573.58'} // IntelliJ IDEA 2026.2
const VSCODE = {repo: 'microsoft/vscode', ref: '1.148.0'}

const cache = new Map()
async function source(src, file) {
    const url = `https://raw.githubusercontent.com/${src.repo}/${src.ref}/${file}`
    if (!cache.has(url)) {
        cache.set(url, fetch(url).then((r) => {
            if (!r.ok) throw new Error(`${url}: ${r.status}`)
            return r.text()
        }))
    }
    return cache.get(url)
}

// ---- colors

const rgba = (h) => [1, 3, 5, 7].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255))
const toHex = (c) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('') + (c[3] === 255 ? '' : c[3].toString(16).padStart(2, '0'))

// a CSS color as the themes write it: #rgb, #rgba, #rrggbb, #rrggbbaa
function css(v) {
    if (v == null) return null
    const h = String(v).trim().toLowerCase().replace(/^#/, '')
    if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(h)) throw new Error('not a color: ' + v)
    const full = h.length <= 4 ? [...h].map((d) => d + d).join('') : h
    return toHex(rgba('#' + full))
}

// a color of an IntelliJ scheme: hex digits without '#', the leading zeros left out ("99" is #000099)
const ijHex = (v) => (v ? css(v.length > 6 ? v.padStart(8, '0') : v.padStart(6, '0')) : null)

// a translucent color painted over an opaque one
function over(c, bg) {
    if (!c || c.length === 7) return c
    const [a, b] = [rgba(c), rgba(bg)]
    const k = a[3] / 255
    return toHex([0, 1, 2].map((i) => Math.round(a[i] * k + b[i] * (1 - k))).concat(255))
}

// IntelliJ's ColorUtil.mix (MixedColorProducer): `balance` of the way from c1 to c2, per channel
function mix(c1, c2, balance) {
    const [a, b] = [rgba(c1), rgba(c2)]
    return toHex(a.map((v, i) => (v === b[i] ? v : v + Math.round(balance * (b[i] - v)))))
}

// VS Code's Color.transparent: the alpha multiplied
const transparent = (c, f) => (c ? toHex([...rgba(c).slice(0, 3), Math.round(rgba(c)[3] * f)]) : null)

// ---- IntelliJ: editor color schemes

const INHERITED = Symbol('inherited') // an attribute or color that a key's fallback (or the parent scheme) gives
const xmlAttrs = (s) => Object.fromEntries([...s.matchAll(/([\w.]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))

// the <option>s of an <attributes> block (or of an additional attributes file's <list>): name -> attributes
function readAttributes(block, into = new Map()) {
    for (const m of block.matchAll(/<option\s+([^>]*?)\s*(\/>|>([\s\S]*?)<\/option>)/g)) {
        const a = xmlAttrs(m[1])
        const value = m[3]?.match(/<value\s*\/>|<value>([\s\S]*?)<\/value>/)
        if (value) {
            const v = {}
            for (const o of (value[1] || '').matchAll(/<option\s+([^>]*?)\s*\/>/g)) {
                const oa = xmlAttrs(o[1])
                if ('value' in oa) v[oa.name] = oa.value
            }
            into.set(a.name, v)
        } else if (a.baseAttributes) into.set(a.name, INHERITED)
    }
    return into
}

function readScheme(xml) {
    const head = xmlAttrs(xml.match(/<scheme\s([^>]*)>/)[1])
    const colors = new Map()
    for (const m of (xml.match(/<colors>([\s\S]*?)<\/colors>/)?.[1] || '').matchAll(/<option\s+([^>]*?)\s*\/>/g)) {
        const a = xmlAttrs(m[1])
        colors.set(a.name, a.value ? ijHex(a.value) : a.baseAttributes ? INHERITED : null)
    }
    const attributes = readAttributes(xml.match(/<attributes>([\s\S]*?)<\/attributes>/)?.[1] || '')
    return {name: head.name, parentName: head.default_scheme === 'true' ? null : head.parent_scheme, colors, attributes, parent: null}
}

// TextAttributesKey fallbacks, as createTextAttributesKey("NAME", FALLBACK) declares them in IntelliJ's sources (the
// first file DefaultLanguageHighlighterColors, which the others name): {fallback: name -> name, dlhc: constant -> name}
function readFallbacks([dlhcJava, ...others]) {
    const fallback = new Map()
    let dlhc
    for (const java of [dlhcJava, ...others]) {
        const names = new Map()
        const decl = /TextAttributesKey\s+(\w+)\s*=\s*(?:TextAttributesKey\.)?createTextAttributesKey\(\s*"([^"]+)"\s*(?:,\s*([\w.]+))?\s*\)/g
        for (const m of java.matchAll(decl)) {
            names.set(m[1], m[2])
            if (!m[3]) continue
            const [cls, c] = m[3].includes('.') ? m[3].split('.') : [null, m[3]]
            // the other classes' keys (HighlighterColors.TEXT) are named as their constants
            fallback.set(m[2], !cls ? names.get(c) : cls === 'DefaultLanguageHighlighterColors' ? dlhc.get(c) : c)
        }
        dlhc ??= names
    }
    return {fallback, dlhc}
}

// EditorColorsSchemeImpl.getAttributes and DefaultColorsScheme.getAttributes: the key's own attributes in the scheme,
// else its fallback key's (and theirs) in the same scheme, else the parent scheme's; null when no scheme has them
function attributesOf(scheme, key, fb) {
    const own = scheme.attributes.get(key)
    if (own && own !== INHERITED) return own
    if (fb.has(key)) {
        for (let cur = fb.get(key); cur;) {
            const a = scheme.attributes.get(cur), next = fb.get(cur)
            if (a && (a !== INHERITED || !next)) return a === INHERITED ? {} : a
            cur = next
        }
    }
    return scheme.parent ? attributesOf(scheme.parent, key, fb) : own === INHERITED ? {} : null
}

function colorOf(scheme, key) {
    const own = scheme.colors.get(key)
    if (own === null) return null
    if (own && own !== INHERITED) return own
    return scheme.parent ? colorOf(scheme.parent, key) : null
}

// ---- IntelliJ: UI themes

// a UI theme's keys, flattened ("ActionButton": {"hoverBackground"} -> "ActionButton.hoverBackground"); "*" holds the
// wildcards (a property for every key that ends with it); an OS-dependent value is its default
function readUiTheme(json) {
    const exact = new Map(), wild = new Map()
    const walk = (o, prefix) => {
        for (const [k, v] of Object.entries(o)) {
            const key = prefix ? `${prefix}.${k}` : k
            if (v && typeof v === 'object' && Object.keys(v).some((x) => x.startsWith('os.'))) exact.set(key, v['os.default'])
            else if (v && typeof v === 'object') walk(v, key)
            else exact.set(key, v)
        }
    }
    const {'*': star = {}, ...rest} = json.ui || {}
    for (const [k, v] of Object.entries(star)) wild.set(k, typeof v === 'object' ? v['os.default'] : v)
    walk(rest, '')
    return {name: json.name, dark: json.dark, parentName: json.parentTheme, editorScheme: json.editorScheme, exact, wild, colors: json.colors || {}}
}

// a key's color as IntelliJ applies a theme over its parent's: the theme's own key, else its wildcard, else the parent's;
// a named color resolved through the palettes ("colors") of the theme and its parents
function uiColor(chain, key) {
    const prop = key.slice(key.lastIndexOf('.') + 1)
    let v
    for (const t of chain) {
        v = t.exact.has(key) ? t.exact.get(key) : t.wild.get(prop)
        if (v !== undefined) break
    }
    for (let i = 0; typeof v === 'string' && !v.startsWith('#'); i++) {
        const named = chain.find((t) => v in t.colors)
        if (!named || i > 8) throw new Error(`${chain[0].name}: ${key} is ${v}, which no palette names`)
        v = named.colors[v]
    }
    if (v === undefined) throw new Error(`${chain[0].name}: no ${key}`)
    return css(v)
}

// jetdiff's page colors, by the names applyThemeCss (js/editor.js) reads them by (Material Theme UI's palette)
const IJ_UI = {
    bg: 'ToolWindow.background', // --bg: the page, its panels
    cs: 'StatusBar.background', // --bg2: the status bar
    button: 'ActionButton.hoverBackground', // --bg-hover
    table: 'Tree.selectionBackground', // --bg-sel-focus: the selected row
    border: 'Borders.color', // --border
    hl: 'Popup.borderColor', // --border2: the borders of popups and dialogs
    on: 'ActionButton.pressedBackground', // --bg-on: a toggled button
    second: 'Popup.background', // --popup, --bg-tab
    selBg: 'List.selectionBackground', // --popup-sel
    fg: 'Label.foreground', // --fg, --icon
    white: 'Tree.selectionForeground', // --fg-strong
    text: 'Label.infoForeground', // --fg-dim, --icon-dim
    dis: 'Label.disabledForeground', // --fg-faint
    accent: 'Button.default.startBackground', // --accent
    red: 'Label.errorForeground', // --danger
    // High Contrast marks a hovered and a pressed button with a border, its background unchanged
    hoverBorder: 'ActionButton.hoverBorderColor', // --hover-border
    onBorder: 'ActionButton.pressedBorderColor', // --on-border
}
// colors drawn over others as they are (a transparent border is none); the rest are flattened onto --bg
const BORDERS = new Set(['hoverBorder', 'onBorder'])

// ---- IntelliJ: TextMate scopes

// IntelliJ's TextMate support (TextMateDefaultColorsProvider, TextMateTheme): scope selector -> attributes key, or a
// font style of its own for markup
async function readTextMateMapping() {
    const dir = 'plugins/textmate/src/org/jetbrains/plugins/textmate/language/syntax/highlighting/'
    const provider = await source(INTELLIJ, dir + 'TextMateDefaultColorsProvider.java')
    const theme = await source(INTELLIJ, dir + 'TextMateTheme.java')
    const styles = {}
    for (const m of provider.matchAll(/TextAttributesKey (\w+) = TextAttributesKey\.createTextAttributesKey\(\s*"[^"]+",\s*new TextAttributes\(([^)]*)\)\)/g)) {
        const a = m[2]
        styles[m[1]] = [a.includes('Font.BOLD') && 'bold', a.includes('Font.ITALIC') && 'italic', a.includes('UNDERSCORE') && 'underline'].filter(Boolean).join(' ')
    }
    const key = (expr) => expr.slice(expr.lastIndexOf('.') + 1)
    const defaults = [...provider.matchAll(/Map\.entry\(\s*"([^"]+)"\s*,\s*([\w.]+)\s*\)/g)].map((m) =>
        m[2] in styles ? {scope: m[1], style: styles[m[2]]} : {scope: m[1], key: key(m[2]), dlhc: m[2].startsWith('DefaultLanguageHighlighterColors.')})
    const block = (name) => theme.slice(theme.indexOf(name + ' = new HashMap'), theme.indexOf('}};', theme.indexOf(name + ' = new HashMap')))
    const puts = (b) => [...b.matchAll(/put\(\s*"([^"]+)"\s*,\s*(?:"([^"]+)"|([\w.]+))\s*\)/g)]
    // by DefaultLanguageHighlighterColors' constants, and by key names
    const extKeys = puts(block('EXTENSIONS_KEY_MAPPING')).map((m) => ({scope: m[1], key: key(m[3]), dlhc: true}))
    const extNames = puts(block('EXTENSIONS_MAPPING')).map((m) => ({scope: m[1], key: m[2], ext: true}))
    if (defaults.length < 30 || extKeys.length < 10 || extNames.length < 100) throw new Error('TextMate mapping not read')
    return [...defaults, ...extKeys, ...extNames]
}

function fontStyle(a) {
    const t = +(a.FONT_TYPE || 0)
    return [t & 2 ? 'italic' : '', t & 1 ? 'bold' : ''].filter(Boolean).join(' ')
}

// The TextMate rules of a scheme: IntelliJ's own mapping, the language keys of its extensions only where the scheme has
// them (else IntelliJ's broader rule colors the scope, as a scheme without the language's colors leaves it to the
// defaults), then SYNTAX for the scopes neither names
function textMateRules(scheme, fb, mapping, dlhcNames, textFg) {
    const rules = [], named = new Set()
    const fg = (a) => ijHex(a.FOREGROUND) || textFg
    for (const m of mapping) {
        named.add(m.scope)
        if (m.style !== undefined) { rules.push({scope: m.scope, settings: {fontStyle: m.style}}); continue }
        const name = m.dlhc ? dlhcNames.get(m.key) || m.key : m.key
        const a = attributesOf(scheme, name, fb)
        if (!a && m.ext) { named.delete(m.scope); continue }
        rules.push({scope: m.scope, settings: {foreground: a ? fg(a) : textFg, fontStyle: a ? fontStyle(a) : ''}})
    }
    for (const [names, scopes] of SYNTAX) {
        const rest = scopes.filter((s) => !named.has(s))
        const a = names.map((n) => attributesOf(scheme, n, fb)).find(Boolean)
        if (!rest.length || !a) continue
        rules.push({scope: rest, settings: {foreground: fg(a), fontStyle: fontStyle(a)}})
    }
    return rules
}

async function intellijThemes() {
    const res = 'platform/platform-resources/src/'
    const UI = {Dark: 'themes/expUI/expUI_dark.theme.json', Light: 'themes/expUI/expUI_light.theme.json', 'High Contrast': 'themes/HighContrast.theme.json',
        Darcula: 'themes/darcula.theme.json', IntelliJ: 'themes/intellijlaf.theme.json'}
    const SCHEMES = {Dark: 'themes/expUI/expUI_darkScheme.xml', Light: 'themes/expUI/expUI_lightScheme.xml', 'High contrast': 'themes/highContrastScheme.xml'}
    // the languages' attributes that plugins add to the bundled schemes (additionalTextAttributes in their plugin.xml)
    const ADDITIONAL = {
        Darcula: ['xml/xml-ui-common/resources/colorSchemes/XmlDarcula.xml', 'plugins/yaml/backend/resources/colorSchemes/YAMLDarcula.xml'],
        Default: ['plugins/yaml/backend/resources/colorSchemes/YAMLDefault.xml'],
        'High contrast': ['xml/xml-ui-common/resources/colorSchemes/XmlHighContrast.xml'],
    }
    const uiTheme = async (name) => readUiTheme(JSON.parse(await source(INTELLIJ, res + UI[name])))
    const schemes = new Map()
    for (const xml of (await source(INTELLIJ, res + 'DefaultColorSchemesManager.xml')).match(/<scheme\s[\s\S]*?<\/scheme>/g)) {
        const s = readScheme(xml)
        schemes.set(s.name, s)
    }
    for (const [name, file] of Object.entries(SCHEMES)) schemes.set(name, readScheme(await source(INTELLIJ, res + file)))
    for (const [name, files] of Object.entries(ADDITIONAL)) {
        const s = schemes.get(name)
        for (const f of files) for (const [k, v] of readAttributes(await source(INTELLIJ, f))) if (!s.attributes.has(k)) s.attributes.set(k, v)
    }
    for (const s of schemes.values()) s.parent = s.parentName ? schemes.get(s.parentName) : null
    const {fallback: fb, dlhc} = readFallbacks([
        await source(INTELLIJ, 'platform/core-api/src/com/intellij/openapi/editor/DefaultLanguageHighlighterColors.java'),
        await source(INTELLIJ, 'xml/xml-psi-impl/src/com/intellij/openapi/editor/XmlHighlighterColors.java'),
    ])
    const mapping = await readTextMateMapping()

    const themes = []
    for (const name of ['Dark', 'Light', 'High Contrast']) {
        const chain = [await uiTheme(name)]
        while (chain.at(-1).parentName) chain.push(await uiTheme(chain.at(-1).parentName))
        const t = chain[0]
        const scheme = schemes.get(t.editorScheme)
        if (!scheme) throw new Error(`${name}: no scheme ${t.editorScheme}`)
        const attr = (k) => attributesOf(scheme, k, fb) || {}
        const color = (k) => colorOf(scheme, k)
        const text = attr('TEXT')
        const bg = ijHex(text.BACKGROUND), fg = ijHex(text.FOREGROUND)
        // the New UI's gutter (EditorGutterColor): its own color, else the editor's
        const gutter = color('EDITOR_GUTTER_BACKGROUND') || bg
        const ui = {}
        for (const [k, key] of Object.entries(IJ_UI)) ui[k] = uiColor(chain, key)
        for (const k of Object.keys(ui)) {
            if (BORDERS.has(k)) { if (rgba(ui[k])[3] === 0) delete ui[k] } else if (k !== 'bg') ui[k] = over(ui[k], ui.bg)
        }
        ui.blue = color('FILESTATUS_RENAMED') // --renamed
        const diff = (k) => {
            const a = attr(k), c = ijHex(a.BACKGROUND)
            // TextDiffTypeFactory: a block with changed words inside is painted in the "ignored" color, its words in full
            return {full: c, ignored: ijHex(a.FOREGROUND) || mix(c, bg, 0.6), ruler: ijHex(a.ERROR_STRIPE_COLOR)}
        }
        const mod = diff('DIFF_MODIFIED'), ins = diff('DIFF_INSERTED'), del = diff('DIFF_DELETED')
        themes.push({
            id: 'intellij-' + name.toLowerCase().replace(/\s+/g, '-'),
            name: t.name,
            title: `IntelliJ ${t.name}`,
            group: 'IntelliJ',
            dark: !!t.dark,
            ui,
            editor: {
                bg, fg,
                gutter,
                lineNumber: color('LINE_NUMBERS_COLOR'),
                lineNumberCaret: color('LINE_NUMBER_ON_CARET_ROW_COLOR'),
                selection: color('SELECTION_BACKGROUND'),
                caret: color('CARET_COLOR'),
                caretRow: color('CARET_ROW_COLOR'),
                indentGuide: color('INDENT_GUIDE'),
                separator: color('TEARLINE_COLOR'),
                // deprecated in IntelliJ (DiffLineSeparatorRenderer): without it the folded lines show on the gutter's color
                collapsed: color('DIFF_SEPARATORS_BACKGROUND') || gutter,
            },
            status: {added: color('FILESTATUS_ADDED'), modified: color('FILESTATUS_MODIFIED'), deleted: color('FILESTATUS_DELETED'), renamed: color('FILESTATUS_RENAMED')},
            diff: {
                modified: mod.ignored, modifiedWord: mod.full, inserted: ins.full, insertedWord: ins.full, deleted: del.full, deletedWord: del.full,
                modifiedRuler: mod.ruler, insertedRuler: ins.ruler, deletedRuler: del.ruler,
            },
            tokens: textMateRules(scheme, fb, mapping, dlhc, fg),
        })
    }
    return themes
}

// ---- VS Code

// VS Code's theme files are JSON with comments and trailing commas
function jsonc(text) {
    let out = ''
    for (let i = 0; i < text.length; i++) {
        const c = text[i]
        if (c === '"') {
            const end = text.indexOf('"', i + 1) // no escaped quotes in these files' strings
            out += text.slice(i, end + 1)
            i = end
        } else if (c === '/' && text[i + 1] === '/') i = text.indexOf('\n', i) - 1
        else if (c === '/' && text[i + 1] === '*') i = text.indexOf('*/', i) + 1
        else out += c
    }
    return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}

async function vscodeThemeFile(file) {
    const t = jsonc(await source(VSCODE, 'extensions/theme-defaults/themes/' + file))
    if (!t.include) return {colors: t.colors || {}, tokenColors: t.tokenColors || []}
    const base = await vscodeThemeFile(t.include.replace(/^\.\//, ''))
    return {colors: {...base.colors, ...t.colors}, tokenColors: [...base.tokenColors, ...(t.tokenColors || [])]}
}

// The color registry: registerColor('id', defaults, ...) -> the defaults' source text, by id and by the constant that
// holds it; and the plain Color constants the defaults name
async function readRegistry() {
    const files = ['src/vs/platform/theme/common/colors/baseColors.ts', 'src/vs/platform/theme/common/colors/editorColors.ts',
        'src/vs/platform/theme/common/colors/inputColors.ts', 'src/vs/platform/theme/common/colors/listColors.ts',
        'src/vs/platform/theme/common/colors/menuColors.ts',
        'src/vs/platform/theme/common/colors/miscColors.ts', 'src/vs/editor/common/core/editorColorRegistry.ts',
        'src/vs/workbench/common/theme.ts']
    const byId = new Map(), constants = new Map()
    for (const f of files) {
        const ts = await source(VSCODE, f)
        for (let i = ts.indexOf('registerColor('); i >= 0; i = ts.indexOf('registerColor(', i + 1)) {
            const args = splitTop(balanced(ts, i + 'registerColor'.length))
            const id = args[0].match(/^'([^']+)'$/)?.[1]
            if (!id) continue
            byId.set(id, args[1])
            const c = ts.slice(Math.max(0, i - 120), i).match(/const\s+(\w+)\s*=\s*$/)
            if (c) constants.set(c[1], `'${id}'`)
        }
        for (const m of ts.matchAll(/const\s+(\w+)\s*=\s*(new Color\(new RGBA\([^)]*\)\))/g)) constants.set(m[1], m[2])
    }
    return {byId, constants}
}

// the text inside the parentheses that start at `i`
function balanced(s, i) {
    let depth = 0
    for (let j = i; j < s.length; j++) {
        if (s[j] === '(' || s[j] === '{' || s[j] === '[') depth++
        else if (s[j] === ')' || s[j] === '}' || s[j] === ']') { if (--depth === 0) return s.slice(i + 1, j) }
        else if (s[j] === "'" || s[j] === '"' || s[j] === '`') j = s.indexOf(s[j], j + 1)
    }
    throw new Error('unbalanced at ' + i)
}

function splitTop(s) {
    const out = []
    let depth = 0, start = 0
    for (let j = 0; j < s.length; j++) {
        const c = s[j]
        if ('({['.includes(c)) depth++
        else if (')}]'.includes(c)) depth--
        else if (c === "'" || c === '"' || c === '`') j = s.indexOf(c, j + 1)
        else if (c === ',' && depth === 0) { out.push(s.slice(start, j).trim()); start = j + 1 }
    }
    out.push(s.slice(start).trim())
    return out.filter(Boolean)
}

// A theme's color: its own, else the registry's default for a dark or light theme, as VS Code resolves it
function vscodeColors(theme, registry, dark) {
    const mode = dark ? 'dark' : 'light'
    const memo = new Map()
    const get = (id) => {
        if (!memo.has(id)) {
            const own = theme.colors[id]
            if (own !== undefined) memo.set(id, css(own))
            else if (registry.byId.has(id)) memo.set(id, evaluate(registry.byId.get(id)))
            else throw new Error(`no color ${id}`)
        }
        return memo.get(id)
    }
    const evaluate = (expr) => {
        expr = expr.trim()
        let m
        if (expr === 'null') return null
        if ((m = expr.match(/^'([^']*)'$/))) return m[1].startsWith('#') ? css(m[1]) : get(m[1])
        if (expr.startsWith('{')) {
            const entries = Object.fromEntries(splitTop(expr.slice(1, -1)).map((e) => [e.slice(0, e.indexOf(':')).trim(), e.slice(e.indexOf(':') + 1)]))
            if (!(mode in entries)) throw new Error('no default for ' + mode + ': ' + expr)
            return evaluate(entries[mode])
        }
        if ((m = expr.match(/^(.*)\.transparent\(([\d.]+)\)$/))) return transparent(evaluate(m[1]), +m[2])
        if ((m = expr.match(/^transparent\((.*),\s*([\d.]+)\)$/))) return transparent(evaluate(m[1]), +m[2])
        if ((m = expr.match(/^Color\.(white|black)$/))) return m[1] === 'white' ? '#ffffff' : '#000000'
        if ((m = expr.match(/^Color\.fromHex\('([^']+)'\)$/))) return css(m[1])
        if ((m = expr.match(/^new Color\(new RGBA\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)\)$/)))
            return toHex([+m[1], +m[2], +m[3], Math.round((m[4] === undefined ? 1 : +m[4]) * 255)])
        if (/^\w+$/.test(expr) && registry.constants.has(expr)) return evaluate(registry.constants.get(expr))
        throw new Error('cannot evaluate ' + expr)
    }
    return get
}

const VS_UI = {
    bg: 'sideBar.background', // --bg
    cs: 'statusBar.background', // --bg2
    button: 'toolbar.hoverBackground', // --bg-hover
    table: 'list.activeSelectionBackground', // --bg-sel-focus
    border: 'sideBar.border', // --border
    hl: 'menu.border', // --border2
    on: 'actionBar.toggledBackground', // --bg-on
    second: 'menu.background', // --popup, --bg-tab
    selBg: 'list.activeSelectionBackground', // --popup-sel
    fg: 'foreground', // --fg, --icon
    white: 'tab.activeForeground', // --fg-strong
    text: 'descriptionForeground', // --fg-dim, --icon-dim
    dis: 'disabledForeground', // --fg-faint
    accent: 'button.background', // --accent
    red: 'errorForeground', // --danger
}

async function vscodeThemes() {
    const labels = jsonc(await source(VSCODE, 'extensions/theme-defaults/package.nls.json'))
    const git = JSON.parse(await source(VSCODE, 'extensions/git/package.json')).contributes.colors
    const registry = await readRegistry()
    const themes = []
    for (const [file, label, dark] of [['dark_modern.json', 'darkModernThemeLabel', true], ['light_modern.json', 'lightModernThemeLabel', false]]) {
        const theme = await vscodeThemeFile(file)
        const c = vscodeColors(theme, registry, dark)
        const gitColor = (id) => css(git.find((x) => x.id === id).defaults[dark ? 'dark' : 'light'])
        const bg = c('editor.background')
        const ui = {}
        for (const [k, id] of Object.entries(VS_UI)) ui[k] = c(id)
        for (const k of Object.keys(ui)) if (k !== 'bg') ui[k] = over(ui[k], ui.bg)
        ui.blue = gitColor('gitDecoration.renamedResourceForeground') // --renamed
        // the diff editor paints a change's words over its lines; a modified block is removed lines on the left and
        // inserted ones on the right (VS Code has no color for it: `modified` null)
        const ins = over(c('diffEditor.insertedLineBackground'), bg), del = over(c('diffEditor.removedLineBackground'), bg)
        // the overview ruler (OverviewRulerFeature): its own color, else the words' twice as opaque
        const ruler = (own, words) => over(c(own) || transparent(c(words), 2), bg)
        const name = labels[label]
        themes.push({
            id: 'vscode-' + name.toLowerCase().replace(/\s+/g, '-'),
            name,
            title: `VS Code ${name}`,
            group: 'VS Code',
            dark,
            ui,
            editor: {
                bg, fg: c('editor.foreground'),
                gutter: over(c('editorGutter.background'), bg),
                lineNumber: over(c('editorLineNumber.foreground'), bg),
                lineNumberCaret: over(c('editorLineNumber.activeForeground'), bg),
                selection: over(c('editor.selectionBackground'), bg),
                caret: c('editorCursor.foreground'),
                // VS Code draws the caret's line as a border (editor.lineHighlightBackground is not set)
                caretRow: over(c('editor.lineHighlightBackground') || c('editor.lineHighlightBorder'), bg),
                indentGuide: over(c('editorIndentGuide.background1'), bg),
                separator: over(c('editorGroup.border'), bg),
                collapsed: over(c('diffEditor.unchangedRegionBackground'), bg),
            },
            status: {
                added: gitColor('gitDecoration.addedResourceForeground'), modified: gitColor('gitDecoration.modifiedResourceForeground'),
                deleted: gitColor('gitDecoration.deletedResourceForeground'), renamed: gitColor('gitDecoration.renamedResourceForeground'),
            },
            diff: {
                modified: null, modifiedWord: null,
                inserted: ins, insertedWord: over(c('diffEditor.insertedTextBackground'), ins),
                deleted: del, deletedWord: over(c('diffEditor.removedTextBackground'), del),
                modifiedRuler: null,
                insertedRuler: ruler('diffEditorOverview.insertedForeground', 'diffEditor.insertedTextBackground'),
                deletedRuler: ruler('diffEditorOverview.removedForeground', 'diffEditor.removedTextBackground'),
            },
            tokens: theme.tokenColors.map(({scope, settings}) => ({scope, settings})),
        })
    }
    return themes
}

const themes = [...await intellijThemes(), ...await vscodeThemes()]
for (const t of themes) {
    for (const [group, colors] of Object.entries({ui: t.ui, editor: t.editor, status: t.status}))
        for (const [k, v] of Object.entries(colors)) if (!v && !BORDERS.has(k)) throw new Error(`${t.title}: no ${group}.${k}`)
}

const out = `// Generated by tools/ide-themes.mjs (npm run ide-themes). Do not edit by hand.
//
// IntelliJ's themes (intellij-*): from ${INTELLIJ.repo} at ${INTELLIJ.ref} (https://github.com/${INTELLIJ.repo}),
// under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0). Copyright 2000-2026 JetBrains
// s.r.o. and contributors. Its colors are converted to this file's shape, its scheme's attributes to TextMate rules.
//
// VS Code's themes (vscode-*): from ${VSCODE.repo} at ${VSCODE.ref} (https://github.com/${VSCODE.repo}), under the MIT
// License. Copyright (c) 2015 - present Microsoft Corporation. Permission is hereby granted, free of charge, to any
// person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software
// without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions: The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
// EXPRESS OR IMPLIED.

export const THEMES = [
${themes.map((t) => JSON.stringify(t)).join(',\n')},
]
`
fs.writeFileSync(new URL('../js/ide-themes.js', import.meta.url), out)
console.log(themes.map((t) => `${t.title}: bg ${t.editor.bg} fg ${t.editor.fg}, diff ${t.diff.modifiedWord} ${t.diff.inserted} ${t.diff.deleted}, ${t.tokens.length} syntax rules`).join('\n'))
