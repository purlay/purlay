/**
 * New item closed while Create waits (#2483, D-520), in a real browser on a phone's width: the title sent is there until the answer,
 * what was written since stays after it, and the line that says so fits the window.
 */
import type { WorkItemPage } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { shellReady } from './support';

test('New item closed while Create waits keeps what was written since, and makes the first once @look', async ({
  newcomer,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const maker = await newcomer('begun-item');
  const workspace = await workspaceFor(maker);
  const page = await maker.page();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/w/${workspace.slug}/projects`);
  await shellReady(page);
  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route(`**/api/workspaces/${workspace.id}/work-items`, async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });

  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  const line = dialog.locator('p', { hasText: 'The draft you closed is back' });
  await page.keyboard.press('c');
  await title.fill('Tabela ölçüleri');
  await title.press('Enter');
  await expect(title).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press('c');
  await expect(title).toHaveValue('Tabela ölçüleri');
  await expect(line).toBeVisible();
  await expectNoAxe(dialog);
  const [said, around] = [await line.boundingBox(), await dialog.boundingBox()];
  if (said === null || around === null) throw new Error('nothing is drawn');
  expect(said.x).toBeGreaterThanOrEqual(around.x);
  expect(said.x + said.width).toBeLessThanOrEqual(around.x + around.width);

  await title.fill('Işıklı tabela');
  answer();
  await expect(page.getByText('“Tabela ölçüleri” added to No project')).toBeVisible();
  await expect(title).toHaveValue('Işıklı tabela');
  await title.press('Enter');
  await expect(dialog).toHaveCount(0);
  const { data } = await maker.api.get<WorkItemPage>(
    `/api/workspaces/${workspace.id}/work-items?project=none`,
  );
  expect(data.map((item) => item.title).toSorted()).toEqual(['Işıklı tabela', 'Tabela ölçüleri']);

  await page.keyboard.press('c');
  await expect(title).toHaveValue('');
  await expect(line).toHaveCount(0);
  await title.fill('Yanlış');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await title.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Clear' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
});
