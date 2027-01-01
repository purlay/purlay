/**
 * Choosing many cards on the Board, end to end (D-416): ⌘ or Ctrl with a click, Shift with a click for a range in a column, the
 * keys (Space, Shift+↓, Ctrl or ⌘ A, Escape), the List's bulk bar, and a drag of a chosen card that carries every chosen card.
 * On a phone's width a held card is chosen and a tap chooses another.
 *
 * Every claim of the page is held against the server.
 */
import type { Locator, Page } from '@playwright/test';
import type { ProjectSnapshot } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName, type ApiClient, type Persona, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const columnOf = (page: Page, status: string): Locator =>
  page.getByRole('main').getByRole('region', { name: new RegExp(`^${status}, `) });

const cardOf = (page: Page, title: string): Locator =>
  page.getByRole('main').locator('[data-board-card]').filter({ hasText: title });

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected items' });

/** A Blank project of five cards: three in To do, one in In progress, one in In review. */
const world = async (
  api: (persona: Persona) => ApiClient,
  tenant: Tenant,
): Promise<{
  readonly path: string;
  readonly name: string;
  readonly statuses: readonly { readonly id: string; readonly name: string }[];
  readonly statusOf: () => Promise<Readonly<Record<string, string>>>;
  readonly assignedOf: () => Promise<Readonly<Record<string, boolean>>>;
}> => {
  const owner = api('dogancan');
  const name = uniqueName('Seçilen kartlar');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  const [toDo, doing, done] = made.detail.statuses;
  if (toDo === undefined || doing === undefined || done === undefined)
    throw new Error('the template made fewer than three statuses');
  for (const title of ['Kira sözleşmesi', 'Raf montajı', 'Tabela tasarımı'])
    await addItem(owner, tenant.workspaceId, made.detail.id, title);
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Kasa kurulumu', {
    statusId: doing.id,
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Stok sayımı', { statusId: done.id });
  const snapshotOf = (): Promise<ProjectSnapshot> =>
    owner.get<ProjectSnapshot>(
      `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/items`,
    );
  const statusOf = async (): Promise<Readonly<Record<string, string>>> => {
    const snapshot = await snapshotOf();
    const names = new Map(made.detail.statuses.map((status) => [status.id, status.name]));
    return Object.fromEntries(
      snapshot.items.map((item) => [item.title, names.get(item.statusId) ?? item.statusId]),
    );
  };
  // Whether each card is given to anyone: the only person here is the owner, so given is given to them.
  const assignedOf = async (): Promise<Readonly<Record<string, boolean>>> =>
    Object.fromEntries(
      (await snapshotOf()).items.map((item) => [item.title, item.assigneeId !== null]),
    );
  return { path: made.path, name, statuses: made.detail.statuses, statusOf, assignedOf };
};

