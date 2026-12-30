# D-536. A message's acts from the keyboard: Shift+F10 and the palette

**Decided (2026-12-30, from Chat's keyboard audit, #2972; the builder's choice within the owner's standing "work without
asking").** With a message in focus, Shift+F10 and the ContextMenu key did nothing, while the same keys open the menu of a
sidebar row (D-165) and of an item (D-417). The one way to a message's acts was Tab through its links, chips and bar to More.

**What changed.**

- **Shift+F10 and ContextMenu on a message open its More menu under it.** From the message or from its bar; a link in the
  message keeps the browser's own menu. The message is brought into view first, and has the focus back once the menu has closed.
- **One list.** The menu's items (`message-acts.tsx`) are what both menus draw, so a new act, and one a module adds (D-460), is in both
  by being written once. The palette is to offer the same list for the message in focus, as it does an item's (D-420).

**Rejected.**

- **Pressing More from the keys.** It opens beside a button at the message's far corner and gives the focus back to that button, not to
  the message the person was on.

**Cost of reversing.** Low: the keys go, and the menu's items stay where they are.
