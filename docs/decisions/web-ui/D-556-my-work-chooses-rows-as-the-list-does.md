# D-556. My work chooses rows as the List does, and where it does not, this says why — amends D-416

**Decided (2026-12-31: the builder's choice, issue #3075).** Splitting My work (#2333) left seven places where choosing rows
and its keys differed between the List and My work. Each is now the same, or differs for a reason written here.

**Made the same.**

- **Ctrl or ⌘ A with Shift held is the browser's everywhere** (Chrome's tab search, Firefox's add-ons). The Board and My work
  already left it; the List took it, and no longer does. One predicate (`parts/row-choice.ts`).
- **Escape on a row's box** lets the chosen rows go, the focus back on the row, in My work's three lists as in the List.
- **On a phone a held row is chosen** in My work as on the List and the Board (D-415), its sheet not opened. The sheet's
  *Select* stays. A drift is a scroll, a short press opens the sheet, and a row that left while the finger was down is not
  chosen.

**Kept different.**

- **What Ctrl or ⌘ A chooses.** The List has the rows shown; the assigned work the focused section, as the Board its column
  (D-416): the unit a person plans by. Made by me and Following have no sections, so every row.
- **A guest.** Chooses in the assigned work, to place their own items (D-386). Not in the List or in Following, where the bar
  would have nothing for them to do.
- **Keys from a cell.** The List's cells take the focus (D-446), and a key on one is the row's. My work's rows have no cell
  that takes the focus, so there is nothing to count as the row.
- **When the focus follows Shift and an arrow.** The List moves it at once; My work once the rows are drawn, by the one way
  its focus follows every change. Measured in a browser at the window's foot, both leave the row clear of the bar.
- **Focus after a change from the bar.** The assigned work names the nearest line of an item, the other two lists the item's
  place. In a list of items alone these are one row.

**Cost of reversing.** Each of the three changes is a few lines: the predicate, the box's handler and the hold's handlers on
two rows.
