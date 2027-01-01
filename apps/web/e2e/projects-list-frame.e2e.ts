/**
 * The table's frame is as tall as what it holds (D-449): the List's frame ends under its totals when its rows are few or none,
 * and fills the room under the toolbar, scrolling inside, only once they are more than that room; My work's frame does the
 * same. A chosen row's bar opens its own room in a short List rather than lying over its rows. At a desk and on a phone.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { shellReady, uniqueName, type ApiClient, type Tenant } from './support';
import { addItem, makeProject, projectReady } from './projects-world';

test.use({ ownPeople: { per: 'file' } });

/** Where the frame round a grid stands, against what its scroller holds and the room it is given. */
interface FrameMeasure {
  /** The frame's bottom edge. */
  readonly frameBottom: number;
  /** The lowest bottom of anything the scroller holds (the head, the rows, the totals), as drawn. */
  readonly contentBottom: number;
  /** The bottom of the room the view is given under the toolbar. */
  readonly roomBottom: number;
  readonly scrolls: boolean;
}

const measure = (grid: Locator): Promise<FrameMeasure> =>
  grid.evaluate((scroller) => {
    // The grid's scroller sits in the list's box, which sits in the frame.
    const frame = scroller.parentElement?.parentElement;
    const room = scroller.closest('[data-view-content]') ?? scroller.closest('[data-screen]');
    if (frame === null || frame === undefined || room === null) throw new Error('no frame');
    const bottoms = [...scroller.children].map((child) => child.getBoundingClientRect().bottom);
    return {
      frameBottom: frame.getBoundingClientRect().bottom,
      contentBottom: Math.max(...bottoms),
      roomBottom: room.getBoundingClientRect().bottom,
      scrolls: scroller.scrollHeight > scroller.clientHeight,
    };
  });

/** The frame ends under what it holds: one hairline below it, never the page's foot away. */
const expectFitted = (at: FrameMeasure): void => {
  expect(at.scrolls).toBe(false);
  expect(at.frameBottom - at.contentBottom).toBeGreaterThanOrEqual(0);
  expect(at.frameBottom - at.contentBottom).toBeLessThanOrEqual(2);
  expect(at.roomBottom - at.frameBottom).toBeGreaterThan(100);
};

const listGrid = (page: Page): Locator => page.getByRole('main').getByRole('treegrid');

const aSimpleList = async (
  owner: ApiClient,
  tenant: Tenant,
  name: string,
  count: number,
): Promise<string> => {
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'simple-list',
  });
  for (let at = 1; at <= count; at += 1)
    await addItem(owner, tenant.workspaceId, made.detail.id, `Kalem ${String(at)} — Iğdır`);
  return made.path;
};

