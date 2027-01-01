/**
 * The List's columns from one model (D-433), end to end against the real API:
 *
 * - Fields shows, hides and moves a column (a click, Alt+↓), the head and the rows follow, the address keeps it and a reload
 *   reads it back;
 * - a view saved with its columns is stored as `columns` and reopens as itself, for its maker and, shared, for another person;
 * - narrower than its columns, the List scrolls sideways with Item pinned at no more than 40 % of the frame (720 px wide);
 * - at 1180 New item keeps the toolbar's line; on a phone the List has no head and no Fields.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type SavedView } from '@purlay/types';
import { expect, test } from './fixtures';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';
import { makeProject, populate, projectReady } from './projects-world';

test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const heads = (page: Page): Promise<readonly string[]> =>
  page.getByRole('main').getByRole('treegrid').getByRole('columnheader').allTextContents();
const colsOf = (page: Page): string | null => new URL(page.url()).searchParams.get('cols');
const fieldsOf = (page: Page): Locator => page.getByRole('dialog', { name: 'The List’s columns' });

test.describe('the List’s columns (D-433)', () => {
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
    const name = uniqueName('Sütunlu depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    return { path: made.path, name, projectId: made.detail.id };
  };

  test('Fields shows, hides and moves a column; the head follows, and a reload reads it back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    expect(await heads(page)).toEqual([
      '',
      'Item',
      'Status',
      'Assignee',
      'Due',
      'Priority',
      'Estimate',
    ]);

    const button = page.getByRole('main').getByRole('button', { name: 'Fields 5 of 10 shown' });
    await button.click();
    const fields = fieldsOf(page);
    await fields.getByRole('checkbox', { name: 'Start' }).click();
    await fields.getByRole('checkbox', { name: 'Priority' }).click();
    await expect(fields.getByRole('checkbox', { name: 'Start' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // Alt+↓ moves Status a place, the focus staying on its box.
    await fields.getByRole('checkbox', { name: 'Status' }).focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(fields.getByRole('checkbox', { name: 'Status' })).toBeFocused();
    await expect(fields.getByRole('status')).toHaveText('Status moved to place 3');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('main').getByRole('button', { name: /^Fields/ })).toBeFocused();
    expect(colsOf(page)).toBe('assignee,status,start,due,estimate');
    expect(await heads(page)).toEqual([
      '',
      'Item',
      'Assignee',
      'Status',
      'Start',
      'Due',
      'Estimate',
    ]);
    await expect(page.getByRole('main').getByRole('treegrid')).toHaveAttribute(
      'aria-colcount',
      '7',
    );

    await page.reload();
    await projectReady(page, name);
    expect(await heads(page)).toEqual([
      '',
      'Item',
      'Assignee',
      'Status',
      'Start',
      'Due',
      'Estimate',
    ]);
  });

  test('a view saved with its columns is kept as columns, and opens as itself for another person', async ({
    page,
    signIn,
    api,
    tenant,
    asPerson,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name, projectId } = await aProject({ signIn, api, tenant });
    await page.goto(`${path}?cols=due,status,createdBy&w=due.120`);
    await projectReady(page, name);
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && /\/projects\/[^/]+\/views$/.test(response.url()),
    );
    await page.getByRole('main').getByRole('button', { name: 'Save as new view…' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New view' });
    await dialog.getByRole('textbox', { name: /Name/ }).fill('Tarihe göre');
    await dialog.getByRole('button', { name: 'Create view' }).click();
    const view = (await (await saved).json()) as SavedView;
    expect(view.definition.columns).toEqual({
      // The shown columns take the places the shown ones had; a hidden one keeps its own (D-433).
      order: [
        'due',
        'assignee',
        'start',
        'status',
        'priority',
        'estimate',
        'labels',
        'createdBy',
        'editedBy',
        'edited',
      ],
      widths: { due: 120 },
    });
    const stored = await api('dogancan').get<{ views: readonly SavedView[] }>(
      `/api/workspaces/${tenant.workspaceId}/projects/${projectId}/views`,
    );
    expect(stored.views.find((each) => each.id === view.id)?.definition).toEqual(view.definition);

    await page.goto(`${path}?view=${view.id}`);
    await projectReady(page, name);
    expect(await heads(page)).toEqual(['', 'Item', 'Due', 'Status', 'Created by']);
    await expect(page.getByRole('main').getByText('Modified')).toHaveCount(0);

    // Shared, another person opens a view kept with columns as it was saved.
    const shared = await api('dogancan').post<SavedView>(
      `/api/workspaces/${tenant.workspaceId}/projects/${projectId}/views`,
      {
        id: messageId(wallClock()),
        name: 'Ortak sütunlar',
        kind: 'list',
        visibility: 'shared',
        definition: view.definition,
      },
    );
    const alice = await asPerson('alice');
    await alice.setViewportSize({ width: 1440, height: 900 });
    await alice.goto(`${path}?view=${shared.id}`);
    await projectReady(alice, name);
    expect(await heads(alice)).toEqual(['', 'Item', 'Due', 'Status', 'Created by']);
    await expect(alice.getByRole('main').getByText('Modified')).toHaveCount(0);
  });

  test('narrower than its columns the List scrolls sideways, Item pinned at no more than 40 % of the frame', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    // A 1440 window's width at 200 % zoom. Its height (450) leaves the rows no room under the head and toolbar, the screen's
    // layout before this change too; that is its own issue, so the width is measured at a desk's height here.
    await page.setViewportSize({ width: 720, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    const frame = page.locator('[data-list-frame]');
    await expect(frame).toHaveAttribute('data-pinned', '');
    const grid = page.getByRole('main').getByRole('treegrid');
    await grid.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    const item = grid.locator('[data-item-row] [role="gridcell"][aria-colindex="2"]').first();
    await expect(item).toBeInViewport();
    const [frameBox, itemBox] = await Promise.all([frame.boundingBox(), item.boundingBox()]);
    if (frameBox === null || itemBox === null) throw new Error('the List is not drawn');
    expect(itemBox.width).toBeLessThanOrEqual(frameBox.width * 0.4);
    // Still at the frame's left edge, after the 36 px box, however far the rows went.
    expect(Math.abs(itemBox.x - (frameBox.x + 36))).toBeLessThanOrEqual(1);
    await expect(grid).toHaveAttribute('data-scrolled-x', '');
  });

  test('a head the keys reach is scrolled whole into sight, clear of the pinned Item, both ways and to either end', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 720, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(
      `${path}?cols=status,assignee,start,due,priority,estimate,createdBy,editedBy,edited`,
    );
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    await expect(page.locator('[data-list-frame]')).toHaveAttribute('data-pinned', '');
    /** How much of the focused head shows between the pinned Item's edge and the grid's right edge, as a share of its width. */
    const shownShare = (): Promise<number> =>
      grid.evaluate((element) => {
        const head = document.activeElement;
        if (!(head instanceof HTMLElement) || head.dataset['headCell'] === undefined) return -1;
        const item = element.querySelector('[role="columnheader"][aria-colindex="2"]');
        const box = head.getBoundingClientRect();
        const frame = element.getBoundingClientRect();
        // The box's head is its checkbox, inside the header that carries the place.
        const place = (head.closest('[role="columnheader"]') ?? head).getAttribute('aria-colindex');
        // Item and the box are pinned: a head past them is seen from Item's right edge on.
        const left =
          place === '1' || place === '2'
            ? frame.left
            : (item?.getBoundingClientRect().right ?? frame.left);
        const seen = Math.min(box.right, frame.right) - Math.max(box.left, left);
        return Math.max(0, seen) / box.width;
      });
    await grid.locator('[aria-rowindex="2"]').focus();
    await page.keyboard.press('ArrowUp');
    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press('ArrowRight');
      expect(await shownShare()).toBeGreaterThanOrEqual(0.99);
    }
    await page.keyboard.press('Home');
    expect(await shownShare()).toBeGreaterThanOrEqual(0.99);
    await page.keyboard.press('End');
    expect(await shownShare()).toBeGreaterThanOrEqual(0.99);
    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press('ArrowLeft');
      expect(await shownShare()).toBeGreaterThanOrEqual(0.99);
    }
  });

  test('a fade at the right edge says more columns lie past it, and a shadow by the pinned Item says some went under it @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(
      `${path}?cols=status,assignee,start,due,priority,estimate,createdBy,editedBy,edited`,
    );
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    const more = page.locator('[data-edge-cue="more"]');
    const under = page.locator('[data-edge-cue="under"]');
    await expect(more).toHaveCSS('opacity', '1');
    // The columns fade into the table's surface in both themes: a shadow cast on the dark page says nothing (scan 0.19, LATER-2).
    await expect(more).toHaveCSS('background-image', /linear-gradient/);
    await expect(more).toHaveCSS('box-shadow', 'none');
    await expect(under).toHaveCSS('opacity', '0');
    await grid.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    await expect(more).toHaveCSS('opacity', '0');
    await expect(under).toHaveCSS('opacity', '1');
    // The standard List fits a desk window: no cue at all.
    await page.goto(path);
    await projectReady(page, name);
    await expect(more).toHaveCSS('opacity', '0');
  });

  test('a row is dragged by its grip to before or after another, and moved by single presses (D-545)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Fields/ })
      .click();
    const fields = fieldsOf(page);
    const grip = (column: string): Locator =>
      fields.getByRole('button', { name: `Move ${column}` });
    const row = (column: string): Locator =>
      fields.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: column }) });

    // A real drag from the grip, a button inside the row that is carried: it starts the drag and opens no menu.
    await grip('Due').dragTo(row('Status'), { targetPosition: { x: 100, y: 4 } });
    await expect.poll(() => colsOf(page)).toBe('due,status,assignee,priority,estimate');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await grip('Due').dragTo(row('Estimate'), { targetPosition: { x: 100, y: 32 } });
    await expect.poll(() => colsOf(page)).toBe('status,assignee,priority,estimate,due');

    await grip('Due').click();
    await page.getByRole('menuitem', { name: 'Move up' }).click();
    await expect.poll(() => colsOf(page)).toBe('status,assignee,priority,due,estimate');
    await expect(grip('Due')).toBeFocused();
    await expect(fields.getByRole('status')).toHaveText('Due moved to place 5');
  });

  test('at 1180 New item keeps the toolbar’s line, the density in Fields; a phone has no head and no Fields', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1180, height: 800 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    const main = page.getByRole('main');
    const search = await main.getByRole('searchbox').boundingBox();
    const newItem = await main.getByRole('button', { name: 'New item', exact: true }).boundingBox();
    expect(Math.abs((search?.y ?? 0) - (newItem?.y ?? 99))).toBeLessThanOrEqual(1);
    await expect(main.getByRole('group', { name: 'Row density' })).toBeHidden();
    await main.getByRole('button', { name: /^Fields/ }).click();
    await expect(fieldsOf(page).getByRole('group', { name: 'Row density' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(main.getByRole('columnheader')).toHaveCount(0);
    await expect(main.getByRole('button', { name: /^Fields/ })).toBeHidden();
  });

  test('Fields keeps its foot in sight and every box whole, and says a cut name whole to the keys (D-545)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const long = 'Sözleşmeyi onaylayacak kişinin soyadı';
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name, projectId } = await aProject({ signIn, api, tenant });
    await api('dogancan').post(
      `/api/workspaces/${tenant.workspaceId}/projects/${projectId}/fields`,
      { id: messageId(wallClock()), name: long, kind: 'person' },
    );
    await page.goto(path);
    await projectReady(page, name);
    const button = page.getByRole('main').getByRole('button', { name: /^Fields/ });
    const fields = fieldsOf(page);
    const reset = fields.getByRole('button', { name: 'Show the default fields' });
    const edgeOf = async (locator: Locator): Promise<number> => {
      const box = await locator.boundingBox();
      return box === null ? Number.NaN : box.y + box.height;
    };
    // A desk's window, then the same at 200 % zoom and a low one: the foot on the window's edge, rows to see above it.
    for (const size of [
      { width: 1440, height: 900 },
      { width: 720, height: 450 },
      { width: 1440, height: 390 },
    ]) {
      await page.setViewportSize(size);
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(reset).toBeInViewport({ ratio: 1 });
      expect((await edgeOf(fields)) - (await edgeOf(reset))).toBeLessThan(8);
      const above = await fields.evaluate((each) => {
        const foot = each.querySelector('[data-fields-foot]');
        return foot === null
          ? 0
          : foot.getBoundingClientRect().top - each.getBoundingClientRect().top;
      });
      // Three rows at the least.
      expect(above).toBeGreaterThanOrEqual(108);
      const widths = await fields
        .getByRole('checkbox')
        .evaluateAll((boxes) => boxes.map((box) => box.getBoundingClientRect().width));
      expect(new Set(widths).size).toBe(1);
      // The keys bring a row below the fold into view above the foot, and its cut name is said whole after the scroll.
      const box = fields.getByRole('checkbox', { name: long });
      for (let step = 0; step < 40; step++) {
        if (await box.evaluate((each) => each === document.activeElement)) break;
        await page.keyboard.press('Tab');
      }
      await expect(box).toBeFocused();
      const foot = await fields.locator('[data-fields-foot]').boundingBox();
      expect(await edgeOf(box)).toBeLessThanOrEqual(foot?.y ?? 0);
      await expect(page.getByRole('tooltip')).toHaveText(long);
      // Still there once the scroll has been heard, not a tip on its way out.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      await expect(page.getByRole('tooltip')).toHaveText(long);
      await page.keyboard.press('Escape');
      await expect(fields).toHaveCount(0);
      await expect(page.getByRole('tooltip')).toHaveCount(0);
    }
  });

  test('one Escape closes Fields also with the tip of its focused control open', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    // Tall enough that the window holds all of itself: Radix closes a tip when what holds its control scrolls, so a
    // window that scrolled the focused control into view took the tip away a frame after opening it.
    await page.setViewportSize({ width: 1180, height: 1000 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Fields/ })
      .focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(() => fieldsOf(page).evaluate((each) => each.scrollHeight - each.clientHeight))
      .toBe(0);
    const density = fieldsOf(page).getByRole('group', { name: 'Row density' });
    // The keys, not `focus()`: the tip is for the keyboard's focus (#1874).
    for (let step = 0; step < 40; step++) {
      if (await density.evaluate((each) => each.contains(document.activeElement))) break;
      await page.keyboard.press('Tab');
    }
    // The tips the walk passed may still be fading out beside it.
    await expect(page.locator('[role="tooltip"]:not([data-state="closed"])')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(fieldsOf(page)).toHaveCount(0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
});
