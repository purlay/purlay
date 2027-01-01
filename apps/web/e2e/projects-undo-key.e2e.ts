/**
 * Cmd/Ctrl+Z in Projects (D-530), against the real API: the last change is put back on the server and said, after the screen it
 * was made on is left too; in a field the key is the browser's; what a colleague has changed since stays theirs and is said; and
 * a delete comes back from the trash.
 */
import type { Locator, Page } from '@playwright/test';
import type { SnapshotItem, WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, keyOf, makeProject, projectReady, snapshotOf } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const UNDO = 'ControlOrMeta+z';
const TITLE = 'Işık ölçüsü';
const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

test.describe('the last change taken back by the key', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'a keyboard’s key; the same at every width');
  });

  test('a status set is put back from another screen, once; in a field the key is the browser’s', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Geri alma');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, TITLE, {
      parentId: made.stages[0]?.id,
    });
    const key = keyOf(made.detail, task);
    const now = async (): Promise<SnapshotItem | undefined> =>
      (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
        (each) => each.id === task.id,
      );
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, TITLE).focus();
    await page.keyboard.press('2');
    await expect(toasts(page).getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect.poll(async () => (await now())?.statusId).not.toBe(task.statusId);

    // Typed in a field, the letters go back and the change stays.
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('combobox');
    await expect(palette).toBeFocused();
    await page.keyboard.type('raf');
    await expect(palette).toHaveValue('raf');
    await page.keyboard.press(UNDO);
    await expect(palette).not.toHaveValue('raf');
    expect((await now())?.statusId).not.toBe(task.statusId);
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);

    await page.getByRole('link', { name: 'My work' }).first().click();
    await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible();
    await page.keyboard.press(UNDO);
    await expect(toasts(page).getByText(`Undone: Moved ${key} to `)).toBeVisible();
    await expect.poll(async () => (await now())?.statusId).toBe(task.statusId);
    await expect(toasts(page).getByRole('button', { name: 'Undo' })).toHaveCount(0);
    // Nothing is left to take back: a second press sends nothing.
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') sent.push(`${request.method()} ${request.url()}`);
    });
    await page.keyboard.press(UNDO);
    expect((await now())?.statusId).toBe(task.statusId);
    expect(sent.filter((each) => each.includes('/work-items'))).toEqual([]);
  });

  test('what a colleague has changed since stays theirs, and the person is told', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Geri alma çakışan');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, TITLE, {
      parentId: made.stages[0]?.id,
    });
    const path = `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`;
    const statusNow = async (): Promise<string | null | undefined> =>
      (await owner.get<WorkItem>(path)).statusId;
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, TITLE).focus();
    await page.keyboard.press('2');
    await expect.poll(statusNow).toBe(made.detail.statuses[1]?.id);
    const theirs = made.detail.statuses[2]?.id;
    await api('alice').patch(path, { status: theirs });
    await page.keyboard.press(UNDO);
    await expect(
      toasts(page).getByText(`${keyOf(made.detail, task)} was not put back`),
    ).toBeVisible();
    expect(await statusNow()).toBe(theirs);
  });

  test('a deleted item comes back from the trash', async ({ page, signIn, api, tenant }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Geri alma çöp');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, TITLE, {
      parentId: made.stages[0]?.id,
    });
    const isThere = async (): Promise<boolean> =>
      (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).some(
        (each) => each.id === task.id,
      );
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, TITLE).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(itemRow(page, TITLE)).toHaveCount(0);
    await expect.poll(isThere).toBe(false);
    await page.keyboard.press(UNDO);
    await expect(itemRow(page, TITLE)).toBeVisible();
    expect(await isThere()).toBe(true);
  });
});
