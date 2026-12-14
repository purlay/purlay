# D-408. The Timeline moves a bar when it is dragged to other days, a day at a time, with Undo — amends D-398

**Decided (the owner, 2026-12-14: "sürükleyerek taşımaya başla").** After the keys (D-407) the second way to change a day on the
Timeline is the pointer: a bar is taken and put down on other days. Resizing by an edge and drag-create are the next two steps and
are not in this decision.

**What changed.**

- **`startBarDrag` (`timeline-drag.ts`)** is written against the page and not the React tree, as the Calendar's drag is
  (D-406): a press that moves under 4px is a click; past that the bar follows the pointer a whole day at a time (its margin is
  the offset, `data-dragging` marks it) and the drop says how many days. Escape, a drag put back where it began, and a cancelled
  pointer write nothing. The click that ends a drag is swallowed, so a bar let go does not open its panel.
- **The write is D-407's.** The grid turns the days into `movedDays` and asks `useReschedule`: shown at once, one request, Undo,
  refusals said by the screen.
- **Who and what is dragged.** Only a person who may edit, only a leaf item's bar or milestone (a stage's days are what it holds),
  and not on a phone. A touch never drags: a finger scrolls the grid, so touch changes days by the panel and the keys.
- **Not yet.** The grid does not scroll while a bar is held at its edge, and arrows and slack bars stay where they were until the
  write lands, then follow the new days.

**Rejected.**

- **Moving the bar with a transform:** the bar already carries `-translate-y-1/2` and a transform would fight it; the margin shifts
  an absolutely placed bar without touching it.
- **Re-rendering the row on every pointer move:** a drag over 5 000 rows would draw them again for a number nobody reads; only
  the held element is written to.
- **Dragging by touch with a long press:** it needs a second gesture to teach and fights the grid's own scroll.

**Cost of reversing.** Remove the `onPointerDown` the bar is given and delete `timeline-drag.ts`; nothing is stored and no write or
type changes.
