# MCP App: GitHub sign-in on the connector (private repositories)

## Done (0.7.0)

GitHub sign-in on the MCP connector, on `https://jetdiff.com/mcp` itself: one server and one address.

A connector added before 0.7.0 keeps working without sign-in. To sign in, the user removes it and adds it again with
"Sign in now", because Claude fixes a connector's sign-in settings when it is added.

- **Authorization server** (`worker/oauth.js`):
  - Discovery: protected resource metadata at `/.well-known/oauth-protected-resource/mcp`, and the
    authorization server's metadata at `/.well-known/oauth-authorization-server`, which advertises CIMD, public
    clients, S256 and `iss`.
  - The flow: `/oauth/authorize` (the consent page, no script, its form bound to a nonce cookie and to this origin),
    `/oauth/callback`, `/oauth/token` (codes and refreshes) and `/oauth/revoke`. The GitHub App needs one more callback
    URL: `https://jetdiff.com/oauth/callback`.
- **Nothing is stored.**
  - Tokens are sealed with AES-256-GCM, under a key derived per kind of token from `MCP_TOKEN_KEY`, with the audience
    in the associated data. `MCP_TOKEN_KEY_PREVIOUS` still opens tokens while keys rotate.
  - GitHub takes its code and its refresh tokens once, so a code or a refresh token works once here too.
- **Clients:** Claude's only, by their Client ID Metadata Documents, read only for the allowed IDs:
  - `https://claude.ai/oauth/mcp-oauth-client-metadata` (claude.ai, Desktop, mobile, Cowork): its callback
    `https://claude.ai/api/mcp/auth_callback`, and the claude.com one Anthropic's docs say may follow.
  - `https://claude.ai/oauth/claude-code-client-metadata` (Claude Code): its loopback redirects, on any port.
  - No DCR.
- **Sign-in stays optional.**
  - A request without a token works as before 0.7.0.
  - A token that is not valid gets a 401 with `resource_metadata`.
  - A call of the view's GitHub tool without a token gets a 401, which may let Claude ask the user to sign in.
- **The view's GitHub tool** (`worker/github-read.js`): `jetdiff_github_read`, app-only. It sends GET only, to
  api.github.com only, follows no redirects, takes only the paths `js/github.js` reads, and stops at 10 MB. A 401 from
  GitHub (the token was revoked) is a 401 to the client.
- **The view** (`mcp/app.html`, `js/mcp-app.js`): signed in, it reads every GitHub request through that tool
  (`js/github.js` `setTransport`). Signed out, it reads public repositories from the browser as before, and a private
  one says to sign in on the connector.
- **No GitHub webhook:** a revoked GitHub token fails at GitHub, and Claude then asks the user to connect again.

## Left

- **Check in Claude** (not verified):
  - whether "Sign in now" signs in when tokenless requests also succeed;
  - whether Claude sends the connector's token on the view's own calls of server tools;
  - what a 401 on such a call does (a Connect card, or an error the view shows);
  - whether Claude limits how large a server tool's result to a view may be (files up to 10 MB, in base64).
- **Rotate the key:**
  1. Generate a new key (`openssl rand -base64 32`).
  2. Move the current value to `MCP_TOKEN_KEY_PREVIOUS` (`npx wrangler secret put MCP_TOKEN_KEY_PREVIOUS`).
  3. Set the new one as `MCP_TOKEN_KEY` (`npx wrangler secret put MCP_TOKEN_KEY`).
  4. After 6 months (the longest a refresh token lives), delete `MCP_TOKEN_KEY_PREVIOUS`
     (`npx wrangler secret delete MCP_TOKEN_KEY_PREVIOUS`).
  - If a key leaked: replace it without keeping the old one, and everyone signs in again.
- **Refresh races:** GitHub takes a refresh token once, so two refreshes of the same token at once leave the second
  with `invalid_grant`, and the user signs in again. Nothing is stored to answer the second from the first. Watch for
  it in Claude.
- **Revocation from Claude:** `/oauth/revoke` revokes an access token's GitHub token; a refresh token alone cannot be
  revoked there (GitHub revokes by access token). Claude may not call it when a connector is removed; GitHub's
  Authorized GitHub Apps page revokes everything.

## Sources

- MCP authorization: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization,
  https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- Claude: https://claude.com/docs/connectors/building/authentication,
  https://claude.com/docs/connectors/building/lazy-authentication, https://claude.com/docs/connectors/custom/add-unlisted,
  https://claude.com/docs/connectors/building/mcp-apps/app-tools; the client documents at the two claude.ai URLs above
  (read 2026-12-05).
- MCP Apps: https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx,
  https://apps.extensions.modelcontextprotocol.io/api/documents/authorization.html
- GitHub:
  https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app,
  https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens,
  https://docs.github.com/en/rest/apps/oauth-applications
