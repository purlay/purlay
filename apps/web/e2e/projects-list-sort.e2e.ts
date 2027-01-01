/**
 * The List sorts by up to three columns from its heads (D-432), end to end against the real API:
 *
 * - a click sorts by a column alone, again turns it, a third time is the manual order; Shift+click builds a chain, each sorted
 *   head numbered and the address saying the chain;
 * - from the keyboard, Enter on a focused head sorts and Shift+Enter adds;
 * - a chain saved as a view is stored as `sorts`, and reopens with its heads marked;
 * - on a phone, which draws no head, the options choose one key at a time and name the keys kept after it;
 * - the Sort chain under the Sort menu's foot (kept there by D-457) turns, removes (the middle key too) and adds keys, from the
 *   keyboard on a desk and in a phone's options.
 */
import type { Locator, Page } from '@playwright/test';
import type { SavedView } from '@purlay/types';
import { expect, test } from './fixtures';
import { uniqueName, type ApiClient, type Tenant } from './support';
import { itemRow, makeProject, populate, projectReady } from './projects-world';

test.use({ ownPeople: { per: 'file' } });

const sortOf = (page: Page): string | null => new URL(page.url()).searchParams.get('sort');
const headOf = (page: Page, name: string | RegExp): Locator =>
  page.getByRole('main').getByRole('treegrid').getByRole('columnheader', { name });
/** The titles of the List's item rows, top to bottom. */
const titles = (page: Page): Promise<readonly string[]> =>
  page
    .getByRole('main')
    .locator('[data-item-row]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label') ?? row.textContent));

