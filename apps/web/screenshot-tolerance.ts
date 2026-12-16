/**
 * How different a browser picture may be from its baseline (D-425 for the projects pictures, D-426 for the rest), stricter
 * than Playwright's own default per-pixel colour `threshold` of 0.2.
 *
 * At 0.2 a pixel counts only past a YIQ distance of 0.2, and a ground recoloured by a token step is far nearer than that:
 * the dark Board well's step below the page (D-421) is about 0.042, the light well on the white page about 0.06. The
 * whole well changed in both themes and `board.png` still passed. 0.01 sees a step of two or three levels of grey; the
 * pinned browser image (D-411) draws the same picture to the pixel on every run, so it adds no noise.
 *
 * `screenshot-tolerance.test.ts` beside it holds them to the design's steps; `scripts/screenshot-tolerance.test.ts` holds
 * the specs to them.
 */

/** A token step on a ground counts, pixel by pixel: every picture of the suite (D-426). */
export const TOKEN_STEP = { threshold: 0.01 } as const;

/**
 * Every picture of the suite (`playwright.config.ts`): a token step counts, up to 0.2 % of its pixels may differ, and
 * nothing is caught moving. The share is for a picture whose masks take the width of the day's words; a picture nothing
 * in moves with the day is `STILL`. Said here so the tolerance test judges what the suite runs.
 */
export const SUITE = { ...TOKEN_STEP, maxDiffPixelRatio: 0.002, animations: 'disabled' } as const;

/**
 * A picture nothing in moves with the day (no date, no clock, or only masks of a fixed size): not one pixel may differ,
 * so a change as small as a count moved into its pill (D-418, 739 pixels at 0.2) fails. A picture whose masks take the
 * width of the day's words keeps the suite's share instead, since the mask itself moves. Playwright takes the smaller of
 * this count and the suite's share.
 */
export const STILL = { ...TOKEN_STEP, maxDiffPixels: 0 } as const;
