/**
 * A List cell's change meeting another's write (D-448, plan PR 9b), end to end against the real API. Every other write is
 * made through the API while the cell's menu is open, so it lands between what the menu read and what it sends:
 *
 * - the same field: the note line under the row asks as a dialog (D-458), Keep theirs focused; Escape keeps theirs, Use mine
 *   writes the person's choice;
 * - another field: the person's choice is sent again at once, theirs kept, and said on the note line under the row; no dialog;
 * - the answer lost on the way back, then Try again: the item is read first, holds the choice already, and counts as saved —
 *   nothing sent twice, no dialog;
 * - the person's own write from elsewhere: asked about as any other, and never said as someone else's;
 * - the panel's title being typed when another's title lands keeps the words typed (#1991); saved, theirs stands, Use mine;
 * - axe finds nothing with the dialog open, and the dialog is photographed in each theme.
 */
import type { Locator, Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { STILL } from '../screenshot-tolerance';
import { isNarrow, uniqueName } from './support';

test.use({ ownPeople: { others: ['alice'], per: 'file' } });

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

/** What each of them was guarded by (D-366). */
const guardsOf = (patches: readonly string[]): unknown[] =>
  patches.map((body) => (JSON.parse(body) as { expectedUpdatedAt?: string }).expectedUpdatedAt);

test.describe('a List cell’s change meeting another’s write (D-448, plan PR 9b)', () => {
  test.beforeEach(({ page }) => {
    // A phone's rows have no cells: its items are edited in the panel.
    test.skip(isNarrow(page), 'edited at a desk');
  });

  test('the same field: the dialog under the cell, Keep theirs focused; Escape keeps theirs, Use mine writes mine @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const other = api('alice');
    const name = uniqueName('Çakışan depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: made.stages[0]?.id,
    });
    const itemUrl = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
    const itemNow = (): Promise<WorkItem> => owner.get<WorkItem>(itemUrl);
    const theirName = (await other.get<{ user: { displayName: string } }>('/api/me')).user
      .displayName;
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${item.id}"]`);
    const cell = row.locator('[data-cell="priority"]');
    const patches = patchesOf(page);

    /** The priority's menu opened, their priority written meanwhile, and Low chosen: the dialog it comes to. */
    const meet = async (theirs: 'urgent' | 'high'): Promise<Locator> => {
      await ontoCell(page, row, 'priority');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      const now = await itemNow();
      await other.patch(itemUrl, { priority: theirs, expectedUpdatedAt: now.updatedAt });
      await page.keyboard.press('4');
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      return dialog;
    };

    const dialog = await meet('urgent');
    await expect(dialog).toContainText(
      `${theirName} changed the priority to Urgent while you were editing.`,
    );
    await expect(dialog).toContainText('Your change to Low wasn’t saved.');
    await expect(dialog.getByRole('button', { name: 'Keep theirs' })).toBeFocused();
    await expectNoAxe(dialog);
    // One line of words at a desk: the line is as tall as the List places it before it is measured (`use-line-heights.ts`), so
    // its first measure sets nothing and the List is not drawn a second time before the dialog's frame (D-458).
    const guess = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const px = (name: string): number => Number.parseFloat(root.getPropertyValue(name));
      return 3 * px('--stroke-hairline') + 3 * px('--space-2') + px('--size-small');
    });
    expect((await page.locator('[data-note-line]').boundingBox())?.height).toBe(guess);
    // The other answer is a Tab away, and Tab stays in the dialog.
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Use mine' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Keep theirs' })).toBeFocused();
    // Escape keeps theirs: nothing more is sent, and the cell has the focus back.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(cell).toBeFocused();
    expect(patches).toHaveLength(1);
    expect((await itemNow()).priority).toBe('urgent');
    await expect(cell).toContainText('Urgent');

    // Met again, their High this time, and Use mine: the person's Low is the server's, sent against their write.
    const again = await meet('high');
    await expect(again).toContainText(
      `${theirName} changed the priority to High while you were editing.`,
    );
    await again.getByRole('button', { name: 'Use mine' }).click();
    await expect(again).toHaveCount(0);
    await expect.poll(async () => (await itemNow()).priority).toBe('low');
    await expect(cell).toContainText('Low');
    expect(patches).toHaveLength(3);
  });

  test('a press on a cell under the asked line lands on that cell: the line closes once the press is done, not under it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const other = api('alice');
    const name = uniqueName('Basılan depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const stage = made.stages[0]?.id;
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: stage,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi', {
      parentId: stage,
    });
    const target = await addItem(owner, tenant.workspaceId, made.detail.id, 'Boya seçimi', {
      parentId: stage,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kablo döşeme', { parentId: stage });
    const itemUrl = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${item.id}"]`);
    await ontoCell(page, row, 'priority');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await other.patch(itemUrl, { priority: 'urgent', expectedUpdatedAt: item.updatedAt });
    await page.keyboard.press('4');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();

    // A real press, down and up, on Boya seçimi's priority, two rows under the line: the rows move up only once it is done.
    const cell = page.locator(`[data-item-id="${target.id}"] [data-cell="priority"]`);
    const box = await cell.boundingBox();
    if (box === null) throw new Error('the priority cell under the line is not drawn');
    await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2);
    await page.mouse.down();
    await expect(dialog).toBeVisible();
    await page.mouse.up();
    await expect(dialog).toHaveCount(0);
    // The press opened that cell's menu, and Escape gives the focus back to that cell: never a row the rows moved under it.
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cell).toBeFocused();
    expect((await owner.get<WorkItem>(itemUrl)).priority).toBe('urgent');
  });

  test('another field: the choice is sent again at once and theirs kept; a lost answer and Try again count as saved; my own write is asked about and names nobody', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const other = api('alice');
    const name = uniqueName('Ayrık depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: made.stages[0]?.id,
    });
    const itemUrl = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
    const itemNow = (): Promise<WorkItem> => owner.get<WorkItem>(itemUrl);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${item.id}"]`);
    const patches = patchesOf(page);

    // Their due date lands while the priority's menu is open: the choice goes again, against their write; both stand.
    await ontoCell(page, row, 'priority');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    const theirs = await other.patch<WorkItem>(itemUrl, {
      dueOn: '2030-03-14',
      expectedUpdatedAt: item.updatedAt,
    });
    await page.keyboard.press('2');
    await expect.poll(async () => (await itemNow()).priority).toBe('high');
    expect((await itemNow()).dueOn).toBe('2030-03-14');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    const theirName = (await other.get<{ user: { displayName: string } }>('/api/me')).user
      .displayName;
    // Said whole on the note line under the row, not cut beside its title (D-458, #2026).
    const note = page.locator('[data-note-line]');
    await expect(note).toContainText(
      `${theirName} changed the due date while you were editing. Showing theirs.`,
    );
    await expect(note.getByRole('button', { name: 'OK' })).toBeVisible();
    // Sent against what the menu opened with, refused, then against theirs. Counted only once the note is drawn, on the
    // second answer: the server holds the choice before the test has heard of the request that wrote it (#2164).
    expect(guardsOf(patches)).toEqual([item.updatedAt, theirs.updatedAt]);
    await expect(row).not.toContainText('Showing theirs.');

    // The answer lost on its way back (the server saved it): Try again reads the item first, finds Medium, and is done.
    let lost = false;
    await page.route('**/api/workspaces/*/work-items/*', async (route) => {
      if (lost || route.request().method() !== 'PATCH') {
        await route.fallback();
        return;
      }
      lost = true;
      await route.fetch();
      await route.abort('failed');
    });
    await ontoCell(page, row, 'priority');
    await page.keyboard.press('Enter');
    await page.keyboard.press('3');
    const tryAgain = page.getByRole('button', { name: 'Try again' });
    await expect(tryAgain).toBeVisible();
    expect((await itemNow()).priority).toBe('medium');
    const sentBefore = patches.length;
    await tryAgain.click();
    await expect(row.locator('[data-cell="priority"]')).toContainText('Medium');
    await expect(page.getByText(/^Priority of .+ set to Medium$/)).toBeVisible();
    expect(patches).toHaveLength(sentBefore);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await page.unroute('**/api/workspaces/*/work-items/*');

    // The person's own write from elsewhere (another tab): refused as stale, it is asked about, and nobody is named.
    await ontoCell(page, row, 'priority');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await owner.patch(itemUrl, {
      priority: 'urgent',
      expectedUpdatedAt: (await itemNow()).updatedAt,
    });
    await page.keyboard.press('4');
    const asks = page.getByRole('alertdialog', {
      name: 'While you were editing, the priority changed to Urgent.',
    });
    await expect(asks).toBeVisible();
    expect((await itemNow()).priority).toBe('urgent');
    await asks.getByRole('button', { name: 'Use mine' }).click();
    await expect.poll(async () => (await itemNow()).priority).toBe('low');
    await expect(asks).toHaveCount(0);
    // Their due date's note from before may stand; nothing names a priority changed by someone.
    await expect(
      page.getByText(/changed the priority|cleared the priority|Someone else/),
    ).toHaveCount(0);
  });

  test('the panel’s title being typed when theirs lands keeps the words typed; saved, theirs stands and Use mine writes mine (#1991)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const other = api('alice');
    const name = uniqueName('Başlıklı depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: made.stages[0]?.id,
    });
    const itemUrl = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
    const itemNow = (): Promise<WorkItem> => owner.get<WorkItem>(itemUrl);
    const theirName = (await other.get<{ user: { displayName: string } }>('/api/me')).user
      .displayName;
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}?item=${item.id}`);
    const panel = page.locator('[data-item-panel]');
    const title = panel.getByRole('textbox', { name: 'Title' });
    await expect(title).toHaveValue('Raf montajı');
    await title.click();
    await title.fill('Raf montajı ve etiketleme');
    await other.patch(itemUrl, { title: 'Raf kurulumu', expectedUpdatedAt: item.updatedAt });
    // The project's items are read again when the window takes the focus back (CO-P9): theirs reaches the page that way,
    // the field keeping its focus. Its row in the List says it has; the words typed are still the field's.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator(`[data-item-id="${item.id}"]`)).toContainText('Raf kurulumu');
    await expect(title).toHaveValue('Raf montajı ve etiketleme');
    await title.press('Enter');
    await expect(
      page.getByText(`${theirName} changed the title while you were editing. Showing theirs.`),
    ).toBeVisible();
    await expect(title).toHaveValue('Raf kurulumu');
    expect((await itemNow()).title).toBe('Raf kurulumu');
    await page.getByRole('button', { name: 'Use mine' }).click();
    await expect.poll(async () => (await itemNow()).title).toBe('Raf montajı ve etiketleme');
    await expect(title).toHaveValue('Raf montajı ve etiketleme');
  });

  test('the dialog, photographed @look', async ({ page, signIn, api, tenant }) => {
    const owner = api('dogancan');
    const other = api('alice');
    const name = uniqueName('Fotoğraflı depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: made.stages[0]?.id,
    });
    const itemUrl = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${EVERY_FIELD}`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${item.id}"]`);
    await ontoCell(page, row, 'priority');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await other.patch(itemUrl, { priority: 'urgent', expectedUpdatedAt: item.updatedAt });
    await page.keyboard.press('4');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    // Keep theirs has the focus, as the dialog opens: its ring is part of the picture.
    await expect(dialog).toHaveScreenshot('cell-conflict-dialog.png', STILL);
  });
});
