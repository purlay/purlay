/**
 * How different a projects picture may be from its baseline (D-425), stricter than the suite's own `toHaveScreenshot`
 * options (`playwright.config.ts`), which leave the per-pixel colour `threshold` at Playwright's 0.2.
 *
 * At 0.2 a pixel counts only past a YIQ distance of 0.2, and a ground recoloured by a token step is far nearer than that:
 * the dark Board well's step below the page (D-421) is about 0.042, the light well on the white page about 0.06. The
 * whole well changed in both themes and `board.png` still passed. 0.01 sees a step of two or three levels of grey; the
 * pinned browser image (D-411) draws the same picture to the pixel on every run, so it adds no noise.
 *
 * `screenshot-tolerance.test.ts` beside it holds both to the design's steps; `scripts/screenshot-tolerance.test.ts` holds
 * the specs to them.
 */

/**
 * Every picture of the suite (`playwright.config.ts`): up to 0.2 % of its pixels may differ, at Playwright's colour
 * distance, and nothing is caught moving. Said here so the projects pictures' test judges what the suite runs.
 */
export const SUITE = { maxDiffPixelRatio: 0.002, animations: 'disabled' } as const;

/** Every projects picture: a token step on a ground counts, pixel by pixel. */
export const TOKEN_STEP = { threshold: 0.01 } as const;

/**
 * A picture nothing in moves with the day (no date, no clock, or only masks of a fixed size): not one pixel may differ,
 * so a change as small as a count moved into its pill (D-418, 739 pixels at 0.2) fails. A picture whose masks take the
 * width of the day's words keeps the suite's share instead, since the mask itself moves. Playwright takes the smaller of
 * this count and the suite's share.
 */
export const STILL = { ...TOKEN_STEP, maxDiffPixels: 0 } as const;
