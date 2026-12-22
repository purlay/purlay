# D-421. A Board column's well sits a step below the page in dark, so a card and its column part — amends D-418

*Amended by D-463: the well is the page in dark and midnight (`#0e0e10`, a card 1.12:1 off it) and the List head's near-white in light (`#f7f8fb`); the hairlines part columns and cards.*

**Decided (2026-12-16: on the owner's complaint, the builder's proposal, within the owner's standing "work without
asking").** The owner said that in the dark themes the Board's columns and cards still could not
be told apart. The numbers agreed. Measured on main (Chromium, the preview's world) with computed colours: the
column's well (`board-tint-neutral`, `#111113`) stood 1.02:1 off the dark page (`#0e0e10`). A card (`#1b1b1e`) stood
1.10:1 off the well. Only the well's hairline (1.44:1) said where a column was. D-418 named the limit: the page and a card
are 1.12:1 apart, so no tone between them can stand off both. The well therefore goes the other way and sits below the
page.

**What changed.**

- **A token of the Board's own**: `board-well`. In dark and midnight it is `#060607`, a step below the page. In light it
  is `#eeeef2`, the grey it already was, so light does not change. `COLUMN_GROUND` (`column-hues.ts`) reads it, so the
  well, the folded strip and the skeleton change together. Nothing else reads `board-well`, and `board-tint-neutral`
  keeps its value. The List, the Overview's tiles and every other surface are untouched.
- **Measured with computed colours**:

  | Measure | Before (dark and midnight) | After (dark and midnight) |
  |---|---|---|
  | Well off the page | 1.02:1 | 1.05:1 |
  | Card off the well | 1.10:1 | 1.18:1 |
  | Hairline off the well | 1.44:1 | 1.54:1 |
  | Chosen card's fill off the well | 1.34:1 | 1.44:1 |
  | Chosen card's line on the well | 5.85:1 | 6.28:1 |
  | Blue ring (open card, drop target) on the well | 6.08:1 | 6.53:1 |
  | Red ring (refused card) on the well | 6.82:1 | 7.32:1 |
  | Words on the well, tertiary to primary | 6.77 to 17.3:1 | 7.26 to 18.6:1 |

  Light is identical: well 1.16:1 off the page, card 1.16:1 off the well, tertiary words 5.13:1. Light screenshots at
  1440 and 390 matched pixel for pixel on the Board.
- **The drop target now lifts in dark.** Every hue's drop tint stands 1.06 to 1.08:1 above the recessed well, where
  D-418 had them on the well's own step. The opaque `work-focus` ring inside the edge still says where the card goes
  (6.07:1 or more on every tint). In light a neutral column's drop tint is still its well's own.
- **Held in `pairs.ts`.** The floors are refused, not reported, and are steps the client contract already knows. The well
  stands at least 1.09:1 off the page in light and 1.05:1 in dark and midnight. There is no ceiling: the contract names
  one only for a control's edge. A card stands at least 1.09:1 off the well in every theme. The words, the
  blue and red rings and a chosen card's line keep their 4.5:1 and 3:1 on the well. With the old `#111113` the dark and
  midnight well floor fails (1.02:1).

**Rejected.** *`#000000`*: 1.09:1 off the page and a card 1.22:1 off it, the strongest numbers. Drawn on the Board in
dark and midnight, the columns read as holes cut into the page, and the cards floated over nothing. *A tone between the page and the card, such as `#151518`*: the card stood 1.06:1 off it,
weaker than before. *Changing `board-tint-neutral`*: it is also the neutral drop tint, and the Board's well deserves a
name that says what it is. *`surface-well`*: shared with other surfaces, and in dark a card sat darker than it (D-418).

**Cost of reversing.** One token's dark and midnight values, and the `pairs.ts` floors that refuse the old ones.
