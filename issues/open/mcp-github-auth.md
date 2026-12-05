# MCP App: private repositories, and GitHub's limit signed out

The MCP server keeps no secrets and reads nothing from GitHub: the viewer in the chat (js/mcp-app.js) reads GitHub
from the user's browser, signed out. Public repositories work (60 requests an hour from the user's network, shared with
everything else they do signed out); a private repository, or a used-up limit, shows a notice that opens the same place
on jetdiff.com, where the user can sign in. The view has no sign-in of its own because:

- its storage is the chat's sandbox origin's (`<hash>.claudemcpcontent.com`): the token or sign-in kept on jetdiff.com
  is not there;
- Sign in with GitHub cannot run in it: GitHub's sign-in page refuses to be framed, the chat's sandbox opens no pop-up,
  and Claude rejects `document.requestStorageAccess()`; github.js offers no sign-in on a page of another origin.

Ways to do better, to choose from:

- OAuth on the MCP connection (the MCP authorization spec): Claude signs the user in to jetdiff's GitHub App when the
  connector is added, and the server holds the user's GitHub token. The view gets a short-lived token through an
  app-only tool (`visibility: ["app"]`) and sends it to GitHub itself (connectDomains already allows api.github.com).
  Needs storage on the Worker (KV or D1) for the tokens, refresh, and revocation when the connector is removed; and care
  that the token never enters the conversation (a model can call an app-only tool too).
- Server-side reads: the server fetches the change set for the tool's result, so the model can see the code too (a
  `get_diff` tool), with the same OAuth token.
