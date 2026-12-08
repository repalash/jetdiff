// A classic script in index.html's (and privacy.html's) head, run before the page is painted: the page is drawn light
// when the theme chosen is a light one, dark when it is a dark one (the app applies the theme's colors once it runs; the
// privacy page follows the device with none chosen). The light themes are written by tools/site.mjs when the site is built.
(function () {
    var LIGHT = []
    try {
        var theme = JSON.parse(localStorage.getItem('jd.theme'))
        if (theme) document.documentElement.setAttribute('data-theme', LIGHT.indexOf(theme) >= 0 ? 'light' : 'dark')
    } catch (e) { /* no storage, or nothing stored */ }
})()
