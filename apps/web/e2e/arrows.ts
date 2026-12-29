/**
 * Walking by ↓ in a real browser, one press at a time (#1834), and naming what has the focus for a walk that fails.
 */
import { errors, expect, type Locator, type Page } from '@playwright/test';

/** What has the focus, by its tag, role and name. */
export const focusedName = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) return 'nothing';
    const labelled =
      element instanceof HTMLInputElement
        ? [...(element.labels ?? [])].map((each) => each.textContent.trim()).join(' ')
        : '';
    const label =
      element.getAttribute('aria-label') ??
      (labelled === '' ? element.textContent.trim().slice(0, 40) : labelled);
    return `<${element.tagName.toLowerCase()} ${element.getAttribute('role') ?? ''}> ${label}`;
  });

/**
 * Expects `target` to hold the focus, and where it does not says what does (#2602). The name is read after the wait has
 * run out: one read before it says where the focus was, not where it stayed.
 */
export const expectFocused = async (page: Page, target: Locator, what?: string): Promise<void> => {
  try {
    await expect(target, what).toBeFocused();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    // A page that has closed cannot be asked: the expectation's own failure is still the one to report.
    const holder = await focusedName(page).catch(() => 'unreadable, the page is gone');
    throw new Error(`${error.message}\nThe focus is on ${holder}`, { cause: error });
  }
};

/** How long one ↓ may take to move the focus before the walk counts it as the end of the list. */
const FOCUS_MOVE_TIMEOUT = 2_000;

/**
 * Walks down a menu, a list or a tree with ↓ until `target` holds the focus. A Radix menu moves its focus in a timeout after
 * the keydown (`@radix-ui/react-roving-focus`), so each look waits for the focus to leave where it was: a look taken before
 * that timeout sees the previous item, presses again, and walks past the target to the menu's end.
 */
export const arrowTo = async (page: Page, target: Locator, limit = 30): Promise<void> => {
  const holds = (): Promise<boolean> =>
    target.evaluateAll((elements) =>
      elements.some((element) => element === document.activeElement),
    );
  for (let press = 0; press < limit; press++) {
    if (await holds()) return;
    const before = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press('ArrowDown');
    const moved = await page
      .waitForFunction((previous) => document.activeElement !== previous, before, {
        timeout: FOCUS_MOVE_TIMEOUT,
      })
      .then(
        () => true,
        (error: unknown) => {
          if (error instanceof errors.TimeoutError) return false;
          throw error;
        },
      );
    await before.dispose();
    // ↓ moved nothing: the end of a list that does not wrap.
    if (!moved) break;
  }
  if (await holds()) return;
  throw new Error(
    `↓ did not reach it within ${String(limit)} presses; the focus is on ${await focusedName(page)}`,
  );
};
