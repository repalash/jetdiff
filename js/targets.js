// What a link names: GitHub's URLs (a pull request, commit, compare, tree, blob or repository), `owner/repo#12`, and the
// page's own parameters (?pr=, ?commit=, ?compare=, ?branch=, ?repo=, ?folder=). No browser API: the Worker reads links
// with it too (the MCP server, worker/mcp.js).
import {shortSha} from './util.js'

/**
 * A target from a GitHub pull request, commit, compare, tree or blob URL, or from `o/r#12` or `o/r/12`; else null. A tree
 * or blob URL gives a branch target still to resolve (`spec`: the branch and the path, as one; resolveBranchSpec).
 */
export function parseTarget(input) {
    let s = (input || '').trim()
    // a file's raw text names the file at its branch, as its blob does
    s = s.replace(/^(?:https?:\/\/)?raw\.githubusercontent\.com\/([^/\s]+)\/([^/\s]+)\/(?:refs\/(?:heads|tags)\/)?/i, 'https://github.com/$1/$2/blob/')
    if (/github\.com\//i.test(s)) s = s.replace(/[?#].*$/, '')
    const sha = '[0-9a-f]{7,40}'
    // a commit of the pull request, or (Files changed) a range of its commits
    let m = s.match(new RegExp(`github\\.com/([^/\\s]+)/([^/\\s]+)/pull/(\\d+)(?:/commits/(${sha})|/(?:files|changes)/(${sha}(?:\\.{2,3}${sha})?))?`, 'i'))
    if (m) return {type: 'pr', owner: m[1], repo: m[2], number: +m[3], commit: m[4] || m[5]}
    m = s.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/commit\/([0-9a-f]{7,40})/i)
    if (m) return {type: 'commit', owner: m[1], repo: m[2], sha: m[3]}
    m = s.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/compare\/(.+?)(\.{2,3})(.+)$/i)
    if (m) return compareTarget(m[1], m[2], decodeURIComponent(m[3]), m[4], decodeURIComponent(m[5]))
    // GitHub's other pages of a file (its editor, blame, raw text, deletion) name it as its blob does; New File, a folder
    m = s.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/(tree|blob|edit|blame|raw|delete|new)\/(.+?)\/?$/i)
    if (m) {
        const spec = m[4].split('/').map((p) => { try { return decodeURIComponent(p) } catch { return p } }).join('/')
        const page = m[3].toLowerCase()
        return {type: 'branch', owner: m[1], repo: m[2], spec, kind: page === 'tree' || page === 'new' ? 'tree' : 'blob'}
    }
    // a repository: its default branch, as GitHub shows it
    m = s.match(/github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i) || s.match(/^([\w.-]+)\/([\w.-]+)$/)
    if (m && OWNER.test(m[1]) && REPO.test(m[2])) return {type: 'branch', owner: m[1], repo: m[2], kind: 'repo'}
    m = s.match(/^([\w.-]+)\/([\w.-]+)(?:#|\/pull\/|\/)(\d+)$/)
    if (m) return {type: 'pr', owner: m[1], repo: m[2], number: +m[3]}
    return null
}

export function targetToParams(t) {
    const p = new URLSearchParams()
    if (t.type === 'pr') {
        p.set('pr', `${t.owner}/${t.repo}/${t.number}`)
        if (t.commit) p.set('commit', t.commit)
    } else if (t.type === 'commit') p.set('commit', `${t.owner}/${t.repo}/${t.sha}`)
    else if (t.type === 'compare') p.set('compare', `${t.owner}/${t.repo}/${t.base}${compareDots(t)}${t.head}`)
    else if (t.kind === 'repo') p.set('repo', `${t.owner}/${t.repo}`)
    else if (t.type === 'branch') p.set(t.spec ? t.kind : 'branch', `${t.owner}/${t.repo}/${t.spec || t.branch}`)
    else if (t.type === 'folder') {
        p.set('folder', t.name)
        if (t.with) p.set('with', t.with)
    }
    return p
}

/** A compare target; `dots` '..' compares the two tips directly, '...' (the default) from where head branched off base. */
function compareTarget(owner, repo, base, dots, head) {
    return {type: 'compare', owner, repo, base, head, ...(dots === '..' && {dots})}
}

export const compareDots = (t) => t.dots === '..' ? '..' : '...'

// what the page's parameters take: GitHub's owner and repository names (an owner of an enterprise has a `_` in its name),
// a pull request's number, a commit's sha (7 to 40 hex digits), or a range of them
const OWNER = /^[A-Za-z0-9][\w-]*$/
const REPO = /^(?!\.\.?$)[\w.-]+$/
const NUMBER = /^[1-9]\d{0,9}$/
const SHA = /^[0-9a-f]{7,40}$/i
const COMMITS = /^[0-9a-f]{7,40}(?:\.{2,3}[0-9a-f]{7,40})?$/i
const COMPARE = /^([^/]+)\/([^/]+)\/(\S+?)(\.{2,3})(\S+)$/
// a branch name as git allows it (check-ref-format), mostly: no spaces or control characters, ~ ^ : ? * [ \, `..`, `@{`,
// empty parts, or a part that starts with a dot or ends with .lock
const BRANCH = /^(?!.*(?:\.\.|@\{|\/\/|\/\.|\.lock(?:\/|$)))(?!\.|\/)[^\s\x00-\x1f\x7f~^:?*[\\]+(?<![/.])$/
export const isBranchName = (s) => BRANCH.test(s || '') && s !== '@'

/** `owner/repo/rest`, a trailing slash aside: [owner, repo, rest], or null when the names are not GitHub's. */
function repoPath(v) {
    const [owner, repo, ...rest] = v.replace(/\/$/, '').split('/')
    return OWNER.test(owner) && REPO.test(repo || '') ? [owner, repo, rest.join('/')] : null
}

/**
 * The target the page's parameters name (`pr`, `commit`, `compare`, `branch`, or `tree` and `blob`, a GitHub path's
 * branch and path still to resolve), or null; targetParamsError says why not.
 */
export function paramsToTarget(params) {
    const pr = params.get('pr')
    if (pr) {
        const [owner, repo, number] = repoPath(pr) || []
        const commit = params.get('commit')
        if (NUMBER.test(number || '') && (!commit || COMMITS.test(commit))) return {type: 'pr', owner, repo, number: +number, commit: commit || undefined}
        return null
    }
    const commit = params.get('commit')
    if (commit) {
        const [owner, repo, sha] = repoPath(commit) || []
        return SHA.test(sha || '') ? {type: 'commit', owner, repo, sha} : null
    }
    const compare = params.get('compare')
    if (compare) {
        const m = compare.match(COMPARE)
        return m && OWNER.test(m[1]) && REPO.test(m[2]) ? compareTarget(m[1], m[2], m[3], m[4], m[5]) : null
    }
    const branch = params.get('branch')
    if (branch) {
        const [owner, repo, name] = repoPath(branch) || []
        return isBranchName(name) ? {type: 'branch', owner, repo, branch: name} : null
    }
    for (const kind of ['tree', 'blob']) {
        const v = params.get(kind)
        if (!v) continue
        const [owner, repo, spec] = repoPath(v) || []
        return spec ? {type: 'branch', owner, repo, spec, kind} : null
    }
    const r = params.get('repo')
    if (r) {
        const [owner, repo, rest] = repoPath(r) || []
        return owner && !rest ? {type: 'branch', owner, repo, kind: 'repo'} : null
    }
    // a local folder (`with`: compared with another): only this tab has it, by its name
    const folder = params.get('folder'), other = params.get('with')
    if (folder) return FOLDER_NAME.test(folder) && (!other || FOLDER_NAME.test(other)) ? {type: 'folder', name: folder, ...other && {with: other}} : null
    return null
}

const FOLDER_NAME = /^[^/\\\x00-\x1f]{1,255}$/

/** Why the page's parameters open nothing, when they name a pull request, a commit or a compare that is not one; else ''. */
export function targetParamsError(params) {
    if (paramsToTarget(params)) return ''
    const pr = params.get('pr'), commit = params.get('commit'), compare = params.get('compare')
    if (pr) {
        const [, , number] = repoPath(pr) || []
        return NUMBER.test(number || '') ? `commit=${commit} is not a commit of the pull request: it takes a commit's sha, or a range of them (sha1..sha2)`
            : `?pr=${pr} is not a pull request: it takes owner/repo/number, as in ?pr=owner/repo/123`
    }
    if (commit) return `?commit=${commit} is not a commit: it takes owner/repo/sha, the sha 7 to 40 hex digits`
    if (compare) return `?compare=${compare} is not a compare: it takes owner/repo/base...head (or base..head to compare the two tips)`
    const branch = params.get('branch')
    if (branch) return `?branch=${branch} is not a branch: it takes owner/repo/name, as in ?branch=owner/repo/main`
    for (const kind of ['tree', 'blob']) {
        if (params.get(kind)) return `?${kind}=${params.get(kind)} is not a GitHub path: it takes owner/repo/branch${kind === 'tree' ? '[/folder]' : '/file'}`
    }
    if (params.get('repo')) return `?repo=${params.get('repo')} is not a repository: it takes owner/repo`
    if (params.get('folder')) return `?folder=${params.get('folder')} is not a folder's name: it takes a name without slashes`
    return ''
}

/** A target's name, short: `o/r#12`, `o/r@1a2b3c4d`, `o/r main...dev`, `o/r:branch`, `o/r`, a folder's name. */
export function labelForTarget(t) {
    const repo = `${t.owner}/${t.repo}`
    if (t.type === 'pr') return `${repo}#${t.number}`
    if (t.type === 'folder') return t.with ? `${t.name} ↔ ${t.with}` : t.name
    if (t.kind === 'repo') return repo
    if (t.type === 'branch') return t.spec ? `${repo}/${t.kind}/${t.spec}` : `${repo}:${t.branch}`
    if (t.type === 'commit') return `${repo}@${shortSha(t.sha)}`
    return `${repo} ${t.base}${compareDots(t)}${t.head}`
}
