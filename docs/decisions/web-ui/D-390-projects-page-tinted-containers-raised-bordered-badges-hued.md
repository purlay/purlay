# D-390. Projects: the page takes a tint, work sits in raised bordered containers, badges get a hue and an edge — amends D-368

*Amended by D-400: the light page is white again, its containers parted by their hairline; a button's edge is soft (1.3 to 1.8:1) and a field's soft sides are one edge with chat's (1.6 to 2.4:1) over a 3:1 bottom, `control-edge` retired; a Board count is a solid badge in its hue.*

*Amended by D-437: the left menu takes chat's navigation family in Projects too; `work-nav-surface`, `work-nav-selected`, `work-nav-hover` and `work-nav-border` are retired and the rail's hover is `nav-rail-hover`.*

*Amended by D-458: in the List a priority is its bars and its word, urgent the red square and its word, with no badge; the status keeps its pill, the only capsule of a row. The Board, My work and the panel keep the badges. A group's or stage's heading in the List is a white row of the table, no shelf on `table-group`.*

**Decided (the owner, 2026-12-11, choosing direction A; drawn and proposed 2026-12-10).** The owner judged the
Projects screens in light and called them too white: there was no contrast between areas, containers had no edge you could
see, and the badges did not read as colour. Measured on the tokens: the page and a raised surface were both white (1.00:1),
a secondary control's translucent edge came to 1.54:1 on white, and the left menu stood 1.09:1 off the page. The design
"Projects: less white" (archive `2026-12-10/less-white-v1-183452.html`) drew two directions: A separates by tone (the page
sinks one cool step, work rises white with a soft edge and the card shadow, badges are soft tints with a hairline in their
hue); B separates by lines (a greyer page, firm edges without a shadow, bolder badges, column lines and zebra rows on by
default). The owner chose A. Every value of the choice is a token in `tokens.json`, so a later move to B changes values,
not components.

**What changed.**
- **The page takes a tint.** `table-page` is light `#f2f4f8`, dark and midnight `#0e0e10`. A raised surface stands off it by
  tone in every theme now: `pairs.ts` holds `table-surface` on `table-page` at 1.09:1 in light as well as in dark and
  midnight (`PANEL_FROM_PAGE`), which reverses D-368's "nothing is asked of light".
- **Containers.** `edge-container` (opaque) is the hairline round a raised container and `shadow-container` its shadow
  (A: `shadow-card`'s value; B: none). Inside one, the column names sit on a band near the page's tone (`table-head`).
  `table-group` takes the page's tone for a group's heading as a shelf, which the List's grid draws: today's headings also
  carry the space between groups, which a tint would fill. `table-hover`, `table-divider` and `edge-strong` are opaque and
  cool.
- **Controls on the tint.** `control-edge` and `control-edge-hover` are opaque and held at 3:1 on the page, a container,
  a header band and a hovered row (`CONTROL_GROUNDS`), at rest and under the pointer; this ends D-368's exemption of a
  control's edge. They are also held under a ceiling, so an edge is seen but never reads as a black line (the owner, "fix
  the black borders"): at rest at most 3.8:1 on any of those grounds, under the pointer at most 4.3:1. Light rests at
  `#868c9b` (3.37 on white, 3.06 on the page) and firms to `#7e8494`; dark and midnight rest at `#6d6d78` (3.36 on a
  container, 3.02 on a hovered row) and firm to `#71717c`. In dark the resting edge already fills the band between 3:1 on a
  hovered row and 3.8:1 on the darker page, so the pointer's step is allowed up to 4.3:1 (4.00 on the page): a firmer edge
  under the pointer, still a grey. `button-hover` and `button-press` move a step darker in light so a ghost button's hover shows on the tint
  as well as on white, and `disabled-bg` moves a step darker so a disabled button keeps its shape on the tint. The
  Overview's Weekly review switch filled its off track with `control-edge-hover`; it reads `switch-track` now, at the
  value it had, so the switch does not darken with the edge.
- **The left menu** of Projects takes its own ground, `work-nav-surface`, and its own hover, `work-nav-hover`: in light a
  step darker than chat's `nav-surface` and `nav-hover`, in dark a step lighter than the page; chat keeps its own. The menu
  is held 1.09:1 off the page in every theme, as a raised surface is, and its row under the pointer 1.08:1 off its current
  row. In light the menu shares the rail's tone, so the rail keeps the hairline that parts them, in the narrow window's
  drawer too. Its
  current row, `work-nav-selected`, moves a step darker in light to stay apart from the new ground and hover. The menu's inks and the focus ring are held
  on both (`WORK_NAV`).
- **Badges.** Every pill hue has an edge (`pill-*-edge`); an urgent priority is a solid badge (`solid-red`); a small count
  is `size-count-s` (16px). Each ink is held at 4.5:1 on its fill, and the blue edge 1.4:1 off a chosen row, whose blue its
  fill shares. Teal and pink hues and the solid blue and neutral counts come with what draws them (labels, the List's grid),
  not before.
- **Rows.** A row under the pointer is held 1.08:1 off its container. A ticked checkbox fills with `check-fill`, the accent
  in light and a lighter blue in dark and midnight, held at 3:1 on every ground a row can have, a chosen row included.
- **The faces' ring** (`shadow-face-ring`) paints the page's colour, which it sits on.
- The List's zebra rows and column lines (`table-zebra`, `table-rule`) are not tokens yet: they come with the List's grid,
  which is a later change.

**Rejected.** Keeping the white page and adding edges only: the owner asked for contrast between areas, which an edge on
white does not give. Direction B as the default: it changes more of the approved clean light design and adds noise to
every surface, not only the List. Repointing chat's `nav-surface` for Projects' menu: chat's look is not to change until
its own redesign.

**Cost of reversing.** Values in `tokens.json` and the pairs in `packages/tokens/src/pairs.ts`; the components read the
tokens, so moving back to a white page or over to B is a change of values, and the screenshot baselines move with it.
