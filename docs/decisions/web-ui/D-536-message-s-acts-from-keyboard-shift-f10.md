# D-536. A message's acts from the keyboard: Shift+F10 and the palette

**Decided (2026-12-30, from Chat's keyboard audit, #2972; the builder's choice within the owner's standing "work without
asking").** With a message in focus, Shift+F10 and the ContextMenu key did nothing, while the same keys open the menu of a
sidebar row (D-165) and of an item (D-417). ⌘K offered nothing for the message either, while over an item it offers the item's
actions first (D-420). The one way to a message's acts was Tab through its links, chips and bar to More.

**What changed.**

- **Shift+F10 and ContextMenu on a message open its More menu under it.** From the message or from its bar; a link in the
  message keeps the browser's own menu. The message is brought into view first, and has the focus back once the menu has closed.
- **⌘K over a message offers its acts first**, under "Message from Alice": Reply and Add reaction, which the bar has a button for,
  then the More menu's own. Add reaction and Remind me… go on to a second list, as an item's Move to stage… does. An act runs
  once the focus is back on the message, so a question, an editor or a composer starts from there. It is Projects' door
  (`paletteSource`), and the palette itself did not change.
- **One list.** The menu's items (`message-acts.tsx`) are what both menus draw. For the palette the row draws the same items out of
  sight and writes down what each says and does (`listed-acts.tsx`, `ui/menu-surface.ts`), only while the palette is open over that
  row. So a new act, and one a module adds (D-460), is in all three places by being written once.
- **The acts are the message's as it is now**: changed while the palette is open, it is acted on as changed; gone, its acts go. The words
  selected are read as the palette opens, before its field takes the focus (`palette/opened-over.ts`), so Quote reply is of them (D-213).

**Rejected.**

- **A list of acts as data, as D-417's is.** Save, Pin, Remind me… and a module's item each read what they need where they are drawn,
  and a module's item is a component by its contract (D-460): as data, the module's would have been missing from the palette, or
  its contract changed for it.
- **The acts of the message under the pointer.** The palette is the keyboard's; what has the focus is what it is about, as in D-420.
- **Pressing More from the keys.** It opens beside a button at the message's far corner and gives the focus back to that button, not to
  the message the person was on.

**Cost of reversing.** Low: the palette source and the hidden list go, and the menu's items stay where they are.
