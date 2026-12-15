# D-418. A Board column is a neutral well, its head the status's pill, and a card shows every priority and its estimate — amends D-402, D-394 and D-405

**Decided (2026-12-15: the builder's choice, within the owner's standing "work without asking"; issue #1804).** The owner looked at
the Board and said it was too empty and white, and that its columns and cards must stand apart from each other. Measured on main
(v0.12.0, Chromium, the preview's world): a column's body was the page's own white (D-402), so a column had no edge below its head;
the cards were white on that white, and their hairline was never drawn, because the token shadow utilities set `box-shadow` whole and
drop Tailwind's ring (the card at rest computes only `shadow-work-card`). A card with no high priority and no due day was its key and
one line of title. Three treatments were drawn in the running product with the existing tokens, at 1440 and 390, in light and dark:
A, the whole column a well with the head inside; B, the List's status pill as the head over a well body; C, an outlined white lane with
a tinted head band. C kept white cards on a white lane and was dropped. The chosen one is A's well with B's pill.

**What changed.**

1. **A column is a well** (`COLUMN_WELL`, `COLUMN_GROUND`): the neutral column tint, `board-tint-neutral`, inside a
   `table-divider` hairline, 16 round with 8 inside, so a card's 8 round sits concentric in it. It is the same for every status, so
   D-402's "no hue tint at rest" holds, and `pairs.ts` already holds a card, the words and the keyboard ring on it (D-402).
   Measured with computed colours: in light the well stands 1.16:1 off the white page (its hairline 1.19:1) and a card 1.16:1 off
   the well; in dark and midnight the well sits 1.02:1 off the page, its hairline carrying the edge (1.35:1), and a card stands
   1.10:1 off it. Every column is at least as tall as the board's view, so short columns still read as lanes.
2. **The head is the status's pill** (`pillLook(hue, 'group')`), as the List's group heads draw it: its glyph and its name in the
   tone's words, tint and edge (5.0 to 7.9:1 in light, 7.5 to 8.5:1 in dark), then the count on its solid badge (D-400), Collapse,
   Add and the menu. The 2px hue line under the head is gone: the pill carries the hue, the glyph and the name carry the status. The
   line of late cards and estimate, and the work limit's meter, sit under it, aligned with the pill's glyph.
3. **The drop target** is the whole well, its padding and its head included: the hue's tint (D-402 item 6, moved from the
   body to the well) inside a 2px ring drawn inside its edge. The ring is the opaque `work-focus`, no longer the translucent
   `drop-edge`: a neutral column's drop tint is its well's own, so there the ring and the dashed place alone say where the card
   goes, and `drop-edge` stood about 1.9:1 on a well. `work-focus` holds 4.4:1 or more on every drop tint in light and 6.0:1 in dark.
   A column is never a keyboard stop, so the ring cannot be read as focus. The Calendar's day keeps `drop-edge`.
4. **The folded strip** is the same well, its count over the status's pill on its side (`pillLook(hue, 'side')`); under the pointer it
   takes the buttons' hover. **The skeleton** draws the well and the pill's place in its hue.
5. **An empty column** says so in a dashed place a card would take, the status's glyph over "Nothing in …", in secondary ink (8.2:1
   on the well in light, 10.4:1 in dark), the hint under it in tertiary (5.1:1, 6.8:1).
6. **A card shows every priority but none** (amends D-394 item 3), as the List's column does: Medium and Low are their badges too,
   so most cards carry a coloured fact; compact keeps the bars in its foot. **Its estimate** (`estimateMinutes`) is in its foot beside
   the due day, a clock and the time (`1h 30m`), said as "Estimated at 1h 30m"; a new field, `estimate`, hides it like the others.
   No height changes: the badge row and the foot were already in each density's row height.
7. **Alignment** (amends D-405 item 2): the well, as the List's table and the numbers strip above it, starts on the page's text; the
   head and the cards sit 8 inside it. On a phone a column is 280px and snaps there, the next column's well showing at the edge as
   the cue to scroll.

**Room for a chosen card.** A card chosen for the bulk bar (the multi-select work) keeps its own tint and thicker ring: the well is a
neutral grey and a card a white raised surface, so a blue tint and ring read apart from both.

**Not done here.** Labels and a card's description: the snapshot carries neither. The project's empty state (no items) is the List's
too, and stays as it is. The card's hairline, which the shadow utilities drop: the fix is in the generated utilities
(`packages/tokens`), its own change.

**Rejected.** *A hue-tinted well at rest*: D-392's band and tint, which the owner judged the heaviest thing on the screen (D-402).
*C, an outlined white lane*: cards white on white again. *The List's group shelf (`table-group`) as the well*: drawn first; a card stood only 1.07:1 off it in dark,
under the 1.09 a raised surface keeps. *A new well token for dark*: no value between the page (`#0e0e10`) and a card (`#1b1b1e`)
stands 1.09:1 off both; the hairline does that work with an existing token. *The hue line beside the pill*: one hue
said twice. *Hiding the empty late and estimate line*: the skeleton cannot know it, so the head would move when the cards arrive.

**Cost of reversing.** Class changes in `column-hues.ts`, `board-column-head.tsx`, `board-view.tsx`, `board-skeleton.tsx` and
`board-card.tsx`, one field key in `view-fields.ts` and two catalogue lines; no data, address or contract depends on it. The Board's
screenshot baselines move with it.
