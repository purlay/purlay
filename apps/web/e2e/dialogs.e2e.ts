/**
 * A dialog taller than the window, in real browsers (D-501): its title and its close button stay on screen and pressable
 * wherever it is scrolled, by the wheel or by the keyboard; what the keyboard goes back up to is never under the title; and
 * Escape gives the focus back to what opened it. At a desk's size and a phone's, for a wide dialog (a channel's details), one of
 * the default width (the channels to browse) and the release notes, whose own list scrolls inside the window.
 */
import type { Locator, Page } from '@playwright/test';
import type { ChannelList } from '@purlay/types';
import { expect, test } from './fixtures';
import { onEngine, openNav, openSettings, shellReady } from './support';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

/** Enough channels that the list of them is taller than either window. */
const MANY = 30;

const scrolledBy = (dialog: Locator): Promise<number> =>
  dialog.evaluate((element) => element.scrollTop);

/** Whether the dialog is scrolled as far as it goes, to the pixel a browser may round. */
const atTheEnd = (dialog: Locator): Promise<boolean> =>
  dialog.evaluate(
    (element) =>
      element.scrollTop > 0 && element.scrollHeight - element.clientHeight - element.scrollTop <= 1,
  );

/** The title is whole in the window, and what is drawn at the middle of Close is Close: nothing lies over it. */
const expectHeadInPlace = async (dialog: Locator): Promise<void> => {
  await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeInViewport({ ratio: 1 });
  expect(
    await close.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return button.contains(
        document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
      );
    }),
  ).toBe(true);
};

/**
 * The focused control, when it is not whole between the title's foot and the dialog's own; nothing when it is. The dialog
 * itself and what stays at the top are always there; a list taller than that room need only be in it.
 */
const focusedOutOfSight = (dialog: Locator): Promise<string | null> =>
  dialog.evaluate((root) => {
    const focused = document.activeElement;
    if (focused === null || !root.contains(focused)) return 'the focus is not in the dialog';
    if (focused === root || focused.getAttribute('aria-label') === 'Close') return null;
    const box = focused.getBoundingClientRect();
    const top = root.querySelector('h2')?.getBoundingClientRect().bottom ?? 0;
    const bottom = root.getBoundingClientRect().bottom;
    const seen =
      box.height > bottom - top
        ? box.top < bottom && box.bottom > top
        : box.top >= top - 1 && box.bottom <= bottom + 1;
    return seen
      ? null
      : `${String(Math.round(box.top))} to ${String(Math.round(box.bottom))}: ${focused.outerHTML.slice(0, 120)}`;
  });

/** Tab from Close, the last in the tree, at the dialog's end: round to the first control, and on through the rest. */
const expectTabRoundInSight = async (page: Page, dialog: Locator): Promise<void> => {
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await wheelToTheEnd(page, dialog);
  await close.focus();
  const lost: string[] = [];
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press('Tab');
    const out = await focusedOutOfSight(dialog);
    if (out !== null) lost.push(`Tab ${String(step + 1)}, ${out}`);
    if (await close.evaluate((button) => button === document.activeElement)) break;
  }
  expect(lost).toEqual([]);
};

/** From the keyboard: Safari does not focus a button that is clicked, so after a click there is no focus to give back. */
const pressEnterOn = async (opener: Locator): Promise<void> => {
  await opener.focus();
  await opener.press('Enter');
};

/**
 * A room's details, opened from its name and drawn whole: the History section comes with an answer of its own and makes the
 * dialog longer, so an End pressed before it stops short of the end.
 */
const openDetails = async (
  page: Page,
  name: string,
  by: (opener: Locator) => Promise<void> = pressEnterOn,
): Promise<{ readonly dialog: Locator; readonly opener: Locator }> => {
  const opener = page.getByRole('heading', { level: 1 }).getByRole('button', { name });
  await by(opener);
  const dialog = page.getByRole('dialog', { name: `Details of #${name}` });
  await expect(dialog.getByRole('button', { name: 'Archive channel' })).toBeAttached();
  await expect(dialog.getByRole('button', { name: 'Save history setting' })).toBeAttached();
  return { dialog, opener };
};

