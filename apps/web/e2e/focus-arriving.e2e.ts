/**
 * Who has the focus while something is still on its way (`ui/focus-home.ts`): a window closing as the next one opens (#2552),
 * the message box of a channel just made (#2550), and an editor whose code comes late. What is on its way is held back by the
 * test, never waited for, at a desk's size and a phone's.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { openNav, skipReleaseNotes } from './support';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

interface World {
  readonly page: Page;
  readonly owner: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly opener: Locator;
  readonly browser: Locator;
  readonly form: Locator;
  readonly name: Locator;
}

/** A person's own workspace, with a channel they are in and none left to join, open at that channel. */
const aWorld = async (
  newcomer: (name: string) => Promise<Newcomer>,
  size: (typeof SIZES)[number],
  before: (page: Page) => Promise<void> = () => Promise.resolve(),
): Promise<World> => {
  const owner = await newcomer('focus-owner');
  const workspace = await workspaceFor(owner);
  const fresh = await owner.api.post<{ readonly id: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    { name: 'fresh' },
  );
  const page = await owner.page();
  await skipReleaseNotes(page.context());
  await page.setViewportSize(size);
  await before(page);
  await page.goto(`/w/${workspace.slug}/c/${fresh.id}`);
  const form = page.getByRole('dialog', { name: 'New channel' });
  return {
    page,
    owner,
    workspace,
    opener: page
      .getByRole('complementary', { name: 'Workspace' })
      .or(page.getByRole('dialog', { name: 'Workspace' }))
      .getByRole('button', { name: 'Browse channels' }),
    browser: page.getByRole('dialog', { name: 'Browse channels' }),
    form,
    name: form.getByRole('textbox', { name: 'Name' }),
  };
};

const messageBox = (page: Page, channel: string): Locator =>
  page.getByRole('textbox', { name: `Message ${channel}` });

/** From the keyboard: Safari does not focus a button that is clicked, so after a click there is no focus to give back. */
const pressEnterOn = async (opener: Locator): Promise<void> => {
  await opener.focus();
  await opener.press('Enter');
};

/** Pauses every window's closing animation as it starts, so that what is typed meanwhile is typed while it closes. */
const holdClosing = async (page: Page): Promise<void> => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    document.addEventListener(
      'animationstart',
      ({ target }) => {
        if (target instanceof Element && target.closest('[data-state="closed"]') !== null)
          for (const animation of target.getAnimations()) animation.pause();
      },
      true,
    );
  });
};

const letGo = (page: Page): Promise<void> =>
  page.evaluate(() => {
    for (const animation of document.getAnimations()) animation.finish();
  });

/** Nothing of a window is left: no scrim, no lock on the page's scrolling, nothing hidden from a screen reader. */
const expectPageGivenBack = async (page: Page): Promise<void> => {
  await expect(page.locator('body')).not.toHaveAttribute('data-scroll-locked');
  await expect(page.locator('.bg-scrim')).toHaveCount(0);
  await expect(page.locator('#root[aria-hidden="true"]')).toHaveCount(0);
};

for (const size of SIZES) {
  test.describe(`${String(size.width)} wide`, () => {
    test('New channel has the keys while Browse channels is still closing, and one Escape closes it alone', async ({
      newcomer,
    }) => {
      const world = await aWorld(newcomer, size, holdClosing);
      const { page, opener, browser, form, name } = world;
      await expect(messageBox(page, 'fresh')).toBeFocused();
      await openNav(page);
      await pressEnterOn(opener);
      await pressEnterOn(browser.getByRole('button', { name: 'New channel' }));
      await page.keyboard.type('from-browse');
      await expect(name).toHaveValue('from-browse');
      await expect(name).toBeFocused();

      // Still drawn, and already out of a screen reader's way and of the pointer's; the page stays locked.
      const closing = page
        .locator('[role="dialog"][data-state="closed"]')
        .filter({ hasText: 'Browse channels' });
      await expect(closing).toHaveCount(1);
      await expect(browser).toHaveCount(0);
      await expect(page.locator('body')).toHaveAttribute('data-scroll-locked');
      expect(
        await closing.evaluate((window) => {
          const box = window.getBoundingClientRect();
          const under = document.elementFromPoint(box.left + 4, box.top + box.height / 2);
          return window.contains(under);
        }),
      ).toBe(false);
      for (let step = 0; step < 8; step++) {
        await page.keyboard.press('Tab');
        expect(await form.evaluate((window) => window.contains(document.activeElement))).toBe(true);
      }

      await page.keyboard.press('Escape');
      await letGo(page);
      await expect(closing).toHaveCount(0);
      await expect(form).toHaveCount(0);
      await expect(opener).toBeFocused();
      // On a phone both opened over the sidebar's overlay, which is a window of its own and stays.
      if (size.width === 390) {
        await expect(page.getByRole('dialog', { name: 'Workspace' })).toBeVisible();
        await page.keyboard.press('Escape');
        await letGo(page);
      }
      await expectPageGivenBack(page);
    });

    test('with less motion the one window follows the other at once, and leaves nothing behind', async ({
      newcomer,
    }) => {
      const world = await aWorld(newcomer, size, (page) =>
        page.emulateMedia({ reducedMotion: 'reduce' }),
      );
      const { page, opener, browser, form, name } = world;
      await expect(messageBox(page, 'fresh')).toBeFocused();
      await openNav(page);
      await pressEnterOn(opener);
      await pressEnterOn(browser.getByRole('button', { name: 'New channel' }));
      await page.keyboard.type('at-once');
      await expect(name).toHaveValue('at-once');
      await page.keyboard.press('Escape');
      await expect(form).toHaveCount(0);
      await expect(browser).toHaveCount(0);
      await expect(opener).toBeFocused();
      if (size.width === 1440) await expectPageGivenBack(page);
    });

    test('a taken name sent by a click gives the focus to Name, read with why, unless the person has gone on', async ({
      newcomer,
    }) => {
      const { page, form, name } = await aWorld(newcomer, size);
      await expect(messageBox(page, 'fresh')).toBeFocused();
      await pressEnterOn((await openNav(page)).getByRole('button', { name: 'New channel' }));
      await name.fill('fresh');
      const create = form.getByRole('button', { name: 'Create channel' });
      await create.click();
      await expect(name).toHaveAccessibleDescription(/already exists/);
      await expect(name).toBeFocused();

      const answer = Promise.withResolvers<undefined>();
      await page.route(/\/api\/workspaces\/[^/]+\/channels$/, async (route) => {
        if (route.request().method() === 'POST') await answer.promise;
        await route.continue();
      });
      await create.click();
      await expect(create).toBeDisabled();
      const topic = form.getByRole('textbox', { name: 'Topic' });
      await topic.click();
      answer.resolve(undefined);
      await expect(name).toHaveAccessibleDescription(/already exists/);
      await expect(create).toBeEnabled();
      await expect(topic).toBeFocused();
    });

    for (const from of ['the sidebar', 'Browse channels'] as const) {
      test(`a channel made from ${from} has the focus in its message box`, async ({ newcomer }) => {
        const { page, opener, browser, name } = await aWorld(newcomer, size);
        await expect(messageBox(page, 'fresh')).toBeFocused();
        const sidebar = await openNav(page);
        if (from === 'the sidebar') {
          await pressEnterOn(sidebar.getByRole('button', { name: 'New channel' }));
        } else {
          await pressEnterOn(opener);
          await pressEnterOn(browser.getByRole('button', { name: 'New channel' }));
        }
        await name.pressSequentially('just-made');
        await name.press('Enter');
        await expect(messageBox(page, 'just-made')).toBeFocused();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expectPageGivenBack(page);
        await expect(messageBox(page, 'just-made')).toBeFocused();
        await page.keyboard.type('First words');
        await expect(messageBox(page, 'just-made')).toHaveText('First words');
      });
    }
  });
}

