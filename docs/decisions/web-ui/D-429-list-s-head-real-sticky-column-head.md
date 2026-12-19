# D-429. The List's head is a real sticky column head; the List is a treegrid in every grouping — amends D-366

*Amended by D-432: the heads sort — a click by the column alone (again turns it, a third time the manual order), Shift or Shift+Enter/Space adds it to a chain of up to three; `aria-sort` stays on the first key's head, and the others say their place in their name.*

*Amended by D-433: the head and rows draw the columns of one model in the view's order, a grid on one `--cols` value; no column is narrowed at 1360 px or dropped below 1180 px — wider than the frame the rows scroll sideways with the box and Item pinned.*

*Amended by D-445: a group heading folds — `aria-expanded` says whether its items are shown, a click, Enter or ← → fold and open it, and the folds are kept on the device.*

*Amended by D-446: the rows and heads keep one tab stop with an item row's cells too, and ↑ from a cell enters the head in its column.*

*Amended by D-449: the List's scroller is as tall as its head, rows, the room under them and its totals, never taller than the room it has; a short List ends under its totals, and the chosen rows' bar floats in that room, 24 px clear of the last row.*

**Decided (2026-12-16: the owner approved the List table design and its plan; this is its first pull request, issue #1858).**
On main the List's column names were `aria-hidden` boxes drawn above the grid, outside its scroller: a screen reader heard no
column, the current sort was said nowhere, and the head could never move sideways with the rows. The rows said `aria-selected` for
the item open in the panel, not for the rows chosen (D-416), so a chosen row was never heard as selected. Grouped, the List was a
`grid` whose rows carried `aria-level`, a property only a tree grid's rows may have (axe `aria-conditional-attr`). And
`WindowedRows` scrolled a focused row to the scroller's very top, so once anything sticky sat over the rows a row reached by ↑ or
Page Up would hide under it (WCAG 2.4.11).

**What changed.**

1. **The head is row 1 of the grid.** The List hands `WindowedRows` a head (`head`): it is drawn inside the scroller, sticky at its
   top, in a `rowgroup` of its own, the rows in a second one; the head row is `aria-rowindex` 1, the rows count from 2 and
   `aria-rowcount` counts the head. Each head is a `columnheader` with its `aria-colindex`; every item cell carries its own, and a
   line of one cell (a stage, a group, an add line, a refusal) spans the columns (`aria-colspan`). The grid says how many columns it
   draws (`aria-colcount`). Below a laptop's width (1180) the List draws no Priority column at all, where the stylesheet only hid
   it, so the count and the places agree with what is drawn. On a phone the List has no head and its cells name no column: its row
   is a title and a line under it.
2. **The current sort is on its head**: `aria-sort` ascending on Item for Title and on Due for Due, descending on Priority (most
   urgent first); Manual order, Start, Created and Remaining have no column, so no head says it. A head sorts nothing on a click or
   a key yet (Sort does; sorting from the heads comes with multi-column sort).
3. **The keyboard reaches the head**, and the rows and heads together keep one tab stop. ↑ on the first line moves the focus to the head, on Item the
   first time and after that on the head it last left; ← → walk the heads, Home and End go to the first and last; ↓ and Escape go
   back to the first line. The box column's head is its Select every item shown box, which takes the focus itself and keeps
   Space. While the head has the focus no row is a tab stop, and a head that held it and is no longer drawn (a column hidden in
   Fields, Priority below a laptop's width, any head on a phone, the box once no item is left) hands it back to the rows, so the
   grid is never left without one. ↑ and Space on a head scroll nothing. *Not yet one stop for the whole grid*: a stage row's own
   buttons and the focused row's status pill are stops of their own until cells take the focus (the keyboard grid's work).
4. **A tree grid in every grouping.** Grouped by status, assignee or stage, the List is still a `treegrid`: a group's head is
   level 1 and says it is expanded (a group does not fold yet; the fold comes with the group heads' own work), the items under it
   level 2. The plan's stages stay level 1 and their items follow the tree. `WindowedRows` keeps `grid` for My work and the Board.
   The List is a phone's on the stylesheet's own line (`max-phone:`, below 720, the shared `usePhone`), not at it.
5. **Selected is chosen.** A row says `aria-selected` true once it is chosen and false while it is not, and the grid
   `aria-multiselectable`, only where rows can be chosen (not for a guest or a reader); the row open in the panel, an item's or a
   stage's, is `aria-current`.
6. **The focus is never under the head or the bar.** `WindowedRows` keeps a row the keys reach 8 px clear of the head and of
   `insetBottom` (the chosen rows' bar at a desk), the room for the ring of UX §7; a page is the rows between them, and the window
   of drawn rows is found below the head. A row Tab brings back into the List is brought clear too. A row pressed with the pointer
   is not: scrolled on the press, the click that follows would land on another row, so it stays where it was until the click,
   a key or the focus leaving the List. The rows are focused with `preventScroll`, so this is arithmetic in `show()`, not
   `scroll-padding`.
7. **The head lifts once rows run under it**: the card's shadow (`shadow-card`) under its band.

**Rejected.** *`scroll-padding-top` on the scroller*: the rows are focused with `preventScroll`, so it would never apply to the
keys, and the window's arithmetic would still count the head's rows as rows. *A `display: contents` rowgroup* (the prototype's):
older WebKit drops such a box from the accessibility tree; the sticky head box and the rows' spacer are the rowgroups
themselves, so nothing relies on it. *Leaving the grouped List a `grid` and dropping `aria-level`*: a group head is the parent of
the items under it, which only a tree grid can say. *No `aria-expanded` on a group head until groups fold*: the plan's tree grid
names a group as a parent of its items by its level and its expanded state, and its items are shown; a fold that changes it lands
with the group heads. *Click-to-sort now*: it lands once, with multi-column sort, rather than twice.

**Cost of reversing.** One pull request: the head back above the scroller, `aria-hidden`; the rows' ARIA back; the insets left
unused. Nothing is stored, no address or API changed.
