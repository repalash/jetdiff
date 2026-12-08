# Cloudflare Web Analytics receives the page's full address

Cloudflare adds its Web Analytics beacon to jetdiff.com's pages (the zone's setting; worker/headers.js allows its
script). The beacon (static.cloudflareinsights.com/beacon.min.js) reports the page's path and query: `?pr=owner/repo/1`,
`?branch=…&file=…`, so a private repository's name and its file paths reach Cloudflare's analytics, while jetdiff's own
logs leave the query out on purpose (worker/index.js, `observability.logs.invocation_logs: false`). The privacy page says
so. Options: turn Web Analytics off in the Cloudflare dashboard (the CSP's `static.cloudflareinsights.com` can go then),
or keep it and accept that it holds the addresses.

Closed: Web Analytics is off. The Content Security Policy no longer allows static.cloudflareinsights.com, so a beacon
Cloudflare adds to the pages does not run, and the privacy page says there are no analytics. Turning off the zone's
automatic setup in the Cloudflare dashboard also stops the tag being added.
