/**
 * What was begun in a dialog of Chat and closed by a slip (#2483, D-520), in a real browser and on a phone's width: it is there
 * again, the line that says so fits the dialog, the keyboard finds Clear, and Cancel lets it go.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor } from './fixtures';
import { openNav, shellReady } from './support';

const BACK = 'The draft you closed is back';

const open = async (page: Page): Promise<Locator> => {
  await (await openNav(page)).getByRole('button', { name: 'New channel' }).click();
  return page.getByRole('dialog', { name: 'New channel' });
};

test('a channel begun and closed by Escape or a press outside is there again, Private with it @look', async ({
  newcomer,
  expectNoAxe,
}) => {
  const owner = await newcomer('begun-chat');
  const workspace = await workspaceFor(owner);
  const page = await owner.page();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/w/${workspace.slug}`);
  await shellReady(page);

  const dialog = await open(page);
  const name = dialog.getByLabel('Name', { exact: true });
  const topic = dialog.getByLabel('Topic');
  const secret = dialog.getByRole('checkbox', { name: /Private/ });
  await name.pressSequentially('şube-maaşları');
  await topic.fill('Yalnız dördümüz');
  await secret.check();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await open(page);
  await expect(name).toHaveValue('şube-maaşları');
  await expect(secret).toBeChecked();
  const line = dialog.locator('p', { hasText: BACK });
  await expect(line).toBeVisible();
  await expectNoAxe(dialog);
  const [said, around] = [await line.boundingBox(), await dialog.boundingBox()];
  if (said === null || around === null) throw new Error('nothing is drawn');
  expect(said.x).toBeGreaterThanOrEqual(around.x);
  expect(said.x + said.width).toBeLessThanOrEqual(around.x + around.width);

  // Beside the dialog.
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
  await open(page);
  await expect(topic).toHaveValue('Yalnız dördümüz');
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'şube-maaşları' })).toBeVisible();

  await open(page);
  await expect(name).toHaveValue('');
  await expect(secret).not.toBeChecked();
  await name.pressSequentially('yanlış');
  await page.keyboard.press('Escape');
  await open(page);
  await name.focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Clear' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(name).toHaveValue('');
  await expect(name).toBeFocused();
  await expect(line).toHaveCount(0);
});
