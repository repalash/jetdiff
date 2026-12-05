# .dev.vars is not in .gitignore

wrangler dev reads local secrets from `.dev.vars` (playwright.config.js mentions the GitHub App's secret there, for
trying Sign in with GitHub locally), but `.gitignore` does not list it, so `git add .` would commit the secret. Add
`.dev.vars` (and `.dev.vars.*`) to `.gitignore`.
