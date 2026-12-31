# D-463. The Board's well is the List head's near-white in light and the page in dark; hairlines part columns and cards — amends D-418 and D-421

**Decided (the owner, 2026-12-22: "the Board's greys are too dark, optimise them"; the values the builder's, within the
owner's standing "work without asking").** The column's well (`board-well`) was a grey a tone off the white page in light
(`#eeeef2`) and a step below the page in dark (`#060607`, D-421). Next to the List's approved near-white language (D-458), the
light Board read as grey boxes holding white boxes, and the dark one as black holes cut into the page.

**What changed.**

- **`board-well`**: light `#f7f8fb`, the List head's band (`table-head`), so the two views share one near-white; dark and
  midnight `#0e0e10`, the page itself. The tints a column takes while a card is carried over it are unchanged: in light they
  now stand darker than the well, in dark a hair above it, and the opaque `work-focus` ring inside the column's edge still says
  where the card goes.
- **What parts a column and a card now** is each one's hairline first, then its tone. The card keeps its surface
  (`table-surface`), its contact shadow and its `edge-container` ring. A column's hairline is the List rows' quieter
  `table-divider` (was `edge-container`, the List table frame's), so a column reads as a lane and the cards lead: 1.12:1 on
  the well and 1.19:1 on the page in light, 1.35:1 in dark. An empty column's dashed frame is `edge-container` (was
  `edge-strong`: 1.56 → 1.39:1 on the light well, 1.97 → 1.47:1 in dark), the card's own line, so it reads as a card's place. A column's Add item takes the List rows' hover tint (`tint-hover`)
  under the pointer: the card's white was 1.06:1 off the near-white well.
- **Measured with computed colours** (Chromium, 1440, the column and the card read with `getComputedStyle`):

  | Measure | Light before → after | Dark and midnight before → after |
  |---|---|---|
  | Well off the page | 1.16 → 1.06:1 | 1.05 → 1.00:1 |
  | Card off the well | 1.16 → 1.06:1 | 1.18 → 1.12:1 |
  | Card's hairline on the well | 1.27 → 1.39:1 | 1.54 → 1.47:1 |
  | Tertiary words on the well | 5.13 → 5.59:1 | 7.26 → 6.92:1 |
  | Blue ring (open card, drop target) on the well | 4.47 → 4.87:1 | 6.53 → 6.22:1 |
  | Red ring (refused card) on the well | 4.17 → 4.55:1 | 7.32 → 6.97:1 |
  | Chosen card's line on the well | 4.47 → 4.87:1 | 6.28 → 5.98:1 |

  Every ring keeps 3:1 and every word 4.5:1. The dark card stands 1.12:1 off its well, above D-421's floor of 1.09.
- **Held in `pairs.ts`**, refused, not reported, at steps the client contract knows: the well 1.05:1 off the page in light
  (none in dark, where it is the page); a card 1.05:1 off the well in light and 1.09:1 in dark and midnight; on the
  well, a card's hairline (`edge-container`) 1.3:1 and a column's quieter line (`table-divider`, the List rows') 1.09:1 in
  every theme.

**Rejected.** *A white well in light*, the List's container: cards and columns would be told apart by hairlines alone, and a
card's surface step would be gone. *A dark well between the page and the card* (`#121215`): D-421's finding stands, the card
then stood 1.09:1 or less off it. *A lighter card surface of the Board's own in dark*: every pill, chip and word on a card is
measured on `table-surface`; one more card surface doubles those pairs for one view.

**Cost of reversing.** `board-well`'s three values and the floors in `pairs.ts`; `COLUMN_WELL`'s ring (`column-hues.ts`) and
the empty column's border and Add item's hover classes (`board-column.tsx`).
