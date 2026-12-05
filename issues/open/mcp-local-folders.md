# MCP App, step 3: local folders through a local MCP server

jetdiff opens a folder of the device with the File System Access API, from a click on its own page. Inside a chat it
cannot: the chat's sandbox gives its view no access to the disk (and Chrome refuses the folder picker in a
cross-origin frame), and a remote server (jetdiff.com/mcp) cannot see the user's files. So the tool refuses `?folder=`
links, and the viewer in the chat (js/mcp-app.js) reads GitHub only.

Step 3: a local MCP server (stdio, or Streamable HTTP on localhost; packaged as a Claude Desktop extension, MCPB) that
the agent's folder is shared with. It would serve the folder's files (and its git state: the changes against HEAD, as
local-git-repository.md wants) to the view through app-only tools, and the viewer would read them as a data source, as
folder.js reads a picked folder. Edits written back go through the same server, with the user's consent per save.

To decide: where the view's modules come from then (a local server has no stable https origin for `resourceDomains`:
the page might inline them, or the local server serve them), and how the view's data stays apart from other
conversations.
