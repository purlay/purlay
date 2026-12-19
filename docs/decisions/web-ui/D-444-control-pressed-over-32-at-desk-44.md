# D-444. A control is pressed over 32 at a desk and 44 on a phone, its look unchanged

**Decided (the owner, 2026-12-19: fix group B of the Projects UI audit of 2026-12-18, F3–F4).** The audit measured, by
`elementFromPoint`, controls outside the List pressed over less than they hold to: the small icon button (`size-small`, 28)
used for the widgets' and the Board columns' ⋯ and +, the closes and the time-zone notice's; the segments, 28 in their 32
track; the sidebar's folds, 28; the dashboard's links (20), range keys and the table's disclosure (24); the small buttons (28).
On a phone the Overview's Dashboard/Table was 40×28, its filter chips, status tabs, Export and New project 40, the toolbar's
buttons 40, the item panel's Follow 42×40, its field rows 34 and its link rows 28. 336 of them over 24 screens.

**What changed.**
- **The line.** A control is pressed over at least a control's 32 at a desk and a finger's 44 on a phone (WCAG 2.5.8 at 24 is
  the floor, not the aim). One drawn smaller keeps its look: its press area (an `::after`) is grown round it, never onto a
  neighbour's drawn box (UX §13).
- **Asked for, not given by default.** `WorkButton` and `WorkIconButton` take `press`: `grown` for a button (a small one's 28
  over 32, a phone's 40 over 44, one already at its target left as it is), and for an icon button `centred` when alone, `lead`,
  `inner` and `trail` in a run of 28s set 2px apart, each growing into the gaps on its own side. A control drawn in words (a
  link in a line, a pill, the trail's link, a group's head) takes `BAND_PRESS`, a band 32 high (44 on a phone) centred on it;
  the dashboard's links and keys take the same band in `dashboard.css`.
- **On a phone the item panel's field rows are drawn at the touch 44**, the one control whose look changes: its value's press
  could not grow over the neighbouring rows.
- **The exceptions are named.** A word in a sentence (Needs attention's item links, the plan's names) and rows stacked with no
  room between them (the dashboard's legends and lists) keep their own, as 2.5.8's inline and spacing cases allow. A small
  button drawn as it is is named file by file with why in `parts/press-areas.test.ts`, which reads every `.tsx` and fails one
  that neither asks nor is named; the List's rows and sheets and the views bar are named there as their own PRs'.

**Rejected.**
- **Drawing the small controls at 32 (or every phone button at 44).** It would change every toolbar's and card's look the
  approved designs set (polish v5.2), and grow the List's sheets, which are their own PRs'.
- **A press area on by default in `WorkButton`.** The List's rows draw their own and a dialog's close is `absolute`; `cn` joins
  classes without merging them, so a default would fight both by stylesheet order.
- **A browser test over the measured screens as the guard.** It sees only the screens and data it opens; the source guard sees
  every place a small button is written.

**Cost of reversing.** Removing `press` from the call sites and the band classes: the look does not move, only the press areas
shrink back. The phone field rows' 44 would return to 34 by one class.
