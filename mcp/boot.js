// jetdiff's MCP App's first script: mcp/app.html, the bootstrap the chat renders, loads it from jetdiff's origin as a
// classic, parser-blocking script, so that what it adds comes before any module: the libraries' import map (their
// versioned paths, which tools/site.mjs writes into LIBRARIES at the build), their font stylesheets, jetdiff's styles,
// and the shell (mcp/shell.js). The bootstrap itself names nothing that changes from release to release; the site's
// files are revalidated on every load (no-cache with an ETag), so a chat that keeps the bootstrap still gets the current
// shell, viewer and libraries.
(function () {
    var LIBRARIES = {imports: {}, stylesheets: []}
    // the site's root, from this script's own URL: the chat writes the bootstrap into a document of its own origin
    var base = new URL('..', document.currentScript.src)
    var at = function (path) { return new URL(path, base).href }
    var imports = {}
    for (var name in LIBRARIES.imports) imports[name] = at(LIBRARIES.imports[name])
    var map = document.createElement('script')
    map.type = 'importmap'
    map.textContent = JSON.stringify({imports: imports})
    document.head.appendChild(map)
    LIBRARIES.stylesheets.concat(['style.css', 'mcp/shell.css']).forEach(function (href) {
        var link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = at(href)
        document.head.appendChild(link)
    })
    var shell = document.createElement('script')
    shell.type = 'module'
    shell.src = at('mcp/shell.js')
    document.head.appendChild(shell)
    window.jetdiffBoot = true
})()
