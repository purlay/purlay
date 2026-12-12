/**
 * A Board column's work-in-progress limit, end to end (D-396): set from the column's menu, metered in its head in words, and
 * held by the server: a card dragged into a column at its hard limit goes back where it was, and the toast says why with the
 * server's numbers. Cleared from the same card, the meter goes.
 *
 * Every claim of the page is held against the server.
 */
import type { Locator, Page } from '@playwright/test';
import type { ProjectDetail, WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

const columnOf = (page: Page, status: string): Locator =>
  page.getByRole('main').getByRole('region', { name: new RegExp(`^${status}, `) });

test.describe('a column’s work-in-progress limit', () => {
  test.beforeEach(({ page }) => {
    test.skip(
      isNarrow(page),
      'a card is dragged with a pointer at a desk; a phone moves it from its menu',
    );
  });

  test('a hard limit set from the menu is metered, refuses a dragged card with the server’s reason, and clears', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Sınırlı pano');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      templateId: 'simple-list',
    });
    const [toDo, done] = made.detail.statuses;
    if (toDo === undefined || done === undefined) throw new Error('no statuses');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Tadilat firması');
    const finished = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      statusId: done.id,
    });
    const project = (): Promise<ProjectDetail> =>
      owner.get<ProjectDetail>(`/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}`);
    const itemNow = (): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${finished.id}`);

    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    const todo = columnOf(page, toDo.name);
    const head = todo.locator('header');
    await expect(head.getByRole('meter')).toHaveCount(0);

    // Set from the column's menu: a limit of 2 that refuses.
    await head.getByRole('button', { name: `More for ${toDo.name}` }).click();
    await page.getByRole('menuitem', { name: 'WIP limit…' }).click();
    const card = page.getByRole('dialog', { name: `Work-in-progress limit for ${toDo.name}` });
    await expect(card.getByRole('spinbutton', { name: 'Limit' })).toBeFocused();
    await card.getByRole('spinbutton', { name: 'Limit' }).fill('2');
    await card.getByRole('radio', { name: /^Refuse/ }).click();
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card).toBeHidden();
    await expect
      .poll(async () => {
        const status = (await project()).statuses.find((each) => each.id === toDo.id);
        return [status?.wipLimit, status?.wipMode];
      })
      .toEqual([2, 'hard']);
    const meter = head.getByRole('meter');
    await expect(meter).toHaveAttribute('aria-valuenow', '2');
    await expect(meter).toHaveAttribute('aria-label', '2 of 2 in progress, a limit that refuses');
    await expect(head.getByText('At limit')).toBeVisible();
    await expect(head.getByText('2/2')).toBeVisible();

    // A card dragged in from Done is refused by the server: it goes back, and the toast says why.
    const doneColumn = columnOf(page, done.name);
    const from = await doneColumn.getByRole('listitem').first().boundingBox();
    const to = await todo.boundingBox();
    if (from === null || to === null) throw new Error('not drawn');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 - 12, from.y + from.height / 2, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    const reason = `${toDo.name} is at its limit of 2 items.`;
    const toast = page.locator('[data-work-toasts] [role="alert"]').filter({ hasText: reason });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('raise the limit in the column’s menu');
    await expect(doneColumn.getByRole('listitem')).toHaveCount(1);
    await expect(todo.getByRole('listitem')).toHaveCount(2);
    expect((await itemNow()).statusId).toBe(done.id);

    // Cleared from the same card: no limit on the server, no meter on the screen.
    await head.getByRole('button', { name: `More for ${toDo.name}` }).click();
    await page.getByRole('menuitem', { name: 'WIP limit…' }).click();
    await card.getByRole('button', { name: 'Clear limit' }).click();
    await expect
      .poll(async () => (await project()).statuses.find((each) => each.id === toDo.id)?.wipLimit)
      .toBeNull();
    await expect(head.getByRole('meter')).toHaveCount(0);
  });
});
