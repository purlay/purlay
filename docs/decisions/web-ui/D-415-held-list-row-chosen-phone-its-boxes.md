# D-413. A held List row is chosen on a phone, its boxes drawn only while rows are chosen — amends D-383

**Decided (2026-12-15: the builder's choice, within the owner's standing "work without asking"; issue #1705).** At 390px the
List had no way to choose a row with a finger. D-383 drew no box column on a phone, and a tap opened the item. My work
chooses through its row sheet's **Select** (#1703), but the List has no row sheet: a tap opens the item panel. The bar for
chosen rows was already a phone sheet (count, Clear, actions at 44), so the only missing part was the way in.

Measured at 390 (Chromium, the demo's world): a top-level row's title gets about 75px beside its key, sub-item count and
status pill. A box column at rest (36px) would leave about 40px, so a title such as "Raf sistemi kurulumu…" would read as
"Raf…". That is the cost D-383 refused.

**What changed.**

- **A press held on a row for half a second chooses it** (`views/row-hold.ts`). This is the phone's own long press, held for
  as long as the chat sidebar's row menu holds. A finger, a pen and a mouse's main button all hold, so a window as narrow as
  a phone, used with a mouse, has the same way in. Several presses do not choose:
  - a drift of more than 12px, which is a scroll;
  - a lift before the half second, which is a tap and opens the item as before;
  - a press that starts on one of the row's own controls (its chevron, its status pill), which is the control's;
  - a mouse's other buttons.
  The click that ends a hold is the hold's, so the item does not open as well. A phone's own long-press menu is not drawn
  over a hold. The row selects no words. Only one who may edit can hold a row, as only they have the bar.
- **While any row is chosen, a tap chooses another or lets it go**, as My work's tap does. The bar's Clear, or Escape, ends it,
  and a tap opens the item again.
- **The box column is drawn on a phone only while rows are chosen.** The List carries `data-choosing` then. At rest the cell
  is out of the flow, transparent and takes no touch, but a screen reader still reaches each row's "Select …" box. While it
  shows, the row's task glyph steps aside. The column then costs a title 12px instead of 36px, and only for as long as the
  choosing lasts. State is not colour alone: a chosen row has the tick in its box as well as the selected tint, and the bar
  says how many.
- **The list ends above the sheet** while it is up (`SHEET_HEIGHT`), as My work's does, so the last rows can be scrolled
  clear of it.
- The keyboard is unchanged at every width: Space, Shift, Shift+↑/↓, Ctrl or ⌘ A and Escape. A desk keeps D-383's boxes at rest,
  and a tap there opens the item even while rows are chosen, and nothing holds.
- **The target is the whole row** while rows are chosen: a tap anywhere on it chooses it or lets it go, so the box's own 32px
  press area is not the only way, and the row is 64px tall.

**Rejected.**

- **The box column at rest on a phone**, D-383's alternative. Every title would lose 36px of about 75px, all the time, so the
  List would read worse for the many who never choose rows on a phone.
- **The box in the task glyph's place at rest.** It costs no room. But the chevron's 44px touch area already reaches over the
  glyph, so the two targets would overlap, and neither could keep 44.
- **A Select button in the phone's toolbar.** It is iOS Mail's pattern and the most discoverable one. But the phone's control
  row (search, filter, New item) is full. It would also add a mode with its own way out on top of the choice the bar already
  ends.
- **Select in a row sheet, as My work has.** The List has no row sheet. A tap opens the item panel, and a sheet for this alone
  would add a step to every tap.

**Cost of reversing.** Remove the hold (`useRowHold` and its four handlers on the row) and the phone tap rule in
`tree-view.tsx`. Put the cell back to `max-phone:hidden` in `tree-row.tsx`. Then a phone chooses rows only from a keyboard
again. The decision is local to the List, so nothing stored or sent changes.
