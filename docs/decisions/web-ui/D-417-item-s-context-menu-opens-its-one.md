# D-417. An item's context menu opens its one menu from the item, and the item actions are one list

**Decided (2026-12-15: the builder's choice, within the owner's standing "work without asking"; the "strong controls" roadmap
item, part 1 of 3, issue #1803).** A right click on a List row, a Board card, a Timeline bar or a My work row drew the
browser's own menu (Back, Reload, Inspect), which can do nothing to the item. Shift+F10 on a List row or a Board card opened the
row's ⋯ menu by pressing its button, but that button is not drawn while the row's item is open in the panel or a refusal stands
beside it, so the key did nothing there. The Timeline had no item menu at all. My work's Shift+F10 opened Move to alone. Nothing
copied an item's key (`OT-1`), which is what people paste into chat, commits and documents. The next part of the roadmap item
(⌘K item actions) needs the same actions as a list it can search.

**What changed.**

- **The item actions are one pure list** (`features/projects/item-actions.ts`). Each action has an id, a group, its words, its
  glyph, its key where it has one, *on* or *off with its reason*, whether it runs once the menu has gone (an action that opens a
  picker or the panel), and what it runs. The list is worked out from facts: how many items, the person's rights over them
  (`projectItemRights`, the server's rules of design §6.11, moved out of `item-menu.tsx`), whether they are the viewer's already,
  where Move up and Move down can go. The place that asks hands over what each action does (`ItemActionRuns`). An action the
  place does not hand over, or the person may not take, is absent; one that cannot run now is off, with its reason where there
  is one. The ⋯ menu of a row, a card and the panel, every context menu, and next the palette, draw from it. The order is
  fixed: Open, Mark done, Assign to me, Change due date, Copy ID, Copy link; Add sub-item, Move to stage…, Move to (My work's
  sections), Move up, Move down; Delete. What a place adds of its own (a card's statuses, the panel's Move to project) goes
  before Delete.
- **Copy ID** copies the item's key and says "Copied OT-1". It is offered wherever Copy link is, readers included. An item in no
  project has no key, so My work offers no Copy ID for it.
- **A right click opens the item's menu at the pointer**, and **Shift+F10 or the ContextMenu key open it under the focused row or
  card**, on the List, the Board, the Timeline and My work (`parts/item-context-menu.tsx`). On a project's screen it is the
  item's one menu, with the same entries as its ⋯ and the same name ("More for OT-1"). It opens from a box of no appearance on
  the page's body, not from a button, so a windowed row drawn anew or a moving column cannot move it. Each view mounts one menu
  for the item asked, so a List of 5 000 rows pays for one, not one a row. Escape, or a choice that opens nothing, gives the focus
  back to the row or card; a choice that opens the panel or a picker leaves the focus there. A right click on another item while
  one menu is open closes it and opens that item's, as a desk's menus do: the menu is not modal. A press elsewhere
  leaves the focus where it put it, and the page scrolled under the menu closes it; a scroll that leaves the item where it was
  (another part of the page, or one made before the menu opened) does not (#1852). Assign to me's Undo is held by
  the view, not by the menu drawn anew at each opening, so it reads the project as it is when pressed. A right click on a stage's heading,
  on the head or on empty space keeps the browser's menu.
- **A row or a card among several chosen acts on them all**, where the view already chooses them. On the List and the Board
  (D-416's choice, read as it is, not a second one; `views/chosen-menu.tsx`, one menu for both): Assign to me (as the bar assigns,
  with one Undo), Copy IDs, Copy links (one a line) and Delete (the bar's question). On My work: Mark done (as the bar does
  it), Copy IDs and Copy links. Under the bar's own "2 selected". What concerns one item (Open, Change due date, a place, a step, a
  card's statuses) is absent: the bar has them. A right click, or Shift+F10, on a row or card that is not chosen, or chosen alone,
  opens its own item's menu and acts on it alone; the choice stays as it was, so ⌘ or Ctrl-click, Shift-click and Space carry on
  from it. That is the List's rule, and a desk's file lists do the same: a right click outside the choice is about the thing
  clicked, and taking the choice away for it would lose what the person had built up.
- **The browser keeps its menu where it is the person's**: on a field (a card's title being renamed, an add line), on a link,
  and inside a menu or picker the view opened, which is drawn elsewhere on the page though React hands its events to the view.
- **A long press on a touch screen does what it did** (`pointerType` is read at the press). On a phone the List's held row is
  chosen (D-415, unchanged), and My work's row has its ⋯ sheet. This menu is not a phone's way in, because the hold and the ⋯
  already are, and two meanings for one hold would make the choice unpredictable. A mouse's right click is this menu at any width.
- **My work at a desk**: Shift+F10 and the menu key open the row's menu, whose **Move to** opens the sections as M does (M is
  unchanged). On a phone they still open the row's sheet.
- **The Timeline's menu has no Delete.** The Timeline has no delete question of its own, and the List and the Board, where an
  item is deleted, are one tab away.
- **My work's menu has no Change due date.** The row's Due date quick action is its day picker; opening it from a menu would need
  a second, held-open picker for one entry.
- **The row in focus is said as it goes, with no menu open** (2026-12-30, #1861). Taken away by somebody else, it moved the focus to
  the item beside it and a screen reader heard nothing of why. It is now said once, politely, in the view's own live line, by its key
  and what became of it: "was removed", "no longer matches the filters", "is no longer in this view" (a column the Board hides, a
  folded branch); in My work, whose reads do not tell a delete from a finish or a new assignee, "is no longer among your open items"
  or "in this list". The focus goes where it went. A row that goes while the focus is elsewhere is not said, and neither is the
  person's own act, which has words of its own: a change is theirs by the item's time and last writer, a removal by a note this page
  keeps of what it took away (`parts/left-words.ts`, `taken-away.ts`).

**Rejected.**

- **Radix's ContextMenu primitive.** It is a second menu component beside the dropdown every Projects menu is drawn from
  (`work-menu.tsx`), it would be a new dependency, and it opens only at a pointer, so the keyboard's under-the-row opening would
  still need this anchor.
- **A menu mounted in every row**, as the ⋯ is. A List of 5 000 rows would mount 5 000 roots for a menu opened one at a time, and a
  windowed row that leaves the window would take its open menu with it.
- **Opening the context menu at the ⋯ button**, as Shift+F10 did. The button is not drawn while the row's item is open or
  refused, and the Timeline and My work at a desk have none. A right click that opens a menu somewhere else on the row reads as a
  menu that came from somewhere else.
- **A long press that opens this menu on a phone.** It would take the List's hold (D-415) or need a second, longer hold, which
  nobody discovers. The ⋯ sheet and the panel's menu are a phone's way to the same actions.
- **Each view keeping its own list of entries.** That is how the List row's quick actions, the ⋯ and My work's sheet already
  drifted apart in words and order; ⌘K would have made a fourth.

**Cost of reversing.** Remove `item-context-menu.tsx`, the view menus (`list-context-menu.tsx`,
`chosen-menu.tsx`, `timeline-context-menu.tsx`, `my-work-context-menu.tsx`) and their `onContextMenu` and menu-key handlers. Shift+F10 then goes back
to pressing the ⋯ (`openItemMenu`), and My work's to Move to. Copy ID and `item-actions.ts` can stay: the ⋯ menu draws from them
either way. Nothing stored or sent changes.
