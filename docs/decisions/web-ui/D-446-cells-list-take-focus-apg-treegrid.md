# D-446. Cells in the List take focus (APG treegrid) — amends D-366, D-429, D-445

*Amended by D-448: Enter and F2 on the Title and Estimate cells edit them in place (for whoever may edit); on the other cells they still open the item in the panel.*

**Decided (the owner, 2026-12-17: the List table design and its plan v2, issue #1858; this is its pull request 7, issue
#1957; the number is provisional and may be renumbered at merge).**
The List was a tree grid whose rows alone took the focus: → on an open branch went to its first child, a column could not be
reached from the keyboard, End and ↓ never reached the row of totals (#1951), and an item row's own opaque box, its tint and
its pinned columns painted over the row's inward ring (#1944). The design (spec §5, §7, focus rules) asks for the APG tree
grid's cells, a row that leaves the view handing its place on, and a ring that is always seen.

**What changed** (`apps/web/src/ui/grid-focus.ts`, `apps/web/src/ui/windowed-rows.tsx`,
`apps/web/src/features/projects/views/tree-view.tsx`, `tree-row.tsx`, `list-totals.tsx`, `screen-keys.ts`,
`parts/kept-place.ts`, `apps/web/src/index.css`).

1. **One predicate, one place.** A key is the grid's when the focus is on a row or on one of its cells (`data-cell`), never on
   a control inside them (`ownRowOf`). The row's own keys, the screen's keys (`placeOf`) and `WindowedRows` all ask it, so I,
   D, 1…9, Space, Shift+↓, ⌘/Ctrl A, Shift+F10 and Escape work from a cell as from its row. The steps are pure
   (`rowStep`, `cellStep`, `jumpOf`) and tested key by key.
2. **Cells are opt-in** (`cellsOf`): the List's item rows at a desk walk every drawn column but the box (Space chooses from any
   cell, so the box needs no stop of its own). Board columns and My work keep rows alone; a phone's rows have no cells.
3. **Row mode and cell mode.** → on a leaf or an open branch enters Item; → on a closed branch opens it first, as before. ← →
   Home End walk the cells, ← on Item gives the focus back to the row, and Escape does too once the chosen rows were let go (the
   row's own Escape comes first). ↑ ↓ and the page keys keep the column; a stage, a group heading or an add line has no cells,
   so it takes the focus itself and the column waits for the next item. **A stage's and a group's → stay as they were** (open,
   then the first child): they have no cells, and the folds are their only keys. This differs from the APG pattern on purpose.
4. **One Tab stop.** Only the cell holding the stop has `tabindex="0"`; the other cells have none, so a pointer press still
   focuses the row (and the row's click handlers keep working). Tab and Shift+Tab leave from the cell and come back to it.
5. **Jumps.** Ctrl or ⌘ with Home or End, and ⌘↑ ⌘↓, go to the first or the last row in every `WindowedRows` (List, Board
   column, My work), keeping a List cell's column. Home and End alone stay as they were.
6. **The totals are a stop like the head** (#1951). ↓ on the last line enters the row of totals at the walked column (else
   Item); ← → Home End walk it; ↑ goes back to the last line in that column, Escape to the row itself. The jumps go to the
   first and the last row from the head and the totals too, and never land on them: the totals are not a row of work. The
   stop leaves an edge (head or foot) when the key is pressed, not when a row takes the focus, since a cell is focusable only
   while it holds the stop.
7. **The focus is kept by key.** The active row is its index and its key: rows sorted anew around it (someone renames a
   sibling) leave the focus and the stop on it; a row gone hands the stop to the line now at its index.
8. **A row that leaves the view** (a filter, Hide finished; the person's change or someone else's) with the focus on it hands
   the focus to the nearest item through the one rescue (`useKeptPlace`), in the same column, and says politely "{key} no
   longer matches the filters" when the item still exists but is filtered out; one somebody else deleted is said as removed (D-417, #1861), and a row that leaves while the focus is elsewhere says nothing.
9. **Enter and F2** on a cell open the item in the panel; on Due, with its due field open. The other fields' editors in the
   cell come with plan PRs 8 and 9.
10. **The quick actions** show on the row's hover and its own focus, and on their own focus, never on a cell's: a cell's ring
    is not crossed by them.
11. **The ring** (#1944). An item row's box (`data-row-box`) draws the row's keyboard ring on a `::before` layer above its
    cells and the pinned box and Item (`z-overlay` inside the isolated box), 2px inward, `:focus-visible` only, none after a
    pointer press; a cell's ring is the List's 2px inward outline. Both are outlines, so forced colours keep them.

**Budgets** (`projects-performance.e2e.ts`, `budget:browser`): a step of ↓ among the rows and a step of → among the cells, at
5 000 items and 4× CPU, are measured to the document's change and to the next frame; the key handling from a cell adds no
measurable cost to a row step.

**Rejected.**
- *The box column as a stop*: Space already chooses from any cell, and a stop that only holds a checkbox doubles the walk.
- *Every cell with `tabindex="-1"`*: a pointer press would focus the cell, not the row, and change what a click does.
- *Home and End to the head and the totals*: the APG grid's Home and End stay in a row; the edges are reached by ↑ and ↓.
- *→ into a stage's or a group's heading as a cell*: a heading's only keys are its folds; a cell there would hold nothing.

**Cost of reversing.** One pull request in the web: drop `cellsOf` from the List and the cells' `data-cell`, and → goes back
to the first child; nothing is stored and nothing on the server changes.
