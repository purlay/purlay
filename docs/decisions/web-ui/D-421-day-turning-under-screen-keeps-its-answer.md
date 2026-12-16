# D-421. A day turning under a screen keeps its answer until the new day's arrives

**Decided (2026-12-16: the builder's choice, within the owner's standing "work without asking"; issues #1817 and #1818).** At
00:00 UTC on 2026-12-16 the browser tests of three runs failed at the same minute: in Chromium the Overview's drill list closed
and gave focus back to nothing, and in WebKit a drill list never opened after its figure was clicked. The cause is in the
product, not in the tests. The workspace's day turns at its midnight (`useToday`, D-375), and every read keyed on that day (the
overview, the dashboard's counts, the recorded week, the list behind a number, My work's Done lately, D-413) became a new read
with no answer. The Overview drew its loading skeleton in the dashboard's place, so the dashboard, its open sheet and the
figure the sheet hands focus back to were thrown away. My work's Done lately rows went the same way. A person working across
midnight with the keyboard lost the sheet, its rows and their place. Reproduced with the page's clock run across midnight, in a
component test and in Chromium and WebKit (`projects-focus.e2e.ts`, "the workspace's day turning under an open list").

**What changed.**

1. **A read keyed on the day keeps the day before's answer on screen while the new day's is read** (`keepAcrossDayTurn` in
   `features/projects/today.ts`, a `placeholderData` of TanStack Query). That covers the overview at both depths, the
   dashboard's counts, the recorded week, the list behind a number, Blocked work's list of every blocked task and Done lately.
   Nothing is drawn again from a skeleton, so the dashboard and its figures stay the same elements: an open drill list or the
   week's changes stays open with its rows (the sheet is not opened again, so nothing in it is reset), and Escape gives focus
   back to the figure that opened it. When the new day's answer arrives, it takes the old one's place as any refetch does (a
   change to an item already reads these again): a list then holds its first page again, as after any refetch. Until then the
   head's "as of" names the week without a time, since the answer on screen was not read for the new day.
2. **Only the day may differ.** The old answer is kept when the previous read's key differs from the new one in its
   `YYYY-MM-DD` parts alone (`onlyDayDiffers`). Another workspace, another depth, another zone or another list never shows this
   one's answer; those still draw their loading state.
3. **What a screen works out from the day itself moves at once** (the week's first day, "Today" on the calendar, the overdue
   mark), as before: the rule is about the server's answers, not about the day the screen judges by.
4. **Other screens** were checked for the same hazard: the List's, Board's and Timeline's due marks and the project screen judge
   by `useToday` without a read keyed on it, so the turn redraws them in place and removes nothing. Only the reads in item 1 had it.

**Rejected.**

- **Bare `keepPreviousData`** (as the item picker uses): it would also show one workspace's, zone's or list's answer for another.
- **Freezing an open sheet on the day it was opened**: the sheet already follows every other refetch in place; a second rule
  for midnight alone would make it disagree with the dashboard under it.
- **Only finding the opener again by a data attribute after a redraw**: the sheet's own state lives in the dashboard that was
  thrown away, so the sheet still closed. Keeping the answer keeps the elements, which makes the focus return the existing one.

**Cost of reversing.** Remove the `placeholderData` lines and the two helpers; the component and browser tests named above then
fail, as they did before.
