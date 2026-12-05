# MCP App: GitHub access without a token pasted into the frame

In step 1 the MCP server keeps no secrets and reads nothing from GitHub: the viewer in the chat reads GitHub from the
user's browser, as jetdiff.com does. Public repositories work signed out (60 requests an hour). A private one needs a
GitHub token pasted into jetdiff's settings inside the frame, because:

- the frame's storage is partitioned under the chat's site (claude.ai): the token or the sign-in kept on jetdiff.com is
  not there;
- Sign in with GitHub cannot run in the frame: GitHub's sign-in page refuses to be framed, the chat's sandbox opens no
  pop-up, and Claude rejects `document.requestStorageAccess()`.

Ways to do better, to choose from:

- OAuth on the MCP connection (the MCP authorization spec): Claude signs the user in to jetdiff's GitHub App when the
  connector is added, and the server holds the user's GitHub token. The view then gets a short-lived token through an
  app-only tool (`visibility: ["app"]`) and posts it to the frame, as Claude's docs describe for embedded sites
  (https://claude.com/docs/connectors/building/mcp-apps/embedded-sites#sign-a-user-in-to-an-embedded-site). Needs
  storage on the Worker (KV or D1) for the tokens, refresh, and revocation when the connector is removed; and care that
  the token never enters the conversation (the docs' warning: a model can call an app-only tool too).
- Server-side reads: the server fetches the change set for the tool's result, so the model can see the code too (a
  `get_diff` tool), with the same OAuth token.
