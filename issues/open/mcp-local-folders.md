# MCP App, step 3: local folders through a local MCP server

jetdiff opens a folder of the device with the File System Access API, from a click on its own page. Inside a chat it
cannot: a frame of another site may not show the folder picker (Chrome refuses it in cross-origin frames), the chat's
sandbox gives it no access to the disk, and a remote server (jetdiff.com/mcp) cannot see the user's files. So the
embedded start page hides Open Folder… and Compare Folders… (style.css, `html[data-embed]`), and `?folder=` links are
refused by the tool.

Step 3: a local MCP server (stdio, or Streamable HTTP on localhost; packaged as a Claude Desktop extension, MCPB) that
the agent's folder is shared with. It would serve the folder's files (and its git state: the changes against HEAD, as
local-git-repository.md wants) to the app through app-only tools, and jetdiff would read them as a data source, as
folder.js reads a picked folder. Edits written back go through the same server, with the user's consent per save.

To decide: whether the app then runs from the local server's page (no jetdiff.com frame, so no frameDomains to allow),
and how the frame's storage and the folder's data stay apart from other conversations.
