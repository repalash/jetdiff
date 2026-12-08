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

## The docs to put back in the README when sign-in is on

Removed from the README's In Claude section while sign-in is off in production (no MCP_TOKEN_KEY); also add a
"Signing in on the connector" section to privacy.html then.

**Sign in with GitHub.** To open private repositories in the chat, choose **Sign in now** (or **OAuth**) when you add
the connector at `https://jetdiff.com/mcp`, then **Connect**. jetdiff shows what Claude asks and what it will read;
**Allow** takes you to GitHub to sign in to jetdiff's GitHub app, and back to Claude. Signing in is optional: without
it, the connector works as before, with public repositories. Claude fixes a connector's sign-in settings when it is
added, so a connector added before 0.7.0 (without sign-in) has to be removed and added again to sign in.

- **What jetdiff reads:** with your GitHub access, only what you open in its viewer (pull requests, commits, compares,
  branches and files), from the repositories its GitHub app is installed on (install it on an organization or account
  from its GitHub page, github.com/apps/jetdiff-com). It only reads. Claude keeps its own GitHub tools for reading and
  pushing; it never sees what the viewer reads, nor your GitHub access: the view reads through a tool of the server's
  that only the view may call (`jetdiff_github_read`, GET only, to `api.github.com` only, the paths the viewer reads
  and no others, up to 10 MB an answer).
- **What jetdiff keeps:** nothing. Your GitHub access is sealed (AES-256-GCM, under a key only jetdiff's server has)
  into the token Claude holds for the connector; GitHub's access token lasts 8 hours, and Claude renews it with GitHub's
  refresh token, sealed the same way.
- **Revoke it** on GitHub: Settings, Applications, **Authorized GitHub Apps**, jetdiff-com, **Revoke**. The next read
  fails and Claude asks you to connect again. Removing the connector in Claude drops Claude's token.
- Only Claude's own apps may sign in (claude.ai, Desktop, mobile, Cowork, and Claude Code), by the client documents
  claude.ai publishes.


GitHub sign-in (`worker/oauth.js`) follows the MCP authorization spec: the Worker is the authorization server of the
MCP server (`SIGN_IN_PATHS`: `/mcp`), chained to the GitHub App that Sign in with GitHub uses. The server has
its protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource/mcp`, the authorization server
its metadata at `/.well-known/oauth-authorization-server` (Client ID Metadata Documents, public clients, PKCE S256, the
issuer in every answer), and the flow runs at `/oauth/authorize` (the consent page), `/oauth/callback` (GitHub's
redirect), `/oauth/token` and `/oauth/revoke`. Nothing is stored: every token (the consent form's request, GitHub's
state, the code, the access and refresh tokens) is sealed with a key derived per kind from the Worker secret
`MCP_TOKEN_KEY`, its audience in the authenticated data. The code holds GitHub's code and the refresh token GitHub's
refresh token, which GitHub takes once.


When sign-in is turned on, also say in `open_in_jetdiff`'s description (worker/mcp.js) that private repositories open once
the user signed in on the connector: changing it makes users approve the tool again, so do it with the other changes.
