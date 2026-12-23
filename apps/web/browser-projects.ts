/**
 * The four windows the browser tests run in, and which of the tests each takes (D-495).
 *
 * A test that looks at the screen (a screenshot, axe, a computed style, a colour scheme) can pass in one theme and fail
 * in another, so its title ends with
 * `LOOK_TAG` and it runs in all four. What any other test asserts does not depend on the theme: it
 * runs in the two projects that take `everything`, which between them hold both widths and both themes.
 *
 * The tag is not a choice: `scripts/browser-look.test.ts` reads every test's source, and refuses a test that looks without
 * it and one that carries it and does not look.
 */
/** In the title, not in a test's details: a details object makes the formatter indent the whole body again. */
const LOOK_TAG = '@look';

/** What a project that takes only the tests that look is given as its `grep`: the tag as a word of its own. */
export const LOOK_ONLY = new RegExp(`(^|\\s)${LOOK_TAG}(\\s|$)`);

const WIDE = { width: 1440, height: 900 } as const;
const NARROW = { width: 820, height: 900 } as const;

export const BROWSER_PROJECTS = [
  { name: 'chromium-dark', colorScheme: 'dark', viewport: WIDE, takes: 'everything' },
  { name: 'chromium-light', colorScheme: 'light', viewport: WIDE, takes: 'look' },
  { name: 'chromium-dark-narrow', colorScheme: 'dark', viewport: NARROW, takes: 'look' },
  { name: 'chromium-light-narrow', colorScheme: 'light', viewport: NARROW, takes: 'everything' },
] as const;
