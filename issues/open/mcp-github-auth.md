# MCP App: GitHub sign-in on the connector (private repositories)

Today the MCP server keeps no secrets and reads nothing from GitHub. The view in the chat (`js/mcp-app.js`) reads
GitHub from the user's browser, signed out: public repositories only, at 60 requests an hour per network. The view
cannot sign in by itself. Its storage belongs to the chat's sandbox origin, GitHub's sign-in page refuses to be framed,
and the sandbox opens no pop-up.

Decided by the user: sign in when the connector is added. In Claude: add `https://jetdiff.com/mcp`, press Connect,
sign in with GitHub. The view then reads GitHub through jetdiff's server with the user's GitHub access, private
repositories included. No file contents go through the model. Claude keeps reading GitHub and pushing with its own
GitHub tools, and jetdiff's server is not a GitHub proxy for the model.

Phase 1 (research and design) is below. Nothing is built yet.

## What the sources say

- MCP authorization (2025-11-25, and 2026-07-28, which matches the draft):
  - Authorization is optional for a server.
  - A protected server serves RFC 9728 protected resource metadata, announced by a 401 with
    `WWW-Authenticate: Bearer resource_metadata=…`, or found at `/.well-known/oauth-protected-resource[/mcp]`.
  - Clients must send `resource` (RFC 8707) and use PKCE S256.
  - Servers must check that each token was issued for them (its audience), must answer an invalid or expired token
    with 401, and must not pass the client's token through to another API.
  - Client ID Metadata Documents (CIMD) are preferred. Dynamic client registration is deprecated in 2026-07-28.
  - 2026-07-28 adds RFC 9207: the `iss` parameter in authorization responses (SHOULD), and the metadata flag
    `authorization_response_iss_parameter_supported`.
  - Its stateless transport changes nothing for auth: the bearer token goes on every request, as before.
  - A proxy server with a static upstream client ID (jetdiff's GitHub App) must ask the user's consent for each
    dynamically registered client before it forwards them to GitHub (the confused-deputy rule).
  - https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization,
    https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- Claude:
  - The callback is `https://claude.ai/api/mcp/auth_callback`; Claude Code uses its own CIMD and a loopback redirect.
  - Claude uses CIMD when the authorization server metadata advertises both
    `client_id_metadata_document_supported: true` and `none` in `token_endpoint_auth_methods_supported`. Otherwise
    it uses DCR.
  - Sign-in starts only on an HTTP 401 with `WWW-Authenticate` (a header on a 200 is ignored). Claude uses only the
    first authorization server listed.
  - Endpoints get 10 s, refreshes 30 s.
  - Claude refreshes 5 minutes before expiry and on a 401. It expects `invalid_grant` when a refresh token is dead,
    and expects refresh tokens rotated for public clients.
  - The custom connector dialog offers "Sign in now" or "Sign in when needed" (lazy authentication: the server
    answers 401 only for the calls that need an account). A connector's authentication settings cannot be changed
    after it is added.
  - https://claude.com/docs/connectors/building/authentication,
    https://claude.com/docs/connectors/building/lazy-authentication,
    https://claude.com/docs/connectors/custom/add-unlisted
- MCP Apps:
  - A tool with `_meta.ui.visibility: ["app"]` is left out of the model's tool list. The host rejects an app's call to
    a tool not marked for apps, and app-only tools work only from the same server's connection.
  - The spec does not say whose credentials a view's calls carry.
  - The SDK's authorization guide has the host run OAuth on a 401 from a view's `callServerTool` and retry the call
    ("the host manages the entire OAuth flow").
  - Claude says a view's calls to its own server's tools need no user approval.
  - `structuredContent` and `_meta` of a result are "not added to model context".
  - https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx,
    https://apps.extensions.modelcontextprotocol.io/api/documents/authorization.html,
    https://claude.com/docs/connectors/building/mcp-apps/app-tools
- GitHub App user tokens:
  - A token starts with `ghu_` and lasts 8 hours. Its refresh token starts with `ghr_`, lasts 6 months, and works
    once: using it ends the old pair.
  - The web flow takes PKCE S256 and `redirect_uri`. An app can have up to 10 callback URLs.
  - Scopes do nothing for GitHub Apps. A token reaches only what both the user and the app can reach, on accounts
    where the app is installed.
  - `DELETE /applications/{client_id}/grant` revokes all of a user's tokens for the app.
  - The `github_app_authorization` webhook says when a user revoked the app.
  - 5,000 requests an hour per user.
  - https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app,
    …/refreshing-user-access-tokens, https://docs.github.com/en/rest/apps/oauth-applications,
    https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- Cloudflare:
  - workers-oauth-provider:
    - Stores clients, grants and token hashes in KV, with `props` encrypted (AES-GCM) under the token.
    - Rotates refresh tokens, and the previous one stays valid until its replacement is first used.
    - Binds each token to one resource.
    - Supports CIMD, DCR, PKCE, RFC 8707, RFC 9728 and RFC 7009, plus `tokenExchangeCallback` to refresh an upstream
      token.
    - https://github.com/cloudflare/workers-oauth-provider (docs/authorization-server.md, docs/upstream-sign-in.md)
  - KV on the Free plan allows 1,000 writes a day, and its changes can take 60 s or more to reach other locations.
    Workers on the Free plan get 10 ms of CPU per request.
    https://developers.cloudflare.com/kv/platform/limits/, https://developers.cloudflare.com/kv/concepts/how-kv-works/,
    https://developers.cloudflare.com/workers/platform/limits/

## Design (proposed)

- jetdiff's Worker is its own authorization server, chained to the GitHub App it already has. All of its endpoints
  live under the origin:
  - `/.well-known/oauth-protected-resource[/mcp]`
  - `/.well-known/oauth-authorization-server`, advertising CIMD, `none`, S256 and `iss`
  - `/mcp/oauth/authorize`: checks the client, then shows a consent page
  - `/mcp/oauth/callback`: GitHub's redirect
  - `/mcp/oauth/token`: form-encoded, for codes and refreshes
  - `/mcp/oauth/revoke`
- Nothing is stored. Every token is sealed with AES-256-GCM under a key in a Worker secret, with one subkey per kind
  and the audience in the associated data:
  - the authorize request inside the GitHub `state`;
  - jetdiff's authorization code, which holds GitHub's code (GitHub makes it single-use) and the client's PKCE
    challenge;
  - the access token, which holds the GitHub access token and expires when it does;
  - the refresh token, which holds the GitHub refresh token and the client ID.
  - A refresh exchanges GitHub's refresh token, which works once, and seals the new pair.
- App-only tools (`visibility: ["app"]`) read GitHub with the user's token:
  - GET only, from api.github.com only.
  - A fixed allowlist of the paths `js/github.js` reads (pull request, its files and commits, a commit, a compare,
    contents, trees, branches, the repository).
  - Each call presents a ticket the server put in `open_in_jetdiff`'s result `_meta`, which the model does not see.
    The ticket is bound to the user, the repository and an expiry.
  - The view reroutes `js/github.js`'s `request()` through these tools when the connector is signed in, and keeps
    reading public repositories from the browser otherwise.

Open: sign-in required or optional; which MCP clients may sign in (Claude's only, or any HTTPS CIMD); whether the
Worker is on the Free plan (10 ms CPU for passing file contents through). See the report of 2026-12-05 for the full
comparison of the ways to store the tokens and the risks.
