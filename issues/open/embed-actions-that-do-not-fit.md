# The embedded app still offers actions that do not work in a chat's frame

Embedded (/embed, js/embed.js), the start page hides its sidebar and the folder buttons, Sign in with GitHub is not
offered, and no service worker is registered. Still offered, and failing or pointless there:

- Open Folder… and Compare Folders… in Search Everywhere and the project menu, and folders dropped on the frame (the
  picker is refused in a cross-origin frame; see mcp-local-folders.md).
- Download for Offline and Import Offline Pack (More Actions, Customize): they would fill the chat site's partition of
  storage with packs no offline app uses.
- Downloads (a shelved file, a folder's edits): a sandboxed frame does not download; MCP Apps has `ui/download-file`,
  which the page could pass on as it passes links.

Hide them when embedded, or route downloads through the page.
