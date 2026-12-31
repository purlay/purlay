/**
 * How a card and a dialog end (D-549), in a real browser: a press outside the estimate's card saves it, by either button and after
 * a press inside the card too, which the popover library did not hear (#3025); Escape puts it back. Cancel in New item lets the
 * draft go, and Escape keeps it (#3059).
 */
import type { WorkItem } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, shellReady, uniqueName } from './support';

test('a press outside the estimate saves it, whatever was pressed before; Escape puts it back', async ({
  newcomer,
}) => {
  const maker = await newcomer('cards');
  const workspace = await workspaceFor(maker);
  const name = uniqueName('Depo');
  const made = await makeProject(maker.api, workspace, name);
  const item = await addItem(maker.api, workspace.id, made.detail.id, 'Raf ölçüleri', {});
  const page = await maker.page();
  test.skip(isNarrow(page), 'a phone’s rows have no cells');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${made.path}?cols=status,estimate`);
  await projectReady(page, name);
  const cell = itemRow(page, 'Raf ölçüleri').locator('[data-cell="estimate"]');
  const card = page.locator('[data-cell-editor]');
  const field = card.getByRole('textbox');
  const saved = async (): Promise<number | null> =>
    (await maker.api.get<WorkItem>(`/api/workspaces/${workspace.id}/work-items/${item.id}`))
      .estimateMinutes;
  // The page's own ground, under the list: nothing there answers a press.
  const outside = { x: 900, y: 860 };

  for (const [typed, minutes, inside, button] of [
    ['1h', 60, false, 'left'],
    ['2h', 120, true, 'left'],
    ['3h', 180, true, 'right'],
  ] as const) {
    await cell.click();
    await expect(field).toBeFocused();
    await page.keyboard.type(typed);
    if (inside) await field.click();
    await page.mouse.click(outside.x, outside.y, { button });
    await expect(card, typed).toHaveCount(0);
    await expect(cell).toHaveText(typed);
    await expect.poll(saved).toBe(minutes);
    await page.keyboard.press('Escape');
  }

  await cell.click();
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('8h');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(cell).toHaveText('3h');
  expect(await saved()).toBe(180);

  await cell.click();
  await page.keyboard.type('yarın');
  await page.mouse.click(outside.x, outside.y);
  await expect(card).toHaveCount(0);
  await expect(cell).toHaveText('3h');
  await expect(page.getByText(/Estimate of .+ not saved/)).toBeVisible();
});

test('Cancel in New item lets the draft go; Escape keeps it', async ({ newcomer }) => {
  const maker = await newcomer('cancel');
  const workspace = await workspaceFor(maker);
  const page = await maker.page();
  await page.goto(`/w/${workspace.slug}/projects`);
  await shellReady(page);
  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });

  await page.keyboard.press('c');
  await title.fill('Işıklı tabela');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('c');
  await expect(title).toHaveValue('Işıklı tabela');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('c');
  await expect(title).toHaveValue('');
  await expect(dialog.getByText('The draft you closed is back')).toHaveCount(0);
});
