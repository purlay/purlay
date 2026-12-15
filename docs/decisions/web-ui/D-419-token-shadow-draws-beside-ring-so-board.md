# D-419. A token shadow draws beside a ring, so a Board card's edge and its open and refused rings show

**Decided (2026-12-16: the builder's choice, within the owner's standing "work without asking"; issue #1805, found by the
audit of #1807).** Each token shadow utility (`shadow-work-card`, `shadow-raised` and the rest) wrote `box-shadow` whole.
Tailwind's `ring-*` and `inset-ring-*` are box shadows too. So on an element with both, the rule that came later in the
stylesheet won and the ring was never drawn. Measured on v0.12.0 in Chromium: a resting Board card (`ring-1
ring-edge-container shadow-work-card`) computed only its two shadow layers, in light and dark. Its hairline, the blue ring
of the card open in the panel (`ring-work-focus`), the red ring of a card whose move was refused (`ring-pill-red-dot`) and
the firmer edge under the pointer (`hover:ring-edge-strong`) were all missing. A card stood apart from its column by its
fill and a faint shadow alone, which in dark is almost nothing.

**What changed.**

- **The generator writes every layer** (`packages/tokens/src/emit.ts`). A shadow utility sets `--tw-shadow` to its token
  and writes `box-shadow` as Tailwind's own `shadow-*` and `ring-*` do: inset shadow, inset ring, ring offset, ring, then
  the shadow. Whichever rule wins, the ring and the shadow both draw. Each of Tailwind's layers has a transparent fallback,
  because Tailwind writes their `@property` only beside one of its own shadow or ring utilities, and one undefined layer
  would void the whole value. `shadow-layers.test.ts` builds every shadow token with a ring through the real Tailwind, and
  `projects-board-card-edge.e2e.ts` holds the card's hairline and open ring in the browser.
- **Rings that were dead, each looked at.** A computed `box-shadow` of every element on the Board (at rest, chosen for the bar, open,
  refused, under the pointer), the List, a menu, the New item dialog, the Timeline, the Projects overview and Chat was
  compared before and after, at 1440 and 390 in light and dark. Only these changed:
  - **A Board card**: its `edge-container` hairline at rest, `edge-strong` under the pointer, `work-focus` while open in the
    panel, `pill-red-dot` after a refused move. Kept: the Board design draws them, and the code always asked for them. The
    card carried under the pointer (`edge-strong` with `shadow-lift`) and the loading skeleton's cards draw theirs
    too, and the two card edges stacked under a carried card (D-416) use the same classes. A card chosen for the bar keeps its 2px inner line and no
    shadow (D-416).
  - **A segmented control's key** (the view tabs, the density switch): D-400 gives it a button's soft edge (`button-edge`)
    as an inner ring, but `shadow-work-segment` also held a 1px outer edge of its own. Both drawn read as a 2px line. The
    token's own edge is removed, so the key wears the one edge D-400 describes: a 1px opaque line inside it where a
    translucent one stood outside it, a little firmer in light. The Board's work-in-progress switch, which
    D-400 names too, now shows that same edge for the first time.
  - **A Timeline bar on the critical path while it is dragged** keeps its `timeline-critical` ring beside the drag's shadow.
- **One trap left, for whoever writes a class list.** Tailwind sorts the token shadow utilities by name among its own, so a
  token named before `none` (`shadow-card`, `shadow-control`, `shadow-float`…) now loses to a bare `shadow-none` beside
  it, where every token used to win. No element does that today: every `shadow-none` is behind a variant (`disabled:`,
  `active:`, `max-phone:`). Two shadows on one element still replace each other, so a class list names one.
- **A pill under the pointer** (`PILL_HOVER` in `parts/pill.tsx`): its hover edge (`shadow-pill-hover`) used to replace the
  pill's resting edge (`inset-ring`). Now both are drawn, and a ring paints above the shadow, so the hover edge was hidden.
  The hover clears the resting ring's colour, so the pill looks as it did.
- **Contrast of the state rings,** against the card's fill and the column's grey well it sits on (D-418), computed from the
  page's colours. Light: open ring 4.16:1 on the open card's tint (`table-selected`) and 4.47:1 on the well; refused ring
  4.83:1 on the card and 4.17:1 on the well. Dark and midnight: open ring 4.54:1 and 6.08:1; refused ring 6.21:1 and 6.82:1.
  On a column tinted as the drop target the refused ring is 4.08:1 at its lowest in light (violet) and 6.81:1 in dark and
  midnight (green), a new pair in `pairs.ts`. The resting hairline is decorative: 1.47:1 on the card and 1.27:1 on the well in
  light, 1.31:1 and 1.44:1 in dark. A card chosen for the bar keeps D-416's line (`check-fill`, 4.16:1 on its tint and 4.47:1
  on the well in light, 4.37:1 and 5.85:1 in dark). No ring glows: each is 1px, solid, with no blur.

**Rejected.**

- **Removing the rings to keep the screens as they were.** The cards' edges, the open card's ring and the refused card's ring
  are the Board's state cues. The fill alone carried them, and the refused card's red was not drawn at all.
- **Making the rings outlines.** An outline is the keyboard's 2px focus ring (UX §7). A second meaning on it would fight the
  focus ring on a focused card.
- **Ordering the utilities so a ring always comes last.** Tailwind decides the order, and an upgrade could flip it. A hover
  variant would still replace a resting ring.

**Cost of reversing.** Return the shadow branch in `emit.ts` to `box-shadow: var(--shadow-*)`, regenerate, and give
`shadow-work-segment` back its 1px edge. The pills' `PILL_HOVER` can stay, since clearing the ring's colour is harmless
either way. The Linux screenshot baselines of the Board and the segmented controls would change back.
