# D-368. Projects colours: light is the reference, the raised surface stands off the page by tone only in dark, the edge rule retired, midnight unverified

*Amended by D-388: the light page takes a tint, the raised surface is held off it in light too, and a control's edge is opaque and held at 3:1.*

**Decided (the owner, 2026-11-30, in the approved Projects design; recorded 2026-12-01).** The approved design
(`docs/specs/2026-11-30-projects-approved-design.md`) is drawn in light and dark, says light is the default and the
reference ("the owner judges in light"), and in its §1.2 retires the ≥1.5:1 rule for a panel's edge: borders are translucent
ink, and the page and a raised surface are told apart by tone and a soft shadow — measured 1.00:1 in light (both white) and
1.10:1 in dark. The token gate had carried two rules from the earlier projects screens (`pairs.ts`): a raised surface at least
1.6:1 from its page in dark and midnight (`PANEL_FROM_PAGE`), and a panel's edge at least 1.5:1 on the page (`PANEL_EDGE`).
Both were removed, and 30 tokens added to `EXEMPT`, with the design's tokens in `39dac4974`, without a decision saying so.
Midnight is not drawn in the design: the owner chose to design the Projects screens in light and dark only.

**What changed.**
- **Light is the reference** for the Projects screens; dark is the second theme. This reverses, for this module, the projects
  design's "Dark first … checked in all three" (`docs/specs/2026-11-29-projects-module-design.md` §6.25), which now points here.
- **The raised surface from the page** (`table-surface` on `table-page`): held again, at the tone the approved design draws in
  dark, 1.09:1 as a floor under its 1.10, in dark and midnight, so the dark surface cannot sink into the page unseen. Nothing
  is asked of it in light, where both are white and the shadow (`shadow-raised`, `shadow-float`) and the edge set it apart.
- **A panel's edge** (`table-border` ≥ 1.5:1 on the page): retired, as §1.2 says. `table-border`, `edge-strong`,
  `control-edge` and `control-edge-hover` are translucent and have no ratio of their own; they stay exempt with this decision
  as the reason. What §1.2 still asks is held: a checkbox's edge, its only cue, ≥ 3:1 (`check-edge`), and the focus ring
  ≥ 3:1 on every ground of the product (`work-focus`).
- **The exemptions, judged one by one.** The five fills (`primary`, `primary-hover`, `primary-press`, `danger-fill`,
  `danger-fill-hover`) leave `EXEMPT`: each is already the ground of `on-accent` at 4.5:1, which is their contrast decision.
  `toast-danger`, an icon in a toast, is held at 3:1 on `toast-bg` (a graphic that carries meaning, WCAG 1.4.11; 8.79 light,
  7.07 dark). `button-press`, a secondary button's ground while it is pressed, holds `ink` and `ink-secondary` at 4.5:1. What
  stays exempt says why in `pairs.ts`: translucent colours (the scrims, rings, tints and edges), the disabled control's fill
  and words (WCAG asks nothing of an inactive control), the skeleton, the status glyph's colours (never the only cue: the
  glyph's shape and words say it; amber, green and neutral read 2.6–3.0:1 on the lightest grounds), and `ink-faint`, which is
  never for words that must be read.
- **Midnight** takes the dark theme's values for every Projects token in `tokens.json`, while the navigation keeps midnight's
  navy. The token gate still computes every pair in midnight, and they pass; but no Projects screen is photographed, audited
  by axe or scanned for contrast in midnight (the Projects suites run light and dark), so **midnight is unverified for
  Projects** and stays in the Theme menu as it is for the rest of the product.

**Rejected.** Keeping 1.6:1 in dark: it needs the grey slab (`#363636` on `#0a0a0a`) the owner rejected in the design.
Keeping an opaque edge at 1.5:1: the owner's second round asked for soft, colour-level borders. Exempting the fills and
`button-press` anyway: a pair that is already met is a gate, an exemption is a hope. Drawing midnight now: it is not in the
approved design, and a third set of values the owner has not seen would be a guess.

**Cost of reversing.** Constants and reasons in `packages/tokens/src/pairs.ts`; a stricter rule fails the gate until the
token values change, which is a design change for the owner. Verifying midnight needs its own values and a third theme in the
Projects suites.
