# Monaco's keyboard button on iOS covers the code

On an iPhone or iPad (and in Playwright's iPhone emulation), Monaco draws its own "show the keyboard" button
(`.iPadShowKeyboard`, a widget of every editor) at the editor's bottom right, over the code: seen in the MCP App's view
full screen on a phone, and likely on jetdiff.com's phone layout too. The editable side can be tapped to type, so the
button adds little there, and the read-only side has nothing to type. Check it on a real iPhone, in Claude's app and in
Safari, and hide it (CSS) if it only gets in the way.
