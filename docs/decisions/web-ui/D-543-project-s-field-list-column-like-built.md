# D-543. A project's field is a List column like the built-in ones — amends D-433, D-440, D-457

*Amended by D-545: the Fields popover lists and moves a field among the columns too, by the same order functions as the heads.*

**Decided (the owner, 2026-12-31: the List's approved pictures; issue #2273).** A project's own fields (D-457) were drawn after
the List's columns, always in the project's order and at one width, under a head with a menu of its own: it could be renamed and
deleted there, but not moved, resized or hidden. A person had to learn two kinds of column on one table. The saved view's contract
had already allowed a field among its columns and their widths (D-431, D-457), so only the web had to learn it.

**What changed** (`apps/web/src/features/projects/views/`).

1. **One head and one menu.** `head-column.ts` reads what a head needs of any column (its name, glyph, edge, bounds, sort,
   grouping), one of the List's own or a field, and `column-head.tsx` draws both; the fields' own heads are gone. The menu
   (`column-menu.tsx`) holds the sorts and Group by; the moves, Hide column and Width; and at the foot, for the project's lead,
   an owner or an admin alone, a field's Edit field… and Delete field…. Whoever may not manage fields is shown neither, off or
   on: the server would refuse them, and a view's own columns are everyone's.
2. **Width is one line of the menu**, the width as it is beside the word. Narrower, Wider, Reset width and Set with the arrow keys
   (once "Width…") are one level in, so a width still changes by single presses (WCAG 2.5.7) and the menu stays short.
   However it is opened, its button, the keys or a right press, the menu hangs under the head's lower edge from the edge of the
   column in sight, inside the frame's sides: the head it is about stays readable (a right press opened it at the pointer).
3. **Alt+← and Alt+→ move the focused head** a place among the shown columns and say it ("Budget moved to place 5"); at either
   end, and on Item, they say why nothing moved. The browser's Back never hears them there.
4. **A field's bounds** are 80 to 480 px whatever its kind. Its standard width is still by its kind and name, on the 4 px step.
   A multi-select shows the options its column has room for as it is drawn.
5. **A field's place in the address and the view.** `cols=` names the shown columns, as before, and every field that was moved, by
   `f:<field id>` where it stands, hidden or not (`hide=` alone says a field is hidden, D-457), so a field shown again comes back to its
   place. A field that stands where it would by itself (after every column, in the project's order) is not named: a field moved
   and moved back leaves no trace, a new field comes at the end of every view, and every older address and view reads as it did.
   A field deleted since is passed over, its place and width with it, and moves no other column.
6. **A field somebody else deletes** (D-514) takes what was open on it with it: its head, if carried, is let go with nothing
   moved; its menu closes, its width being set ends, and the focus goes to the head in its place.
7. **A head carried to an edge of the frame scrolls the columns** (as a Board's card does, #2245), from the edge of the pinned
   columns, since a field can stand far off the frame.

8. The named exception `list-column-width-step-large` (D-440, point 8) is gone: the 32 px reaches no drawn length the gate reads.

An older release reads a List view that places or sizes a field as the nearest one, with Save as new alone
(`runbooks/saved-view-rollback.md`).

**Rejected.**

- **Naming every field in `cols=` once one is moved:** a field made later would then stand in each view where the view was saved,
  and every link would carry eight ids.
- **Fields movable among themselves alone, after the List's columns:** the approved picture has them between Status and Assignee,
  which is why a team adds one.
- **Edit and Delete shown off, with the reason, to whoever may not:** two dead lines in every field's menu, for nothing the
  person can do about it.
- **Narrower, Wider, Reset width and Width… side by side in the menu:** thirteen lines on a field's menu, four of them the width.

**Cost of reversing.** One pull request in the web: the fields go back after the List's columns. A view that places or sizes one
is then read as the nearest one, and nothing stored is lost.
