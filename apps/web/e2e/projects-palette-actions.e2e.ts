/**
 * ⌘K on an item, end to end (D-420): with a List row focused the palette's first group is that item's actions and Assign to me is
 * the server's; two rows chosen are "2 selected" and act on both; an item's key typed offers Open, which opens its panel; Move to
 * stage… goes on to the stages in the palette, Backspace goes back to the actions and Escape twice gives the focus back to the row.
 *
 * Each test makes its own project through the API. The keyboard is a desk's: a phone has no ⌘K.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, itemRow, keyOf, makeProject, projectReady, snapshotOf } from './projects-world';
import { isNarrow, uniqueName } from './support';

test.use({ ownPeople: { per: 'file' } });

const palette = (page: Page): Locator => page.getByRole('dialog', { name: 'Command palette' });
const field = (page: Page): Locator => palette(page).getByRole('combobox');
/** The option the palette's field points at: what Enter would choose. */
const current = (page: Page): Locator =>
  palette(page).locator('[role="option"][aria-selected="true"]');

const openPaletteOn = async (page: Page, row: Locator): Promise<void> => {
  await row.focus();
  await expect(row).toBeFocused();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(field(page)).toBeFocused();
};

test.describe('⌘K on an item', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the keyboard’s ⌘K is a desk’s');
  });

  test('a focused row’s actions come first under its key; Assign to me is the server’s and the focus is back on the row', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Palet işi');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: plan.id,
    });
    const key = keyOf(made.detail, task);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const row = itemRow(page, 'Raf montajı');
    await openPaletteOn(page, row);
    const group = palette(page).getByRole('group', { name: `Actions for ${key}` });
    await expect(group).toBeVisible();
    await expect(current(page)).toHaveAccessibleName(/^Open/);
    await page.keyboard.type('assign');
    await expect(current(page)).toHaveAccessibleName(/^Assign to me/);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeHidden();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.assigneeId ?? null,
      )
      .not.toBeNull();
    await expect(row).toBeFocused();
    // Asked again, Assign to me is off, with its reason said.
    await page.keyboard.press('ControlOrMeta+k');
    const assign = palette(page).getByRole('option', { name: /^Assign to me/ });
    await expect(assign).toHaveAttribute('aria-disabled', 'true');
    await expect(assign).toContainText('Already assigned to you');
  });

  test('two rows chosen are “2 selected”, and Assign to me assigns both on the server', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Palet seçimi');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Zemin boyası', {
      parentId: plan.id,
    });
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'Yangın tüpü', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    await itemRow(page, 'Zemin boyası').focus();
    await page.keyboard.press('Space');
    const other = itemRow(page, 'Yangın tüpü');
    await other.focus();
    await page.keyboard.press('Space');
    await openPaletteOn(page, other);
    await expect(palette(page).getByRole('group', { name: '2 selected' })).toBeVisible();
    await page.keyboard.type('assign');
    await expect(current(page)).toHaveAccessibleName(/^Assign to me/);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeHidden();
    await expect
      .poll(async () =>
        (await snapshotOf(owner, tenant.workspaceId, made.detail.id))
          .filter((item) => item.id === first.id || item.id === second.id)
          .map((item) => item.assigneeId !== null),
      )
      .toEqual([true, true]);
  });

  test('an item’s fields: a status chosen, Estimate… typed in the panel; for two rows a priority, taken back by Cmd+Z, and an estimate', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Palet alanları');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Çatı onarımı', {
      parentId: plan.id,
    });
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'Işık planı', {
      parentId: plan.id,
    });
    const [, status] = made.detail.statuses;
    if (status === undefined) throw new Error('no second status');
    const held = async (field: 'priority' | 'estimateMinutes' | 'statusId'): Promise<unknown[]> => {
      const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
      return [first, second].map(({ id }) => items.find((item) => item.id === id)?.[field]);
    };
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const row = itemRow(page, 'Çatı onarımı');
    await openPaletteOn(page, row);
    await page.keyboard.type('status');
    await expect(current(page)).toHaveAccessibleName(/^Status…/);
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveValue('');
    await page.keyboard.type(status.name);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeHidden();
    await expect.poll(async () => (await held('statusId'))[0]).toBe(status.id);
    await expect(row).toBeFocused();

    await openPaletteOn(page, row);
    await page.keyboard.type('estimate');
    await expect(current(page)).toHaveAccessibleName(/^Estimate…/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Estimate' })).toBeFocused();
    await page.keyboard.type('2h');
    await page.keyboard.press('Enter');
    await expect.poll(() => held('estimateMinutes')).toEqual([120, null]);

    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, 'Çatı onarımı').focus();
    await page.keyboard.press('Space');
    const other = itemRow(page, 'Işık planı');
    await other.focus();
    await page.keyboard.press('Space');
    await openPaletteOn(page, other);
    await page.keyboard.type('priority');
    await expect(current(page)).toHaveAccessibleName(/^Priority…/);
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveValue('');
    await page.keyboard.type('high');
    await page.keyboard.press('Enter');
    await expect.poll(() => held('priority')).toEqual(['high', 'high']);
    await expect(other).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => held('priority')).toEqual(['none', 'none']);
    // Of two rows the estimate is typed in the palette itself, and given to both.
    await openPaletteOn(page, other);
    await page.keyboard.type('estimate');
    await expect(current(page)).toHaveAccessibleName(/^Estimate…/);
    await page.keyboard.press('Enter');
    await page.keyboard.type('90m');
    await page.keyboard.press('Enter');
    await expect.poll(() => held('estimateMinutes')).toEqual([90, 90]);
  });

  test('on the Board a card whose status is chosen goes to its column with the focus', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Palet panosu');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [first, second] = made.detail.statuses;
    if (first === undefined || second === undefined) throw new Error('no two statuses');
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Çatı onarımı');
    await signIn();
    await page.goto(`${made.path}?view=board`);
    const card = page.locator(`[data-board-card][data-item-id="${item.id}"]`);
    await expect(card).toBeVisible();

    await openPaletteOn(page, card);
    await page.keyboard.type('status');
    await expect(current(page)).toHaveAccessibleName(/^Status…/);
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveValue('');
    await page.keyboard.type(second.name);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeHidden();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (each) => each.id === item.id,
          )?.statusId,
      )
      .toBe(second.id);
    await expect(card).toBeFocused();
  });

  test('an item’s key typed offers Open with its title; Enter opens its panel', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Palet anahtarı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Barkod okuyucu', {
      parentId: plan.id,
    });
    const key = keyOf(made.detail, task);
    // A project whose name holds the same letters, which the server's find answers with: on CI another test's "Palet
    // seçimi-…6" did, for `pam-6`, while the projects source's chunk was still on its way (#1816).
    const decoy = uniqueName(`${key} hazırlık`);
    await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, decoy);
    // The source's chunk is held until the find has answered, so the find's row is drawn first every time.
    let letSourceGo = (): void => undefined;
    const sourceHeld = new Promise<void>((resolve) => {
      letSourceGo = resolve;
    });
    await page.route(/\/assets\/palette-source-[^/]+\.js$/, async (route) => {
      await sourceHeld;
      await route.continue();
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    await page.keyboard.press('ControlOrMeta+k');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(key.toLowerCase());
    await expect(palette(page).getByRole('option', { name: decoy })).toBeVisible();
    letSourceGo();
    // The item the key names leads and is current once the source lands: the find's row did not keep Enter.
    await expect(palette(page).getByRole('group', { name: `Actions for ${key}` })).toBeVisible();
    await expect(current(page)).toHaveAccessibleName(/^Open.*Barkod okuyucu/);
    // The find's own hit for the same item is not offered a second time.
    await expect(palette(page).getByRole('option', { name: /Barkod okuyucu/ })).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`item=${task.id}`));
  });

  test('Move to stage… goes on to the stages: typing narrows, Enter moves on the server; Backspace and Escape step back, then close', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Palet adımı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare] = made.stages;
    if (plan === undefined || prepare === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi', {
      parentId: plan.id,
    });
    const key = keyOf(made.detail, task);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const row = itemRow(page, 'Kira sözleşmesi');
    await openPaletteOn(page, row);
    await page.keyboard.type('stage');
    await expect(current(page)).toHaveAccessibleName(/^Move to stage/);
    await page.keyboard.press('Enter');
    const stages = palette(page).getByRole('listbox', { name: /^Move to stage/ });
    await expect(stages).toBeVisible();
    await expect(palette(page).getByText(key, { exact: true })).toBeVisible();
    await expect(field(page)).toHaveValue('');
    // The stage it is in is said as checked.
    await expect(stages.getByRole('option', { name: /^Plan/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // Backspace on the empty field goes back to the actions, with the query and the action as they were.
    await page.keyboard.press('Backspace');
    await expect(field(page)).toHaveValue('stage');
    await expect(current(page)).toHaveAccessibleName(/^Move to stage/);
    await page.keyboard.press('Enter');
    await page.keyboard.type('prep');
    await expect(current(page)).toHaveAccessibleName(/^Prepare/);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeHidden();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.parentId ?? null,
      )
      .toBe(prepare.id);

    // Escape in the step goes back, a second closes, and the focus is back on the row.
    const moved = itemRow(page, 'Kira sözleşmesi');
    await openPaletteOn(page, moved);
    await page.keyboard.type('stage');
    await page.keyboard.press('Enter');
    await expect(stages).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(stages).toBeHidden();
    await expect(field(page)).toHaveValue('stage');
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(moved).toBeFocused();
  });
});
