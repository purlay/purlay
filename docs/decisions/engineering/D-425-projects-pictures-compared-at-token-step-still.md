# D-425. The projects pictures are compared at a token step, and a still picture to the pixel

*Amended by D-426: every browser picture is compared at a token step, the suite's own options included, and six more pictures are still.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-16)**, from #1830. The Board's Linux
`board.png` was last taken in #1807, before the rest of #1807 (the count inside the status pill, no left chevron, the
well's edge) and before D-421 put the dark well a step below the page. `visual-projects.e2e.ts` kept passing in both
themes. Rendered locally through the pinned CI browser image (D-411) and compared with Playwright's own comparator, the
committed baseline differed from main in 11 825 pixels in light and 293 022 (29.5 % of the picture) in dark, at a colour
threshold of 0. At the threshold CI used, 739 and 822 pixels differed, under the budget of 1 987.

Two settings caused it, both Playwright's defaults or near them:

- **The colour threshold.** `toHaveScreenshot` counts a pixel only past a YIQ distance of 0.2 (`threshold`, default
  0.2). A token step on a ground is much nearer: the D-421 dark well step is about 0.042, and the light well on its
  white page about 0.06. A whole well recoloured counted as no pixel.
- **The pixel budget.** `maxDiffPixelRatio: 0.002` is a share of the picture: 1 987 pixels on the Board. A count moved
  into its pill, which the comparison did see, passed under it.

The render of the commit that made the Board's baselines was identical to them at threshold 0. The ten actuals CI wrote
for the stricter comparison were identical at threshold 0 to the local renders through the same image. The pinned image
draws the same picture to the pixel, so a strict comparison adds no noise.

**What changed.**

1. The tolerances live in `apps/web/screenshot-tolerance.ts`, beside `playwright.config.ts`:
   - `SUITE`: the suite's own options, unchanged (a share of 0.002, animations disabled). `playwright.config.ts` takes
     them from this file.
   - `TOKEN_STEP`: a colour threshold of 0.01, which sees a step of two or three levels of grey. Every projects picture
     uses it.
   - `STILL`: `TOKEN_STEP` and not one pixel changed (`maxDiffPixels: 0`; Playwright takes the smaller of the count
     and the share).
2. A picture nothing in moves with the day is `STILL`: the Board, the List and the New project dialog. They draw
   only fixed dates and masks of a fixed size. A picture whose masks take the width of the day's words (the Overview,
   its dashboard, an item's panel) is `TOKEN_STEP`, with the suite's share, because the mask itself moves.
3. `apps/web/screenshot-tolerance.test.ts` runs Playwright's comparator with these options on the Board's real token
   steps (from `tokens.json`). `scripts/screenshot-tolerance.test.ts` holds the spec to them: which picture is still,
   that the configuration takes `SUITE`, and that no spec sets its own `threshold`. Two mutations prove each loosening
   is caught.
4. The stale projects baselines were taken again from CI's run, as every Linux baseline is.

The other browser pictures keep the suite's options for now. Many of their baselines are stale under the same
leniency, one possibly hiding a regression (`shell-before-javascript.png` without its mark). Taking them again is
#1832.

**Rejected.**

- *A global `threshold` in `playwright.config.ts` in the same change.* About twenty of the thirty-five pictures of one
  project would fail. Some of their differences need a person to say whether they were meant, and the looped pictures
  of `item-picker` and `item-mentions` would need several CI rounds. That belongs to #1832.
- *A threshold of 0.* It works on the pinned image today. But 0.01 already sees every step the design takes between two
  grounds, and it leaves room for a sub-level rounding change.
- *Zero pixels for every projects picture.* A mask that takes the width of the day's words moves by a few pixels from
  one day to the next, so those pictures would fail on a date, not on a change.
- *Keeping the test under `apps/web/e2e/`.* The `schema-web` proof (D-399) leaves that directory out of the web area's
  inputs, because it holds no `bun test` file. The web area was reused and `coverage:floor` refused the run.

**Cost of reversing.** Two constants and the spec's six calls. The baselines taken under this decision still pass
under the looser options. Reversing would make a recoloured ground pass against a stale baseline again.
