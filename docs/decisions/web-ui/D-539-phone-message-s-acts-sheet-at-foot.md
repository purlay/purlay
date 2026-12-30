# D-539. On a phone a message's acts are a sheet at the foot — amends D-150

**Decided (2026-12-30, #2355, from the chat audit's F1; the builder's choice within the owner's standing "work without
asking", with before and after pictures).** On a touch screen More opened a desk's menu beside its button, at the
message's far corner: a list of a dozen rows that scrolled inside and lay over the messages, over or under the bar as there was
room (D-466), with the reactions behind a button of their own.

**What changed.**

1. **On a touch screen More opens a sheet along the window's foot**, named by whose message it is. The quick reactions are a row at
   its head, each 44 by 44 and yours marked, then the menu's own rows, 44 px high, with Delete last after its line. A tablet has the
   same sheet, no wider than a dialog.
2. **It is the one list** (D-536): the menu, the palette and the sheet draw the same items (`message-acts.tsx` through
   `ui/menu-surface.ts`). What a submenu holds (Remind me…) is a page of the sheet with Back.
3. **What is chosen is done once the sheet has gone**, so a question, a composer or an editor it opens has the focus.
4. The bar stays as D-500 has it: a tap on the message shows React, Reply and More.

**Rejected.**

- **A tap on the message opens the sheet at once**, as #2355 first said. A tap is also how a link, a file, a reaction and a thread are
  opened, and how a selection is let go; and Reply, the act used most, would move from one tap away to a row in a list.
- **A long press opens it.** The browser's long press selects words, which is how a part of a message is copied or quoted;
  it would have to be switched off on every message.
- **The menu's keys on the rows.** There is no key to press.

**Cost of reversing.** Low: `row-menu.tsx` draws the menu again and `ui/action-sheet.tsx` goes.
