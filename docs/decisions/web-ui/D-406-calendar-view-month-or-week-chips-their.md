# D-406. The Calendar view: a month or a week of chips on their days, drag to reschedule with Undo, quick add, an agenda on a phone

**Decided (the owner's approved design, 2026-12-12, `timeline-calendar-v1`, and D-397's review answers; the builder's choices
within them, recorded here).** D-398 drew the Timeline read only and D-403 gave it arrows; this is the fifth pull request of
#1691: the Calendar tab. `calendar` joins `SHIPPED_VIEW_KINDS`, so it is a tab and a type of "+ View" (the "Coming in 0.11" line
has nothing left to say, and `UPCOMING_VIEWS` is empty). My work stays the List only. It is a lazy chunk, loaded like the other
views.

**What changed.**

1. **The month** is six weeks, from the week its first day is in, the week starting as the language says (D-397:
   `weekStartOf`); a day outside the month is quiet. **The week** is seven days under the week's name. Month or week, and
   **Show spans** (on at first), are the person's, per view, on this device (`calendar-prefs.ts`, the Timeline's pattern; a
   store that cannot be read gives the default). The tray's open state is kept with them. A phone always draws the agenda.
2. **What an item is drawn as** (`calendar-model.ts`, pure): from its start to its due day when it has both and spans are on;
   else a chip on its due day; else on its start day. A container is never drawn; an item with neither day is in the No dates
   tray. A span is cut at each week's edge (square corner on the side it goes on past). Lanes are laid first-fit, what falls due
   in the week first so a long span never hides a due day; a month's week holds as many lanes as its measured height does
   (at least two), the last kept for **"+n more"** on a day that has more than that, which opens the day's list. A span whose
   lane would sit over a day that needs "+n more" is not drawn: the day counts it (repeated until no chip stands over one). The week view has no cap.
3. **Chips** are in the status's tone (the Timeline's bar look): a span is the status tint with its hue's edge and glyph, a due
   day or a start alone is a quiet chip with the hue's dot. A late item has a 2px danger edge on its right; its name, its card
   and the agenda say how late. A chip of one day in a month shows its title; the key joins it where there is room (a span, the
   week view), and always in its name and card. The card is the Timeline's (`TimelineCard`), after the same rest, kept while the
   pointer is on it, closed by Escape or a scroll.
4. **Roles and keys.** A grid of rows (weeks) of cells (days) under a row of column headers. A chip belongs to the cell it
   starts in (drawn across the following cells by its own placement), so a screen reader meets it among that day's contents and
   no button sits directly in a row. A day's name is its date, "today", and how many items touch it. The chosen day is the one
   cell in the tab order; arrows, Home and End move it (a month or week follows it), PageUp and PageDown a month (a week in the
   week view), **Enter opens the day's list**, N a quick add on it, T goes to today. The list is a dialog beside the day: the
   focus goes to its first item, arrows walk it, Enter opens an item, **Alt with Left or Right moves the item a day** (the
   keyboard's way to a drag), Escape, a click away or Tab out closes it.
5. **Changing dates is for those who may.** A chip dragged onto another day moves both its days by the same number of days
   (the grab day to the drop day, so a span keeps its length and a start keeps its distance to the due day); an item from the
   tray dropped on a day is due on it, or Shift + Enter gives it the chosen day. One write (`startsOn` and `dueOn` of the
   change), shown at once through the screen's `actions.change` (its `shown` now takes `startsOn`), said with **Undo** only once
   the server took it, and Undo gives back both days unless the item was changed again since. The server holds start ≤ due on the
   pair it is sent, so a move never breaks it; any refusal (a stale write, no right) is the screen's note, said by the toast
   every view raises (`refusal-toasts.ts`, new, used by the Calendar). The WIP hard limit is not involved: no status changes.
   The drag is the page's (`calendar-drag.ts`): a copy follows the pointer, the day under it is marked by an attribute, nothing
   is drawn per pointer move; Escape or a cancelled pointer gives it up and says so.
6. **Quick add** (editors): a "+" on a day, on hover and focus, or N, opens the Projects add line in the cell (`AddItem`: Enter
   adds and keeps the line open, a click away adds what was typed, Escape discards). The item is made with the day as its due
   day in the project's **current stage** — the rule New item already follows (`currentStageOf`: the open stage due first, else
   the first made) — so a task goes to one place whatever screen makes it; with no open stage it is made at the top. D-397's
   "first open stage" is read as that rule, not a second one.
