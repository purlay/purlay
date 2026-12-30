# D-528. A Board by label, and a project's labels managed in one dialog — amends D-439, D-389, D-527

**Decided (2026-12-30, under the owner's authority for the labels' open points, #2044).** D-439 gave a project labels and left three
things out of the web: the Board's columns by label, because a card dropped in another label's column has no single meaning; a row
of them in the item panel; and any place to rename, recolour, order or delete one. So a label made with a spelling mistake kept
it, every label made in the web stayed grey, and on a phone an item's labels could be read in the List and changed nowhere.

**What changed.**

1. **Group offers Label on the Board**, after Priority: a column per label in the project's order and tone, one with no card
   too, and No label last. A card stands once, under its first label, as in the List's groups, and the choice says so.
2. **A card moved to a label's column takes that label in its first one's place;** the others it wears stay, in their order, and
   one it wears already is not worn twice. That is the one reading under which the card stands where it was put and nothing it
   does not show is lost. **No label takes them all off**, as a card with any left would stand under that one; Undo brings
   them back. A drag, Move to, a digit and many cards together all do this (`views/label-move.ts`, D-527's one move).
3. **A label's column has Add**, and what it makes wears the label: `CreateWorkItemRequest` takes an optional `labelIds`, by the
   update's rules, written in the item's own transaction. The server wrote labels with an item already, for templates and
   repeats. No migration; a client that does not send it is answered as before.
4. **The item panel has a Labels row**, after Priority, at the desk and on a phone alike, which opens the picker the List's cell
   opens (`labels/item-label-picker.tsx`).
5. **One dialog changes a project's labels** (`labels/label-dialog.tsx`): their names, their tones, their order, new ones and
   deleted ones, sent together by one Save, in the lines the field dialog changes a choice's options in. Deleting one that items
   wear asks first, with how many. It opens from the picker's last row, the List's Labels column and a label's column of the
   Board, for whom the server lets (the lead, an owner, an admin; D-439 point 5) and for nobody else.
6. **A label made in the picker stays neutral.** A member makes one in passing; its tone is chosen in the dialog.

**Rejected.**

- **A drop that adds the label, or puts it first and keeps the old first behind it:** each drag would leave one more label on the
  card, up to the ten it may wear, and moving it back would not undo the move.
- **Rename and Colour in a column's own menu, as a status has:** a second place for what the dialog does, on the Board alone, and
  no place for the order.
- **A page of the project's settings:** a project has none, and labels are changed while they are used.
- **Saving each change as it is made:** a delete that takes a label off many items should not follow one press, and an order
  moved by four steps would be four writes.

**Cost of reversing.** Leave `label` out of `boardGroupingPart`: a view saved by label then draws the statuses, as before. The
dialog and the row are the web's alone; `labelIds` on a make can stay, as it is optional.
