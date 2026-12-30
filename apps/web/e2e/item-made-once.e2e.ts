/**
 * An item whose answer was lost on the way (#2850), in a real browser over a real server: the server made it, the page heard
 * nothing, and Create pressed again finds it in place of making a second.
 */
import type { WorkItemPage } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { shellReady } from './support';

test('New item pressed again after a lost answer leaves one item', async ({ newcomer }) => {
  test.setTimeout(60_000);
  const maker = await newcomer('item-once');
  const workspace = await workspaceFor(maker);
  const page = await maker.page();
  await page.goto(`/w/${workspace.slug}/projects`);
  await shellReady(page);
  const statuses: number[] = [];
  await page.route(`**/api/workspaces/${workspace.id}/work-items`, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    const answer = await route.fetch();
    statuses.push(answer.status());
    // Made, and the connection gone before the page hears of it.
    if (statuses.length === 1) await route.abort('connectionreset');
    else await route.fulfill({ response: answer });
  });

  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await title.fill('Tabela ölçüleri');
  await title.press('Enter');
  await expect(page.getByText(/The item was not added/)).toBeVisible();
  await expect(title).toHaveValue('Tabela ölçüleri');
  await title.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(statuses).toEqual([201, 200]);
  const { data } = await maker.api.get<WorkItemPage>(
    `/api/workspaces/${workspace.id}/work-items?project=none`,
  );
  expect(data.map((item) => item.title)).toEqual(['Tabela ölçüleri']);
});
