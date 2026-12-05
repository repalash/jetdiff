// 404.html: jetdiff.com/owner/repo/pull/1 (a GitHub link with the host swapped) opens as ?pr=owner/repo/1, …/tree/<branch>
// and …/blob/<branch>/<path> as ?tree= and ?blob= (the page resolves the branch); any other path opens the start page,
// which says it is no such link (?path=)
import {parseTarget, targetToParams} from './targets.js'

const target = parseTarget('https://github.com' + location.pathname)
location.replace('/?' + (target ? targetToParams(target) : new URLSearchParams({path: location.pathname})))
