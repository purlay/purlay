/**
 * Dependencies on the web, end to end (plan G2.5–G2.7, G2 design): a link made from the panel's Add link is the server's; the
 * List then shows Blocked on the dependant and Blocks on its blocker; Blocked only keeps the dependant alone and says so in the
 * address; a finish of the dependant is refused and moves back with why under the row; the project's lead finishes it anyway
 * with a reason the server keeps; and a member is told who may, with no Finish anyway.
 *
 * Every claim of the page is held against the server.
 */
import type { Locator, Page } from '@playwright/test';
import type { WorkItem, WorkItemLinks } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, keyOf, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

/** Done from a row's status menu, as a person does: the menu is named by its column (D-458). */
const finishFromRow = async (page: Page, title: string): Promise<void> => {
  await itemRow(page, title)
    .getByRole('button', { name: new RegExp(`^Status of ${title}`) })
    .click();
  await page
    .getByRole('menu', { name: 'Status', exact: true })
    .getByRole('menuitemradio', { name: /^Done/ })
    .click();
};

test.describe('dependencies', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the desktop flow; the phone keeps the same words');
  });

  test('a link made in the panel blocks the row, Blocked only keeps it, and the lead finishes it anyway with a reason', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const where = { id: tenant.workspaceId, slug: tenant.slug };
    const name = uniqueName('Bağımlı');
    const made = await makeProject(owner, where, name, { leadId: tenant.userIds.dogancan });
    const under = { parentId: made.stages[0]?.id };
    const blocker = await addItem(
      owner,
      tenant.workspaceId,
      made.detail.id,
      'Belediye izni',
      under,
    );
    const blocked = await addItem(
      owner,
      tenant.workspaceId,
      made.detail.id,
      'Mağaza tabelası',
      under,
    );
    const itemNow = (id: string): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${id}`);
    const blockerKey = keyOf(made.detail, blocker);

    await signIn('dogancan');
    await page.goto(`${made.path}?item=${blocked.id}`);
    await projectReady(page, name);
    const panel = panelOf(page);
    const deps = panel.getByRole('region', { name: /^Dependencies/ });
    await expect(deps).toContainText('Nothing blocks this item.');

    // Add link: Blocked by, then the blocker found by its title, taken with Enter.
    await deps.getByRole('button', { name: 'Add link' }).click();
    const popover = page.getByRole('dialog', { name: 'Add link' });
    await popover.getByRole('radio', { name: 'Blocked by' }).click();
    await popover.getByRole('combobox', { name: /Find an item/ }).fill('Belediye');
    await expect(popover.getByRole('option', { name: /Belediye izni/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(deps).toContainText('Belediye izni');
    const links = await owner.get<WorkItemLinks>(
      `/api/workspaces/${tenant.workspaceId}/work-items/${blocked.id}/links`,
    );
    expect(links.blockedBy.map((entry) => entry.item.id)).toEqual([blocker.id]);

    // The List: Blocked on the dependant, Blocks on its blocker, at a desk their glyphs beside the title (D-458), each said in
    // words to a screen reader.
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Mağaza tabelası');
    await expect(row.locator('[data-chip="blocked"]').first()).toBeVisible();
    await expect(row).toContainText(`Blocked by ${blockerKey} Belediye izni`);
    await expect(itemRow(page, 'Belediye izni').locator('[data-chip="blocks"]').first()).toHaveText(
      '1',
    );

    // Blocked only: its count is the chips', it keeps the dependant alone, and the address says so.
    await page.getByRole('main').getByRole('button', { name: 'Filter' }).click();
    const only = page.getByRole('menuitemcheckbox', { name: /Blocked only/ });
    await expect(only).toHaveText('Blocked only1');
    await only.click();
    await expect(page.getByRole('main').locator('[data-item-row]')).toHaveCount(1);
    await expect(page).toHaveURL(/blocked=1/);
    await page.goto(made.path);
    await projectReady(page, name);

    // A finish over the open blocker moves back, with why under the row, and the lead is offered Finish anyway.
    await finishFromRow(page, 'Mağaza tabelası');
    const line = page.locator(`[data-refusal-line="${blocked.id}"]`);
    await expect(line).toContainText('can’t be done yet: something it waits on is still open.');
    await expect(line).toContainText('Finish it first, or remove the link.');
    expect((await itemNow(blocked.id)).state).toBe('open');
    await line.getByRole('button', { name: 'Finish anyway…' }).click();
    const dialog = page.getByRole('dialog', { name: /anyway\?$/ });
    await expect(dialog).toContainText(`${blockerKey} Belediye izni`);
    const finish = dialog.getByRole('button', { name: 'Finish anyway' });
    await expect(finish).toBeDisabled();
    await dialog
      .getByRole('textbox', { name: /Why it can finish now/ })
      .fill('İzin sözlü verildi, yazısı yolda.');
    await expect(finish).toBeEnabled();
    await finish.click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await itemNow(blocked.id)).state).toBe('done');
    await expect(line).toHaveCount(0);
  });

  test('a member’s blocked finish says who may, offers the blocker, and no Finish anyway', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const where = { id: tenant.workspaceId, slug: tenant.slug };
    const name = uniqueName('Üye engeli');
    const made = await makeProject(owner, where, name, { leadId: tenant.userIds.dogancan });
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

    await signIn('alice');
    await page.goto(made.path);
    await projectReady(page, name);
    await finishFromRow(page, 'Kurulum');
    const line = page.locator(`[data-refusal-line="${blocked.id}"]`);
    await expect(line).toContainText(
      'Only the project’s lead, an owner or an admin can finish it anyway.',
    );
    await expect(line.getByRole('button', { name: 'Finish anyway…' })).toHaveCount(0);
    await line.getByRole('button', { name: `Open ${keyOf(made.detail, blocker)}` }).click();
    await expect(page).toHaveURL(new RegExp(`item=${blocker.id}`));
    await expect(panelOf(page)).toBeVisible();
    // A member leads nothing here: the blocking link's control is a lock that says who may.
    const deps = panelOf(page).getByRole('region', { name: /^Dependencies/ });
    const lock = deps.getByRole('button', { name: /^Who can remove the link to/ });
    await expect(lock).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled, as nothing is sent from it, yet it opens who may: reached as a keyboard reaches it.
    await lock.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Who can remove this link' })).toContainText(
      'Only the project’s lead, an owner or an admin can remove it.',
    );
  });
});
