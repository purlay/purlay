# D-401. The design gates fail on provenance and accessibility only, past them only by a named exception; taste is a measured report — amends D-387

*Amended by D-470: the exception `composer-focus-edge` is gone from the table below, with the token it was for.*

**Decided (the owner, 2026-12-12, polish round 2 §10 and #1694).** A design gate once made the design worse: it refused a
negative bleed moving from 10 to 8px, a debt moving toward its step, and a file that was renamed, so the work went around it
(polish round 2 §9). The owner's rule: a gate must truly ensure quality, with no silent swallows. So a gate fails only on a
fact (a value that bypasses the tokens, a place it could not read, a contrast under WCAG's floor), and never on taste.
Taste is measured and reported before a release.

**What changed.**

1. **Hard, in CI (`design:check`, `packages/tokens/src/application.test.ts`, `tokens:check`).**
   - **Provenance.** A class that builds to nothing or to a raw value, a use with no token behind it (`-z-10`, `scale-110`, a
     unitless `stroke-width`), a stylesheet's own raw property (a length, a colour, an angle, and now a bare number such as an
     opacity), and a `calc()` factor that makes a value no token names. A use of a token that is off its ladder is not
     refused here: its debt is the token's, in `scale-debt.json`, which `tokens:check` holds.
   - **Accessibility.** Text at 4.5:1, a focus ring and a boundary at 3:1 (`pairs.ts`). The control edge's floor goes from 1.6
     to 3:1, an input's boundary being WCAG 1.4.11's: the soft edges stay as named exceptions (below), not as a lower
     number in a table.
   - **Fail closed.** The scanner (`packages/tokens/src/scan.ts`) follows a class position to what it holds: a constant, a
     table, a name destructured from one, another file's export, a local function's returns, a parameter's default and the
     arguments its calls pass, the element a `.map` callback is handed, and a component prop at every
     `<Component prop=…>`. It reads every `style`, and every module's numeric constant whose value reaches something drawn
     (a style, an SVG attribute, a motion's duration, a length in a template), in its file or a file that imports it, or
     whose name says it is a length (lint's `_PX`, `GAP`, `HEIGHT`). What it cannot follow (a value made at runtime, a
     string cut up by hand, a name from a package, a `var()` nothing declares) is **not understood**, and fails like a raw
     value. Every run prints `scanned N, not understood M`.
2. **The named exception is the only way past a hard gate.** `packages/tokens/exceptions.json`: an id, the gate, the sites
   it covers, the value, the reason and this kind of record, which must exist and name the id. A site is the finding's
   content: what was found and what wrote it (`raw-value z-index -10 -z-10 in SegmentTrack`, `local-raw --heat-0:
   #222226`, `NEW_ROW_TINT_MS = 1_200 in TreeView`, `contrast border-strong on surface-000 (light)`), never a file and a count. A site
   that matches nothing fails, so an entry leaves with its value. Lint's allowed constants are the `constant` sites. The
   token page (`docs/design/tokens.md`) lists every exception, generated, so the owner reads them with the tokens.
   `apps/web/scale-allowlist.json` and its 670 counted uses are removed.
3. **The three wrong refusals are gone by construction.**
   - A negative moving onto the scale (−10 → −8): a negative is reported, not counted, and a value is judged by its size.
   - A debt moving toward its step: `scale:ratchet` lets a debt's value move when no part is further from its ladder and one
     is nearer (10 → 9px; a style's line from 22.05 to 21px). A new debt, and a move away or no nearer, are refused.
   - A rename or a move: nothing is keyed by path.
4. **Taste is the measured report (`bun run design:report`), which never fails on a finding.** Per screen: an off-scale
   token's use, a token of another family (D-387's `cross-family`), a negative, a 1–3px nudge, **role misuse** (a size or a
   radius named for one component used by another, as the Timeline's tray row uses `size-picker-row`), the edge grammar
   (D-188's hover and ink edges), proportion (a screen with more than seven type sizes or five radii), and the contrast
   pairs that are taste: a surface's step off its page (D-368, D-390, D-392) and a control edge's ceiling (D-390). Those
   rules stand as the design's; only their check moves from a refusal to a measurement. CI's static job writes the report's
   counts and what is new since the base branch to the run's summary; it fails only when the report cannot run.
5. **Rendered alignment** (a text's start x per band, at 1440 and 390 in every theme) needs a running application with
   data, which CI does not have. It stays with the pre-release Playwright audit, run by hand; this record does not wire it.
6. **The roadmap's "step 10 hardens gates (empty allow-lists)"** (`roadmap-8w.md` S3 lane E) is superseded: there are no
   allow-lists to empty. Step 10 folds values only.

**The exceptions this record allows.** Each is a site the scanner found on 2026-12-12 and cannot change without changing a
pixel, which this record does not do. The reasons are in `exceptions.json` and the token page.

| Exception | Gate | What |
|---|---|---|
| `dashboard-dark-ramps` | local-raw | the dashboard's dark chart greys |
| `dashboard-opacities` | local-raw | the dashboard marks' opacities |
| `angles` | local-raw | a chart's start, a hatch, a spinner's turn |
| `dashboard-layers`, `dashboard-layer-uses` | local-raw, raw-value | two layers inside one chart |
| `dashboard-measure` | local-raw | a reading measure of 64ch |
| `skeleton-shimmer` | local-raw | the shimmer band's stops |
| `pdf-text-layer`, `pdf-text-layer-runtime` | local-raw, not-understood | pdf.js's text layer contract |
| `dashboard-ring-strokes` | raw-value | the ring's strokes in SVG units |
| `layer-below-content` | raw-value | `-z-10` under its own content |
| `scale-transforms` | raw-value | `scale-110`, `scale-50` |
| `confetti-fall` | raw-value | the celebration's `ease-in` |
| `joined-button-overlap` | raw-value | `-ml-px`, which `-ml-hair` replaces in a follow-up |
| `skeleton-heights` | calc-factor | a skeleton summed from its content's tokens |
| `arrival-glow` | calc-factor | the glow at four times the rise (D-387 §8) |
| `confetti-spin` | calc-factor | a piece's turn |
| `flex-basis-pair` | calc-factor | two columns' basis |
| `radix-room` | not-understood | the room Radix measures |
| `drag-transform` | not-understood | dnd-kit's transform |
| `measured-positions` | not-understood | a tip's and a confetti piece's place |
| `heat-stagger-index` | not-understood | the heat calendar's stagger index |
| `outline-indents` | not-understood | the Timeline's indent per level |
| `follow-tone-surgery` | not-understood | Follow's class list cut by `.replace` |
| `runtime-class-choices` | not-understood | a class chosen on mount, a template's art |
| `table-frame-join` | not-understood | `overflow-clip ${RAISED_CONTAINER}` |
| `popover-placement` | raw-value | Radix's `sideOffset` and `collisionPadding` in px |
| `feed-motion-class` | not-understood | the chat feed's motion class picked by name through `classList` |
| `timeline-skeleton-widths` | unknown-class | fifteen of the Timeline skeleton's width and offset classes, which build to nothing |
| `scroll-thresholds`, `drag-thresholds` | constant | distances that are thresholds, not drawn |
| `svg-user-units` | constant | the hero ring, chart dots and QR quiet zone in viewBox units |
| `overscan-rows` | constant | rows drawn past a window's edge |
| `new-row-tint` | constant | the new row's 1.2s tint |
| `lifted-row-opacity` | constant | a dragged row's 0.96 |
| `burn-up-label-offsets`, `burn-up-margins` | raw-value, constant | the burn-up chart's label offsets and plot margins |
| `glyph-geometry`, `glyph-sizes` | raw-value, constant | a health or status glyph's viewBox geometry |
| `chart-grid-placement` | constant | day and column counts on the charts' grids |
| `timeline-zoom-presets` | constant | a day's width at each Timeline preset |
| `soft-control-edge` | contrast | `border-strong` at 1.67–1.89:1 in light (D-247's soft edge) |

Three of them are defects the old gates could not see, found by the new reach: fifteen of the Timeline skeleton's width and offset classes build to
nothing, so those bars lose the length and place their table gives them (`timeline-skeleton-widths`), `-ml-px` is a raw value (`joined-button-overlap`), and `overflow-clip` in
`TABLE_FRAME` was never checked (`table-frame-join`). Each is fixed in a follow-up; the fix of the first changes pixels.

**Rejected.**

- *Keep the counted allow-list and patch its three refusals.* A count per file is anonymous: it cannot say why, it breaks on
  a rename, and a change that swaps one deviation for another passes. An exception that names its site and its reason
  cannot.
- *Hard-fail the taste rules with wider tolerances.* A tolerance is still a refusal the work goes around; the measured report
  keeps the information and the owner judges it with the release.
- *An exception keyed by file and line.* Every edit above it moves the line; the content does not move.
- *Judge numeric constants by name alone.* Most `_MS` constants are timers (a debounce, a retry), not motion; most visual
  numbers (a ring's radius) have no telling name. Where the value goes is what says it draws.

**Cost of reversing.** Low. The scanner, the exceptions and the report are three modules in `packages/tokens` and one test
in the application; the counted allow-list could be regenerated from the audit, which still finds every use. The design
does not depend on them.
