/**
 * What was typed on a page of Settings and left by another page or by Back (#2483, D-520), in a real browser and on a phone's
 * width: it is there again, the line that says so fits its card, and Clear puts back what is saved.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor } from './fixtures';
import { openNav, shellReady } from './support';

const BACK = 'The draft you closed is back';

/** The line stands inside its card, and the page does not scroll sideways for it. */
const fits = async (page: Page, card: Locator): Promise<void> => {
  const line = await card.locator('p', { hasText: BACK }).boundingBox();
  const around = await card.boundingBox();
  if (line === null || around === null) throw new Error('nothing is drawn');
  expect(line.x).toBeGreaterThanOrEqual(around.x);
  expect(line.x + line.width).toBeLessThanOrEqual(around.x + around.width);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
};

test('a profile and a workspace name begun and left are there again', async ({ newcomer }) => {
  const owner = await newcomer('begun-settings');
  const workspace = await workspaceFor(owner);
  const page = await owner.page();
  await page.goto(`/w/${workspace.slug}/settings/profile`);
  await shellReady(page);

  const about = page.getByRole('region', { name: 'About you' });
  const status = about.getByRole('textbox', { name: 'Status' });
  await status.fill('Şubede çalışıyorum');
  const nav = await openNav(page);
  await nav.getByRole('link', { name: 'General', exact: true }).click();
  const card = page.getByRole('region', { name: 'Workspace', exact: true });
  const name = card.getByRole('textbox', { name: 'Name' });
  await name.fill('Yarım kalan ad');
  await page.goBack();

  await expect(status).toHaveValue('Şubede çalışıyorum');
  await expect(about.getByText(BACK)).toBeVisible();
  await fits(page, about);
  await about.getByRole('button', { name: 'Clear' }).click();
  await expect(status).toHaveValue('');
  await expect(about.getByRole('textbox', { name: 'Title' })).toBeFocused();

  await page.goForward();
  await expect(name).toHaveValue('Yarım kalan ad');
  await fits(page, card);
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('status')).toHaveText('Saved.');
  await expect(card.getByText(BACK)).toHaveCount(0);
});