test('an editor that comes late leaves the focus with whoever has gone on, and a window opened meanwhile returns to its button', async ({
  newcomer,
}) => {
  const held = {
    editor: Promise.withResolvers<undefined>(),
    windows: Promise.withResolvers<undefined>(),
  };
  const { page, opener, browser } = await aWorld(newcomer, SIZES[0], async (page) => {
    for (const [chunk, until] of [
      [/\/rich-editor-/, held.editor],
      [/\/deferred-/, held.windows],
    ] as const)
      await page.route(chunk, async (route) => {
        await until.promise;
        await route.continue();
      });
  });
  await expect(page.getByText('Loading editor…')).toBeVisible();
  await pressEnterOn(opener);
  held.editor.resolve(undefined);
  await expect(messageBox(page, 'fresh')).toBeVisible();
  await expect(opener).toBeFocused();
  held.windows.resolve(undefined);
  await expect(browser).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(browser).toHaveCount(0);
  await expect(opener).toBeFocused();
});

for (const { size, where } of [
  { size: SIZES[0], where: 'its message box' },
  { size: SIZES[1], where: 'the page, with no keyboard over it' },
]) {
  test(`gone to another channel at ${String(size.width)} wide, an editor that comes late leaves the focus on ${where}`, async ({
    newcomer,
  }) => {
    const editor = Promise.withResolvers<undefined>();
    const { page, workspace, owner } = await aWorld(newcomer, size, async (page) => {
      await page.route(/\/rich-editor-/, async (route) => {
        await editor.promise;
        await route.continue();
      });
    });
    await owner.api.post(`/api/workspaces/${workspace.id}/channels`, { name: 'other' });
    await expect(page.getByText('Loading editor…')).toBeVisible();
    await pressEnterOn((await openNav(page)).getByRole('link', { name: 'other' }));
    await expect(page.getByRole('heading', { level: 1, name: 'other' })).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    editor.resolve(undefined);
    await expect(messageBox(page, 'other')).toBeVisible();
    await expect(
      size.width === 390 ? page.getByRole('main') : messageBox(page, 'other'),
    ).toBeFocused();
  });
}

test('brought to a channel by the workspace’s own address on a phone, a message box that comes late leaves the focus on the page', async ({
  newcomer,
}) => {
  const { page, workspace } = await aWorld(newcomer, SIZES[1]);
  await expect(messageBox(page, 'fresh')).toBeFocused();
  await page.goto(`/w/${workspace.slug}`);
  await expect(page).toHaveURL(/\/c\//);
  await expect(messageBox(page, 'fresh')).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
});

test('an editor that comes late takes the focus from a page nobody has touched', async ({
  newcomer,
}) => {
  const editor = Promise.withResolvers<undefined>();
  const { page } = await aWorld(newcomer, SIZES[0], async (page) => {
    await page.route(/\/rich-editor-/, async (route) => {
      await editor.promise;
      await route.continue();
    });
  });
  await expect(page.getByText('Loading editor…')).toBeVisible();
  editor.resolve(undefined);
  await expect(messageBox(page, 'fresh')).toBeFocused();
});
