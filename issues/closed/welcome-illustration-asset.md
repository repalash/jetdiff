# The welcome illustration in high resolution, and for dark themes

The first visit's welcome on the start page (js/main.js `emptyProjectsHtml`) shows `docs/welcome.webp`: a developer at a
desk with a laptop and a monitor showing a red and green diff, plants and a sleeping cat. It is a placeholder for now: a
514×304 crop of the concept the owner chose, cut from a composite, with the concept's own wordmark in it, and blurry on a
high-density screen (it shows at up to 380px wide, 240px on a phone).

Wanted from the owner: the illustration at two or three times that size (about 1140×675 or more, the same 1.69:1
shape, or update the `width` and `height` of the `img` to the new one's), without the wordmark (the page's title says
the name), and a version for the dark themes, or one whose frame suits them: on a dark page it shows in a card (a
border and rounded corners) so its light sky is not bare against the page. A dark variant would go in as a
`<picture>` with a source per theme (the page's `data-theme`, set by `applyThemeCss`, is not a media query: the source
would be switched from it). Replace the file to swap it in: the build serves and the service worker keeps
`docs/welcome.webp` (tools/site.mjs).

Done (0.2.2): the owner's illustration at 1672×941 in a light and a dark version, served at 1200×675 as `docs/welcome-light.webp` and `docs/welcome-dark.webp`; the start page shows the one of the theme's kind (`data-theme`), the other not loaded.
