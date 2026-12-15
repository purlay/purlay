# D-412. The Timeline resizes a bar from its edges: a held edge moves that day alone, Ctrl or ⌘ the start from the keyboard — amends D-397, D-407

**Decided (2026-12-15: the builder's choices within the owner's review of D-397, which ordered keys, then drag and resize,
then drag-create).** After the keys (D-407) and the drag (D-408) a bar could be moved but made longer or shorter only by its due day,
with Alt, and its start not at all without the panel. This is the resize step; drag-create stays the next one.

**What changed.**

- **Two edges on a bar.** A bar of two real days (`span.kind === 'bar'`) has a hold at each end, 8px wide inside its padding,
  with a `col-resize` cursor. Its grip, a 2px line in the bar's own ink, shows under the pointer, while held and on the row the
  keyboard is on; at rest nothing is drawn, so the grid looks as it did. Pressed and dragged past 4px, the end follows the
  pointer a whole day at a time (`startBarDrag` with `resize`: the margin and `--bar-grow` are written to the held element, no
  row is drawn again) and a slip over the edge says the days the bar would cover and how many ("Dec 4 – Dec 15 · 12 days").
  Letting go writes that one day: `resizedDays` turns the days into the item's two days and the grid asks D-407's
  `useReschedule`, shown at once, one request, said with Undo. Escape, a cancelled pointer and an edge put back write nothing;
  the click that ends a resize is swallowed, as a drag's is.
- **A bar keeps a day.** An end stops on the other one, in the pointer's preview and in `resizedDays`, so a start after the due
  day is never sent. The same rule now holds Alt (D-407 sent such a move and the server refused it); it is one function for
  both.
- **Ctrl or ⌘ with Left and Right moves the start alone**, Shift a week, the mirror of Alt for the due day. Either modifier is
  read, as `ui/keys.ts` reads every shortcut: on a Mac Ctrl with the arrows is the system's Spaces, so ⌘ is the one that
  reaches the page. On a bar the key is always taken, even where it moves nothing, because ⌘ with an arrow is the browser's
  Back on a Mac, as Alt with an arrow is on Windows and Linux; Alt is held the same way now that a due day stopped on the
  start writes nothing. Ctrl or ⌘ with Alt is left to the browser (⌘⌥ arrows change tabs). A row with children moves with it,
  as with Shift and Alt; a stage does not.
- **Where there are no edges.** A milestone, a bar whose start is assumed from its estimate and one with no due day: their
  other end is drawn, not a day, so pulling it would move the bar, not resize it; the keys still move their real day. A
  stage's span, a guest's grid, a phone and a touch, as for the drag (D-408). A bar narrower than 32px, where two holds would
  leave no middle to drag it by: the keys, or a closer zoom.

**Rejected.**

- **Plain Left and Right on a held edge, entered with a key:** a mode to announce and leave, which D-407 rejected for moving.
- **Alt with Shift for the start:** Shift is already the week, for both Alt and the plain arrows.
- **Ctrl with Alt for the start:** Ctrl with Option is VoiceOver's modifier on a Mac.
- **Edges on an assumed or open bar that set the missing day:** the end held would not be where it is drawn, and making a day
  where there was none is drag-create's to decide.
- **Edges on a bar under 32px**, a known limit: at the Week zoom (16px a day) a bar of one day has none, nor one of a day at
  Month or Quarter; two 8px holds would cover it and leave nothing to drag it by. The keys resize it, and so does any closer
  zoom.
- **Leaving the rule of a day to the server for Alt:** a refusal the screen can prevent is a write and a toast for nothing.

**Cost of reversing.** Take the edges out of the bar and `resize` out of `startBarDrag`, and the Ctrl or ⌘ branch out of
`daysAfterKey`; nothing is stored and no write or type changes.
