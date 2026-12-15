# D-407. The Timeline moves a focused bar from the keyboard: Left and Right a day, Shift a week, Alt the due day alone — amends D-398

*Amended by D-412: Ctrl or ⌘ moves the start alone, and an end moved alone stops on the other.*

**Decided (the owner, 2026-12-12 design review, D-397; built 2026-12-14).** The Timeline was drawn read only (D-398): a plan
could be looked at but not changed without opening the panel. The review decided the keys: plain Left and Right move a bar a
day, Shift a week, Alt changes only the due date. This builds them, the first of the Timeline's three ways to change a day
(keys, then drag and resize, then drag-create).

**What changed.**

- **`daysAfterKey` (`timeline-keys.ts`)** is the one place a key becomes days: Left and Right shift both of an item's days by one
  or, with Shift, seven (length kept, as `movedDays` does for the Calendar); with Alt only the due day moves, so the bar grows or
  shrinks, and an item with no due day has no end to move. Any other key, and an item with no day, move nothing.
- **The grid asks the same write the Calendar does.** `useReschedule` (`calendar-moves.ts`) shows the change at once, sends one
  write, says it with Undo once the server takes it and gives both days back unless the item changed again; a refusal (a start
  after the due day) is said by `useRefusalToasts`, as on the Calendar.
- **Who and what moves.** Only a person who may edit; a guest's arrows go on walking the tree. A stage's days are what it holds
  and are never moved. A row with children keeps the plain Left and Right for folding (D-398), so it is moved with Shift or Alt;
  a leaf with no day keeps them for walking up to its parent.

**Rejected.**

- **Plain Left and Right moving a row with children too:** the tree's fold and unfold would be lost on every branch, and the
  tree is how the grid is walked.
- **A move mode entered with a key:** one more state to announce and leave, where the owner's review asked for the keys as they are.
- **Moving a stage by moving what it holds:** one key would write every item under it.

**Cost of reversing.** Take the branch out of the grid's key handler and delete `timeline-keys.ts`; nothing is stored and no
write or type changes.
