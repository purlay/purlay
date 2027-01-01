/**
 * An item's context menu, end to end (D-417): a right click on a List row opens the item's menu at the pointer, inside the
 * window even at its corner; Copy ID puts the item's key on the clipboard; Assign to me and a card's status are held against
 * the server's snapshot; a Timeline bar has the same menu; and the keyboard opens it with Shift+F10, walks it with the arrows and
 * gets the focus back on the row with Escape.
 *
 * Each test makes its own project through the API. The clipboard is read back only in Chromium, which grants it.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  addItem,
  chooseView,
  itemRow,
  keyOf,
  makeProject,
  projectReady,
  snapshotOf,
  pinToday,
} from './projects-world';
import { chooseInSubmenu, isNarrow, uniqueName } from './support';

test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

/** The box of what `locator` matches, or the test fails there. */
const boxOf = async (
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('not laid out');
  return box;
};

test.describe('an item’s context menu', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'a right click is a desk’s; a phone keeps its hold (D-415)');
  });

  test('a right click on a row opens its menu at the pointer; Copy ID copies the key; Assign to me is the server’s', async ({
    page,
    context,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const chromium = test.info().project.name.startsWith('chromium');
    if (chromium) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const owner = api('dogancan');
    const name = uniqueName('Sağ tık');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Çatı ölçüsü al', {
      parentId: plan.id,
    });
    const key = keyOf(made.detail, task);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const row = itemRow(page, 'Çatı ölçüsü al');
    await row.scrollIntoViewIfNeeded();
    const rowBox = await boxOf(row);
    const at = { x: rowBox.x + 240, y: rowBox.y + rowBox.height / 2 };
    await page.mouse.click(at.x, at.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: `More for ${key}` });
    await expect(menu).toBeVisible();
    // It opens where the pointer is, not at the row's ⋯.
    const menuBox = await boxOf(menu);
    expect(Math.abs(menuBox.x - at.x)).toBeLessThan(12);
    // Below the pointer, or above it where the window has no room below.
    const gap = Math.min(Math.abs(menuBox.y - at.y), Math.abs(at.y - (menuBox.y + menuBox.height)));
    expect(gap).toBeLessThan(8);
    await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
    await chooseInSubmenu(page, 'Copy ID');
    await expect(toasts(page).getByText(`Copied ${key}`)).toBeVisible();
    if (chromium)
      expect(await page.evaluate(async () => await navigator.clipboard.readText())).toBe(key);

    // A real browser takes the words as a promise, given before the item is read (D-524).
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
    await chooseInSubmenu(page, 'Copy as Markdown');
    await expect(toasts(page).getByText(`Copied ${key} as Markdown`)).toBeVisible();
    if (chromium)
      expect(await page.evaluate(async () => await navigator.clipboard.readText())).toBe(
        `# ${key} Çatı ölçüsü al`,
      );

    await page.mouse.click(at.x, at.y, { button: 'right' });
    await menu.getByRole('menuitem', { name: /^Assign to me/ }).click();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.assigneeId ?? null,
      )
      .not.toBeNull();
    await expect(row).toBeFocused();

    // The copy is drawn right after the item, above what stood after it.
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await menu.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(toasts(page).getByText(`made from ${key}`)).toBeVisible();
    await expect(page.locator('[data-item-id]').filter({ hasText: 'Çatı ölçüsü al' })).toHaveCount(
      2,
    );

    // Taken back, what offered to open the copy goes with it.
    await toasts(page).getByRole('button', { name: 'Undo' }).last().click();
    await expect(toasts(page).getByText(/^Undone: copy /)).toBeVisible();
    await expect(toasts(page).getByRole('button', { name: 'Open' })).toHaveCount(0);
    await expect(page.locator('[data-item-id]').filter({ hasText: 'Çatı ölçüsü al' })).toHaveCount(
      1,
    );
  });

  test('at the window’s corner it stays inside the window; a card and a Timeline bar open the same menu', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Köşe menüsü');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const today = await pinToday(page);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kapı kolu değişimi', {
      parentId: plan.id,
      startsOn: today,
      dueOn: today,
    });
    const key = keyOf(made.detail, task);
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'Pencere ölçüsü', {
      parentId: plan.id,
    });
    const otherKey = keyOf(made.detail, second);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const viewport = page.viewportSize();
    if (viewport === null) throw new Error('no viewport');
    const row = itemRow(page, 'Kapı kolu değişimi');
    await row.scrollIntoViewIfNeeded();
    const rowBox = await boxOf(row);
    // At the row's right end, near the window's edge: the menu turns back inside rather than running off it.
    await page.mouse.click(rowBox.x + rowBox.width - 4, rowBox.y + rowBox.height / 2, {
      button: 'right',
    });
    const menu = page.getByRole('menu', { name: `More for ${key}` });
    await expect(menu).toBeVisible();
    const menuBox = await boxOf(menu);
    expect(menuBox.x).toBeGreaterThanOrEqual(0);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(viewport.width);
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(viewport.height);
    // A right click on another item, the menu still open, opens that item's menu in its place.
    const other = itemRow(page, 'Pencere ölçüsü');
    const otherBox = await boxOf(other);
    await page.mouse.click(otherBox.x + 240, otherBox.y + otherBox.height / 2, { button: 'right' });
    await expect(page.getByRole('menu', { name: `More for ${otherKey}` })).toBeVisible();
    await expect(menu).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    await page.goto(`${made.path}?view=board`);
    const card = page.locator('[data-board-card]', { hasText: 'Kapı kolu değişimi' });
    await card.click({ button: 'right' });
    const cardMenu = page.getByRole('menu', { name: `More for ${key}` });
    await cardMenu.getByRole('menuitemradio', { name: /^In progress/ }).click();
    const inProgress = made.detail.statuses.find((each) => each.name === 'In progress');
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.statusId,
      )
      .toBe(inProgress?.id);

    await page.goto(`${made.path}?view=timeline`);
    const bar = page.locator(`[data-timeline-row][data-item-id="${task.id}"] [data-timeline-bar]`);
    await expect(bar).toBeVisible();
    await bar.click({ button: 'right' });
    const barMenu = page.getByRole('menu', { name: `More for ${key}` });
    await expect(barMenu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
    await expect(barMenu.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('opened at the middle of a window it is seen whole: at the pointer, by the keys, from a row’s More and on a card (D-529)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    // Low enough that no side of a row or a card has the room.
    await page.setViewportSize({ width: 1280, height: 720 });
    const owner = api('dogancan');
    const name = uniqueName('Uzun menü');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const parentId = made.stages[0]?.id;
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Işık ölçüsü', {
      parentId,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Vida', { parentId: task.id });
    const key = keyOf(made.detail, task);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const menu = page.getByRole('menu', { name: `More for ${key}` });
    const seenWhole = async (opened: string): Promise<void> => {
      await expect(menu, opened).toBeVisible();
      const hidden = await menu.evaluate((node) => node.scrollHeight - node.clientHeight);
      expect(hidden, `${opened}: nothing of it is scrolled out of sight`).toBe(0);
      await expect(menu.getByRole('menuitem', { name: 'Open' }), opened).toBeInViewport({
        ratio: 1,
      });
      await expect(menu.getByRole('menuitem', { name: 'Delete' }), opened).toBeInViewport({
        ratio: 1,
      });
      // The press that opened it ended on none of its entries.
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    };
    const row = itemRow(page, 'Işık ölçüsü');
    const box = await boxOf(row);
    await page.mouse.click(box.x + 300, box.y + box.height / 2, { button: 'right' });
    await seenWhole('at the pointer');
    await row.focus();
    await page.keyboard.press('Shift+F10');
    await seenWhole('by the keys');
    await row.hover();
    await row.getByRole('button', { name: 'More' }).click();
    await seenWhole('from More');
    await page.goto(`${made.path}?view=board`);
    await page.locator('[data-board-card]', { hasText: 'Işık ölçüsü' }).click({ button: 'right' });
    await seenWhole('on a card');
  });

  test('the keyboard: Shift+F10 on a row opens it, the arrows walk it, Escape gives the row back its focus', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Klavye menüsü');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare] = made.stages;
    if (plan === undefined || prepare === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Işık planı', {
      parentId: plan.id,
    });
    const key = keyOf(made.detail, task);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Işık planı');
    await row.focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: `More for ${key}` });
    await expect(menu).toBeVisible();
    // By the row it was asked from: under it, above it, or over its start where neither has the room (D-529).
    const rowBox = await boxOf(row);
    const menuBox = await boxOf(menu);
    expect(menuBox.y).toBeLessThanOrEqual(rowBox.y + rowBox.height + 5);
    expect(menuBox.y + menuBox.height).toBeGreaterThanOrEqual(rowBox.y - 5);
    expect(Math.abs(menuBox.x - rowBox.x)).toBeLessThan(2);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(row).toBeFocused();

    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeVisible();
    // A letter jumps to the first entry it starts, as in any menu.
    await page.keyboard.press('c');
    await expect(menu.getByRole('menuitem', { name: /^Change due date/ })).toBeFocused();
    // The arrows walk it to Move to stage…, one entry a press. The menu moves the focus a task after the key (Radix's roving
    // focus defers it), so each step is waited for before the next press: a press made on a stale read of the focus walked past
    // the entry to Delete (#1834).
    const move = menu.getByRole('menuitem', { name: 'Move to stage…' });
    // Whatever stands between the two, by its name.
    const names = await menu.getByRole('menuitem').allTextContents();
    const from = names.findIndex((name) => name.startsWith('Change due date'));
    const to = names.indexOf('Move to stage…');
    expect(to).toBeGreaterThan(from);
    for (const name of names.slice(from + 1, to + 1)) {
      await page.keyboard.press('ArrowDown');
      await expect(menu.getByRole('menuitem').filter({ hasText: name })).toBeFocused();
    }
    await expect(move).toBeFocused();
    await page.keyboard.press('Enter');
    const places = page.getByRole('listbox', { name: 'Move to stage…' });
    await expect(places).toBeVisible();
    await page.keyboard.type('Prep');
    await page.keyboard.press('Enter');
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.parentId,
      )
      .toBe(prepare.id);
  });

  test('with the menu open, a press elsewhere is what it presses: a field keeps the focus and its keys, another row opens', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Dışarı tık');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Boya rengi seç', {
      parentId: plan.id,
    });
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'Halı ölçüsü', {
      parentId: plan.id,
    });
    // Enough rows below that the page scrolls under a 120px wheel at any row height: the scroll step needs something to scroll.
    for (let at = 1; at <= 16; at++)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Dolgu ${String(at)}`, {
        parentId: plan.id,
      });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Boya rengi seç');
    await row.scrollIntoViewIfNeeded();
    let rowBox = await boxOf(row);
    const menu = page.getByRole('menu', { name: `More for ${keyOf(made.detail, first)}` });

    // A press in the search field closes the menu and leaves the focus there: the item does not take it back.
    await page.mouse.click(rowBox.x + 240, rowBox.y + rowBox.height / 2, { button: 'right' });
    await expect(menu).toBeVisible();
    const search = page.getByRole('main').getByRole('searchbox', { name: 'Search items' });
    await search.click();
    await expect(menu).toBeHidden();
    await expect(search).toBeFocused();
    await page.keyboard.type('2');
    await expect(search).toHaveValue('2');
    // A number on the row would have set its status: nothing changed.
    const before = (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
      (item) => item.id === first.id,
    );
    expect(before?.statusId).toBe(first.statusId);
    await search.fill('');

    // The page scrolled under the menu closes it, rather than leaving it beside nothing.
    await page.mouse.click(rowBox.x + 240, rowBox.y + rowBox.height / 2, { button: 'right' });
    await expect(menu).toBeVisible();
    await page.mouse.move(rowBox.x + 120, rowBox.y + rowBox.height / 2);
    await page.mouse.wheel(0, 120);
    await expect(menu).toBeHidden();
    // The page moved under the wheel: the row is brought to the middle, clear of the sticky head, and read where it is now.
    await row.evaluate((element) => {
      element.scrollIntoView({ block: 'center' });
    });
    rowBox = await boxOf(row);

    // A press on another row closes the menu and opens that row's item.
    await page.mouse.click(rowBox.x + 240, rowBox.y + rowBox.height / 2, { button: 'right' });
    await expect(menu).toBeVisible();
    const other = itemRow(page, 'Halı ölçüsü');
    // Left of the menu, which hangs over the rows below the one it is for.
    const otherBox = await boxOf(other);
    await page.mouse.click(otherBox.x + 130, otherBox.y + otherBox.height / 2);
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`item=${second.id}`));
    await expect(row).not.toBeFocused();
  });

  test('a scroll that was over before the menu opened does not close it; one that moves its row does (#1852)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Geç kaydırma');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Boya rengi seç', {
      parentId: plan.id,
    });
    // Enough rows below that the list has something to scroll at any row height.
    for (let at = 1; at <= 16; at++)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Dolgu ${String(at)}`, {
        parentId: plan.id,
      });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Boya rengi seç');
    const menu = page.getByRole('menu', { name: `More for ${keyOf(made.detail, first)}` });
    await row.focus();
    // A browser tells a scroll at its next frame, so the page moved and the menu asked for within one frame are told in the
    // other order: the menu opens where the row is, and then hears of the scroll that brought the row there.
    const told = await row.evaluate(async (element) => {
      let scrolls = 0;
      const count = (): void => {
        scrolls += 1;
      };
      window.addEventListener('scroll', count, { capture: true });
      element.scrollIntoView({ block: 'end' });
      element.scrollIntoView({ block: 'start' });
      element.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'F10',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      const before = scrolls;
      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });
      window.removeEventListener('scroll', count, { capture: true });
      return { before, after: scrolls };
    });
    expect(told.before).toBe(0);
    expect(told.after).toBeGreaterThan(0);
    await expect(menu).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();

    await row.evaluate((element) => {
      element.scrollIntoView({ block: 'center' });
    });
    await expect(menu).toBeHidden();
  });

  test('an item someone else deletes while its menu is open: the menu goes, the focus to the next row, said as removed (#1812)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    // The second person: the project's lead, who makes the item and so may delete it.
    const lead = api('alice');
    const name = uniqueName('Silinen iş');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.alice,
    });
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const doomed = await addItem(lead, tenant.workspaceId, made.detail.id, 'Çatı ölçüsü al', {
      parentId: plan.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Işık planı çiz', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    // Keyboard only: the row focused, its menu opened with Shift+F10, an entry reached by the arrows.
    const row = itemRow(page, 'Çatı ölçüsü al');
    await row.focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: `More for ${keyOf(made.detail, doomed)}` });
    await expect(menu).toBeVisible();
    await page.keyboard.press('ArrowDown');

    await lead.del(`/api/workspaces/${tenant.workspaceId}/work-items/${doomed.id}`);
    // The screen reads the project again as it does when the window takes the focus back.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await expect(row).toHaveCount(0);
    await expect(menu).toBeHidden();
    await expect(itemRow(page, 'Işık planı çiz')).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    await expect(
      page.getByRole('main').locator('[role="status"]', { hasText: 'That item was removed' }),
    ).toHaveCount(1);
    // The keys carry on from the row the focus is on: its menu opens.
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu', { name: /^More for / })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(itemRow(page, 'Işık planı çiz')).toBeFocused();
  });

  test('the row in focus, no menu open, someone else deletes is said by its key; the person’s own delete is not said again (#1861) @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    // The person signed in leads the project, so may delete there; the second makes the item, so may delete that.
    const owner = api('dogancan');
    const other = api('alice');
    const name = uniqueName('Odaktaki iş');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const under = { parentId: plan.id };
    const theirs = await addItem(
      other,
      tenant.workspaceId,
      made.detail.id,
      'Çatı ölçüsü al',
      under,
    );
    const own = await addItem(owner, tenant.workspaceId, made.detail.id, 'Işık planı çiz', under);
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Zemin seç', under);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const said = (key: string): Locator =>
      page.getByRole('main').locator('[role="status"]', { hasText: `${key} was removed` });

    await itemRow(page, 'Çatı ölçüsü al').focus();
    await other.del(`/api/workspaces/${tenant.workspaceId}/work-items/${theirs.id}`);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await expect(itemRow(page, 'Çatı ölçüsü al')).toHaveCount(0);
    await expect(itemRow(page, 'Işık planı çiz')).toBeFocused();
    await expect(said(keyOf(made.detail, theirs))).toHaveCount(1);
    await expectNoAxe();

    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(itemRow(page, 'Işık planı çiz')).toHaveCount(0);
    await expect(itemRow(page, 'Zemin seç')).toBeFocused();
    await expect(toasts(page)).toContainText('Moved to the trash');
    await expect(said(keyOf(made.detail, own))).toHaveCount(0);
  });

  test('a Board card someone else deletes while its menu is open: the focus goes to the card left in its column (#1812)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const lead = api('alice');
    const name = uniqueName('Silinen kart');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.alice,
    });
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Zemin seç', { parentId: plan.id });
    const doomed = await addItem(lead, tenant.workspaceId, made.detail.id, 'Dolap ölç', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await chooseView(page, 'Board');
    const card = page.getByRole('listitem', { name: /Dolap ölç/ });
    await card.focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: `More for ${keyOf(made.detail, doomed)}` });
    await expect(menu).toBeVisible();

    await lead.del(`/api/workspaces/${tenant.workspaceId}/work-items/${doomed.id}`);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await expect(card).toHaveCount(0);
    await expect(menu).toBeHidden();
    await expect(page.getByRole('listitem', { name: /Zemin seç/ })).toBeFocused();
    await expect(
      page.getByRole('main').locator('[role="status"]', { hasText: 'That item was removed' }),
    ).toHaveCount(1);
  });
});
