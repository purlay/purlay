/**
 * What `dom-preload.ts` goes by: where the test DOM says it is, and which test files ask for one.
 * No side effect, so a test can read it without installing anything.
 */

/** An origin, as the deployed client has: `about:blank` resolves no relative URL, so an `<img src="/api/…">` would fail. */
export const TEST_DOM_OPTIONS = { url: 'https://purlay.test/' } as const;

/** A test file asks for a DOM by calling `installDom()` (`dom.ts`); a file that only names it does not. */
export const asksForDom = (source: string): boolean => /^installDom\(\);$/mu.test(source);
