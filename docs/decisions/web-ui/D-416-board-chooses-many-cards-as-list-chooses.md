# D-416. The Board chooses many cards as the List chooses rows, and a chosen card carries the rest

*Amended by D-556: My work chooses its rows as the List does, held rows and Escape on a box included.*

**Decided (2026-12-15: the builder's choice, within the owner's standing "work without asking" and the roadmap's "strong
controls" item; issue #1802).** The List and My work could choose many rows for the bulk bar. The Board could only move one
card at a time, by its drag, its menu or a number key. Moving six cards to Review meant six drags and six toasts with six
Undos.

**What changed.**

- **One rule for choosing, the List's** (`parts/row-choice.ts`, `views/board-choice.tsx`):
  - ⌘ or Ctrl with a click chooses a card or lets it go. A plain click still opens the card, at a desk even while cards are
    chosen, as a List row does.
  - Shift with a click chooses every card from the last one chosen to it, within the card's column. The order a range runs
    through is asked for with the row it goes to, and the Board answers with that card's column. So an anchor in another
    column chooses the card alone, and the anchor stays where it was.
  - A card's box, drawn over the glyph in its key line, chooses it as a click does (Shift for a range). At a desk it shows
    under the pointer. While any card is chosen it shows on every card, ticked on the chosen ones. At rest a screen reader
    still reaches it as "Select *title*".
  - The keys, on a focused card: Space chooses it (Shift+Space a range), Shift+↑/↓ grows the range down its column with the
    focus, Ctrl or ⌘ A chooses its column's cards alone, and Escape lets them go. A second Escape is the page's again.
  - What is chosen is what is drawn: a card filtered away, moved out by someone else, or in a folded column is neither
    counted nor acted on.
  - Only one who may change items chooses them, as only they have the bar. A guest's ⌘-click opens the card.
- **The List's bulk bar, unchanged** (`views/bulk-bar.tsx`): Status, Assignee, Priority, Due date, Move and Delete, sent
  together (D-511) and said once with one Undo (`views/bulk-changes.ts`). It is drawn outside the Board's sideways scroller,
  so it stays at the foot of the view however far the columns are scrolled. Clear gives the focus back to a chosen card. The
  bulk delete is shared with the List (`views/bulk-delete.ts`). After it, the focus goes to the first card left in the first
  chosen card's column, else the Board's first card. A card under a chosen one goes with it, so it is never "left".
  Move keeps the order of the project, not of the groups or the columns on the screen: the stages as the List stands them, and
  in each stage its items in their manual order, so items chosen in a view grouped by status arrive in the project's order too.
- **A drag of a chosen card carries every chosen card.** The card under the pointer shows two card edges stacked under it and
  the count on a badge at its corner. The chosen cards stay faint in their places while they travel. Let go on another column,
  they go to its status, or by person to that person (nobody on Nobody's column), as one change of many with one toast and
  one Undo. The bar's Status and Assignee build the same steps (`statusStep`, `assigneeStep`). Let go on the column it came
  from, or on a former member's, nothing moves. A card that is not chosen goes alone, as before.
- **State is not colour alone.** A chosen card is tinted (`table-selected`) and lined 2px inside in the check's blue
  (`check-fill`). It also has a tick in its box, and its name says "selected". The keyboard's ring sits 2px outside that line,
  so a focused chosen card still shows its own ring. Measured in light: the line is 4.2:1 on the tint and 5.2:1 on the page,
  and text is 14.3:1. In dark: the line is 4.4:1 on the tint and 5.9:1 on the page, and text is 12.9:1. The count badge
  uses `accent` with `on-accent` (5.2:1); `check-fill` under white was 3.2:1 in dark.
- **A phone holds a card to choose it** (D-415's hold, `views/row-hold.ts`): half a second, a 10px drift is a scroll, and a
  press on the card's own control is the control's. While any card is chosen, a tap chooses another or lets it go, and a
  double tap renames nothing. The bar is the phone's sheet, and the Board ends above it while it is up. The phone has no
  drag (a finger scrolls the columns), so its cards move by the bar.
- **Two quick ⌘-clicks are two choices,** never the double click that renames a card.
- **A card's place among its column's cards is keyed by its item alone.** Before, the cards sat in a list nested by place.
  A card was drawn anew when the cards above it left, so after a bulk delete its focus fell to the page.

**Rejected.**

- **The box at rest on every card.** It would be the List's D-383 choice. A card's key line is small and the Board is read
  as cards, not as a table, so a box on each of a hundred cards would be noise. It shows under the pointer instead, and on
  every card once choosing has begun.
- **A plain click that chooses while cards are chosen, at a desk.** It would be one more mode to know. A click opens, as on the
  List, and ⌘ or Shift chooses.
- **A drag that moves only the card under the pointer, and the bar for the rest.** The roadmap asked for a drag of a choice,
  and every desk board people know carries the choice.
- **Ranges across columns,** in the Board's reading order. A column is the unit people choose from (Ctrl or ⌘ A is a column),
  and a range from To do into Review would pick up the cards in between that nobody looked at.

**Cost of reversing.** Remove `board-choice.tsx` and its handlers on the card in `use-card-events.ts`, the bar and the delete dialog
there, and the `selected` and `chooseBox` props of `parts/board-card.tsx`. The List's bar, its delete and `row-choice.ts`
stand on their own. Nothing stored or sent changes.
