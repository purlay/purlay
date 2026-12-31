# D-440. The List's column heads resize, move and open a menu — amends D-433

*Amended by D-543: a project's fields are heads like the others; Narrower, Wider, Reset width and Set with the arrow keys (once Width…) are one level in, under Width; Alt+← and Alt+→ move the focused head; a head carried to the frame's edge scrolls the columns.*

*Amended by D-445: the column menu of Status, Assignee, Priority and Due holds Group by that column, off with its reason where the List is grouped by it already.*

*Amended (#2245), points 1 and 4: the chevron stands over the column's type, before its name, at every width and on number
columns, and a sorted column shows its arrow there, the chevron covering it only while the pointer is on the button or its menu
is open. For a coarse pointer the button is 44 px wide and as tall as the head row (36 px, not grown for it), and the 24 px grip
lies wholly before the edge it moves; a finger or pen let go on a grip within the drag's slop sorts the column under it. Where the column before that edge is narrowed under 68 px its button covers the grip:
accepted, since Narrower, Wider and Reset width in the menu change any width by a tap, so no column is held narrow. A head with
a menu says so (`aria-haspopup`), and refuses the browser's own drag, which WebKit began from the button over selected text.*

**Decided (the owner, 2026-12-17: the List table design and its plan v2, issue #1858; this is its pull request 5b, #1909; the
number is provisional and may be renumbered at merge).**
D-433 gave the List one column model whose widths are one CSS value on the frame, and Fields to show, hide, order and reset
them, but a column could only be resized by editing the address, moved only from Fields, and the head had nothing to open. The
design (spec §4.1, §5, §11) asks for the table's own head to do these, with the keyboard as well as the pointer.

**What changed** (`apps/web/src/features/projects/views/column-head.tsx`, `list-columns.ts`).

1. **A resize grip on the edge that moves** (`gripOf`). 8 px across the edge (`w-list-grip`), 24 px under
   `(hover: none), (pointer: coarse)` (`w-list-grip-coarse`, the `coarse:` variant). Item is `minmax(width, 1fr)` and takes
   the frame's slack (D-433), so with room to spare every column after Item is held against the frame's right edge and its
   *start* edge is the one that moves when it widens: its grip is there, and Item has none (it is as wide as the room left;
   Width… still sets it). With no room, the columns stand from the left and every grip is on the *end* edge, Item's too. A
   drag goes in 4 px steps within the column's bounds and stops where its edge would leave the pointer: with room, at the room
   (Item would reach its own width and the columns run past the frame); without, at the columns just fitting; a pinned Item at
   its 40 % cap. A double click gives the standard width back.
2. **A resize draws no row.** While a grip is held the width is written straight to the frame — `--cols`, the rowgroups' least
   width and `data-pinned`, the three things `columnTemplate` gives the List — and given to the view once, when the pointer lets
   go (one address change, said: "Due is 136px wide"). Escape, or a pointer cancelled, writes back what the view says. The
   component test counts React commits across a 20-step drag (none), and `projects-performance.e2e.ts` holds the drag's frames
   to the D-369 line at 1× on the List of every column at its widest (`budget:browser` row "projects List column resize").
3. **A head dragged among the others** (not Item, not the box; a mouse or a pen, past the List's 6 px slop) leaves itself at the
   carried opacity and draws a 2 px line in the focus colour (the system's highlight in forced colours) where it would land;
   letting go writes `cols=` and says "Priority moved to place 2"; Escape puts it back. The click that ends either drag sorts
   nothing. All a drag holds is the head row's own state, never the List's, whose every render draws its rows.
4. **The column menu** opens from the chevron (20 px, 28 with its reach; on hover and focus, always for a coarse pointer;
   `aria-hidden` and out of the tab order), a right click, or Shift+F10, the ContextMenu key or Alt+↓ on the focused head,
   under the head, and gives the focus back to it. It holds Sort ascending / descending (that column alone), Add to / Flip in
   the sort (with another key in the chain; off with its reason at three), Remove from the sort, Move left / right (off at
   either end), Hide column (the focus goes to the head that takes its place), Narrower and Wider (32 px a press, the menu
   staying open, off with its reason at the column's bounds: a width changed by a single press, neither a drag nor a key, WCAG
   2.5.7), Reset width (off at the standard) and Width…. An item that is off says why under its words. Item's holds its sorts
   and its width alone. One menu for the head row (the item menu's anchor, D-417), opened for a column. A head with a menu says
   its keys (`aria-keyshortcuts`). The chevron and Width…'s width stand clear of the grips, 16 px in for a coarse pointer; an
   end-aligned head's words give way to them, ending in an ellipsis rather than sitting under them.
5. **Width…** is a keyboard mode on the head: ← → 4 px, Shift 32 px, within the column's bounds, drawn on the frame as a drag
   is and shown as "132px" where the chevron stands; each step said, Enter keeps it (and is no sort), the focus leaving keeps
   it, Escape puts it back. Alt+↓ and the mode's keys `preventDefault` before the page's next-unread listener hears them.
6. The heads change the view through `WorkActions.columnsBy`, as Fields does (D-433), and are said on the screen's polite line.
   Each change starts from the columns as last changed, not the render a press began in, so a drag that ends Width… keeps
   the width Width… kept.
7. **The grip's states**: a thin line in the firm edge's colour on the head's hover, the head's full height in the tertiary
   ink on the grip's own hover, the focus colour only while held or in Width…; in forced colours the text's colour, the
   highlight while held (`grip-forced`). A grip held keeps the head's hover, not its sort's pressed look.
8. **Named exception** (D-401): `list-column-width-step-large`, the 32 px of Shift+arrows and Narrower / Wider, an amount a
   width changes by, eight of its 4 px steps.

**Rejected.**

- **The grip always on the column's end edge** (the prototype's): with Item taking the slack, a column after it widened from its
  end grows from its *start*, so the edge under the pointer stays put while the other one moves, and Item's own grip does
  nothing at all at a desk's width. The edge that moves is the one to hold.
- **Letting a drag run past the room** (Item shrinking under its own width, or the columns re-anchoring mid-drag): the edge would
  leave the pointer or two widths would change at once. A second drag, now from the other edge, goes on.
- **Widths in React state while dragging**: every render of the List runs its windowed rows' drawing again, once per pointer
  move; the plan's line is no row drawn during a resize.
- **HTML drag and drop for the heads** (Fields uses it for its list): a drag image instead of the head, no Escape that puts it
  back reliably, and no carried state the head row can draw. Pointer events with the List's slop.
- **A focusable button for the chevron**: a second tab stop per head, and a control nested in the grid's focus target (D-432).
  The keys open the menu from the head.
- **Group by in the menu** (spec §4.1): grouping by priority and due is plan PR 6; the menu gains it there.

**Cost of reversing.** One pull request in the web: the heads go back to sorting alone; widths and order a view keeps stay
readable and changeable in Fields and the address.
