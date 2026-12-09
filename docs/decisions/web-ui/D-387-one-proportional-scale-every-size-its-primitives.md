# D-387. One proportional scale for every size, its primitives and roles, and a list of what is off it that only shrinks — amends D-97

**Decided (the owner, 2026-12-09).** The owner's rule is that no size, spacing, alignment or type value is hard-coded.
Each one comes from a token system built on a proportional scale with a stated ratio.

A measurement of every class and stylesheet declaration found that D-97's gates hold raw literals at about zero, but
the problem has moved into the tokens:

- 37 spacing steps, 13 radii, 38 type styles on 20 sizes, 112 sizes and 47 durations were each given a name, whether
  or not the value was on a scale;
- 60 lengths sat in a stylesheet's own custom properties (`--dash-fs-why: 13.5px`), which no gate judged.

The same measurement found seven ways past the gates:

- a local custom property;
- `scale-110`;
- `-z-10`;
- a unitless `stroke-width`;
- a `calc()` that scales a token;
- a px number kept in a TypeScript constant;
- a token used outside its own family.

The model also licensed off-grid spacing below 24px (`FINE_BELOW`). The migration has ten steps (#1694).
This record covers its steps 0 to 3, which change no pixel, and the durations and tracking of step 4 (§8).

**What changed.**

1. **The scale is part of `tokens.json`.** A `scale` block holds:
   - type: base 14px and ratio 1.125. A step is the base times a whole power of the ratio, rounded. The `second` strand
     (half powers) gives `text-ui` (13px) and `text-3xl` (24px). Each step has one or two line heights on the 4px grid
     and one tracking.
   - spacing: base 4px, with the ladder 0·2·4·8·12·16·20·24·32·40·48·64·80·96. 2px is the one micro step;
     `space-hair` is for border compensation.
   - radius 4·8·12·16 and the pill;
   - sizes: a multiple of 4px;
   - strokes 1/2px, and 1.5/2px for an icon;
   - durations 100·150·200·250ms, plus stagger 25/50ms. Celebration, loop and reveal keep their own caps.

   The file's `version` goes from 4 to 5, since a reader of the old shape cannot read the new one.
   `model.ts` checks that each ladder keeps its rule. The ladders name primitive tokens rather than repeating their values.
2. **Primitives and roles, nothing renumbered.**
   - The new primitives are the type steps `text-2xs` to `text-4xl` (family `fontSize`), the line heights `leading-3`
     to `leading-9` (family `leading`), the trackings `tracking-none` to `tracking-tightest` (family `tracking`),
     `radius-1` to `radius-4`, and the control ladder `size-control-s/m/l/touch`.
   - A plain token may now be an alias of a literal in its own family, one hop: `{radius-2}`. A text style's size may
     alias a type step.
   - The old names whose value is on the scale became aliases: `radius-sm/md/xl/3xl`, `size-small/control/input/touch`,
     and every text style whose size is a step. The generated CSS keeps the link (`--radius-md: var(--radius-2)`), so
     every computed value is the same.
   - The roles `radius-control`, `radius-row`, `radius-card` and `radius-overlay` are added. A row and an overlay alias
     today's 10px and 14px until their value step.
   - No token was removed or renamed.
3. **What is off the scale is listed, and the list only shrinks.**
   - `packages/tokens/scale-debt.json` names every off-scale token at its value (`scale.ts`). `tokens:check` refuses a
     new off-scale token, an entry whose token has gone or moved onto the scale, and an entry whose value changed.
   - `apps/web/scale-allowlist.json` counts, per file, every *use* the audit finds off the scale (`scale-audit.ts`). The
     audit follows each built class and each declaration in `index.css` and `dashboard.css` through its `var()` chain,
     and finds:
     - an off-scale value;
     - a token of another family (`--space-4-5` as a line height);
     - a negative spacing;
     - a 1–3px margin, inset or translate;
     - a stylesheet's raw custom property;
     - a `calc()` factor other than −1 or ½.

     This closes six of the seven ways past the gates. `scale.test.ts` requires the counts to be exact: one more is
     refused with its lines, and one fewer must be lowered in the same change.
   - CI's static job runs `bun run scale:ratchet` (`packages/tokens/src/ratchet-cli.ts`) on a pull request. It refuses either list growing against the base
     branch, so a list can only get shorter. When a list is empty, its gate is hard.
4. **A number kept in a constant.** `purlay/no-raw-visual-value` refuses two things, which closes the seventh way:
   - a constant whose name says it is a length (`*_PX`, `*GAP*`, `*HEIGHT*`) holding a bare number;
   - a `const` number read by a `style`.

   The constants that are thresholds or SVG units (scroll distances, a drag's start, an arc's gap in its viewBox) are
   named one by one in the allow-list's `constants`, which also only shrinks.
5. **Stylesheet lengths are tokens.**
   - `dashboard.css`'s and `index.css`'s raw local lengths moved into `tokens.json` at today's values: `size-dash-*`,
     `text-dash-*`, `leading-dash-*`, `tracking-dash-*`, or a primitive when the value is one.
   - Each local keeps its name and now reads the token, so the nested scopes that re-point a local still work.
   - The off-scale ones joined the debt list. Colours, opacities, angles and `64ch` stay local and are counted by the
     ratchet.
6. **Code reads lengths from the tokens.**
   - `@purlay/tokens` exports `lengthPx`, generated: each spacing and size token in px.
   - The six places that kept a pixel in a constant (a menu's edge, a view's travel, the drill sheet's row, a chart's
     label gap, two tips' gaps) read it from there.
   - The proposal named `tokenPixels`, which reads the computed style at runtime. It falls back to 32 when nothing is
     loaded, and it would read the DOM during render. A length is the same in every theme, so the number is generated
     beside the names instead.
7. **The token page.** `tokens:generate` writes `docs/design/tokens.md` from the model: the scales, the aliases, the
   text styles and the debt. `tokens:check` fails when the page drifts.
8. **Step 4: durations and tracking are on their ladders (2026-12-09).** Each token keeps its name; only its value
   moves, so every class and `var()` follows without an edit.
   - Durations go to the nearest step, as the proposal set them:
     - 90 and 120ms go to 100ms. These are hover, collapse, calm, the chart cross and the swap, view and morph
       outs. Hover is used in every area and is 20ms quicker.
     - 180ms goes to 200ms (the dashboard swap's and the action button's in).
     - 220, 240, 260 and 280ms go to 250ms. These are panel, module, layout, view-line, drawer, dash-sheet, draw and
       dash-morph.
   - The delays had no default, so each went to the stagger's 50ms, the nearest value:
     - page-delay 70ms;
     - view-delay 60ms;
     - morph-delay 40ms.

     Each out still ends after its in begins, so the overlaps stay short: 50ms where 40 to 60 were.
   - `duration-calm` is 100ms. It is still the one length that reduced motion keeps, and every other length there is
     0ms. Reveals, loops and the celebration keep their own caps.
   - The export dialog's print waited a fixed 240ms, which its comment called the panel length and a frame. The dialog
     leaves by its scrim's fade-out over `--duration-exit`, so the wait now reads that token and adds a frame. No number
     can drift from the motion again.
   - UX §9's bands now read 100ms for feedback and 250ms for a panel and for a layout move.
   - Tracking:
     - `text-page-title` goes from −0.017 to −0.02em, its 24px step's value.
     - `text-page-title-narrow` (−0.017em) and `text-panel-title` (−0.012em) go to −0.015em, the 20px step's.
     - The dashboard's `tracking-dash` sits on 20px figures and aliases `{tracking-tighter}`.
     - `tracking-dash-title` sits on the 15px workspace size, which has no step. It aliases `{tracking-tight}`, the 16px
       step's −0.011em and the nearest value to −0.006em, because the proposal folds 15px to 16.
   - What stays listed, since the ratchet refuses a debt whose value moves while it is still off the scale:
     - `text-display`, `text-dialog-title` and `text-summary-figure`, whose line heights are also off (31.2, 26 and
       22px). They fold with step 7.
     - The 15px styles, which fold with step 10.
     - The arrival's glow, `calc(var(--duration-arrive) * 4)` (800ms), in six files. It is the fill that fades in four
       times the rise (UX §9), and no step holds it.
   - Twenty-five tokens left the debt list: 20 durations, 2 trackings and 3 text styles. The allow-list fell from
     1,320 uses to 1,081.

**Rejected.**

- **Hard gates now.** 1,320 uses and 105 tokens were off the scale (1,081 and 80 after step 4). Folding them moves
  pixels on every screen, and the owner is still deciding the folds (13 and 15px type, the 6 and 10px half steps, radius 10 and 14, the control ladder, line heights on 4px). A ratchet keeps new ones out until then.
- **Renumbering, or dropping the half-step names.** Every class would move at once with its value. Instead the
  pixels stay first, and each value moves later as its own change with screenshots.
- **A single type strand.** No single ratio of 1.125 or more holds more than two of 12, 13 and 14px. Those three sizes
  carry 1,352 of 1,542 uses. A minor second holds them all, but it has so many steps that it no longer restricts
  anything.
- **Hoisting the dashboard's locals to root tokens.** Two nested scopes re-point `--dash-tl-label` and `--dash-tl-od`,
  and the cascade depends on the local names.
- **Lint for `scale-*`, `rotate-*` and `-z-*` classes as well.** The audit already finds them with file and line, in
  one ratchet. A second gate would need a disable comment in each existing file.

**Follow-ups.** My work (D-386) landed while this was open. Its uses that are off the scale are counted on the
allow-list: no on-scale value draws them identically. It also asked for four tokens, and each still waits for one:

- the due column's width, 152px;
- the Move to menu's width, 248px;
- the carried row's dim, 0.4, as an opacity token. There is no opacity family yet;
- the dragged copy's width, which is measured at runtime today.

**Cost of reversing.**

- Delete the `scale` block, the three type families, the primitives and the aliases, and restore the literals. The
  generated CSS computes the same values either way.
- Drop `scale-debt.json`, `scale-allowlist.json`, the two tests, the CI step and the lint branch.
- The design-system artifact that once read this file unchanged (D-97 §1) needs the new keys or the resolved values.
  A re-sync has to teach it the `scale` block and the alias form.
