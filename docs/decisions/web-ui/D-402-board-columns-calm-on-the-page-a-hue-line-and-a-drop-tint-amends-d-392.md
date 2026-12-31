# D-402. Board columns are calm on the page: a solid count, a 2px hue line, a tint only on the drop target — amends D-392

*Amended by D-418: a column is a neutral well (`board-tint-neutral` in the `edge-container` hairline), its head the status's pill as the List draws it, the hue line gone; the drop tint fills the whole well.*

**Decided (the owner, 2026-12-12, choosing option C of "Board column options", archive `2026-12-12/board-columns-options-202840.html`;
the values are the builder's, measured, recorded here).** D-392 gave a column a tonal head band and a tinted body. Beside the
white Projects page and the reference's calm board (D-400) it was the heaviest thing on the screen: four colour fields
competing with the cards. The design drew three options, the band as it stood (A), a calm column with a solid count circle
(B) and a hybrid (C). The owner chose C.

**What changed.**

1. **No tonal band and no tinted body.** A column's head and body are the page's own ground. `pill-*-bg`, `column-edge-*` and
   the head's inset hairline leave the column; the `column-edge-*` tokens are retired (D-400 added them for the band and
   the body only).
2. **The head is calm**: the status's glyph and name in the page's ink (`ink`, not the tone's words), the count on its solid
   badge, the late and estimate line, the buttons on the page's hover. Its name and buttons sit on the cards' edges (8px in).
3. **A 2px line in the status's hue** (`pill-*-dot`) runs along the head's foot, 12px under the first line, rounded, aligned
   with the cards. It is the one place the hue draws at rest besides the count; the name and the count say the status in
   words. Measured on the ground it draws on (`table-surface`, `table-page`): light 3.19 (amber) to 5.70 (violet), dark and
   midnight 5.33 to 10.36, all at the 3:1 boundary ratio, held by pairs in `pairs.ts`.
4. **The count circle** reuses D-400's `solid-*-bg` and `solid-*-ink`, as the design measured them: light a deep tone with a
   white number (5.02 to 7.73:1), dark and midnight a light tone with a dark number (4.86 to 10.29:1). A passed limit is the
   solid amber (warning) or solid red (refusing) circle instead of D-400's tint and edge, since the head no longer has a band
   for it to stand apart from.
5. **The work limit's meter** is the page's: empty places `progress-track`, filled places `ink-tertiary`, places past the limit
   amber (red for a refusing limit); its words no longer sit on a white chip, the head being white already.
6. **The hue tint appears only on the drop target**: while a card is carried over a column, its body takes `board-tint-*`
   (tokens kept, their role now this) inside a 2px `drop-edge` ring drawn inside its edge, so the scroller never clips it; the
   dashed placeholder keeps its place. In dark the tint is a step darker than the raised surface (1.10:1) and the ring
   carries the target. The pairs hold the words and the keyboard ring on the tint, and a card a step off it.
7. **The folded strip** is the 44px strip as before, without the band: a hairline (`edge-container`), the ink, the hue's
   line along its top, the hover grey under the pointer, the tint and ring as the drop target. **The loading skeleton** draws
   the same head frame with the line and a bare body, so nothing moves when the cards arrive.

**Unchanged.** Dragging, keyboard moves, the work limit's enforcement, the windowed rows' heights, the menu (rename, colour,
limit), the copy in English and Turkish.

**Rejected.** *Option A, the band as it stood* and *option B, the count circle alone* (status told by a 20px circle, no tie
between a drop target and its status). *A line shade of its own per hue*: the dots already hold 3:1 on the page in every
theme, so a custom status colour needs no new token.

**Cost of reversing.** Return the band and the tint at rest (`column-hues.ts`, `board-column-head.tsx`, `board-column.tsx`,
`board-skeleton.tsx`) and bring back the `column-edge-*` tokens and the band pairs from D-392 and D-400; no data or server
contract depends on it.
