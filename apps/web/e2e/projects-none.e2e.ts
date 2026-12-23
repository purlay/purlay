/**
 * The items in no project, drawn as a project (G0 M7), through the real server: the List's rows with the status their state
 * stands for and no key, a new item made in no project, a status change sent as the state (the server takes it and a reload
 * keeps it), the Board's two columns, and the panel with no sub-item; a guest's read-only screen is the unit test's. Light
 * and dark, wide and narrow, by the run's projects.
 */
import { expect, test } from './fixtures';
import { shellReady, uniqueName } from './support';

test.describe('the items in no project', () => {
  test('are a project’s List and Board, made, finished and opened as a project’s items are @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const workItems = `/api/workspaces/${tenant.workspaceId}/work-items`;
    const loose = uniqueName('Kargo etiketleri');
    await api('dogancan').post(workItems, { title: loose });
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/none`);
    await shellReady(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'No project' })).toBeVisible();
    const row = main.locator('[data-item-row]', { hasText: loose });
    await expect(row).toBeVisible();
    // The status its state stands for, and no key made up for it.
    const status = row.getByRole('button', { name: new RegExp(`^Status of ${loose}`) });
    await expect(status).toContainText('To do');
    await expect(main.locator('table')).toHaveCount(0);
    await expectNoAxe();

    // A new item, made in no project.
    const made = uniqueName('Raf etiketi');
    await main.getByRole('button', { name: 'New item' }).first().click();
    // New item opens the dialog in full on No project (D-385); Enter in its title creates.
    const dialog = page.getByRole('dialog', { name: 'New item' });
    await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await page.keyboard.type(made);
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(main.locator('[data-item-row]', { hasText: made })).toBeVisible();
    const listed = await api('dogancan').get<{
      data: { title: string; projectId: string | null }[];
    }>(`${workItems}?project=none`);
    expect(listed.data.find((each) => each.title === made)?.projectId).toBeNull();

    // Done, sent as the state: the server holds it, and a reload draws it.
    await status.click();
    await page.getByRole('menuitemradio', { name: /Done/ }).click();
    await expect(status).toContainText('Done');
    await page.reload();
    await shellReady(page);
    await expect(
      main
        .locator('[data-item-row]', { hasText: loose })
        .getByRole('button', { name: new RegExp(`^Status of ${loose}`) }),
    ).toContainText('Done');

    // The Board: To do and Done.
    await main
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'Board', exact: true })
      .click();
    const columns = main.locator('[data-board-column] header');
    await expect(columns).toHaveCount(2);
    await expect(columns.nth(0)).toContainText('To do');
    await expect(columns.nth(1)).toContainText('Done');
    await expectNoAxe();

    // The panel: the item, and nothing offered under it.
    await main
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'List', exact: true })
      .click();
    const opening = main.locator('[data-item-row]', { hasText: made });
    // The row's quick actions show under the pointer.
    await opening.hover();
    await opening.getByRole('button', { name: 'Open', exact: true }).click();
    const panel = page.locator('[data-item-panel]');
    await expect(panel).toContainText(made);
    await expect(panel.getByRole('button', { name: /Add sub-item/ })).toHaveCount(0);
  });
});
