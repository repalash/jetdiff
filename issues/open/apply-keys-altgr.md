# Accept Left and Right Side: Ctrl+Alt is AltGr on Windows

The apply keys outside a Mac are IntelliJ's Ctrl+Alt+R and Ctrl+Alt+A (js/keymap.js, DIFF_KEYS). On Windows a browser
reports AltGr as Ctrl+Alt, so on a keyboard layout where AltGr+A or AltGr+R types a letter (Polish AltGr+A is ą), the
binding could take the key in an editable side instead of the letter. Check on a Windows layout with such letters
whether Monaco lets the character through; if not, find how IntelliJ and VS Code keep AltGr letters from Ctrl+Alt
bindings and follow that.
