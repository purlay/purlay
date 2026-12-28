/**
 * What comes late takes nothing from an open window, menu or drawer over it (`ui/ask-for-focus.ts`, #2623). The chat's own code
 * is held back by the test, never waited for: until it comes, the page has no message box to give the focus to.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { skipReleaseNotes } from './support';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

interface World {
  readonly page: Page;
  readonly box: Locator;
  /** Lets the chat's code through. */
  readonly arrive: () => void;
}

/** A channel's address opened, everything there but the chat. */
const beforeTheChat = async (
  newcomer: (name: string) => Promise<Newcomer>,
  size: { readonly width: number; readonly height: number } = { width: 1440, height: 900 },
): Promise<World> => {
  const owner = await newcomer('late-focus');
  const workspace = await workspaceFor(owner);
  const channel = await owner.api.post<{ readonly id: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    { name: 'late' },
  );
  const page = await owner.page();
  await skipReleaseNotes(page.context());
  await page.setViewportSize(size);
  const chat = Promise.withResolvers<undefined>();
  await page.route(/\/assets\/chat-[^/]*\.js/, async (route) => {
    await chat.promise;
    await route.continue();
  });
  await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
  return {
    page,
    box: page
      .locator('[data-composer][role="textbox"], [role="textbox"][aria-label="Message late"]')
      .first(),
    arrive: (): void => {
      chat.resolve(undefined);
    },
  };
};

/** Lets the chat come, and says how often the focus left where it is while it did: given back at once, that is not seen after. */
const timesTheFocusLeft = async ({ page, box, arrive }: World): Promise<number> => {
  await page.evaluate(() => {
    document.documentElement.dataset['left'] = '0';
    document.addEventListener('focusout', () => {
      const { dataset } = document.documentElement;
      dataset['left'] = String(Number(dataset['left']) + 1);
    });
  });
  arrive();
  await expect(box).toHaveAttribute('contenteditable', 'true');
  return await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve(Number(document.documentElement.dataset['left']));
          });
        });
      }),
  );
};

test('every letter typed in a window is there while the message box arrives behind it, and the box has the focus once it closes', async ({
  newcomer,
}) => {
  const { page, box, arrive } = await beforeTheChat(newcomer);
  await expect(page.getByRole('button', { name: /^Account/ })).toBeVisible();
  await expect(box).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  const query = page.getByRole('combobox');
  await expect(query).toBeFocused();
  const half = LETTERS.length / 2;
  await page.keyboard.type(LETTERS.slice(0, half));
  arrive();
  // Letter by letter until the box is there, so that some fall on each side of its arrival.
  let typed = LETTERS.slice(0, half);
  while ((await box.count()) === 0) {
    await page.keyboard.type('x');
    typed += 'x';
  }
  await page.keyboard.type(LETTERS.slice(half));
  await expect(query).toHaveValue(typed + LETTERS.slice(half));
  await expect(query).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(query).toHaveCount(0);
  await expect(box).toBeFocused();
});

test('an open menu keeps the keys while the message box arrives, and gives the focus back to its button', async ({
  newcomer,
}) => {
  const world = await beforeTheChat(newcomer);
  const { page } = world;
  const opener = page.getByRole('button', { name: /^Account/ });
  await opener.focus();
  await opener.press('Enter');
  const menu = page.getByRole('menu');
  const first = menu.getByRole('menuitem').first();
  await expect(first).toBeFocused();
  expect(await timesTheFocusLeft(world)).toBe(0);
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('on a phone the open sidebar keeps the focus while the message box arrives, and gives it to its button', async ({
  newcomer,
}) => {
  const world = await beforeTheChat(newcomer, { width: 390, height: 844 });
  const { page } = world;
  await expect(page.getByRole('main')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Backslash');
  const sidebar = page.getByRole('dialog', { name: 'Workspace' });
  await expect(sidebar).toBeVisible();
  const inside = (): Promise<boolean> =>
    sidebar.evaluate((panel) => panel.contains(document.activeElement));
  await expect.poll(inside).toBe(true);
  // One that is there from the start: the rest of the sidebar may still be loading.
  const place = sidebar.getByRole('button', { name: /^Account/ });
  await place.focus();
  await expect(place).toBeFocused();
  expect(await timesTheFocusLeft(world)).toBe(0);
  await expect(place).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sidebar).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused();
});

test('with nothing open the message box has the focus as it arrives', async ({ newcomer }) => {
  const { page, box, arrive } = await beforeTheChat(newcomer);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(box).toHaveCount(0);
  arrive();
  await expect(box).toBeFocused();
  await page.keyboard.type('First words');
  await expect(box).toHaveText('First words');
});
