/**
 * The List's cells chosen in place (D-448, plan PR 9a) end to end, with real keys against the real API:
 *
 * - Tab from a title's field lands on Status unopened, Enter opens its menu, a digit chooses the status at that place (one
 *   change, the menu's, never the row's too), Escape closes a menu and the cell has the focus back;
 * - the assignee's picker searches first: I is typed into it, never Assign to me; Assign to me, chosen, is the server's and
 *   still the row's after a reload;
 * - D on a row opens the due date's picker in its cell, not the panel; a due date before the start is off, and picked says why
 *   on that day, the month not moving; under forced colours the off days are GrayText and a menu draws its own edge;
 * - Done on a blocked item from the cell's menu is refused with why, and Finish anyway finishes it; a status at its hard limit
 *   refuses the move with the server's reason;
 * - a guest's cells are read-only, open nothing, and the API refuses their change (403);
 * - axe finds nothing with each editor open.
 */
import type { Locator, Page } from '@playwright/test';
import type { ProjectDetail, WorkItem } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { admitGuest } from './guest-fixture';
import {
  addItem,
  itemRow,
  makeProject,
  populate,
  projectReady,
  snapshotOf,
} from './projects-world';
import { isNarrow, skipReleaseNotes, uniqueName } from './support';

test.use({ ownPeople: { per: 'file' } });

const EVERY_FIELD = '?cols=status,assignee,start,due,priority,estimate';

/** Onto a row's cell by the keys, as a person comes to it: the row, then → until the cell (D-446). */
const ontoCell = async (page: Page, row: Locator, column: string): Promise<void> => {
  await row.focus();
  const cell = row.locator(`[data-cell="${column}"]`);
  for (let step = 0; step < 8; step++) {
    if (await cell.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('ArrowRight');
  }
  await expect(cell).toBeFocused();
};

/** Every PATCH of an item the page sends, from now on. */
const patchesOf = (page: Page): string[] => {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes('/work-items/'))
      sent.push(request.postData() ?? '');
  });
  return sent;
};

const editor = (page: Page): Locator => page.locator('[data-cell-editor]');

/** How far the open menu stands under its cell, in whole pixels: 4 for every List cell's menu (D-458, #2025). */
const gapUnder = async (page: Page, cell: Locator): Promise<number> => {
  const [cellBox, menuBox] = await Promise.all([
    cell.boundingBox(),
    page.getByRole('menu').boundingBox(),
  ]);
  if (cellBox === null || menuBox === null) return Number.NaN;
  return Math.round(menuBox.y - (cellBox.y + cellBox.height));
};

