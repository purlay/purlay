/**
 * The focus is never left on the page's body when a toast's Open, the command palette or a window takes away what had it (#2488,
 * #2519, #2543): it goes to what was opened, or back to the control the person came from.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { openNav, uniqueName } from './support';

const DESK = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;
/** A desk so narrow that the selection bar keeps some of its actions in its "⋯". */
const FOLDED = { width: 900, height: 800 } as const;

const subscribed = (page: Page): Promise<void> =>
  new Promise((resolve) => {
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && /"event":"ACK".*"channels"/.test(payload)) resolve();
      });
    });
  });

/** A project with one item on its List, open for its owner at `size`. */
const aProject = async (
  newcomer: (label: string) => Promise<Newcomer>,
  size: { readonly width: number; readonly height: number },
): Promise<{ readonly page: Page }> => {
  const owner = await newcomer('kept-owner');
  const workspace = await workspaceFor(owner);
  const name = uniqueName('Odak');
  const made = await makeProject(owner.api, workspace, name);
  await addItem(owner.api, workspace.id, made.detail.id, 'Raf sistemi', {
    parentId: made.stages[0]?.id,
  });
  const page = await owner.page();
  await page.setViewportSize(size);
  await page.goto(made.path);
  await projectReady(page, name);
  return { page };
};

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

test.describe('a toast’s Open over New item (#2488)', () => {
  for (const by of ['press', 'keyboard'] as const)
    test(`on a phone, by the ${by}: the item’s panel has the focus, and Escape closes it`, async ({
      newcomer,
    }) => {
      const { page } = await aProject(newcomer, PHONE);
      await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'New item' });
      await sheet.getByRole('textbox', { name: 'Title' }).fill('Vitrin');
      await sheet.getByRole('button', { name: 'Create and add another' }).click();
      const open = page.locator('[data-work-toasts]').getByRole('button', { name: 'Open' });
      await expect(open).toBeVisible();
      if (by === 'press') await open.click();
      else await open.press('Enter');
      await expect(sheet).toHaveCount(0);
      await expect(panelOf(page).locator(':focus')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(panelOf(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toBeFocused();
    });
});

test.describe('a toast’s Undo of a delete with another item’s panel open', () => {
  for (const by of ['press', 'keyboard'] as const)
    test(`on a phone, by the ${by}: the focus stays in the panel, not on the row under it`, async ({
      newcomer,
    }) => {
      const { page } = await aProject(newcomer, PHONE);
      await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'New item' });
      await sheet.getByRole('textbox', { name: 'Title' }).fill('Vitrin');
      await sheet.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(sheet).toHaveCount(0);

      await itemRow(page, 'Raf sistemi').getByText('Raf sistemi').click();
      await panelOf(page).getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      await expect(panelOf(page)).toHaveCount(0);
      await itemRow(page, 'Vitrin').getByText('Vitrin').click();
      await expect(panelOf(page).locator(':focus')).toHaveCount(1);

      const undo = page
        .locator('[data-work-toasts] [data-toast]', { hasText: 'Raf sistemi' })
        .getByRole('button', { name: 'Undo' });
      if (by === 'press') await undo.click();
      else await undo.press('Enter');
      await expect(itemRow(page, 'Raf sistemi')).toHaveCount(1);
      // The row is placed a frame or two after it is drawn: the focus is looked at once that has had its time.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let frames = 0;
            const tick = (): void => {
              frames += 1;
              if (frames === 6) resolve();
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );
      await expect(panelOf(page).locator(':focus')).toHaveCount(1);
    });
});

test.describe('a toast’s Open with the command palette open (#2519)', () => {
  for (const { size, by } of [
    { size: DESK, by: 'press' },
    { size: DESK, by: 'keyboard' },
    { size: PHONE, by: 'press' },
    { size: PHONE, by: 'keyboard' },
  ] as const)
    test(`at ${String(size.width)} wide, by the ${by}: the focus is in the conversation`, async ({
      newcomer,
    }) => {
      const viewer = await newcomer('kept-viewer');
      const writer = await newcomer('kept-writer');
      const workspace = await workspaceFor(viewer, writer);
      const channel = await viewer.api.post<{ id: string }>(
        `/api/workspaces/${workspace.id}/channels`,
        { name: uniqueName('odak'), type: 'public' },
      );
      const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
        userId: viewer.userId,
      });
      const page = await viewer.page();
      await page.setViewportSize(size);
      const listening = subscribed(page);
      await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
      await listening;
      await expect(page.locator('[data-composer-card]')).toBeVisible();
      await page.keyboard.press('ControlOrMeta+k');
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await expect(palette).toBeVisible();
      await writer.api.say(dm.id, 'Bakar mısın?');
      const open = page.getByRole('status').getByRole('button', { name: 'Open conversation' });
      await expect(open).toBeVisible();
      if (by === 'press') await open.click();
      else {
        await open.focus();
        await page.keyboard.press('Enter');
      }
      await expect(page).toHaveURL(new RegExp(`/c/${dm.id}`));
      await expect(palette).toHaveCount(0);
      // As from the sidebar: the message box at a desk, the page on a phone.
      await expect(
        size === PHONE ? page.getByRole('main') : page.getByRole('textbox', { name: /^Message / }),
      ).toBeFocused();
    });
});

