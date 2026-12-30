/**
 * A message's More menu is placed against the window, not held inside the feed (D-466, #2219): on the
 * first message at the feed's top, on one in the middle and on the last, at a desktop's width and a
 * phone's, the menu stays in the window and Delete, its last item, can be seen. Where the window is too
 * short for all of it, the menu scrolls inside and says there is more below.
 *
 * And from the keyboard (D-536): Shift+F10 opens the menu under the message in focus, ⌘K offers the same acts for it, and what asks
 * a question or opens a field has the focus, which goes back to the message.
 *
 * Geometry, not a picture: the audit's failure was a menu of 325 px holding 369 px of items, which no
 * screenshot threshold would have named.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { history, rowWith, shellReady, writeInParallel } from './support';

/** Enough messages that the feed scrolls at either width, so a row can sit at its top, middle or end. */
const MESSAGES = 40;

const WINDOWS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
] as const;

type Place = 'first' | 'middle' | 'last';

/** The message row fully in sight that is at the feed's top, nearest its middle, or at its end. */
const rowAt = async (page: Page, place: Place): Promise<Locator> => {
  const index = await page.locator('[data-message-list]').evaluate((list, where) => {
    const frame = list.getBoundingClientRect();
    const rows = Array.from(list.querySelectorAll('[data-message-id]')).map((row, at) => ({
      at,
      box: row.getBoundingClientRect(),
    }));
    const inSight = rows.filter(({ box }) => box.top >= frame.top && box.bottom <= frame.bottom);
    if (where === 'first') return inSight[0]?.at ?? -1;
    if (where === 'last') return inSight.at(-1)?.at ?? -1;
    const middle = frame.top + frame.height / 2;
    return inSight.reduce((best, row) =>
      Math.abs(row.box.top - middle) < Math.abs(best.box.top - middle) ? row : best,
    ).at;
  }, place);
  expect(index, `a message row is in sight at the feed's ${place}`).toBeGreaterThanOrEqual(0);
  return page.locator('[data-message-list] [data-message-id]').nth(index);
};

const scrollFeed = async (page: Page, to: 'top' | 'end'): Promise<void> => {
  await page.locator('[data-message-list]').evaluate((list, where) => {
    list.scrollTop = where === 'top' ? 0 : list.scrollHeight;
  }, to);
};

test.describe('a message’s More menu', () => {
  for (const window of WINDOWS) {
    for (const place of ['first', 'middle', 'last'] as const) {
      test(`on the ${place} message at a ${window.name}’s width stays in the window, with Delete in reach`, async ({
        page,
        signIn,
        room,
        tenant,
      }) => {
        const made = await room({ members: ['dogancan', 'carol', 'bob'] });
        await writeInParallel(tenant, made.id, history(MESSAGES));
        await page.setViewportSize({ width: window.width, height: window.height });
        await signIn();
        await page.goto(made.path);
        await shellReady(page);
        await expect(page.locator('[data-message-list] [data-message-id]')).toHaveCount(MESSAGES);
        await scrollFeed(page, place === 'first' ? 'top' : 'end');

        const row = await rowAt(page, place);
        await row.hover();
        await row.getByRole('button', { name: 'More' }).click();
        const menu = page.getByRole('menu');
        await expect(menu).toBeVisible();
        // The menu has finished growing out of its button before it is measured.
        await expect.poll(async () => (await menu.boundingBox())?.height ?? 0).toBeGreaterThan(0);

        const box = await menu.boundingBox();
        expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.y ?? 0) + (box?.height ?? Infinity)).toBeLessThanOrEqual(window.height);

        const overflows = await menu.evaluate((node) => node.scrollHeight > node.clientHeight + 1);
        // Its chevron, not its strip: the strip lies on the menu's edge, where WebKit's rounding clips part of a pixel.
        const cueAt = (edge: 'above' | 'below'): Locator =>
          menu.locator(`[data-scroll-cue="${edge}"] svg`);
        const cue = cueAt('below');
        if (window.name === 'desktop' && place === 'middle') {
          // The audit's case: a desktop window has the room for all of it.
          expect(overflows, 'the menu holds all its items without scrolling').toBe(false);
        }
        if (window.name === 'phone' && place === 'middle') {
          // Finger-tall items and neither side of the row has the room: the case the cue is for.
          expect(overflows, 'the menu scrolls').toBe(true);
        }
        if (overflows) await expect(cue).toBeInViewport({ ratio: 1 });
        else await expect(cue).toHaveCount(0);

        // End reaches Delete, and it is in sight in the menu, scrolled to if it had to be.
        await page.keyboard.press('End');
        const remove = page.getByRole('menuitem', { name: 'Delete' });
        await expect(remove).toBeFocused();
        await expect(remove).toBeInViewport({ ratio: 1 });
        const item = await remove.boundingBox();
        const frame = await menu.boundingBox();
        expect(item?.y ?? -1).toBeGreaterThanOrEqual(frame?.y ?? Infinity);
        expect((item?.y ?? 0) + (item?.height ?? Infinity)).toBeLessThanOrEqual(
          (frame?.y ?? 0) + (frame?.height ?? 0),
        );
        // At the end of a menu that scrolls, the cue says there is more above, and none below.
        if (overflows) {
          await expect(cueAt('above')).toBeInViewport({ ratio: 1 });
          await expect(cue).toHaveCount(0);
        }
      });
    }
  }
});

