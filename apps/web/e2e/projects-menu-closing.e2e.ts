/**
 * A menu of Projects leaves with the fade a menu of Chat leaves with, and at once where less motion is asked for (#2624). The
 * fade is held by the test, never raced: a menu gone at once is not there to hold.
 */
import type { Page } from '@playwright/test';
import { holdClosing, letGo } from './closing';
import { expect, test, workspaceFor } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { skipReleaseNotes } from './support';

const ITEM = 'Işıklandırma ölçülerinin güncellenmesi';

/** Opens a menu, closes it with Escape, and sees it still drawn, closed and fading, until it is let go. */
const expectFade = async (page: Page, open: () => Promise<void>): Promise<void> => {
  await page.evaluate(() => {
    document.documentElement.removeAttribute('data-let-go');
  });
  await open();
  const menu = page.getByRole('menu');
  await expect(menu).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  // Held, so it can be waited for: a menu that leaves at once never gets here.
  await expect(menu).toHaveAttribute('data-state', 'closed');
  await expect(menu).toHaveCSS('animation-name', 'pop-out');
  await letGo(page);
  await expect(menu).toHaveCount(0);
};

test('a menu of Projects closes with the motion of a menu of Chat, and at once with less motion @look', async ({
  newcomer,
}) => {
  const maker = await newcomer('menu-fade');
  const workspace = await workspaceFor(maker);
  const made = await makeProject(maker.api, workspace, 'Kemeraltı şubesi');
  await addItem(maker.api, workspace.id, made.detail.id, ITEM, {});
  const page = await maker.page();
  await skipReleaseNotes(page.context());
  // A desk's size in every project: a phone's rows have no context menu.
  await page.setViewportSize({ width: 1440, height: 900 });
  await holdClosing(page, '[role="menu"]');
  await page.goto(made.path);
  await projectReady(page, 'Kemeraltı şubesi');
  const row = itemRow(page, ITEM);
  const more = async (): Promise<void> => {
    await row.hover();
    await row.getByRole('button', { name: /^More for / }).click();
  };

  // The shared menu, which Chat's are, first: the measure the others are held to.
  await expectFade(page, () => page.getByRole('button', { name: /^Account/ }).click());
  await expectFade(page, more);
  await expectFade(page, () => row.getByText(ITEM).click({ button: 'right' }));
  await expectFade(page, () => page.locator('[data-view-options]').click());
  await expectFade(page, () => row.getByRole('button', { name: /^Status of / }).click());
  // Another view's menu, drawn only for as long as it is asked for.
  await expectFade(page, () =>
    page.getByRole('link', { name: 'Board' }).click({ button: 'right' }),
  );

  // A menu's submenu leaves with it, by the same fade.
  await page.evaluate(() => {
    document.documentElement.removeAttribute('data-let-go');
  });
  await more();
  await page.getByRole('menuitem', { name: 'Copy', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  const sub = page.getByRole('menu', { name: 'Copy', exact: true });
  await expect(sub).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  await expect(sub).toHaveAttribute('data-state', 'closed');
  await expect(sub).toHaveCSS('animation-name', 'pop-out');
  await letGo(page);
  await expect(page.getByRole('menu')).toHaveCount(0);

  // Held closed, it does nothing more: neither a second click nor Enter on what was reached.
  await page.evaluate(() => {
    document.documentElement.removeAttribute('data-let-go');
  });
  await more();
  const entry = page.getByRole('menuitem', { name: 'Duplicate' });
  await entry.focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  const box = await entry.boundingBox();
  if (box === null) throw new Error('not laid out');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await letGo(page);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('main').locator('[data-item-row]')).toHaveCount(1);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await more();
  const menu = page.getByRole('menu');
  await expect(menu).toHaveCSS('animation-duration', '0s');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});
