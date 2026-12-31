# D-527. A Board's digits and its cards' Move to are its columns — amends D-389, D-452, D-457

*Amended by D-528: grouped by label too, they are the Board's columns.*

**Decided (2026-12-30, under the owner's authority for the Board's open points, #2203).** A Board grouped by priority or by a
single-select field took a card to another column by a drag alone. The card's menu and the digits `1`…`9` still meant the
statuses, which that Board does not show, so nobody without a pointer could move a card across what they saw: not from the
keyboard, not by touch (the drag is the mouse's), not with a screen reader. And an option's column offered no Add, because an
item could not be made with a field's value.

**What changed.**

1. **Move to, in a card's menu, lists the Board's columns** where it is grouped by status, by priority or by a field: in their
   order, each under its column's mark, the first nine with the digit that moves the card there, the one it is in checked. A
   column the view hides is listed and counted too, so a digit means the same column whether or not another is hidden.
2. **The digits move the focused card to that column**, and the focus goes with it.
3. **Grouped by person, both stay the statuses.** The columns there are the people who hold work, oneself first: they come and
   go with the cards, so `2` would be another person after one move. A card has a person picker and Assign to me for that.
4. **One move for every grouping** (`views/lane-move.tsx`): a drag, the menu and a digit all go through it, each kind of column
   by the one change of an item it already had, with its Undo, its refusal and its conflict note.
5. **An option's column has Add**, and what it makes holds the option: `CreateWorkItemRequest` takes an optional `fieldValues`,
   by the update's rules, written in the item's own transaction, so a value refused makes no item. No migration; a client that
   does not send it is answered as before.
6. **A windowed column gives the fields' line only to the cards that hold a value**: before, a card without one was drawn as
   tall as one with it, empty at its foot.

**Rejected.**

- **Both lists in the menu, the statuses and the columns:** two lists of near-equal weight in a menu that is long already, and
  one row of digits cannot mean both. The status is a press away in the item's panel.
- **A modifier for the columns (`Alt+1`), the plain digits staying the statuses:** the plain key would then change something the
  Board does not show, the card staying where it is with only a toast to say so.
- **Adding in an option's column by a second request:** an item that stands in Empty when the second fails.
- **People on the digits, in a fixed order:** a stable order would need every member listed, past nine in most workspaces.

**Cost of reversing.** Point `targets` in `views/use-board-columns.ts` at the statuses again; `fieldValues` on a make can stay, as it
is optional.
