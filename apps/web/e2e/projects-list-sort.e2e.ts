/**
 * The List sorts by up to three columns from its heads (D-432), end to end against the real API:
 *
 * - a click sorts by a column alone, again turns it, a third time is the manual order; Shift+click builds a chain, each sorted
 *   head numbered and the address saying the chain;
 * - from the keyboard, Enter on a focused head sorts and Shift+Enter adds;
 * - a chain saved as a view is stored as `sorts`, and reopens with its heads marked;
 * - on a phone, which draws no head, the options choose one key at a time and name the keys kept after it.
 */
import type { Locator, Page } from '@playwright/test';
import type { SavedView } from '@purlay/types';
import { expect, test } from './fixtures';
import { uniqueName, type ApiClient, type Tenant } from './support';
import { itemRow, makeProject, populate, projectReady } from './projects-world';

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

  test('the Sort popover from the keyboard: a field changed keeps the focus, Remove hands it on, nothing falls to the page', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?sort=due,priority`);
    await projectReady(page, name);
    await page.getByRole('main').getByRole('button', { name: /^Sort/ }).focus();
    await page.keyboard.press('Enter');
    const sort = page.getByRole('dialog', { name: 'Sort items in each group' });
    const field = sort.getByRole('combobox', { name: 'Field of sort 2' });
    await expect(sort.getByRole('combobox', { name: 'Field of sort 1' })).toBeFocused();
    // Each direction is a target of its own, at least the 32px square every control holds to.
    for (const way of await sort.getByRole('button', { name: /^(Ascending|Descending)$/ }).all()) {
      const box = await way.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(32);
      expect(box?.height).toBeGreaterThanOrEqual(32);
    }
    await field.focus();
    await field.selectOption('status');
    await expect.poll(() => sortOf(page)).toBe('due.asc,status.asc');
    await expect(field).toBeFocused();
    await sort.getByRole('button', { name: 'Remove sort 1' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => sortOf(page)).toBe('status');
    await expect(sort.getByRole('button', { name: 'Remove sort 1' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => sortOf(page)).toBeNull();
    await expect(sort.getByRole('button', { name: 'Add a sort' })).toBeFocused();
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
    await options.click();
    const menu = page.getByRole('menu', { name: 'Display options' });
    // The key chosen says its direction and the keys kept after it, each with its own (D-432).
    await expect(menu.getByText('Descending, then Due ascending')).toBeVisible();
    const sorting = menu.getByRole('group', { name: 'Sort items in each group' });
    await sorting.getByRole('menuitemradio', { name: 'Item' }).click();
    // Item comes first; the keys it had are kept after it.
    await expect.poll(() => sortOf(page)).toBe('title.asc,priority.desc,due.asc');
  });
});
