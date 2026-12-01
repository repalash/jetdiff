// A classic script in index.html's head, run before the page is painted: the splash is drawn light when the theme chosen
// is a light one (the app applies the theme's colors once it runs). The light themes are written by tools/site.mjs when
// the site is built.
(function () {
    var LIGHT = []
    try {
        if (LIGHT.indexOf(JSON.parse(localStorage.getItem('jd.theme'))) >= 0) document.documentElement.setAttribute('data-theme', 'light')
    } catch (e) { /* no storage, or nothing stored */ }
})()