test.describe('choosing Board cards at a desk', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'a desk chooses with ⌘ and Shift and drags with a pointer');
  });

  test('⌘-click and Shift-click choose a range in a column; a drag of one carries them all, held by the server, and Undo puts them back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await world(api, tenant);
    const [toDo, doing, done] = made.statuses;
    if (toDo === undefined || doing === undefined || done === undefined)
      throw new Error('no statuses');
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, made.name);

    await cardOf(page, 'Kira sözleşmesi').click({ modifiers: ['ControlOrMeta'] });
    await cardOf(page, 'Raf montajı').click({ modifiers: ['Shift'] });
    await cardOf(page, 'Kasa kurulumu').click({ modifiers: ['ControlOrMeta'] });
    await expect(bar(page)).toContainText('3 selected');
    // Chosen, not opened: no item in the address.
    expect(page.url()).not.toContain('item=');
    await expect(cardOf(page, 'Raf montajı')).toHaveAccessibleName(/, selected/);
    await expect(cardOf(page, 'Tabela tasarımı')).not.toHaveAccessibleName(/, selected/);

    const from = await cardOf(page, 'Kira sözleşmesi').boundingBox();
    const to = await columnOf(page, done.name).boundingBox();
    if (from === null || to === null) throw new Error('not drawn');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await expect(page.locator('[data-lifted-card] [data-carried-count]')).toHaveText('3');
    await page.mouse.up();

    const toast = page.locator('[data-work-toasts]').getByText(`Moved 3 items to ${done.name}`);
    await expect(toast).toBeVisible();
    await expect.poll(made.statusOf).toMatchObject({
      'Kira sözleşmesi': done.name,
      'Raf montajı': done.name,
      'Kasa kurulumu': done.name,
      'Tabela tasarımı': toDo.name,
    });
    await expect(columnOf(page, done.name).getByRole('listitem')).toHaveCount(4);

    await page.locator('[data-work-toasts]').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(made.statusOf).toMatchObject({
      'Kira sözleşmesi': toDo.name,
      'Raf montajı': toDo.name,
      'Kasa kurulumu': doing.name,
    });
  });

  test('from the keys: Space, Shift+↓ and Ctrl or ⌘ A choose, the bar’s Status changes them on the server, Escape lets them go @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await world(api, tenant);
    const [toDo, doing] = made.statuses;
    if (toDo === undefined || doing === undefined) throw new Error('no statuses');
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, made.name);

    await cardOf(page, 'Kira sözleşmesi').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(bar(page)).toContainText('2 selected');
    await expect(cardOf(page, 'Raf montajı')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(bar(page)).toContainText('3 selected');

    await bar(page).getByRole('button', { name: 'Status' }).click();
    await page.getByRole('menuitemradio', { name: new RegExp(`^${doing.name}`) }).click();
    await expect(
      page.locator('[data-work-toasts]').getByText(`Moved 3 items to ${doing.name}`),
    ).toBeVisible();
    await expect.poll(made.statusOf).toMatchObject({
      'Kira sözleşmesi': doing.name,
      'Raf montajı': doing.name,
      'Tabela tasarımı': doing.name,
    });
    // They stay chosen in their new column; Escape on a card lets them go and leaves the focus there.
    await expect(bar(page)).toContainText('3 selected');
    await cardOf(page, 'Raf montajı').focus();
    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeHidden();
    await expect(cardOf(page, 'Raf montajı')).toBeFocused();
    // The keyboard's ring is drawn from the keys: 2px, off the card.
    const ring = await cardOf(page, 'Raf montajı').evaluate((card) => {
      const style = getComputedStyle(card);
      return [style.outlineStyle, style.outlineWidth];
    });
    expect(ring).toEqual(['solid', '2px']);
  });
  test('a right click on a chosen card acts on every chosen card on the server; on a card outside the choice, on that card alone (D-417)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await world(api, tenant);
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, made.name);

    await cardOf(page, 'Kira sözleşmesi').click({ modifiers: ['ControlOrMeta'] });
    await cardOf(page, 'Kasa kurulumu').click({ modifiers: ['ControlOrMeta'] });
    await expect(bar(page)).toContainText('2 selected');

    await cardOf(page, 'Kira sözleşmesi').click({ button: 'right' });
    const many = page.getByRole('menu', { name: 'Actions for 2 items' });
    await expect(many).toBeVisible();
    await many.getByRole('menuitem', { name: 'Assign to me' }).click();
    await expect(
      page.locator('[data-work-toasts]').getByText('Assigned 2 items to you'),
    ).toBeVisible();
    await expect.poll(made.assignedOf).toMatchObject({
      'Kira sözleşmesi': true,
      'Kasa kurulumu': true,
      'Raf montajı': false,
    });
    await expect(bar(page)).toContainText('2 selected');

    // Outside the choice: the card's own menu, and the choice stays for ⌘-click to carry on from.
    await cardOf(page, 'Raf montajı').click({ button: 'right' });
    const one = page.getByRole('menu', { name: /^More for / });
    await expect(one).toBeVisible();
    await expect(one.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(one).toBeHidden();
    await expect(cardOf(page, 'Raf montajı')).toBeFocused();
    await expect(bar(page)).toContainText('2 selected');
    await cardOf(page, 'Raf montajı').click({ modifiers: ['ControlOrMeta'] });
    await expect(bar(page)).toContainText('3 selected');
    expect(await made.assignedOf()).toMatchObject({ 'Raf montajı': false });
  });
});

test.describe('choosing Board cards at a phone’s width', () => {
  test('a held card is chosen, a tap chooses another, the bar is the sheet at the foot, and Clear ends it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await world(api, tenant);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, made.name);

    const held = await cardOf(page, 'Kira sözleşmesi').boundingBox();
    if (held === null) throw new Error('not drawn');
    await page.mouse.move(held.x + 60, held.y + 30);
    await page.mouse.down();
    // Chosen while still held, at the half second: waited for, never slept.
    await expect(bar(page)).toContainText('1 selected');
    await page.mouse.up();
    await expect(bar(page)).toContainText('1 selected');
    expect(page.url()).not.toContain('item=');

    await cardOf(page, 'Raf montajı').click({ position: { x: 60, y: 30 } });
    await expect(bar(page)).toContainText('2 selected');
    // A sheet along the foot, its Clear a finger's 44.
    const clear = bar(page).getByRole('button', { name: 'Clear selection' });
    const size = await clear.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(44);
    expect(size?.height).toBeGreaterThanOrEqual(44);
    await clear.click();
    await expect(bar(page)).toBeHidden();
    // Nothing chosen: a tap opens the card again.
    await cardOf(page, 'Raf montajı').click({ position: { x: 60, y: 30 } });
    await expect(page).toHaveURL(/item=/);
  });
});
