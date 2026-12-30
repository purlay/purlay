/**
 * A project's labels past the picker (D-528), end to end against the real API: a Board grouped by them, a card moved there by a
 * digit; the labels renamed, recoloured and deleted together from a column's menu, the focus back on what opened them; and the
 * item panel's Labels row, on a phone's sheet too, from which the same dialog opens.
 */
import type { Locator, Page } from '@playwright/test';
import {
  messageId,
  type LabelledWorkItem,
  type ProjectLabel,
  type ProjectSnapshot,
  type WorkItem,
} from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

interface World {
  readonly made: MadeProject;
  readonly item: WorkItem;
  readonly labels: readonly ProjectLabel[];
  readonly read: () => Promise<ProjectSnapshot>;
}

/**
 * A project with three labels, and a task that wears the first two. Made and led by somebody else than who is at the page, as
 * the write budget is a person's.
 */
const labelled = async (maker: ApiClient, tenant: Tenant): Promise<World> => {
  const workspace = { id: tenant.workspaceId, slug: tenant.slug };
  const base = `/api/workspaces/${tenant.workspaceId}`;
  const made = await makeProject(maker, workspace, uniqueName('Yeni şube'), {
    leadId: tenant.userIds.carol,
  });
  const labels: ProjectLabel[] = [];
  for (const [name, tone] of [
    ['İzin gerekli', 'amber'],
    ['Saha işi', 'teal'],
    ['Müşteri', 'red'],
  ] as const)
    labels.push(
      await maker.post<ProjectLabel>(`${base}/projects/${made.detail.id}/labels`, {
        id: messageId(wallClock()),
        name,
        tone,
      }),
    );
  const item = await addItem(maker, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi');
  await maker.patch<LabelledWorkItem>(`${base}/work-items/${item.id}`, {
    labelIds: labels.slice(0, 2).map((label) => label.id),
  });
  return {
    made,
    item,
    labels,
    read: () => maker.get<ProjectSnapshot>(`${base}/projects/${made.detail.id}/items`),
  };
};

const column = (page: Page, name: string): Locator =>
  page.locator('section[data-board-column]').filter({
    has: page.locator('[data-column-pill]', { hasText: name }),
  });

test('a card moves by a digit on a Board by label; the labels change together from a column’s menu, and the focus comes back', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const world = await labelled(api('carol'), tenant);
  await signIn();
  await page.goto(`${world.made.path}?view=board&group=label`);
  const card = column(page, 'İzin gerekli').getByRole('listitem');
  await card.focus();
  await page.keyboard.press('3');
  await expect(column(page, 'Müşteri').getByRole('listitem')).toBeFocused();
  // Its first label gave way to the column's, and the other one stayed.
  await expect
    .poll(
      async () => (await world.read()).items.find((each) => each.id === world.item.id)?.labelRefs,
    )
    .toEqual([2, 1]);

  const opener = column(page, 'Müşteri').locator('[data-column-menu]');
  await opener.click();
  await page.getByRole('menuitem', { name: 'Manage labels…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Labels' });
  await dialog.getByRole('textbox').nth(2).fill('Müşteri bekliyor');
  await dialog.getByRole('button', { name: 'Delete “Saha işi”' }).click();
  await expect(dialog.getByRole('alert')).toContainText('is on 1 item.');
  await dialog.getByRole('button', { name: 'Delete label' }).click();
  await dialog.getByRole('button', { name: /^Colour of .*: Red$/ }).click();
  await page.getByRole('menuitemradio', { name: 'Pink' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(column(page, 'Müşteri bekliyor').getByRole('listitem')).toHaveCount(1);
  await expect(column(page, 'Müşteri bekliyor').locator('[data-column-menu]')).toBeFocused();
  await expect(column(page, 'Saha işi')).toHaveCount(0);
  const after = await world.read();
  expect(after.labels?.map((label) => [label.name, label.tone])).toEqual([
    ['İzin gerekli', 'amber'],
    ['Müşteri bekliyor', 'pink'],
  ]);
  expect(after.items.find((each) => each.id === world.item.id)?.labelRefs).toEqual([1]);

  // Deleted from its own column's menu, the column goes and what opened the dialog with it: the focus is not on nothing.
  await column(page, 'Müşteri bekliyor').locator('[data-column-menu]').click();
  await page.getByRole('menuitem', { name: 'Manage labels…' }).click();
  await dialog.getByRole('button', { name: 'Delete “Müşteri bekliyor”' }).click();
  await dialog.getByRole('button', { name: 'Delete label' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(column(page, 'No label').getByRole('listitem')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('main') !== null))
    .toBe(true);
});

test('the item panel’s Labels row, on a phone too: picked there, and the project’s labels opened from it', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const world = await labelled(api('carol'), tenant);
  await signIn();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${world.made.path}?item=${world.item.id}`);
    const row = page.locator('[data-item-panel] button[data-labels]');
    await row.click();
    // Ticked at the desk, let go of on the phone, and saved each time before the dialog opens.
    await page.getByRole('option', { name: 'Müşteri' }).click();
    await page.getByRole('option', { name: 'Manage labels…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Labels' });
    await expect(dialog.getByRole('textbox')).toHaveCount(3);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toBeFocused();
    await expect(row).toHaveAccessibleName(
      width === 390 ? 'Labels: İzin gerekli, Saha işi' : 'Labels: İzin gerekli, Saha işi, Müşteri',
    );
  }
});
