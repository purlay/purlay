/**
 * Every row of a menu is one height (#3033): a row that opens a submenu, one of several choices and a switch are each as
 * high as a plain item, on a desktop and on a phone. Geometry, not a picture.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openNav, shellReady } from './support';

const WINDOWS = [
  { name: 'desktop', width: 1440, height: 900, row: 32 },
  { name: 'phone', width: 390, height: 844, row: 44 },
] as const;

/** The height each row of the open menu is laid out at, which the menu's growing into place does not scale. */
const rowHeights = (menu: Locator): Promise<Record<string, number>> =>
  menu
    .locator('[role^="menuitem"]')
    .evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => [
          `${row.getAttribute('role') ?? ''} ${row.textContent}`,
          (row as HTMLElement).offsetHeight,
        ]),
      ),
    );

const expectRows = async (page: Page, menu: Locator, height: number): Promise<void> => {
  await expect(menu).toBeVisible();
  const rows = await rowHeights(menu);
  expect(Object.keys(rows).length).toBeGreaterThan(1);
  expect(rows).toEqual(Object.fromEntries(Object.keys(rows).map((row) => [row, height])));
};

for (const window of WINDOWS) {
  test.describe(`the rows of a menu at a ${window.name}’s width`, () => {
    test.use({ viewport: { width: window.width, height: window.height } });

    test.beforeEach(async ({ page, signIn, tenant }) => {
      await signIn();
      await page.goto(`/w/${tenant.slug}`);
      await shellReady(page);
    });

    test('a submenu’s row and its choices are as high as an item', async ({ page }) => {
      // At the rail's foot, which a phone keeps in the drawer with the sidebar.
      await openNav(page);
      await page.getByRole('button', { name: /^Account/ }).click();
      const menu = page.getByRole('menu');
      await expectRows(page, menu, window.row);

      await page.getByRole('menuitem', { name: /^Theme/ }).click();
      await expect(page.getByRole('menu')).toHaveCount(2);
      await expectRows(page, page.getByRole('menu').last(), window.row);
    });

    test('a choice and a switch are as high as an item', async ({ page }) => {
      const sidebar = await openNav(page);
      await sidebar.getByRole('button', { name: /^Sidebar options/ }).click();
      const menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitemradio').first()).toBeVisible();
      await expect(menu.getByRole('menuitemcheckbox').first()).toBeVisible();
      await expectRows(page, menu, window.row);
    });
  });
}