7. **A phone** has no grid: the head (month, arrows, Today), a month to choose a day from (44px days, a dot for each item due,
   red for a late one), and under it the agenda from the chosen day: three weeks of days with something starting or due, each
   under a sticky day header, items in 44px rows saying their key, days and lateness. It is for reading; dates are changed in an
   item's panel.
8. **States.** Loading is a skeleton of the weekday row and five weeks (`SkeletonCalendar`); a failed read is the screen's own
   error with Retry; a range with nothing dated says so for that range ("Nothing is dated in January 2027") and, for an editor,
   what to do; a guest is told the Calendar is for reading and gets no "+", no drag and no Shift + Enter.
9. **Tokens.** The design's Calendar uses what the Timeline has: today's number is `timeline-today` with `timeline-today-ink`
   (the check fill in the dark themes), a weekend is `timeline-weekend`, a drop is `drop-edge` on `accent-subtle`; their usage
   notes now say the Calendar too, and their pairs already hold every ground the Calendar puts them on. New sizes, each named
   for the role the design gives it: `size-calendar-week` 120px (a month week's least height: the day number, two chips and "+n more"; the design's 96px held one chip in a screen with this much chrome above it), `size-calendar-month` 820px (the month's least height: head, weekdays and six such weeks, under which the page scrolls), `size-calendar-week-view` 560px,
   `size-calendar-day-list` 300px, `size-calendar-day-list-max` 360px, `size-calendar-lift` 220px (the copy a drag carries) and
   `size-calendar-title` 160px (the month name's least width in the head). No threshold changed. One named exception,
   `calendar-week-columns`: a week's `calc(100% / 7)`, a count of days and not a length.
10. **Shared code.** What the Timeline and the Calendar both read off the project (a status's look, who has an item, its key)
    is `item-looks.ts`, used by both; the Timeline's tray takes a hint, a drag start and a Shift + Enter for the Calendar and
    is otherwise as it was.

**Measured** (`projects-performance.e2e.ts`, a project of 5 000 items with 1 000 dated inside the month today is in, Chromium,
the CPU at its own speed and slowed 4×; the month is drawn from nothing nine times by List ↔ Calendar, the month changed to one
with nothing and back eight times, three chips dragged across the days with a real write each):

| | 1× | 4× |
|---|---|---|
| first Calendar from List, to the frame | 46.7 ms | 163.1 ms |
| the Calendar drawn again, to the frame (median, p95) | 23.1, 27.7 ms | 102.8, 112.3 ms |
| the month back to the one with 1 000 items (median, p95) | 15.0, 15.7 ms | 49.3, 53.7 ms |
| chip drag, frame median, p95, longest task | 16.7, 16.8 ms, none | 16.7, 16.8 ms, none |

The lines are the existing ones (a cached view switch ≤ 150 ms and the frame lines at 4×); no new threshold. A month's DOM
is bounded by its lanes whatever the number of items (the layout is one pass over them, bucketed by week).

**Rejected.**

- **A chip an element in every cell it covers:** a 4-day span would be four buttons, four names, four tab stops; one chip
  placed across the cells keeps one name per item per week.
- **Chips as children of the week's row** (the design's markup): a button directly in a `row` is not valid; the chip is in its
  first cell and placed by the week.
- **State per pointer move for the drag** (a React drop target): a month with a thousand items redraws; the attribute on the cell
  and the copy are the page's, and the screen hears of the drop only.
- **Hiding a span only on the days that overflow:** a chip cut at an overflowing day reads as two items; the design's rule
  (not drawn, the day counts it) is kept.
- **A second "first open stage" rule for quick add:** the product already has one for where a new task goes.
- **A mini month beside the week or a phone's drag to move:** a finger moves dates in the panel; the agenda reads.

**Cost of reversing.** `calendar` leaves `SHIPPED_VIEW_KINDS` and `PROJECT_VIEWS`, and returns to `UPCOMING_VIEWS`; a saved view
of the kind is left out of the bar as before (the server keeps it). The new files go with their tests, the Timeline goes back to
reading its looks in place, and the tokens are seven sizes that nothing else reads. The per-device choices stay in the browser's
storage unread.
