# D-456. Every day in Projects is picked with one day picker; the bar's typed day needs Enter

**Decided (2026-12-20, projects UI audit F9).** Projects had two ways to enter a day. The item panel, a List cell and New item
used the product's day picker (UX §13), with its month grid, its quick choices, a typed `24.12`, the workspace's day and a
refused start shown with the reason. New project, Edit project, the bar for chosen rows and More filters used the browser's date
field instead, with its own calendar, its own mask and the browser's day.

**What changed.**

1. **One picker.** All four places open `DayPicker`. New project and Edit show it from a field drawn like the form's other
   fields, with the day and its year. More filters uses the panel's small field. The bar uses its Due date button. A start after
   the due date, or a filter's first day after its last, is refused in the picker with the reason, so the dialogs no longer keep
   a check of their own.
2. **The bar shows no day as chosen.** Its rows' days differ, so every pick is a change, No date included. A day typed into it
   is taken by **Enter only**: pressing outside drops what was typed instead of applying it, and the text box's hint says so.
   Elsewhere a typed day is still taken on leaving, as in the item panel, because there it changes one thing.
3. **A filter's No date is "Clear day".** In More filters it sits beside the "No due date" filter, so it is named for what it
   does there: it removes that day. A Between… with one day of the two filters nothing, and the panel says to pick both.
4. **It stays inside the window.** Opened from a form field or the bar, the picker is never taller than the room the window
   leaves it and scrolls inside past that (D-401), as a List cell's does. The item panel's picker is unchanged.

**Rejected.**

- **Keeping the browser's field and styling it:** its calendar, mask and language follow the machine, not the workspace, and it
  cannot refuse a day with the reason.
- **A Set button in the bar's picker:** a second way to take a day that only the bar would have. Enter, the quick choices and a
  day in the grid already do it.
- **Taking a typed day on leaving in the bar too:** one stray press outside would change every chosen row.
- **Filtering on the single day of a half Between… (as Before… or an "after"):** it would quietly become a filter the person did
  not choose.

**Cost of reversing.** Put the four date fields back and the dialogs' own start/due check. About a day, with the tests.
