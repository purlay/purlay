# The Projects List's table

What the List is made of, and where each part lives. How it behaves for a person, in full, is `UX.md` (Projects); why, the
decisions named here. Paths are under `apps/web/src/features/projects/`.

## Columns

One model, `views/list-columns.ts` (D-433). Widths are px; a drag or the arrow keys move them in steps of 4 within the bounds, and a
view keeps the ones changed (`w=` in the address). The standard widths are the `size-list-*` tokens.

| Column (key) | Standard width | Bounds | Shown at first | Sorts |
| --- | --- | --- | --- | --- |
| the box that chooses a row | 36 | fixed | yes, always first | no |
| Item (`title`) | 360; 312 beside Labels | 240–720 | yes, never hidden or moved | yes |
| `status` | 128 | 96–240 | yes | yes |
| `assignee` | 148 | 44–280 | yes | yes |
| `start` | 96 | 80–160 | no | yes |
| `due` | 96 | 80–160 | yes | yes |
| `priority` | 96 | 44–180 | yes | yes |
| `estimate` (drawn to the end edge) | 100 | 64–140 | yes | yes |
| `labels` | 120 | 96–360 | no | no |
| `createdBy` | 148 | 44–240 | no | yes |
| `editedBy` | 148 | 44–240 | no | no |
| `edited` | 96 | 80–160 | no | yes |
| a project's field (`f:<field id>`, D-543) | by its kind and name | 80–480 | yes, after the others | yes |

- A person's column 64 px wide or less draws the face alone.
- Item takes the room left over. Where the columns are wider than the frame, the rows scroll sideways and the box and Item
  are pinned: Item at most 40 % of the frame, nothing pinned where the two would pass half of it (`columnTemplate`).
- Grips stand on the edge that moves (`gripOf`, D-440). A head can also be dragged to another place; its menu moves, hides
  and resizes it without a pointer.
- A project's fields stand after the columns in the project's order until one is moved; a view names only those moved
  (`withoutStandingFields`), so a new field comes at the end of every view.
- Row height follows the view's density: 32, 40 (the default) or 48 (D-436).

## Head, groups and totals

- The head is a row of the tree grid, inside the scroller and sticky at its top; each name is a column header and the sorted
  one says `aria-sort` (D-429, D-432). A phone draws none.
- Group headings fold, and the one whose rows are under the head is held there as a copy a screen reader does not see
  (D-445).
- A second grouping cuts each group into sub-groups (D-542): their headings are 36 px at every density, a step (24 px) in, a mark and a name
  without a pill; items stand one step further in, with no tree lines. The group's heading and the sub-group's are held
  together. On a phone the group's heading is 48 px with no air above it, the sub-group's a step in, and items are not indented.
  Sub-group in the Group menu chooses it: an item with the layers mark and what is chosen, a long name of a field cut before the
  item's own words, and a menu of its own beside it, over it on a phone.
- A row of totals is sticky at the foot: items, share done, people, late, estimate, and under every column past Item the
  calculation the view keeps (D-445, D-457, D-542); group headings say the same ones over their own items. An amount that
  does not fit is not drawn rather than cut ("…" at the foot), and is still said. A phone draws none.

## Keyboard

The APG tree grid (D-446), with one Tab stop among rows, heads, cells and totals.

| Keys | Do |
| --- | --- |
| `↑` `↓`, the page keys | Walk the lines, keeping the cell's column |
| `→` on a row, then `←` `→` `Home` `End` | Enter Item's cell and walk the row's cells; `←` on Item or `Esc` returns to the row |
| `→` `←` on a group's heading | Open it, then go to the first line under it; fold it, then go from a sub-group to its group |
| `Ctrl/⌘` with `Home` or `End`, `⌘↑` `⌘↓` | First or last row |
| `↑` from the first line, `↓` from the last | The head, the totals |
| `Enter`, `F2` on a cell | Edit in place (D-448): Item, Estimate in a field; Status, Priority, Assignee, Start, Due, Labels in a picker; a field by its kind; elsewhere, and for a reader, open the item |
| `Space` | Choose the row |
| `Enter`, `Space` on a head; with `Shift` | Sort by it; add it to the sort (three keys at most) |
| `Shift+F10`, the menu key, `Alt+↓` on a head | The column's menu |
| `Alt+←` `Alt+→` on a head | Move the column a place |

The whole list of keys is `UX.md`'s shortcut table.

## Phone

No head, no cells, no totals: a row is a card (D-458). The title has two lines at most (one in a windowed List), and under it
one line holds the status pill, Blocked and Blocks, the due day, the face, the priority and the first label. A row is 64 px
at every density. Holding a row chooses it (D-415).

## Fields of a project

Each field is a column keyed `f:<id>`, after the others (D-457; `fields/field-text.ts`). At rest it is as wide as its kind
(select 132, multi-select 184, number 120, date 112, person 200, checkbox 112, text 176, URL and e-mail 184), or wider where
its name needs it. Fields shows and hides each for the view, with the columns above; the "+" at the head's end adds one, for the
project's lead, an owner or an admin.

## Speed

The List draws only the rows in view. It is held at 5 000 items by the lines in D-369.

## The Items list over every project

The Overview's Items view (D-550) is this table without its editing: Item, Project, Status, Assignee, Due date, Priority and
Estimate, 40 px rows, the column types in the head, priority as mark and word. The first column has the box that
chooses the row, and the head's box over them chooses every row read so far (D-563); the bar is the List's. On a phone a row is
up to two lines of the title, then the project, the due day and who has it, as in My work, and its box is drawn while rows are
chosen (D-415). It draws only the rows in view from 200 rows on and reads a page of 100
as the end comes near.
