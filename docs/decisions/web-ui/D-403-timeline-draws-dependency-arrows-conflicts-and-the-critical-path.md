# D-403. The Timeline draws its dependencies as arrows, tells a conflict in words as well as red, and shows the critical path on request

**Decided (the owner's approved design, 2026-12-12, `timeline-calendar-v1`, D-397's review answers, and the owner's call on the
Today flag; the builder's choices within them, recorded here).** D-398 drew the Timeline read only; this is the third of its
pull requests (#1691): the `blocks` links as arrows, the items that start too early, the critical path. Moving and making items
on the grid come in the fourth, Calendar in the fifth.

**What changed.**

1. **One definition of an item's days** for the arrows, the conflicts, the path and the slack: the days it is drawn over
   (`spanOf`: an assumed start, an open bar of three days). The design computes all four from the drawn span; `criticalPath` is
   fed those days (`timeline-links.ts`), so a bar and its arrow never disagree. An item of another project is drawn over the
   days its link carries (`LinkedItem.startsOn` and `dueOn`), with no estimate. The links' arithmetic runs over every item of
   the project, whatever a search or a filter leaves in the rows, so a conflict, a name or the path does not change with the
   view; only which arrows are drawn does.
2. **Arrows** (`timeline-arrows.tsx`): finish to start, from the blocker's last day to the successor's first, a milestone's
   diamond stopped short of by 8px. One SVG layer under the rows (so the sticky outline and the scale paint over it), drawn
   for the rows in the window only and for the arrows that touch them, placed in px from the zoom, redrawn per zoom frame while
   the rows stay as they are. The arrows are one path per look (plain, critical, lit, conflict) and one for their heads, not an element each, and are kept for a band of rows past the window until the window leaves it: measured on a slow CI runner, hundreds of elements redrawn per scroll step took the 4× frame p95 from 33 ms to 50 ms, the few paths hold it. The item under the pointer is lit once the pointer rests, as its card is, so a scroll under a still pointer lights nothing. Elbows rounded; a successor that starts before the arrow has room to turn goes back under its
   blocker's row. The arrows of the item under the pointer or the keyboard are lit in today's blue. The layer is `aria-hidden`:
   each bar's row says in its name what blocks it ("blocked by WEB-2, WEB-3"), and an item of another project is named with
   "(other project)". A relates link is no arrow. A link with an end that has no days (a stage or an item with no date), or to a row
   that a fold or a filter has left out, is not drawn; one whose ends both have days is still named in its items' rows when a
   fold hides the other end.
3. **Another project's item** has no row here: its arrow is a 24px stub into or out of the bar with a small marker (a box
   with an arrow leaving it), at the end that is not this project's. The design draws none; this is the builder's minimum.
4. **A conflict** is a successor that starts on the day its blocker ends or before (D-397). Its arrow is dashed and 2px in
   `timeline-conflict`; its bar says "Starts before WEB-2 ends" after it with the alert glyph, its row's name says the same, its
   card says nothing was moved and to change either date, and a phone's list says it under the item. Colour is never the only
   signal: a dash, a glyph and words.
5. **The critical path** is a switch in the Timeline's own controls line ("Critical path"; not on a phone, which draws no
   arrows). On: the path's bars ringed 2px in `timeline-critical` (a milestone's diamond ringed too), its arrows 2px in the same,
   "Critical" after each, a line under the controls ("Critical path, ringed: n items, ends Dec 18 …"), and for an item off the
   path with working days of slack, a hatch (`timeline-slack`, the hatch colour at a finer pitch) from the day after it to the day
   before what it blocks starts, with "n working days of slack" after it. A gap of no working day draws nothing. A loop of
   blockers leaves the switch unavailable: `aria-disabled` rather than `disabled`, so it can be focused, with the line beside it
   ("No critical path: WEB-2 is in a loop of blockers …") naming one item and tied to it by `aria-describedby`. The switch is
   not kept between visits (the design's is session state); with nothing dated linked the line says so.
6. **The Today flag moves from the month line to the day line** (the owner), so it no longer clips the month's label.
7. **Tokens.** `timeline-arrow` (ink-tertiary), `timeline-conflict` (danger-text), `timeline-critical` (ink), each an alias, one
   hop, new roles the design marks; pairs in `pairs.ts`: each at 3:1 on a row, a weekend column, a row under the pointer and a
   chosen row, in the three themes, and the conflict and the critical words at 4.5:1 on the lane's grounds. The slack hatch reuses
   `timeline-hatch`, whose exemption and usage now name it.
8. **The measurement** (`projects-performance.e2e.ts`): the Timeline's run is made again with 10 000 `blocks` links over the
   5 000 items (each leaf blocking the next four, a DAG) and the critical path on, at 1× and 4× CPU, held to the same frame lines;
   `budget:browser` keeps its 4× scroll and zoom medians beside the run without links.

**Rejected.**

- **The design's paint loop** for arrows (rebuilt as HTML per frame): the layer is drawn for the window and nothing else.
- **A native `disabled` switch for a loop**: a keyboard user would never reach the button, and its reason would not be tied to it.
- **The arrows over the rows**: each row is its own stacking context (its `transform`), so a layer above them would paint over
  the sticky outline and the scale; under them it needs no clipping and the lane is transparent.
- **`criticalPath` over the raw dates** (a one-date item a one-day span): the arrows and the slack would then disagree with the
  bars for an assumed or an open item.
- **An arrow to a collapsed branch's summary**: the stage has no days of its own to enter; its blocker is still named in the row.

**Cost of reversing.** Take `TimelineArrows` out of the grid and the switch out of the controls line; `timeline-links.ts`,
`timeline-plan.ts` and the marks on the rows go with them, and the three tokens and their pairs. Nothing on the server or in the
data changes.