test.describe('the table’s frame follows its content (D-449)', () => {
  test('a List of a few rows ends under its totals, and a long one fills the room and scrolls inside it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = api('dogancan');
    const few = uniqueName('Az kalem');
    const fewPath = await aSimpleList(owner, tenant, few, 3);
    const many = uniqueName('Çok kalem');
    const manyPath = await aSimpleList(owner, tenant, many, 30);
    await signIn();

    await page.goto(fewPath);
    await projectReady(page, few);
    expectFitted(await measure(listGrid(page)));
    // Grouped, it is the groups' headings and rows, and still no taller.
    await page.goto(`${fewPath}?group=priority`);
    await projectReady(page, few);
    expectFitted(await measure(listGrid(page)));

    await page.goto(manyPath);
    await projectReady(page, many);
    const long = await measure(listGrid(page));
    expect(long.scrolls).toBe(true);
    expect(Math.abs(long.roomBottom - long.frameBottom)).toBeLessThanOrEqual(1);
    // It scrolls inside its frame, with the totals held at its foot.
    await listGrid(page).evaluate((scroller) => {
      scroller.scrollTop = scroller.scrollHeight;
    });
    await expect(listGrid(page).getByRole('row', { name: 'Totals' })).toBeInViewport();
    await expect(
      listGrid(page).locator('[data-item-row]', { hasText: 'Kalem 30 ' }),
    ).toBeInViewport();
  });

  test('a List with no item to show is its head, one line and its totals, not a box to the page’s foot', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = api('dogancan');
    const name = uniqueName('Aşamalı boş');
    // Its stages and no task: grouped by priority, there is no row to group.
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await signIn();
    await page.goto(`${made.path}?group=priority`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(listGrid(page).getByRole('row', { name: 'Totals' })).toBeVisible();
    expectFitted(await measure(listGrid(page)));
    const nothing = listGrid(page).getByText('No items to group yet.');
    await expect(nothing).toBeVisible();
    // A phone's List has no head and no totals: the line alone is what its frame holds (#1984).
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(listGrid(page).getByRole('row', { name: 'Totals' })).toBeHidden();
    await expect(nothing).toBeVisible();
    expectFitted(await measure(listGrid(page)));
  });

  test('a chosen row’s bar opens its own room in a short List and lies over none of its rows', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = api('dogancan');
    const name = uniqueName('Seçili az kalem');
    const path = await aSimpleList(owner, tenant, name, 3);
    await signIn();
    await page.goto(path);
    await projectReady(page, name);
    await listGrid(page)
      .locator('[data-item-row]', { hasText: 'Kalem 1 ' })
      .getByRole('checkbox')
      .click();
    const bar = page.getByRole('main').getByRole('toolbar', { name: 'Selected items' });
    await expect(bar).toBeVisible();
    const barBox = await bar.boundingBox();
    if (barBox === null) throw new Error('the bar is not drawn');
    const lastRow = await listGrid(page)
      .locator('[data-item-row]', { hasText: 'Kalem 3 ' })
      .boundingBox();
    const totals = await listGrid(page).getByRole('row', { name: 'Totals' }).boundingBox();
    if (lastRow === null || totals === null) throw new Error('the rows are not drawn');
    // Between the last row and the totals, clear of both.
    expect(barBox.y).toBeGreaterThanOrEqual(lastRow.y + lastRow.height);
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(totals.y);
    expectFitted(await measure(listGrid(page)));
  });

  test('on a phone a List of a few rows ends under its last row and does not scroll', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const owner = api('dogancan');
    const name = uniqueName('Telefonda az');
    const path = await aSimpleList(owner, tenant, name, 3);
    await signIn();
    await page.goto(path);
    await projectReady(page, name);
    expectFitted(await measure(listGrid(page)));
  });

  test('My work’s frame ends under its sections when they fit, and a chosen row’s bar lies over none of them', async ({
    newcomer,
  }) => {
    const person = await newcomer('my-work-frame');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'My work frame',
      slug: `my-work-frame-${crypto.randomUUID().slice(0, 8)}`,
    });
    const title = uniqueName('Sözleşme taslağı');
    await person.api.post(`/api/workspaces/${workspace.id}/work-items`, {
      title,
      assigneeId: person.userId,
    });
    const page = await person.page();
    // Tall enough for its four sections, so they fit.
    await page.setViewportSize({ width: 1440, height: 1400 });
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const grid = page.getByRole('main').getByRole('grid', { name: 'My work' });
    await expect(grid.locator('[data-item-row]').first()).toBeVisible();
    expectFitted(await measure(grid));
    // Chosen, the list keeps the bar a room under its last line rather than the bar lying over it.
    await grid.locator('[data-item-row]', { hasText: title }).getByRole('checkbox').click();
    const bar = page.getByRole('main').getByRole('toolbar', { name: 'Selected items' });
    await expect(bar).toBeVisible();
    const barBox = await bar.boundingBox();
    const lastLine = await grid.getByRole('row').last().boundingBox();
    if (barBox === null || lastLine === null) throw new Error('the bar or the rows are not drawn');
    expect(barBox.y).toBeGreaterThanOrEqual(lastLine.y + lastLine.height);
    // The frame grows by that room, the bar 24 off its foot, and still has no scroll.
    const chosen = await measure(grid);
    expect(chosen.scrolls).toBe(false);
    expect(chosen.frameBottom - (barBox.y + barBox.height)).toBeLessThanOrEqual(26);
  });
});
