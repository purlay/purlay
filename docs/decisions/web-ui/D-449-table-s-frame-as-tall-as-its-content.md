# D-449. A table's frame is as tall as its content, and scrolls inside only past the room it has — amends D-429

*Amended by D-492: in a short window the List keeps a height of its own, more than the room under the toolbar, and the screen scrolls.*

**Decided (the owner, 2026-12-19: "data table'da saçmalık var, boş bile olsa sayfanın sonuna kadar iniyor").**
The List's frame, and My work's, ran to the foot of the page whatever they held: three rows, or a project's stages grouped by
priority with no task to show, sat at the top of a white box 563 px tall at 1440 × 900 (its rows and totals took 192 and 72 px).
Nothing decided that: the scroller (`WindowedRows`) keeps its layout and size to itself (`contain: strict`, D-366), so it has no
height of its own, and was given one by filling its box (`h-full`), the box by growing into the page (`flex-1`). A chosen row's
bar, which floats at the frame's foot over the totals (D-445), then lay far below a short List, and the room kept for it after
the rows parted them from their totals by an empty band.

**What changed.**

1. **`WindowedRows` takes `fit`.** Its viewport is as tall as what it holds — the head, the rows, the room kept under them and
   the totals, and a sideways scrollbar where one takes room (classic scrollbars) — and no taller; a box with less room shrinks
   it (`min-height: 0` in a flex column) and the rows scroll inside. The height is set, so `contain: strict` stays: arithmetic
   where the rows are windowed, as their places are, and measured, whole pixels up, where they flow at the height of their
   words (a phone's List), whose rows' boxes clip what hangs past them (a control's wider press area), so neither scrolls by a
   pixel. Without `fit` the viewport fills its box as before: a Board column and the Timeline's tray are unchanged.
2. **The List and My work are fitted**, their frames and the lists' boxes flex columns that shrink but never grow. A short List
   ends under its totals; a long one fills the room under the toolbar, as before, its head and totals held at its edges. A
   phone's frame, not the list inside it, ends above the chosen rows' sheet.
3. **The chosen rows' bar opens its own room in a short List**: the room kept under the rows (D-429) is inside the fitted height,
   so the bar floats between the last row and the totals, clear of both by 24 px (the room is 24 above the bar, its own 48 and
   the 24 it is lifted off the totals); in a long List the rows scroll out from under it, as before. My work keeps the same
   room under its lines while rows are chosen at a desk, so in a short My work the bar lies over none of them.
4. **The toasts stand over the bar where it is**, not where a bar at the page's foot would be (r3 M2): the bar measures how far
   its top is above the page's foot, as its list grows or the window changes, and the toasts stand 8 above that.
5. **A phone's List with no line to show draws no frame**: it has no head and no totals there, so the fitted frame would be a
   bare edge under the toolbar.

**Rejected.** *A `max-height: 100%` cap on the scroller*: a percentage of a box sized by its content may not resolve, and the
frame's clip would then cut the rows with no scroll. *Dropping `contain: strict` and letting the content size the viewport*: the
scroller's layout would no longer be its own (D-366), and a flowing list's fractional row heights scroll it by a pixel. *Ending
the frame above the bar while rows are chosen*: it changes a long List's approved look (D-445, the bar over the rows above the
totals) beyond what was asked.

**Cost of reversing.** One pull request: `fit` dropped from the two lists, the frames given `flex-1` back and the bar's measure
for the toasts dropped. Nothing is stored, no address or API changed.