test.describe('the palette over an open picker (#2543)', () => {
  /** Opens the palette from the keys over what is open, closes it by Escape, and expects `control` to have the focus. */
  const overAndBack = async (page: Page, control: Locator): Promise<void> => {
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    // The picker under it closes as the palette takes the focus; an Escape before it has gone is the picker's.
    await expect(page.locator('[data-radix-popper-content-wrapper]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    await expect(control).toBeFocused();
  };

  for (const [property, name] of [
    ['the assignee', /^Nobody$/],
    ['the due date', /^Due:/],
    ['the stage', /^Stage:/],
  ] as const)
    test(`in the panel, over ${property}: the focus is back on its control`, async ({
      newcomer,
    }) => {
      const { page } = await aProject(newcomer, DESK);
      await itemRow(page, 'Raf sistemi').focus();
      await page.keyboard.press('Enter');
      const control = panelOf(page).getByRole('button', { name, includeHidden: true });
      await control.focus();
      await page.keyboard.press('Enter');
      await expect(control).toHaveAttribute('aria-expanded', 'true');
      await expect(control).not.toBeFocused();
      await overAndBack(page, control);
    });

  test('over the due date after a walk through its days by the arrows: the focus is still back on its control', async ({
    newcomer,
  }) => {
    const { page } = await aProject(newcomer, DESK);
    await itemRow(page, 'Raf sistemi').focus();
    await page.keyboard.press('Enter');
    const control = panelOf(page).getByRole('button', { name: /^Due:/, includeHidden: true });
    await control.focus();
    await page.keyboard.press('Enter');
    await expect(control).toHaveAttribute('aria-expanded', 'true');
    await expect(control).not.toBeFocused();
    // More stops than any number kept of them: it is the layers that are kept, not the steps.
    for (let day = 0; day < 9; day += 1) await page.keyboard.press('ArrowRight');
    await overAndBack(page, control);
  });

  for (const { opened, through, size } of [
    { opened: 'Assignee', through: 'its button', size: DESK },
    { opened: 'Due date', through: 'its button', size: DESK },
    { opened: 'Due date', through: 'the ⋯ menu', size: FOLDED },
    { opened: 'Move', through: 'the ⋯ menu', size: FOLDED },
  ] as const)
    test(`on the bar for selected items, over ${opened} opened from ${through}: the focus is back on it`, async ({
      newcomer,
    }) => {
      const { page } = await aProject(newcomer, size);
      await itemRow(page, 'Raf sistemi').getByRole('checkbox').click();
      const control = page
        .getByRole('toolbar', { name: 'Selected items', includeHidden: true })
        .getByRole('button', {
          name: through === 'its button' ? opened : 'More',
          exact: true,
          includeHidden: true,
        });
      await control.focus();
      await page.keyboard.press('Enter');
      if (through === 'the ⋯ menu') {
        await page.getByRole('menuitem', { name: opened, exact: true }).focus();
        await page.keyboard.press('Enter');
      }
      // The picker is up and has the focus: one still arriving would lie over the palette and take its Escape.
      await expect(page.getByRole('menuitem', { name: opened, exact: true })).toHaveCount(0);
      await expect(page.locator('[data-radix-popper-content-wrapper] :focus')).toHaveCount(1);
      await overAndBack(page, control);
    });
});

test.describe('a window opened from a menu that leaves no button (#2543)', () => {
  /** Presses `key` until `target` has the focus: the way there is the keyboard's own, as a person's is. */
  const walkTo = async (page: Page, key: 'Tab' | 'ArrowDown', target: Locator): Promise<void> => {
    for (let step = 0; step < 20; step += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press(key);
    }
    await expect(target).toBeFocused();
  };

  for (const by of ['press', 'keyboard'] as const)
    test(`Forward from a message’s menu, by the ${by}: Escape does not leave the focus on the page’s body`, async ({
      newcomer,
    }) => {
      const viewer = await newcomer('kept-forward');
      const workspace = await workspaceFor(viewer);
      const channel = await viewer.api.post<{ id: string }>(
        `/api/workspaces/${workspace.id}/channels`,
        { name: uniqueName('ilet'), type: 'public' },
      );
      await viewer.api.say(channel.id, 'İletilecek satır');
      const page = await viewer.page();
      await page.setViewportSize(DESK);
      await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
      await openNav(page);
      const message = page.getByRole('article').filter({ hasText: 'İletilecek satır' });
      await message.hover();
      const more = message.getByRole('button', { name: 'More', exact: true });
      const forward = page.getByRole('menuitem', { name: 'Forward…' });
      if (by === 'press') {
        await more.click();
        await forward.click();
      } else {
        await message.focus();
        await walkTo(page, 'Tab', more);
        await page.keyboard.press('Enter');
        await walkTo(page, 'ArrowDown', forward);
        await page.keyboard.press('Enter');
      }
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.mouse.move(0, 0);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('body')).not.toBeFocused();
    });
});
