# The focus back where a menu was opened from

`openMenu` with `keys` takes the focus (the menu itself, or its search field), and `closeMenu` leaves it there: after
Escape or a choice, the focus is on the page's body, not on the button or the row the menu was opened from. On the
start page, a row's menu (the menu key, Shift+F10) and More Actions then leave a keyboard user at the top of the page.
IntelliJ's popups give the focus back to their owner. `closeMenu` could restore the element focused when the menu
opened, when the focus is still in the menu.