test.describe('the List’s sorts (D-432)', () => {
  const aProject = async ({
    signIn,
    api,
    tenant,
  }: {
    signIn: () => Promise<void>;
    api: (persona: 'dogancan') => ApiClient;
    tenant: Tenant;
  }): Promise<{ readonly path: string; readonly name: string; readonly projectId: string }> => {
    const owner = api('dogancan');
    const name = uniqueName('Sıralı depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    return { path: made.path, name, projectId: made.detail.id };
  };

  test('a click sorts, again turns, a third time is manual order; Shift+click builds a numbered chain', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);

    await headOf(page, 'Priority').click();
    await expect.poll(() => sortOf(page)).toBe('priority');
    await expect(headOf(page, 'Priority')).toHaveAttribute('aria-sort', 'descending');
    // Most urgent first: the urgent task leads its stage, the low one closes it.
    const urgentFirst = await titles(page);
    expect(urgentFirst.findIndex((title) => title.includes('Raf sistemi'))).toBeLessThan(
      urgentFirst.findIndex((title) => title.includes('Kira sözleşmesi')),
    );
    await expect(
      page.getByRole('status').filter({ hasText: /^Sorted by Priority, descending$/ }),
    ).toHaveCount(1);

    await headOf(page, 'Priority').click();
    await expect.poll(() => sortOf(page)).toBe('priority.asc');
    await expect(headOf(page, 'Priority')).toHaveAttribute('aria-sort', 'ascending');
    await headOf(page, 'Priority').click();
    await expect.poll(() => sortOf(page)).toBeNull();
    await expect(page.getByRole('main').locator('[aria-sort]')).toHaveCount(0);

    await headOf(page, 'Due').click();
    await headOf(page, 'Priority').click({ modifiers: ['Shift'] });
    await expect.poll(() => sortOf(page)).toBe('due.asc,priority.desc');
    const due = headOf(page, 'Due, sorted 1st, ascending');
    const priority = headOf(page, 'Priority, sorted 2nd, descending');
    await expect(due).toHaveAttribute('aria-sort', 'ascending');
    await expect(priority).not.toHaveAttribute('aria-sort');
    await expect(priority).toContainText('2');
    // A reload reads the chain back from the address.
    await page.reload();
    await projectReady(page, name);
    await expect(headOf(page, 'Priority, sorted 2nd, descending')).toBeVisible();
    await expect(itemRow(page, 'Yangın tüpü denetimi')).toBeVisible();
  });

  test('from the keyboard: Enter on a head sorts, Shift+Enter adds, and the focus stays on the head', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    await headOf(page, 'Due').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => sortOf(page)).toBe('due');
    await expect(headOf(page, 'Due')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+Enter');
    await expect.poll(() => sortOf(page)).toBe('due.asc,priority.desc');
    await expect(headOf(page, 'Priority, sorted 2nd, descending')).toBeFocused();
    await page.keyboard.press('Shift+Space');
    await expect.poll(() => sortOf(page)).toBe('due.asc,priority.asc');
  });

  test('the Sort menu from the keyboard: the first key’s direction turned, the chain kept, the focus back on the button', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?sort=due,priority`);
    await projectReady(page, name);
    const button = page.getByRole('main').getByRole('button', { name: /^Sort/ });
    await button.focus();
    await page.keyboard.press('Enter');
    const sort = page.getByRole('menu', { name: /^Sort/ });
    const direction = sort.getByRole('group', { name: 'Direction' });
    // The menu opens on its first choice: Ascending, the first key's direction now.
    await expect(direction.getByRole('menuitemradio', { name: 'Ascending' })).toBeFocused();
    // Each choice is a full row, at least the 32px every control holds to.
    for (const choice of await sort.getByRole('menuitemradio').all()) {
      const box = await choice.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(32);
    }
    await page.keyboard.press('ArrowDown');
    await expect(direction.getByRole('menuitemradio', { name: 'Descending' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => sortOf(page)).toBe('due.desc,priority.desc');
    await expect(sort).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('a chain saved as a view is kept as sorts, and the view reopens with its heads marked', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name, projectId } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?sort=priority,due.desc`);
    await projectReady(page, name);
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && /\/projects\/[^/]+\/views$/.test(response.url()),
    );
    // The standard List changed offers Save as new view… (the views spec §2).
    await page.getByRole('main').getByRole('button', { name: 'Save as new view…' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New view' });
    await dialog.getByRole('textbox', { name: /Name/ }).fill('Acil ve yakın');
    await dialog.getByRole('button', { name: 'Create view' }).click();
    const view = (await (await saved).json()) as SavedView;
    expect(view.definition).toEqual({
      v: 1,
      sorts: [
        { key: 'priority', dir: 'desc' },
        { key: 'due', dir: 'desc' },
      ],
      // A List view always keeps its columns (D-433): the standard order here.
      columns: {
        order: [
          'status',
          'assignee',
          'start',
          'due',
          'priority',
          'estimate',
          'labels',
          'createdBy',
          'editedBy',
          'edited',
        ],
      },
    });
    const stored = await api('dogancan').get<{ views: readonly SavedView[] }>(
      `/api/workspaces/${tenant.workspaceId}/projects/${projectId}/views`,
    );
    expect(stored.views.find((each) => each.id === view.id)?.definition).toEqual(view.definition);

    await page.goto(`${path}?view=${view.id}`);
    await projectReady(page, name);
    await expect(headOf(page, 'Priority, sorted 1st, descending')).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    await expect(headOf(page, 'Due, sorted 2nd, descending')).toBeVisible();
    await expect(page.getByRole('main').getByText('Modified')).toHaveCount(0);
  });

  test('on a phone the options choose one key at a time, and name the keys kept after it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?sort=priority,due`);
    await projectReady(page, name);
    await expect(page.getByRole('main').getByRole('columnheader')).toHaveCount(0);
    const options = page.getByRole('main').getByRole('button', { name: 'Display options' });
    // The one button shows neither the sort nor the grouping, so its description says both (#1872).
    await expect(options).toHaveAccessibleDescription(
      /^Sorted by Priority, descending, then Due, ascending; Group \S/,
    );
    await options.click();
    const menu = page.getByRole('menu', { name: 'Display options' });
    // The key chosen says its direction and the keys kept after it, each with its own (D-432).
    await expect(menu.getByText('Descending, then Due ascending')).toBeVisible();
    const sorting = menu.getByRole('group', { name: 'Sort items in each group' });
    await sorting.getByRole('menuitemradio', { name: 'Item' }).click();
    // Item comes first; the keys it had are kept after it.
    await expect.poll(() => sortOf(page)).toBe('title.asc,priority.desc,due.asc');
  });

  test('the Sort chain under the menu: opened from the keyboard, the middle key turned and removed, a key added at the end', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?sort=due,priority,title`);
    await projectReady(page, name);
    const button = page.getByRole('main').getByRole('button', { name: /^Sort/ });
    await button.focus();
    await page.keyboard.press('Enter');
    const sort = page.getByRole('menu', { name: /^Sort/ });
    await page.keyboard.press('End');
    const fold = sort.getByRole('menuitem', { name: 'Sort chain' });
    await expect(fold).toBeFocused();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    const chain = sort.getByRole('group', { name: 'Sort chain' });
    await expect(chain.getByText('Three sorts at most')).toBeVisible();
    await expect(chain.getByText('Shift+click a column head adds a sort')).toBeVisible();
    // Full, the chain offers no Add a sort.
    await expect(chain.getByRole('menuitem', { name: 'Add a sort' })).toHaveCount(0);
    await expect(fold).toBeFocused();
    // Due, its Remove, then Priority: Enter turns it where it stands, the menu open.
    // Each step is waited for: Radix moves the focus a task after the key (its roving focus), not during it.
    await page.keyboard.press('ArrowDown');
    await expect(chain.getByRole('menuitem', { name: 'Due', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(chain.getByRole('menuitem', { name: 'Remove sort 1, Due' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(chain.getByRole('menuitem', { name: 'Priority', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => sortOf(page)).toBe('due.asc,priority.asc,title.asc');
    await page.keyboard.press('ArrowDown');
    await expect(chain.getByRole('menuitem', { name: 'Remove sort 2, Priority' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => sortOf(page)).toBe('due.asc,title.asc');
    await expect(chain.getByRole('menuitem', { name: 'Remove sort 2, Item' })).toBeFocused();
    // Add a sort is back; its key joins the end, and the menu closes as a key chosen does.
    await chain.getByRole('menuitem', { name: 'Add a sort' }).click();
    await page.getByRole('menuitem', { name: 'Status', exact: true }).click();
    await expect.poll(() => sortOf(page)).toBe('due.asc,title.asc,status.asc');
    await expect(sort).toBeHidden();
    // The heads say the chain the menu made.
    await expect(headOf(page, 'Status, sorted 3rd, ascending')).toBeVisible();
  });

  test('on a phone the Sort chain in the options builds a chain no head can', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?sort=priority`);
    await projectReady(page, name);
    const options = page.getByRole('main').getByRole('button', { name: 'Display options' });
    await options.click();
    const menu = page.getByRole('menu', { name: 'Display options' });
    await menu.getByRole('menuitem', { name: 'Sort chain' }).click();
    const chain = menu.getByRole('group', { name: 'Sort chain' });
    // Opened at the foot of a menu that already scrolls, the chain is brought into view, not left under its edge.
    await expect(chain.getByText('Three sorts at most')).toBeInViewport();
    // No head to Shift+click on a phone: no hint that says so.
    await expect(chain.getByText('Shift+click a column head adds a sort')).toHaveCount(0);
    const remove = chain.getByRole('menuitem', { name: 'Remove sort 1, Priority' });
    const box = await remove.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await chain.getByRole('menuitem', { name: 'Add a sort' }).click();
    await page.getByRole('menuitem', { name: 'Due', exact: true }).click();
    await expect.poll(() => sortOf(page)).toBe('priority.desc,due.asc');
  });
});
