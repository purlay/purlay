/** What is closing, kept on the page for as long as a test looks at it. */
import type { Page } from '@playwright/test';

/** The windows and their scrims; a scrim that goes takes the window in it along. */
export const WINDOWS = ':is([role="dialog"], .bg-scrim)';

/**
 * Keeps what `selector` names on the page as it closes, its closing animation paused before its first frame, until `letGo`. By a
 * style and not by `animationstart`: a frame that comes later than the animation is long brings its start and its end together,
 * and what was paused then went all the same (#2599).
 */
export const holdClosing = async (page: Page, selector: string): Promise<void> => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript((held) => {
    document.addEventListener('DOMContentLoaded', () => {
      const rule = new CSSStyleSheet();
      rule.replaceSync(
        `:root:not([data-let-go]) ${held}[data-state="closed"] { animation-play-state: paused !important }`,
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, rule];
    });
  }, selector);
};

/** What is held goes on closing, and what closes from now on is not held. */
export const letGo = (page: Page): Promise<void> =>
  page.evaluate(() => {
    document.documentElement.setAttribute('data-let-go', '');
  });
