# D-545. The Fields window holds every column in one order, and the List's "+" brings a hidden one back — amends D-433, D-457, D-543

**Decided (the owner, 2026-12-31: the List's approved pictures; issue #2273).** D-543 made a project's field a column like the
others, but the Fields window still listed fields apart, in the project's order, with no grip and no width, and the "+" at the
head row's end offered a new field alone: a hidden column came back only by way of Fields.

**What changed** (`apps/web/src/features/projects/`).

1. **One list in the view's order.** Fields lists the List's columns and the project's fields together: the shown ones, Item
   locked first, under "Shown columns", the hidden ones under "Hidden". A field has the grip, the box, the width (with its way
   back to the standard one) and, for who may manage fields, its own menu. A hidden column has no grip and no width: a view
   keeps no place for it.
2. **One rule of order.** The window moves a column by the functions the heads use (`movedAmongShown`, `placedAtShown`,
   `keptColumns` in `views/list-columns.ts`), so a field moved there and moved back leaves no trace, as from its head. The window
   has no rule of its own (`placedAmongShown` is gone).
3. **Three ways to move**: a drag, landing before the row it is dropped on or, on its lower half, after it (so the end is
   reached); Alt+↑ and Alt+↓ on the row's box; and the grip's menu, Move up and Move down, a single press each (WCAG 2.5.7). At
   an end the item is off and says why.
4. **The "+"**, where columns are hidden, is "Add column": the hidden ones first, in the view's order, then New field, under
   which the kinds are as before. A column chosen is shown, said, and its head takes the focus. Where none is hidden it opens
   the kinds straight away, as before. It stays for who may add a field alone; everyone shows and hides columns in Fields.
5. **The foot's hint** is "Drag" alone, so Show the default fields is drawn whole in Turkish too. The keys are still said to a
   screen reader on each shown column's box.
6. **The foot stays on the window's bottom edge** while the rest scrolls above it (a short window, 200 % zoom), and a row the
   keys bring into view stops above it.
7. **A cut name is said whole** by the one tip for cut titles (`ui/clipped-title-tip.tsx`), from the pointer and from the
   keys. The tip is now said again a frame after the keys' focus, so the scroll that brought the row into view does not take
   it away.

**Rejected.**

- **A "⋯" menu on every row for the moves:** eleven more glyphs in a column the approved picture leaves clean, when the grip
  is already where a person takes hold of a row.
- **A grip on a hidden column, dragging it to show it:** a second way to show a column, and a place the address cannot keep.
- **The "+" for who may not manage fields:** a button the approved screen does not have, for what Fields already does.

**Cost of reversing.** One pull request in the web. Nothing stored changes: the view's order and widths are read as before.
