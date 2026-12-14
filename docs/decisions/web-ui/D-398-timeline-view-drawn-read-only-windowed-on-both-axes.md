# D-398. The Timeline view is drawn, read only, windowed on both axes, its zoom one custom property

*Amended by D-405: a phone's outline is 192px and shows an item's title, not the key alone.*
*Amended by D-407: a focused bar is moved from the keyboard.*
*Amended by D-408: a bar is moved by dragging it.*

**Decided (the owner's approved design, 2026-12-12, `timeline-calendar-v1`, and D-397's review answers; the builder's choices
within them, recorded here).** D-397 put the server and the shared types ahead of the screens; this is the second of the
Timeline's pull requests (#1691): the view itself, with nothing that moves a date yet. Arrows and the critical path come in
the third, moving, resizing and making items on the grid in the fourth, Calendar in the fifth.

**What changed.**

- **Timeline ships** (`SHIPPED_VIEW_KINDS`, `PROJECT_VIEWS`): a standard tab beside List and Board, a type of "+ View" ("My
  timeline", "Zaman çizelgem") and of the New view form. Calendar stays upcoming in the menu, disabled, with its release.
- **What an item is drawn as** (`views/timeline-model.ts`, pure): both days, a bar over them; a due day and an estimate, a bar
  whose start is assumed, the estimate in working days (`WORKDAY_MINUTES` each, part of a day a day) back from the due day,
  hatched (`timeline-hatch`) and said after the bar; a due day alone, a milestone; a start alone, an open bar of three days
  without its right edge, "No due date" after it; neither, a row that says No dates and a line in the No dates tray. A stage,
  and a parent with no days of its own, draws the span of what is under it (`timeline-summary`), filled as far as it is done.
  A bar wears its status's tone: the pill's tint, an edge of the hue's dot (green and amber a step darker in the light theme,
  `bar-edge-*`), its sub-items done as a 2px line and "done/total" inside it when the title fits, after it when not. A late
  item has a red right edge and "n days late". Weekends are Saturday and Sunday; the scale's weeks start as the language says.
- **The rows are the List's tree**, opened and closed in the same store (`useExpanded`), what a search finds opened as in the
  List (`useRevealed`), sorted by the view's sort.
- **Drawn for 5 000 items.** The rows are windowed (`windowOf`) and placed by `transform`; the row with the tab stop stays
  drawn. The scale, the weekends and the week lines are drawn for the days in sight and a viewport's width either side, again
  only when the sight leaves that window. A day's width is one custom property on the scroller (`--day`): every bar, label and
  line is placed by `calc(var(--day) * n)`, so a zoom frame changes the property and the scroll, and no row is drawn again; the
  bars' inside labels are laid out once the zoom rests (150 ms). Ctrl or ⌘ with the wheel, and two fingers, zoom around the
  pointer, applied once a frame; a preset glides 200 ms, at once under reduced motion. The zoom is held between 1.5 and 72 px
  a day; the presets are Day 48, Week 16, Month 4, Quarter 2, and the scale's tiers follow the width, not the preset.
- **Its controls are its own line** under the screen's toolbar: the zoom's presets, Today, and the No dates switch with its
  count. The screen's toolbar draws no Group, Sort or Fields for a Timeline. A phone has Chart | List, Week | Month and Today.
- **Zoom and tray are the person's**, per view (the standard tab and each saved view of kind timeline), on this device
  (`purlay.projects.timeline.v1.<person>.<project>.<view>`), read and written under try/catch; each view is drawn afresh when
  the tab changes, so one Timeline's zoom never carries into another's. The tray opens at first on a window of 1 200 px and
  wider; closed from inside, the focus goes back to its switch. A phone offers week and month, and opens a kept day or quarter
  at a week.
- **Read only in this stage.** A bar, a milestone or a row opens its item; Enter too. The keys: ↑ ↓ Home End PgUp PgDn rows,
  → ← open and close a branch or step into and out of it, T today, + and − the zoom. The tab stop follows its item, not its
  place, so a fold or a change above it never hands it to another row. A guest is told members change dates (an archived
  project says it is archived in the screen's own head); on a phone the timeline is for reading, with the list beside it, every
  depth of it, drawn in windows. The tray's words say an item is given a date in its panel.
- **The card** a bar shows after 350 ms under the pointer shows too for the row the keyboard focuses; the pointer may cross
  onto it and stay, Escape closes it wherever the focus is, and leaving the grid takes it away (WCAG 1.4.13).
- **Semantics.** A tree grid whose first row names its two columns (Item, Dates); each row is named with its key, title,
  status, days, lateness and assignee, and its second cell says its days in words, for a reader going cell by cell. A day of
  another year is said with its year.
- **States.** The screen keeps its own loading, error, empty-project and no-match states; the Timeline adds its skeleton (the
  outline and bars) and "Nothing on the timeline yet" over a grid with no dated item.
- **Tokens.** Colours the design marks new: `timeline-today` (TL8 blue; check-fill in the dark themes, D-397),
  `timeline-weekend`, `timeline-hatch`, `timeline-summary`, `bar-edge-green`, `bar-edge-amber`; one more, `timeline-today-ink`,
  the Today label's words, white on the light blue and the page's near-black on the dark themes' lighter blue, which the design
  writes per theme. Each is an alias, one hop, with its pairs in `pairs.ts`. Sizes the design writes in px, as tokens: the
  outline (300, 96 on a phone), the scale's band (48), a row (40; 44 on a phone, `size-touch`), a bar (24) and the tray (280).
- **The measurement** (`projects-performance.e2e.ts`): the large project with starts and estimates written in, every branch
  open, its rows flung down and back, its days across and back, and its zoom swept by 120 real Ctrl + wheel notches, at 1× and
  4× CPU, held to the List's frame lines; `budget:browser` keeps the 4× scroll and zoom medians.

**Rejected.**

- **The design's paint loop** (rows rebuilt as HTML on each frame, the whole grid painted again on a zoom): fine for 58 items,
  a full repaint a frame at 5 000; the property and the windows keep a frame to the scale's labels.
- **The Timeline's controls in the screen's toolbar**: their state is the view's, which loads in its own chunk; carrying it up
  into the screen's toolbar would put the Timeline's code in the screen's. A line of its own under it keeps the chunk lazy.
- **A tray that says "drag one onto a day"** before the grid takes a drop: it would promise what the fourth pull request
  brings.
- **Today's line in the accent in the dark themes**: under 3:1 on a hovered row (D-397); check-fill holds.

**Cost of reversing.** Take `timeline` out of `SHIPPED_VIEW_KINDS` and `PROJECT_VIEWS` and back into `UPCOMING_VIEWS`: a saved
Timeline is then left out of the bar again (D-397), and its kept zoom stays unread in the browser. The view's files, its
tokens and their pairs go with it; nothing on the server or in the data changes.
