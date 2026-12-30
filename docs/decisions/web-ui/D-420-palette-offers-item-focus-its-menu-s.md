# D-420. The palette offers the item in focus its menu's actions, and an item found by its key

**Amended 2026-12-30 by D-531**: the palette offers an item's fields as well (Status…, Priority…, Assignee…, Labels…, Estimate…), which the menus do
not; they are in the one list all the same.

**Decided (2026-12-16: the builder's choice, within the owner's standing "work without asking"; the "strong controls" roadmap
item, part 2 of 3, issue #1815).** ⌘K jumped to places, people and views and found things in the workspace, but could do nothing
to an item: with a row focused, the palette offered the same list as anywhere else, and acting on the item meant closing it and
finding the ⋯, a right click or a key. An item's key typed (`KMY-7`) found it through the server's find only from three
characters on, and only to open it. D-417 made the item actions one list so that this part could draw from it instead of being a
fourth copy.

**What changed.**

- **An actions group comes first.** When the palette opens with an item in focus, its first group is headed "Actions for KMY-7"
  and lists that item's actions from the one list (`item-actions.ts`, D-417): the same words, order, glyphs and keys (shown as
  keycaps), on or off by the same rule. An action that is off stays listed, dimmed, with its reason at its end; two or more in a
  row off for the same reason say it once, as the menu's note does, each still naming it to a screen reader. One off with no
  reason (Move up on the first row) is skipped by the arrows. What the shared list leaves out (status, priority, assignee other
  than me) stays the bar's and the card's, as D-417's chosen menu says; the palette offers what the menus offer, no more.
- **Whom it is for** is read from what had the focus when ⌘K was pressed:
  1. a List row, Board card, Timeline bar or My work row (`data-item-id`, My work's `data-item`), or the item panel;
  2. else the items chosen on that screen;
  3. else the item open in the panel.
  The surest wins (`WEIGHT`). A held row among several chosen speaks for them all, a held row outside the choice for itself alone:
  the context menu's rule. Several chosen use the bar's words ("2 selected") and the chosen menu's actions (`useChosenActions`,
  My work's `useMineActions`).
- **The places publish, the palette asks.** Each view, the panel and My work publish while drawn what they would offer
  (`usePaletteActions`), and the projects palette source asks them with what had the focus and what is typed (`paletteGroups`).
  The runs are the views' own (`useProjectItemActions`, `useChosenActions`, `useMineActions`, extracted from the menus), so the
  palette and the menus call the same functions. Nothing is fetched to open the palette.
- **An item's key typed** finds it among the items the screen holds: `KMY-7` in any case, or `7` alone on its project's List,
  Board or Timeline; on My work, the whole key only. The group (Open, with the item's title, then its actions) is shown whatever
  else the words match, above the subject in focus, and the find's own hit for that item is not offered a second time. Elsewhere
  the server's find still offers the item to open.
- **A second step stays in the palette.** Move to stage… (or Move to… a parent) and My work's Move to go on to their choices in
  the palette, the ones the picker and M's menu list (`placesFor`, the four sections), the current one checked. The field says
  the action, a chip the key, the list's heading the item's name. Typing narrows the choices; Backspace on an empty field, Escape
  or the Back button go back to the actions with the query and the action as they were; Escape again closes.
- **An action runs once the palette has gone**, as a menu's do: the focus goes back to the row, card or field it came from, then
  the action runs from there, so its toast, its Undo and a dialog it opens (Delete's question) start where the person was. An
  action that opens a field (Change due date, Open) runs in place of the focus going back.
- **The current option is kept by what it is, not where it stands.** Once a typed query's first row is drawn, a source answering
  late above it (the projects' places, the find) does not move Enter onto its row. This was flake #1795: "finds a person who has
  no conversation yet" opened a project whose name matched the same letters and arrived after People.
  - No row is pinned until every running module with a source has handed up its rows for the words typed, a source whose chunk
    is still loading included; until then the first row is current without being pinned. A source that fails holds nothing.
  - A pin is kept with the words it was made for. Under load React can run a commit's effects after the next key has reset the
    choice; a pin made a render behind the typing is then no choice for the new words. On CI a project named like the key
    ("Palet seçimi-…6" for `pam-6`) kept Enter from the item the key named this way.

**Rejected.**

- **Status, priority and assignee in the palette.** They are not in the shared list; adding them here alone would make the
  palette the only place with them and split the list D-417 made one. If they belong, they belong in the list, for every menu.
- **A palette list of actions of its own**, worded and ruled apart from the menus. That is how the List row's quick actions, the
  ⋯ and My work's sheet drifted before D-417.
- **Asking the server for the key typed.** The items a screen holds are already in memory, and the find answers only from three
  characters; a number alone (`7`) would never reach it.
- **Running an action while the palette is still open.** The palette's focus trap took the focus back from a dialog or field the
  action opened, and a toast's Undo was announced inside a dialog about to close.
- **Opening the item's picker as a popover from the palette.** It would stack a second floating layer over the palette, away
  from the keyboard's field.

**Cost of reversing.** Remove `palette-actions.tsx`, `palette-places.tsx`, `my-work/my-work-palette.tsx` and the hooks that
call them in the views, the panel and My work; the palette's `step`, `off`, `tile`, `shortcut` and `after` row fields can stay
unused or go with them. The extracted `use…Actions` hooks stay: the menus draw from them. Nothing stored or sent changes.