const wheelToTheEnd = async (page: Page, dialog: Locator): Promise<void> => {
  const box = await dialog.boundingBox();
  if (box === null) throw new Error('the dialog has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // Part of the way first: Close is pressable at every place, not at the two ends alone.
  await page.mouse.wheel(0, 200);
  await expect.poll(() => scrolledBy(dialog)).toBeGreaterThan(0);
  await expectHeadInPlace(dialog);
  await page.mouse.wheel(0, 20_000);
  await expect.poll(() => atTheEnd(dialog)).toBe(true);
  await expectHeadInPlace(dialog);
};

for (const size of SIZES) {
  test.describe(`a dialog taller than a window ${String(size.width)} wide`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
    });

    test('a channel’s details keep the title and Close through the wheel, and Escape returns to its name', async ({
      page,
      signIn,
      room,
    }) => {
      const made = await room();
      await signIn();
      await page.goto(made.path);
      const { dialog, opener } = await openDetails(page, made.name);
      await wheelToTheEnd(page, dialog);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      // By the pointer alone: opened by a click, and closed by Close where the dialog was left scrolled.
      await openDetails(page, made.name, (name) => name.click());
      await wheelToTheEnd(page, dialog);
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(dialog).toBeHidden();
      if (!onEngine(test.info(), 'webkit')) await expect(opener).toBeFocused();
    });

    test('the keyboard scrolls it from its first focus, and going back up stops clear of the title', async ({
      page,
      signIn,
      room,
    }) => {
      const made = await room();
      await signIn();
      await page.goto(made.path);
      const { dialog } = await openDetails(page, made.name);
      await expect(dialog).toBeFocused();
      await page.keyboard.press('End');
      await expect.poll(() => atTheEnd(dialog)).toBe(true);
      await expectHeadInPlace(dialog);

      // From the last control up to the tabs: none comes to rest under the title.
      await dialog.getByRole('button', { name: 'Archive channel' }).focus();
      const tab = dialog.getByRole('tab', { name: 'About' });
      const covered: string[] = [];
      for (let step = 0; step < 30; step++) {
        if (await tab.evaluate((element) => element === document.activeElement)) break;
        await page.keyboard.press('Shift+Tab');
        const out = await focusedOutOfSight(dialog);
        if (out !== null) covered.push(out);
      }
      await expect(tab).toBeFocused();
      expect(covered).toEqual([]);
    });

    test('Tab from Close goes round to a control that is in sight, and on', async ({
      page,
      signIn,
      room,
    }) => {
      const made = await room();
      await signIn();
      await page.goto(made.path);
      const { dialog } = await openDetails(page, made.name);
      await dialog.getByRole('tab', { name: 'Integrations' }).click();
      await expect(dialog.getByRole('button', { name: 'Create outgoing webhook' })).toBeAttached();
      await expectTabRoundInSight(page, dialog);
    });

    test('a press on a field, or a focus given again, leaves it where it is scrolled', async ({
      page,
      signIn,
      room,
    }) => {
      const made = await room();
      await signIn();
      // Low enough that Topic can be scrolled under the title at either width.
      await page.setViewportSize({ width: size.width, height: 600 });
      await page.goto(made.path);
      const { dialog } = await openDetails(page, made.name);
      const topic = dialog.getByRole('textbox', { name: 'Topic' });
      // Half under the title: the lower half is there to press.
      await dialog.evaluate(
        (root, field) => {
          const foot = root.querySelector('h2')?.getBoundingClientRect().bottom ?? 0;
          const box = field.getBoundingClientRect();
          root.scrollTop += box.top + box.height / 2 - foot;
        },
        await topic.elementHandle(),
      );
      const before = await scrolledBy(dialog);
      const box = await topic.boundingBox();
      const head = await dialog.getByRole('heading', { level: 2 }).boundingBox();
      if (box === null || head === null) throw new Error('the topic or the title has no box');
      expect(box.y).toBeLessThan(head.y + head.height);
      await page.mouse.click(box.x + box.width / 2, box.y + (box.height * 3) / 4);
      await expect(topic).toBeFocused();
      expect(await scrolledBy(dialog)).toBe(before);

      // Scrolled away from, as a wheel does, then focused again as a window come back to does.
      await wheelToTheEnd(page, dialog);
      const end = await scrolledBy(dialog);
      await topic.evaluate((field: HTMLElement) => {
        field.blur();
        field.focus({ preventScroll: true });
      });
      await expect(topic).toBeFocused();
      expect(await scrolledBy(dialog)).toBe(end);
    });

    test('the shortcuts go round by Tab in sight, and never scroll sideways', async ({
      page,
      signIn,
      room,
    }) => {
      const made = await room();
      await signIn();
      await page.goto(made.path);
      await shellReady(page);
      await page.keyboard.press('ControlOrMeta+/');
      const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
      await expect(dialog.getByRole('listitem').last()).toBeAttached();
      expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      // A label keeps a column to be read in, whatever its keys take.
      const labels = await dialog
        .locator('[data-shortcut-label]')
        .evaluateAll((all) => all.map((label) => label.getBoundingClientRect().width));
      expect(Math.min(...labels)).toBeGreaterThanOrEqual(160);
      await expectTabRoundInSight(page, dialog);
    });

    test('the channels to browse keep the title and Close, and Escape returns to what opened them', async ({
      page,
      signIn,
      room,
      tenant,
    }) => {
      const made = await room();
      // The list alone is made longer: thirty rooms would be left in the seeded workspace for every other spec.
      await page.route(`**/api/workspaces/${tenant.workspaceId}/channels`, async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        const answer = await route.fetch();
        const channels = (await answer.json()) as ChannelList;
        const one = channels.find((channel) => channel.id === made.id);
        if (one === undefined) throw new Error('the room is not in the list');
        const more = Array.from({ length: MANY }, (_, index) => ({
          ...one,
          id: `00000000-0000-4000-8000-0000000001${String(10 + index)}`,
          name: `region-${String(10 + index)}`,
          state: null,
        }));
        await route.fulfill({ response: answer, json: [...channels, ...more] });
      });
      await signIn();
      await page.goto(made.path);
      await shellReady(page);
      const sidebar = await openNav(page);
      const opener = sidebar.getByRole('button', { name: 'Browse channels' });
      await pressEnterOn(opener);
      const dialog = page.getByRole('dialog', { name: 'Browse channels' });
      await expect(dialog.getByText('region-39')).toBeAttached();
      await wheelToTheEnd(page, dialog);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      // The list may be on its way once more: its answer is waited for, not cut off by the test's end.
      await page.unrouteAll({ behavior: 'wait' });
    });

    test('the release notes scroll in their own list to the last of them, never past it', async ({
      page,
      signIn,
      tenant,
    }) => {
      await signIn();
      const main = await openSettings(page, tenant.slug, 'about', 'About');
      const opener = main.getByRole('button', { name: 'What’s new' });
      await pressEnterOn(opener);
      const dialog = page.getByRole('dialog', { name: /^What’s new in Purlay/ });
      const notes = dialog.getByRole('region', { name: /^What’s new in Purlay/ });
      await notes.focus();
      await page.keyboard.press('End');
      await expect.poll(() => atTheEnd(notes)).toBe(true);
      await expect(notes.getByRole('listitem').last()).toBeInViewport();
      await expectHeadInPlace(dialog);
      await expect(dialog.getByRole('button', { name: 'Got it' })).toBeInViewport({ ratio: 1 });
      // The window itself has nothing left to scroll to: once it went on for thousands of empty pixels.
      expect(
        await dialog.evaluate((element) => element.scrollHeight - element.clientHeight),
      ).toBeLessThanOrEqual(1);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });
  });
}

