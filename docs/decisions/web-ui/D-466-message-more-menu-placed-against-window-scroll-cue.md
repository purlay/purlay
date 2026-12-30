# D-466. A message's More menu is placed against the window, and a menu that scrolls says so — amends D-150

**Amended 2026-12-30 (#2218)**: a list that scrolls in a box of its own inside a menu says so too, the author picker's (`ui/author-picker.tsx`)
as the templates' (D-516).

**Decided (the owner, 2026-12-22, from the chat UI/UX audit's B1, #2219).** D-150
§6 held More inside the message list, Radix's collision boundary, so it never covered the composer. More has grown since to a
dozen items for an owner or an admin (Copy link, Copy text, Mark as question, Forward, Quote, Mark unread, Save, Pin, Remind
me, Turn into idea, Edit, Delete). On a message in the middle of the feed the room above it inside the feed was 325 px for
369 px of items: the menu scrolled, nothing said it did, and Delete, its last item, could not be seen. At a phone's width,
with finger-tall items, it was 274 px for 501 px.

**What changed.**

1. **More is placed against the window.** It still opens upward from its bar and flips downward where there is no room
   above (`avoidCollisions`), 8 px from the window's edges (`collisionPadding`). It may cover the composer while
   it is open, as every other menu and popover may: it is a moment, and the composer is where focus goes back once it is
   used. The quick reactions keep D-150's boundary: one row of tiles always fits.
2. **A menu that is longer than its room says so** (`ui/menu.tsx`, every `Menu`, `AnchoredMenu` and `MenuSub`;
   not a list that scrolls in a box of its own inside one, as the author picker's). At an edge
   with items beyond it the items fade into a strip of the menu's surface where a small chevron points the way, as a long
   menu on a Mac shows its arrow. The cue takes no room. The wheel and a finger scroll the menu over it, and a press on it
   scrolls on: it never reaches the item it hides, which could be Delete. An item reached by the keyboard is scrolled clear
   of it (`scroll-py-9`, the cue's height). It is drawn for the eye only (`aria-hidden`): a screen reader is told of every
   item, and the arrows, Home and End reach each one.

**Rejected.**

- **Keeping the feed as the boundary and making the menu shorter**, the audit's other proposal (a submenu for the rare items,
  at most eight): a change of what the menu holds, which is a design question for v0.20 (#2218), not a fix of where it is.
- **A scroll bar always drawn**: a thin bar on a white menu is the faintest of signs, and macOS and iOS hide it until the
  menu is scrolled.
- **A mask on the menu itself**: it fades the menu's edge and its shadow with the items.

**Cost of reversing.** Pass the feed back to More as its `boundary` in `message-actions.tsx`; the cue is `ScrollCues` and
`scroll-py-9` in `ui/menu.tsx`, and two glyphs in `components/icon.tsx`.
