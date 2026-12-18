# D-400. Soft button edges, one field edge for chat and Projects, a white Projects page and solid counts — amends D-390, D-247

*Amended by D-435: a secondary button's hover fill is its own token, `button-secondary-hover`, lighter in light; the ghost's stays `button-hover`.*

*Amended by D-418: a Board column head's count is inside its status pill, as the List's group count; the folded strip keeps the solid badge.*

*Amended by D-437: My work's count is a chip at the corner of its place on the rail, `work-nav-count` with `nav-ink`, ringed by the tray's ground.*

**Decided (the owner, 2026-12-12: "the black-bordered buttons annoy me", "the work area behind the List is too dark", "the
badges in My work and in projects are white and look strange", "the borders look bad in the dark theme too", with a reference
he likes: a white work canvas in a light frame, soft-edged buttons, solid coloured counts; the values are the builder's,
measured, recorded here).** D-390 made a secondary control's edge opaque and held it at 3:1 on every Projects ground, under a
ceiling of 3.8:1 so it would not read black. Measured on the running product (Playwright, every Projects and chat screen,
1440 and 390, light, dark and midnight), that edge was 3.06 to 3.40:1 in light and 3.36 to 4.00:1 in dark on the buttons, the
toolbar search, the segmented tracks, the export dialog's cards and the drill chips: at its floor in light and still called
black. Chat's fields in dark stood at 4.33:1 (`border-strong`).

**What changed.**

- **A button's edge is soft** (`button-edge`): light `#cdd3e3`, chat's own secondary edge, dark and midnight `#3a3a42`;
  1.37 to 1.50:1 on the Projects grounds in light, 1.37 to 1.71:1 in dark. It firms under the pointer, pressed and open
  (`button-edge-hover`, light `#b4bac6`, dark `#4a4a53`: 1.57 to 1.95:1 and 1.76 to 2.20:1), with the hover's fill. The pairs
  hold it in a band, 1.3 to 1.8:1 at rest and 1.4 to 2.5:1 under the pointer, so it is drawn and never an outline again, and a
  hovered button's fill a step (1.05:1) off its container. WCAG 1.4.11 asks a 3:1 boundary of a control only where the
  boundary is what identifies it; a button is found by its words, its glyph and its place in a toolbar, as chat's have been
  since D-247. The primary keeps its fill, a ghost has no edge, the focus ring stays the 2px ring on the control, at 3:1.
- **A field: soft sides, a 3:1 bottom** (the coordinator's call while the owner was away, 2026-12-12, reversible). Its top
  and sides are `field-edge` (light `#b9c0cd`, dark `#4a4a53`, midnight `#4b4b6e`), held between 1.6 and 2.4:1 on the
  Projects page, a container, a field's fill and chat's surfaces; its bottom is `field-edge-bottom`, the lightest grey that
  reaches 3:1 there and on the field's fill (light `#888e9b`, dark `#66666f`, midnight `#6a6a8c`), held between 3 and
  3.8:1. That bottom is the field's boundary under WCAG 1.4.11, which a gate on input boundaries now holds; one firm line
  under a soft box reads as a place to write, where a firm line all round read as the black outline. The bottom stays under
  the pointer, where the sides firm (`field-edge-hover`, short of 3:1); focus turns the whole edge the accent with its inner
  line, at 3:1 (`work-focus`, `focus-ring`); an invalid field has the red edge all round and the words under it. A Projects
  field also has its fill (`field`). It holds for Projects' fields (WorkInput, the toolbar search, the comment box, the link
  and filter fields, the work-in-progress limit, the weekly review's notes, the finish-anyway reason, the description in a
  form, the Overview's phone sort; most were on the translucent `table-border`, 1.26 to 1.35:1) and for chat's and settings'
  text fields, selects, date field, pickers, address field, text areas and the composer (`border-strong`, 4.33:1 all round
  in dark; the composer's soft `composer-*` edges keep their sides). Option (b) of the owner's two, a 3:1 edge all round in a
  lighter family, is what D-390 drew and the owner rejected; option (a), a tinted fill with a soft edge and 3:1 only on
  focus, would leave a field at rest under the gate.
- **Chat's and settings' fields keep no fill of their own**: they sit white on white, as D-247 drew them, and answer the
  pointer with their fill (D-188). Their boundary is the 3:1 bottom; a tinted fill would change chat's look, which waits for
  its own redesign (D-390), and is the owner's to decide. Checkboxes and radios keep their edges: there the edge is the only
  cue.
- **The Projects page is white in light** (`table-page` `#ffffff`): its containers stand on it by their hairline
  (`edge-container`, 1.47:1, held at 1.3) and their shadow, the frame by the left menu's tone (1.22:1). D-390's light floor of
  1.09:1 between a container and its page is retired with the tint; dark and midnight keep theirs. A group's heading keeps its
  cool shelf inside a container; the faces' ring paints the white page.
- **A segmented control's track is a well** (`surface-well`) with no line round it; its chosen segment's raised key wears a
  button's soft edge (`button-edge`) beside its shadow, so the choice reads by more than a 1.10:1 tone. The work-in-progress
  mode switch too.
- **A Board column's hairline is its own** (`column-edge-*`): the badge's edge in light, a step off the page in dark and
  midnight (about 1.64:1, where the badge's edge stood 2.0 to 2.2:1 and read as the brightest line on the Board). The badges
  keep theirs, so the blue one still stands 1.4:1 off a chosen row.
- **Counts.** A Board column's count is a solid badge in its status's hue (`solid-*-bg`, `solid-*-ink`: light a deep tone
  with a white number, 5.0 to 7.7:1; dark a light tone with a dark number, 5.9 to 10.3:1); a passed limit keeps the hue's tint
  and edge, so it still reads apart. My work's count in the left menu sits on `work-nav-count`, a tone off the menu, not a white
  chip in a hairline; its number is held at AA there.
- `control-edge` and `control-edge-hover` are retired with their 3:1 floor and their ceilings.

**Rejected.** *Keeping a 3:1 button edge in a lighter hue* — at 3:1 any grey edge on white is the line the owner called black.
*A tinted resting fill for the secondary button* — on the white page it reads as a disabled or hovered one (`disabled-bg`,
`button-hover`), and the owner's reference draws white buttons with a soft edge. *Pill-shaped buttons as the reference draws
them* — held back: a change of the approved button shapes, for the owner to decide apart from the edges. *A white toolbar
search beside the white buttons* (the visual review's suggestion) — it would leave it found by its edge alone; it keeps the
fill every Projects field has. *Softening the badges' hue edges in dark* to quiet the
Board's columns — the blue one must stay 1.4:1 off a chosen row (D-390); the columns took their own edge instead. *Chat's fields answering the pointer with their edge* — D-188's grammar for chat is the fill.

**The builder's choices, for the owner to see.** The Board columns' own hairline (`column-edge-*`) rather than softer badge
edges; the count badge kept at the scale's 16px (`size-count-s`) though the reference draws a larger circle; the menu count's
chip a quiet tone off the menu (1.13:1) rather than a stronger fill.

**Numbering.** D-400 follows the number #1750 holds; with the input-boundary gate of #1757 in flight, it may be renumbered when
those land.

**Cost of reversing.** Values in `tokens.json` and the bands in `packages/tokens/src/pairs.ts`; the components read the
roles, so a firmer edge is a change of values. The screenshot baselines move with them.
