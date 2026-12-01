# Each version at its own address

Every deployed version (CHANGELOG.md, `package.json`'s version) could stay reachable at an address of its own, such as
`v0-1-0.dev.jetdiff.com`, to compare a behaviour with an earlier release or go back to one while a fix is made.
Cloudflare Workers keep versions (`wrangler versions`) and can route a hostname to one (a version preview URL, or a
route per version); the deploy (`.github/`) would tag the version and add its hostname. The service worker and storage
are per origin, so each version's address has its own offline copy and its own saved data.