test('scrolled to their end, two of them are clean: the details in Turkish and light, and the shortcuts @look', async ({
  page,
  signIn,
  room,
  expectNoAxe,
}) => {
  const made = await room();
  await signIn();
  await page.goto(made.path);
  await shellReady(page);
  await page.keyboard.press('ControlOrMeta+/');
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcuts).toBeVisible();
  await wheelToTheEnd(page, shortcuts);
  await expectNoAxe(shortcuts);

  await page.evaluate(() => {
    localStorage.setItem('purlay.locale', 'tr');
    localStorage.setItem('purlay.theme', 'light');
  });
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { level: 1 }).getByRole('button', { name: made.name }).click();
  const details = page.getByRole('dialog', { name: `#${made.name} ayrıntıları` });
  await expect(details.getByRole('button', { name: 'Geçmiş ayarını kaydet' })).toBeAttached();
  await page.keyboard.press('End');
  await expect.poll(() => atTheEnd(details)).toBe(true);
  await expectNoAxe(details);
});

test('the line under the title is there only while something is under it', async ({
  page,
  signIn,
  room,
}) => {
  const made = await room();
  await signIn();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(made.path);
  const { dialog } = await openDetails(page, made.name);
  await expect(dialog).not.toHaveAttribute('data-scrolled', '');
  await page.keyboard.press('End');
  await expect(dialog).toHaveAttribute('data-scrolled', '');
  // A tab that fits the window: the dialog is at its top again by itself, and the line goes.
  await dialog.getByRole('tab', { name: /^Members/ }).evaluate((element: HTMLElement) => {
    element.click();
  });
  await expect(dialog.getByRole('heading', { name: /^Members/ })).toBeVisible();
  await expect(dialog).not.toHaveAttribute('data-scrolled', '');
});
