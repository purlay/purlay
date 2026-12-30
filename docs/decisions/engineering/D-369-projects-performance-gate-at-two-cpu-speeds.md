# D-369. Projects performance gate at two CPU speeds, a stated scroll speed and the first openings

**Decided (2026-12-01, for the owner's confirmation).** The projects design's browser budgets
(`docs/specs/2026-11-29-projects-module-design.md` §6.23) held every line at one profile, the CPU slowed four times, and
measured scrolling a fixed number of pixels a frame, so the speed depended on the display (60 Hz on one machine, 144 Hz on
another) and on the slowdown. Its frame line, p95 ≤ 16.7 ms, sat exactly on one 60 Hz frame, which `requestAnimationFrame`
reads as 16.6 to 16.8 ms: a run that dropped no frame failed by 0.1 ms and a review could not tell it from one that did.
The suite asserted its lines only off CI (D-49) and `budget:browser` did not read its figures, so on a runner nothing gated it.
The first opening of the item panel and of the Board took 0.3–0.5 s even at full CPU speed.

**What changed.**
- `apps/web/e2e/projects-performance.e2e.ts` runs each test twice, from a fresh page at each speed: **1×** and **4×** CPU.
- Scrolling (the List with 5 000 rows, a Board column) and a dragged card: frame time p95 **≤ 16.7 ms and no long task over
  50 ms at 1×; ≤ 33.4 ms (two 60 Hz frames) and no long task over 100 ms at 4×**. A frame line is held to within 0.5 ms
  (vsync jitter), so a frame that is one display frame passes and a dropped one fails. The scroll is driven by time:
  **3 000 px a second**, three seconds down and three back. The display's own frame interval is measured idle and recorded.
- **The first opening** of the item panel and of the Board **≤ 500 ms at 1×**, clicked one second after the project's first
  rows are drawn and before anything else on the page.
- §6.23's other lines stay as they were, held at 4×: a branch ≤ 100 ms to the next frame, a status change in the document
  within 16 ms and in the frame after, the panel again ≤ 100 ms, a cached view switch ≤ 150 ms, CLS ≤ 0.01 (at both speeds).
  The first view switch's 400 ms at 4× is replaced by the first openings' line above.
- **On CI** the lines are still not asserted (D-49: a hosted runner measures several times slower than a laptop, and moves by
  tens of percent between identical runs); `bun run budget:browser` now reads the projects' figures — the medians at 4× and
  the first openings at 1× — and fails a regression against main's last runs that repeats when measured again (D-227).
- The first openings are made fast rather than the line raised: the project screen fetches its other views' chunks and the
  item panel's when it is idle, and a component whose chunk is already here is drawn without `lazy`, so React does not hold
  its content behind a fallback for up to 300 ms (`features/projects/parts/preloadable.tsx`).

**The List's lines added since** (D-432 to D-457; `design/list-table.md`). Each is a row of `bun run budget:browser`, judged
on CI against main; the line is what the test asserts off CI, and the figure is the pull request's own, on a local Mac, p95
unless said. A dash is a line or a figure none was written for.

| Measured, 5 000 items | CPU | Line | Then | Pull request |
| --- | --- | --- | --- | --- |
| Sort by three keys, to the frame | 4× | 150 ms | 78.5 ms | #1869 |
| Sideways scroll, every column at its widest, frame | 1× | 16.7 ms | 16.7 ms | #1876 |
| Column resize, frame | 1× | 16.7 ms | 16.8 ms | #1918 |
| Grouping change, to the frame | 4× | 150 ms | 129.2 ms | #1941 |
| Group fold, to the frame | 4× | 100 ms | 63.9 ms | #1941 |
| Grouped scroll, frame | 4× | 33.4 ms | 16.7 ms | #1941 |
| Row step, to the frame, p50 of two runs | 4× | – | 12.3 and 16.4 ms | #1962 |
| Cell step, to the frame, p50 of two runs | 4× | – | 19.6 and 24.7 ms | #1962 |
| Cell editor opened, to the frame | 4× | 100 ms | 27.4 ms | #1979 |
| Cell saved, to the document | 4× | 16 ms | 23.0 ms, over (D-448) | #1979 |
| Cell menu opened, to the frame | 4× | 100 ms | 34–35 ms | #1999 |
| Cell choice, to the document | 4× | 16 ms | 29–35 ms, over (D-448) | #1999 |
| Cell conflict dialog, to the frame | 4× | 100 ms | – | – |
| Scroll with Labels, frame mean | 4× | – | 19.6 ms | #2037 |
| Labels editor, to the frame | 4× | 100 ms | 85.6 ms | #2037 |
| Grouping by label, p50 | 4× | 1.25 × by priority | 165.4 ms, by priority 164.5 ms | #2037 |
| Eight fields shown: scroll, frame | 4× | 33.4 ms | 33.4 ms | #2176 |
| Eight fields: a field's editor, to the frame | 4× | 100 ms | – | – |
| Eight fields: a field saved, to the document | 4× | 16 ms | 12.2–13.6 ms | #2176 |
| Eight fields: grouping by a field, p50 | 4× | 1.1 × by priority | 0.96–0.995 × | #2190 |

**Rejected.** Keeping one profile at 4× with 16.7 ms for scrolling: a 4× slowdown is a far slower machine than the
"mid-range laptop" §6.23 names, and the line could not be met or failed by 0.1 ms on vsync jitter. Asserting the absolute
lines on CI: it contradicts D-49 and would fail on the runner's speed, not the code's. Counting frames over a threshold
instead of a p95: a p95 against a stated speed and a jitter allowance says the same with one number the other budgets use.

**Cost of reversing.** Constants in `projects-performance.e2e.ts` and the measures' list in
`apps/api/src/cli/budget-browser.ts`; the preloading is one module and two call sites.