test.describe('a message’s acts from the keyboard (D-536)', () => {
  test('the page’s first ⌘K quotes the words selected, as the menu does', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'alpha bravo charlie' }] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const row = rowWith(page, 'alpha bravo charlie');
    await row.getByText('alpha bravo charlie').dblclick({ position: { x: 8, y: 8 } });
    expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe('alpha');
    await row.focus();
    await page.keyboard.press('ControlOrMeta+k');
    await page
      .getByRole('dialog', { name: 'Command palette' })
      .getByRole('option', { name: 'Quote reply' })
      .click();
    await expect(page.getByRole('textbox', { name: `Message ${made.name}` })).toHaveValue(
      /^> alpha\n> — /,
    );
  });

  test('Shift+F10 and ⌘K act on the message in focus, and give it the focus back', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({
      messages: [
        { by: 'alice', text: 'the release waits for a review' },
        { by: 'dogancan', text: 'mine, with a slip' },
      ],
    });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const hers = rowWith(page, 'the release waits for a review');
    const menu = page.getByRole('menu', { name: /^Message from / });

    await hers.focus();
    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(hers).toBeFocused();

    // An act that asks: its dialog has the focus once the menu has gone, and the message after it.
    await page.keyboard.press('Shift+F10');
    await menu.getByRole('menuitem', { name: 'Forward' }).press('Enter');
    const forward = page.getByRole('dialog', { name: /Forward/ });
    await expect(menu).toHaveCount(0);
    await expect(forward.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(forward).toHaveCount(0);
    await expect(hers).toBeFocused();

    // Quote reply goes on in the composer, from the menu and from the palette alike.
    const composer = page.getByRole('textbox', { name: `Message ${made.name}` });
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette.getByRole('group', { name: /^Message from / })).toBeVisible();
    await page.keyboard.type('Quote');
    await palette.getByRole('option', { name: 'Quote reply' }).click();
    await expect(composer).toBeFocused();

    await hers.focus();
    await page.keyboard.press('ControlOrMeta+k');
    await palette.getByRole('option', { name: /^Reply/ }).click();
    await expect(page.locator('[data-thread-root] :focus')).toHaveCount(1);
    await page.keyboard.press('Escape');

    const mine = rowWith(page, 'mine, with a slip');
    await mine.focus();
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Edit');
    await palette.getByRole('option', { name: /^Edit/ }).click();
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toBeFocused();
  });
});