test.describe('the List’s cells chosen in place (D-448)', () => {
  test.beforeEach(({ page }) => {
    // A phone's rows have no cells: its items are edited in the panel.
    test.skip(isNarrow(page), 'edited at a desk');
  });

  test('real keys: Tab onto Status and Enter opens it, a digit is the menu’s, Escape gives the cell back; I is typed in the person picker; D opens the due date here @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Seçmeli depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    const itemNow = (id: string): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${id}`);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);
    const row = itemRow(page, 'Forklift kiralama');
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    const same = page.locator(`[data-item-id="${itemId}"]`);
    const patches = patchesOf(page);

    // The title's field, then Tab: Status takes the focus, its menu unopened.
    await ontoCell(page, same, 'title');
    await page.keyboard.press('F2');
    await expect(page.getByRole('textbox', { name: /^Title of / })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(same.locator('[data-cell="status"]')).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect(patches).toEqual([]);

    // Enter opens the menu; Escape closes it, sends nothing, and the cell has the focus back.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: 'Status', exact: true })).toBeVisible();
    // Under the whole cell, not the pill inside it, so the cell's ring stays whole (#2025).
    await expect.poll(() => gapUnder(page, same.locator('[data-cell="status"]'))).toBe(4);
    await expectNoAxe(page.getByRole('main'));
    await expectNoAxe(editor(page));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(same.locator('[data-cell="status"]')).toBeFocused();
    expect(patches).toEqual([]);

    // 2 in the menu is In progress, its second place: one change is sent, the menu's, and the cell keeps the focus.
    const inProgress = made.detail.statuses.find((status) => status.name === 'In progress');
    if (inProgress === undefined) throw new Error('no In progress');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('2');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(same.locator('[data-cell="status"]')).toBeFocused();
    await expect.poll(async () => (await itemNow(itemId)).statusId).toBe(inProgress.id);
    expect(patches).toHaveLength(1);

    // The assignee's picker: its search has the focus, so I is typed there and assigns nobody.
    await ontoCell(page, same, 'assignee');
    await page.keyboard.press('Enter');
    const search = page.getByRole('combobox', { name: /^Assignee of / });
    await expect(search).toBeFocused();
    const options = page.getByRole('listbox').getByRole('option');
    await expect(options.first()).toHaveText('Assign to me');
    await expect(options.last()).toHaveText('Nobody');
    await expectNoAxe(editor(page));
    await page.keyboard.press('i');
    await expect(search).toHaveValue('i');
    await page.keyboard.press('Backspace');
    expect(patches).toHaveLength(1);
    // Assign to me, the first choice, with Enter: the server's, and the row's after a reload.
    await page.keyboard.press('Enter');
    await expect(editor(page)).toHaveCount(0);
    await expect(same.locator('[data-cell="assignee"]')).toBeFocused();
    await expect.poll(async () => (await itemNow(itemId)).assigneeId).toBe(tenant.userIds.dogancan);
    await page.reload();
    await projectReady(page, name);
    const me = await owner.get<{ user: { displayName: string } }>('/api/me');
    await expect(same.locator('[data-cell="assignee"]')).toContainText(me.user.displayName);

    // D on the row: the due date's picker, in its cell, not the panel; Escape sends nothing and gives the cell the focus.
    const before = patches.length;
    await same.focus();
    await page.keyboard.press('d');
    await expect(editor(page)).toBeVisible();
    await expect(editor(page)).toHaveAttribute('aria-label', /^Due date of /);
    await expect(page).not.toHaveURL(/[?&]item=/);
    await expectNoAxe(editor(page));
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(same.locator('[data-cell="due"]')).toBeFocused();
    expect(patches).toHaveLength(before);
  });

  test('a due date before the start is off and says why; the priority’s menu takes 1–4 and 0 @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Tarihli depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: made.stages[0]?.id,
      startsOn: '2030-03-12',
      dueOn: '2030-03-14',
    });
    const itemNow = (): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);
    const same = page.locator(`[data-item-id="${item.id}"]`);
    const patches = patchesOf(page);

    await ontoCell(page, same, 'due');
    await page.keyboard.press('Enter');
    await expect(editor(page).locator('[data-day="2030-03-14"]')).toBeFocused();
    await expect(editor(page).locator('[data-day="2030-03-11"]')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    // Forced colours paint every day alike: a refused one is drawn in GrayText there, apart from one that can be chosen.
    await page.emulateMedia({ forcedColors: 'active' });
    const inkOf = (day: string): Promise<string> =>
      editor(page)
        .locator(`[data-day="${day}"]`)
        .evaluate((element) => getComputedStyle(element).color);
    expect(await inkOf('2030-03-11')).not.toBe(await inkOf('2030-03-13'));
    await page.emulateMedia({ forcedColors: 'none' });
    const month = editor(page).getByRole('grid');
    const monthTop = (await month.boundingBox())?.y;
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(editor(page)).toContainText('Starts Mar 12: days before it can’t be chosen');
    // Said on the refused day, over the quick choices: the month stays where it was, and nothing typed is marked (#2024).
    expect((await month.boundingBox())?.y).toBe(monthTop);
    await expect(editor(page).getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(editor(page).locator('[data-day="2030-03-11"]')).toHaveAccessibleDescription(
      'Starts Mar 12: days before it can’t be chosen',
    );
    expect(patches).toEqual([]);
    // A day on the right side is the server's.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(editor(page)).toHaveCount(0);
    await expect.poll(async () => (await itemNow()).dueOn).toBe('2030-03-13');

    // Priority: 2 is High, the menu's, never the row's second status: one change, of the priority alone.
    const statusBefore = (await itemNow()).statusId;
    await ontoCell(page, same, 'priority');
    await page.keyboard.press('Enter');
    // Named by its column, as every List cell's menu is (D-458, #2025); it opens on the priority the item has, each choice
    // saying its key, 4px under its cell.
    const priorityMenu = page.getByRole('menu', { name: 'Priority', exact: true });
    await expect(priorityMenu).toBeVisible();
    const words = {
      urgent: 'Urgent',
      high: 'High',
      medium: 'Medium',
      low: 'Low',
      none: 'No priority',
    };
    await expect(
      priorityMenu.getByRole('menuitemradio', { name: words[(await itemNow()).priority] }),
    ).toBeFocused();
    await expect(priorityMenu.getByRole('menuitemradio', { name: 'High' })).toHaveAttribute(
      'aria-keyshortcuts',
      '2',
    );
    await expect.poll(() => gapUnder(page, same.locator('[data-cell="priority"]'))).toBe(4);
    await expectNoAxe(editor(page));
    // Forced colours drop the shadow that sets the menu apart: its own edge is drawn there instead (#1981).
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(page.getByRole('menu')).toHaveCSS('border-top-style', 'solid');
    await expect(page.getByRole('menu')).toHaveCSS('border-top-width', '1px');
    // Only there: without forced colours the card has no border, so nothing else about it changes.
    await page.emulateMedia({ forcedColors: 'none' });
    await expect(page.getByRole('menu')).toHaveCSS('border-top-width', '0px');
    await page.keyboard.press('2');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(same.locator('[data-cell="priority"]')).toBeFocused();
    await expect.poll(async () => (await itemNow()).priority).toBe('high');
    await expect(page.getByText(/^Priority of .+ set to High$/)).toBeVisible();
    expect((await itemNow()).statusId).toBe(statusBefore);
    expect(patches).toHaveLength(2);
    expect(Object.keys(JSON.parse(patches[1] ?? '{}') as object).sort()).toEqual([
      'expectedUpdatedAt',
      'priority',
    ]);
  });

  test('Done from a blocked item’s cell is refused with why, and Finish anyway finishes it; a status at its hard limit refuses', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Engelli depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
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
    await owner.post(`/api/workspaces/${tenant.workspaceId}/work-items/${blocker.id}/links`, {
      kind: 'blocks',
      otherId: blocked.id,
    });
    const inProgress = made.detail.statuses.find((status) => status.name === 'In progress');
    if (inProgress === undefined) throw new Error('no In progress');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      ...under,
      statusId: inProgress.id,
    });
    // In progress holds one, and refuses a second (D-396).
    await owner.put<ProjectDetail>(
      `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/statuses`,
      {
        statuses: made.detail.statuses.map((status) => ({
          id: status.id,
          name: status.name,
          category: status.category,
          ...(status.id === inProgress.id ? { wipLimit: 1, wipMode: 'hard' } : {}),
        })),
      },
    );
    const itemNow = (id: string): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${id}`);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);

    // In progress from the blocker's cell: refused at the limit, with the server's reason.
    const blockerRow = page.locator(`[data-item-id="${blocker.id}"]`);
    await ontoCell(page, blockerRow, 'status');
    await page.keyboard.press('Enter');
    await page
      .getByRole('menu')
      .getByRole('menuitemradio', { name: /^In progress/ })
      .click();
    // Said under the row and in the toast, with what to do.
    await expect(blockerRow).toContainText('In progress is at its limit of 1 item.');
    await expect(page.getByText(/Move one out of it first/)).toBeVisible();
    expect((await itemNow(blocker.id)).statusId).not.toBe(inProgress.id);

    // Done from the blocked item's cell: refused with why, beside the row, and the lead finishes it anyway.
    const blockedRow = page.locator(`[data-item-id="${blocked.id}"]`);
    await ontoCell(page, blockedRow, 'status');
    await page.keyboard.press('Enter');
    await page.getByRole('menu').getByRole('menuitemradio', { name: /^Done/ }).click();
    const line = page.locator(`[data-refusal-line="${blocked.id}"]`);
    await expect(line).toContainText('can’t be done yet: something it waits on is still open.');
    expect((await itemNow(blocked.id)).state).toBe('open');
    await line.getByRole('button', { name: 'Finish anyway…' }).click();
    const dialog = page.getByRole('dialog', { name: /anyway\?$/ });
    await dialog
      .getByRole('textbox', { name: /Why it can finish now/ })
      .fill('İzin sözlü verildi, yazısı yolda.');
    await dialog.getByRole('button', { name: 'Finish anyway' }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await itemNow(blocked.id)).state).toBe('done');
  });
});

test('a guest’s choice cells are read-only and open nothing; their change sent straight to the API is refused', async ({
  newcomer,
  world,
}) => {
  test.setTimeout(120_000);
  const owner = await newcomer('choice-owner');
  const guest = await newcomer('choice-guest');
  const workspace = await workspaceFor(owner);
  const made = await makeProject(owner.api, workspace, uniqueName('Misafir seçim'));
  const stage = made.stages[0];
  if (stage === undefined) throw new Error('the project has no stages');
  const item = await owner.api.post<WorkItem>(`/api/workspaces/${workspace.id}/work-items`, {
    title: 'Raf sistemi kurulumu',
    projectId: made.detail.id,
    parentId: stage.id,
  });
  const channel = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
    name: uniqueName('misafir'),
  });
  await admitGuest(
    world.database,
    workspace.id,
    owner.userId,
    guest.userId,
    [channel.id],
    ['projects'],
  );
  const page = await guest.page();
  test.skip(isNarrow(page), 'a phone’s rows have no cells');
  await skipReleaseNotes(page.context());
  await page.goto(`${made.path}${EVERY_FIELD}`);
  await projectReady(page, made.detail.name);
  const row = itemRow(page, 'Raf sistemi kurulumu');
  for (const column of ['status', 'assignee', 'start', 'due', 'priority'])
    await expect(row.locator(`[data-cell="${column}"]`)).toHaveAttribute('aria-readonly', 'true');
  await ontoCell(page, row, 'priority');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(
    guest.api.patch(`/api/workspaces/${workspace.id}/work-items/${item.id}`, {
      priority: 'urgent',
      expectedUpdatedAt: item.updatedAt,
    }),
  ).rejects.toThrow(/answered 403/);
  const after = await snapshotOf(owner.api, workspace.id, made.detail.id);
  expect(after.find((each) => each.id === item.id)?.priority).toBe('none');
});
