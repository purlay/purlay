# D-388. Projects menus are one component; Tab leaves a menu and a view's menu opens under its tab

*Amended by D-458 (point 11): a List cell's menu (`inCell`) is named by its own label, not its button, opens on its chosen choice, and keeps each choice's key beside the check as a keycap said as `aria-keyshortcuts`; every other menu is as this decision draws it.*

*Amended for WCAG 2.5.3 (#2833): an item is named by its content, everything but its words hidden from the name, and no longer by an `aria-labelledby` at its words; every key a menu draws is said as the item's `aria-keyshortcuts`, and a choice's count is its description.*

**Decided (the builder of the menu package, 2026-12-10, on the owner's report; the owner reviews it on the pull request).** The
owner found design errors in the menu beside a project's List tab and asked for the menus to be improved generally (issue
#1691). The owner set the goal. The keys, the reachable disabled item, the width cap and the new words are the builder's choices.
Measured on the demo at 1440 and 390, light and dark:

- the view menu opened from its 24px chevron, 58px into the tab and 3px over the bar's line, so it covered the selection line;
- the chevron overlapped the tab by 4px, drawn there with `-ml-1-5` and `mb-1-75` off the scale, and its press area was 24px;
- the menu's "whose view" line was 33px tall, from a 1px nudge;
- every menu had `max-height: none`, so a long one ran past the window;
- the panel's Move to project submenu, a copy of the menu's classes, grew to 741px wide with long project names and kept 32px
  rows on a phone;
- Radix keeps Tab inside an open menu, and the arrows stop at its ends.

**What changed.**

- **One source.** `parts/work-menu.tsx` draws every Projects dropdown menu: `WorkMenu`, and `WorkMenuContent` for a menu
  whose root is its own (a view's tab, the My work Move to menus). The pickers and More filters are popovers. They share only
  the card's and the row's classes, as before. It also holds `WorkMenuSub`, which replaces the panel's copy, and
  `WorkMenuNote`. A submenu's place comes from `useSubMenu` in `ui/menu.tsx`, which Chat's submenu uses too.
- **Anatomy.** Each item has a leading glyph column, its words, then a key, a check or a submenu's chevron. An optional second
  line sits under the words: what a choice does, or why a disabled item is off (Assign to me on an item already yours). The
  words alone are the item's name (`aria-labelledby`), and the second line is its description. An item that is off with a
  reason stays reachable by the arrows (`aria-disabled`, as WAI-ARIA asks), so its reason is said, and choosing it does
  nothing. An item that is off with no reason is passed by. A reached item takes the well's grey (`surface-well`): the table's hover is a step below the card in dark and drew no change. A danger item is tinted red when
  reached. A note under the items it is about is not a group's label.
- **Room.** A dropdown scrolls inside the height Radix measures (`max-h-menu-room`) and is never wider than a tip, so a long name
  ends in an ellipsis.
- **Keys.** The arrows wrap round the ends. Tab closes the menu, from a submenu too, and the focus goes back to its button, or
  to where the menu's own close puts it (a view's tab, a My work row). This is the WAI-ARIA menu button's Tab, without trapping.
- **The view menu** opens under its tab, its left edge on the tab's and 4px below the bar's line, as the right-click menu of a
  view already did. `tabMenuPlacement` turns the two boxes into Radix's offsets as it opens. The chevron sits 4px after the
  tab's words, centred on them, with a 32px press area (44 on a phone). The menu's first line is a group label with its glyph in
  the items' column, 28px tall.

**Rejected.**

- **One component for Chat and Projects.** Chat's menu (`ui/menu.tsx`) has its own type, radius and focus ring, and Chat's look
  is out of scope until its redesign. It only gained the scroll room and the shared submenu placement.
- **A bottom sheet for every menu on a phone.** My work already uses a sheet for its row actions. Moving every menu to a sheet
  changes how each opener behaves, so it is left for a separate decision. The rows are 44px on a phone.
- **Turning the chevron over while its menu is open.** An angle is not on the scale (D-387). The pressed tint already shows the
  open state.

**Cost of reversing.** One file holds the classes and the keys, so either can change in one place. The view menu's anchor is
one function and its call.
