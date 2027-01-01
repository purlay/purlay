/**
 * What a member is told when the rules of blocking refuse them (plan G2.3, D-378): a blocked item finished from the Board by
 * its number key goes back where it was, beside a note that says what holds it back and who may finish it anyway, said once to
 * a screen reader, the focus still on its card; and its move to another project from the panel is refused with who may move a
 * blocked item, the item staying in its project. The person is a plain member of the world, not the project's lead.
 *
 * Every claim of the page is held against the server.
 */
import type { Locator, Page } from '@playwright/test';
import type { WorkItem, WorkspaceMember } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, keyOf, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

test.describe('the rules of blocking, as a member meets them', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the words are the same at every width');
  });

  test('a blocked finish goes back with the reason and who may; a blocked move is refused with who may', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const members = await owner.get<WorkspaceMember[]>(
      `/api/workspaces/${tenant.workspaceId}/members`,
    );
    expect(members.find((each) => each.user.id === tenant.userIds.alice)?.role).toBe('member');
    const name = uniqueName('Engelli');
    const where = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(owner, where, name, { leadId: tenant.userIds.dogancan });
    const elsewhere = await makeProject(owner, where, uniqueName('Varış'));
    const under = { parentId: made.stages[0]?.id };
    const blocker = await addItem(
      owner,
      tenant.workspaceId,
      made.detail.id,
      'Tedarikçi onayı',
      under,
    );
    const blocked = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kurulum', under);
    await owner.post(`/api/workspaces/${tenant.workspaceId}/work-items/${blocker.id}/links`, {
      kind: 'blocks',
      otherId: blocked.id,
    });
    const itemNow = (id: string): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${id}`);
    const key = keyOf(made.detail, blocked);

    await signIn('alice');
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    const main = page.getByRole('main');
    const column = (status: string): Locator =>
      main.getByRole('region', { name: new RegExp(`^${status}, `) });
    const card = main.getByRole('listitem', { name: `${key} Kurulum` });
    await expect(column('Not started').getByRole('listitem')).toHaveCount(2);
    const sibling = main.getByRole('listitem', {
      name: `${keyOf(made.detail, blocker)} Tedarikçi onayı`,
    });
    // Boxes in their column: the focused card grown by its note is brought whole into view, which may scroll the page under
    // a column's taller tonal head (D-392); what must hold is that nothing moves inside the column.
    const inColumn = async (
      element: Locator,
    ): Promise<{ x: number; y: number; width: number; height: number } | null> => {
      const [box, frame] = await Promise.all([
        element.boundingBox(),
        column('Not started').boundingBox(),
      ]);
      return box === null || frame === null
        ? null
        : { ...box, x: box.x - frame.x, y: box.y - frame.y };
    };
    const siblingBefore = await inColumn(sibling);
    const cardBefore = await inColumn(card);

    // Done by the number key: refused by the server, the card is back in its column and keeps the focus.
    await card.focus();
    await page.keyboard.press('4');
    const reason = `${key} can’t be done yet: something it waits on is still open.`;
    const who =
      'Finish that first. Only the project’s lead, an owner or an admin can finish it anyway.';
    // Beside the card, and in the error toast with who may.
    await expect(card.getByTitle(reason)).toBeVisible();
    const toast = page.locator('[data-work-toasts] [role="alert"]').filter({ hasText: reason });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(who);
    await expect(column('Not started').getByRole('listitem')).toHaveCount(2);
    await expect(column('Done').getByRole('listitem')).toHaveCount(0);
    await expect(card).toBeFocused();
    expect((await itemNow(blocked.id)).state).toBe('open');
    // Said once: the toast is the only live region that holds the words.
    await expect(
      page.locator('[role="status"], [role="alert"]').filter({ hasText: reason }),
    ).toHaveCount(1);
    // Nothing else moves under the note: the other card keeps its box, and this one its place (it grows by the note's line).
    expect(await inColumn(sibling)).toEqual(siblingBefore);
    const cardAfter = await inColumn(card);
    expect(cardAfter?.x).toBe(cardBefore?.x);
    expect(cardAfter?.y).toBe(cardBefore?.y);
    test.info().annotations.push({
      type: 'card height',
      description: `${String(cardBefore?.height)} -> ${String(cardAfter?.height)}`,
    });

    // Moved to another project from the panel: refused, said with who may, and the item is where it was.
    await page.goto(`${made.path}?item=${blocked.id}`);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Move to project…' }).press('ArrowRight');
    const destination = page.getByRole('menuitem', { name: elsewhere.detail.name, exact: true });
    await expect(destination).toBeVisible();
    await destination.press('Enter');
    const refused =
      'The change was not saved. Only the project’s lead, an owner or an admin can move an item that is blocked.';
    // In a toast of the polite stack, as the panel's other failures are, and in no other live region.
    const moveToast = page.locator('[data-work-toasts] > div').filter({ hasText: refused });
    await expect(moveToast).toBeVisible();
    await expect(
      page.locator('[aria-live], [role="status"], [role="alert"]').filter({ hasText: refused }),
    ).toHaveCount(1);
    await expect(panel).toBeVisible();
    // The menu gone, the focus is back on the panel's More, where the move was asked.
    await expect(panel.getByRole('button', { name: 'More' })).toBeFocused();
    await expect(panel.getByText(/^Moved to/)).toHaveCount(0);
    expect((await itemNow(blocked.id)).projectId).toBe(made.detail.id);
  });
});
