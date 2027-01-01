/**
 * Air in a project's List and Board (G1.density, dashboard spec v1.7 §8; the List's density is the view's, plan PR 5c, D-394 as
 * amended): comfortable, the default, gives a List row 40 px, spacious 48, compact 32, and 32 px above a stage's heading unless
 * compact; a Board's columns 12 px apart, its cards 12 px inside and 8 px apart, the view's own density
 * (Board design v1, D-394; `projects-board-window.e2e.ts` measures the Board's three). Compact keeps the v1.6
 * values (32 px rows since D-387 step 5, the polished 28 px above a heading, 8 px inside a card since step 6, 8 px between cards). Measured in the browser, both themes.
 */
import type { Page } from '@playwright/test';
import { messageId, type SavedView } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, stageRow } from './projects-world';
import { isNarrow, uniqueName, wallClock } from './support';

test.use({ ownPeople: { per: 'file' } });

/** The summary strip's measures (dashboard spec v1.7 §8), the same in both densities and on the List and the Board. */
const strip = async (
  page: Page,
): Promise<{
  height: number;
  radius: string;
  border: string;
  padding: string;
  gap: string;
  above: number;
  barHeight: number;
  segmentGaps: number[];
  below: number;
}> => {
  const shown = page.locator('[data-work-summary]');
  await expect(shown).toBeVisible();
  return await shown.evaluate((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const before = element.previousElementSibling?.getBoundingClientRect();
    const bar = element.querySelector('[data-summary-bar]');
    const parts = [...(bar?.children ?? [])].map((part) => part.getBoundingClientRect());
    // What follows: the Board's first column, or the List's top, in the place the screen gives the view.
    const after = (
      document.querySelector('[data-board-column]') ?? element.nextElementSibling?.firstElementChild
    )?.getBoundingClientRect();
    return {
      height: Math.round(box.height),
      radius: style.borderTopLeftRadius,
      border: style.borderTopWidth,
      padding: style.padding,
      gap: `${style.rowGap} ${style.columnGap}`,
      above: Math.round(box.top - (before?.bottom ?? box.top)),
      barHeight: Math.round(bar?.getBoundingClientRect().height ?? 0),
      segmentGaps: parts
        .slice(1)
        .map((part, at) => Math.round(part.left - (parts[at]?.right ?? 0))),
      below: Math.round((after?.top ?? box.bottom) - box.bottom),
    };
  });
};

// 48: the figure's 24px line centred in a box that holds its hairline inside (D-404), 8 a side at least.
const STRIP = {
  height: 48,
  radius: '12px',
  border: '1px',
  padding: '8px 16px',
  gap: '8px 24px',
  above: 20,
  barHeight: 8,
};

const box = async (page: Page, selector: string, nth = 0): Promise<DOMRect> =>
  await page
    .locator(selector)
    .nth(nth)
    .evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);

test.describe('the density of a project’s List and Board', () => {
  test.skip(({ page }) => isNarrow(page), 'measured at a desk width; a phone has rows of its own');

  test('comfortable by default, the view’s density on choice, never the device’s @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Hava');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare] = made.stages;
    if (plan === undefined || prepare === undefined)
      throw new Error('Staged delivery made no stages');
    for (const title of ['Birinci iş', 'İkinci iş', 'Üçüncü iş'])
      await addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: plan.id });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Dördüncü iş', {
      parentId: prepare.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const rowHeight = async (): Promise<number> =>
      (await itemRow(page, 'Birinci iş').boundingBox())?.height ?? 0;
    // A stage's heading: a white row 48 tall in every density, with no space above it (D-445, D-458).
    const heading = async (): Promise<{ height: number; above: number }> =>
      await stageRow(page, 'Prepare').evaluate((row) => ({
        height: Math.round(row.getBoundingClientRect().height),
        above: Number.parseFloat(
          getComputedStyle(row.querySelector('[role="gridcell"]') ?? row).paddingTop,
        ),
      }));
    const band = { height: 48, above: 0 };
    expect(await rowHeight()).toBe(40);
    expect(await heading()).toEqual(band);
    // Four tasks, none done, none dated; the stages are Plan, Prepare and on, the first the current one.
    await expect(page.locator('[data-work-summary]')).toHaveText(
      /^4 open\s*0 overdue\s*0 due this week\s*1 of \d+ stages\s*0 of 4 items done$/,
    );
    const comfortable = await strip(page);
    expect(comfortable).toMatchObject({ ...STRIP, below: 16 });

    await page.goto(`${made.path}?view=board`);
    await expect(page.locator('[data-board-column]').first()).toBeVisible();
    // The Board stands 20 below it, the List 16, as the prototype draws them.
    expect(await strip(page)).toMatchObject({ ...STRIP, below: 20 });
    const first = await box(page, '[data-board-column]', 0);
    const second = await box(page, '[data-board-column]', 1);
    expect(Math.round(second.x - (first.x + first.width))).toBe(12);
    const card = page.locator('[data-board-card]').first();
    const padding = await card.evaluate((element) => getComputedStyle(element).paddingTop);
    expect(padding).toBe('12px');
    const cards = page.locator('[data-board-column]').first().locator('[data-board-card]');
    const a = await cards.nth(0).boundingBox();
    const b = await cards.nth(1).boundingBox();
    expect(Math.round((b?.y ?? 0) - ((a?.y ?? 0) + (a?.height ?? 0)))).toBe(8);
    // Four columns at their narrowest and three gaps fit beside the sidebar at a desk, so a board of four never scrolls sideways
    // (this one has five statuses, and may).
    const scroller = page.locator('[data-board-column]').first().locator('xpath=..');
    const narrowest = await page
      .locator('[data-board-column]')
      .first()
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).minWidth));
    expect(4 * narrowest + 3 * 12).toBeLessThanOrEqual(
      await scroller.evaluate((element) => element.clientWidth),
    );

    // The device's choice is the Overview's: the List does not read it (carried over once, spent here before the visit).
    await page.evaluate(() => {
      localStorage.setItem('purlay.projects.density.carried', 'done');
      localStorage.setItem('purlay.projects.density', 'compact');
    });
    await page.goto(made.path);
    await projectReady(page, name);
    expect(await rowHeight()).toBe(40);

    await page.goto(`${made.path}?density=spacious`);
    await projectReady(page, name);
    expect(await rowHeight()).toBe(48);
    expect(await heading()).toEqual(band);
    // The strip is the same in every density (what stands above it is the view bar, which says Modified here).
    expect(await strip(page)).toEqual({ ...comfortable, above: expect.any(Number) });

    // The toolbar's key writes it to the address, and a reload keeps it.
    await page.goto(made.path);
    await projectReady(page, name);
    await page
      .getByRole('main')
      .getByRole('group', { name: 'Row density' })
      .getByRole('button', { name: 'Compact rows' })
      .click();
    await expect(page).toHaveURL(/density=compact/);
    await page.reload();
    await projectReady(page, name);
    expect(await rowHeight()).toBe(32);
    expect(await heading()).toEqual(band);
    expect(await strip(page)).toEqual({ ...comfortable, above: expect.any(Number) });
  });

  test('a saved view keeps its density, and one saved before density opens at the default', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Kayıt');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stages');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Birinci iş', { parentId: plan.id });
    const keep = async (viewName: string, density?: 'compact' | 'spacious'): Promise<SavedView> =>
      await owner.post<SavedView>(
        `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/views`,
        {
          id: messageId(wallClock()),
          name: viewName,
          kind: 'list',
          visibility: 'shared',
          definition: { v: 1, ...(density === undefined ? {} : { density }) },
        },
      );
    const spacious = await keep('Geniş', 'spacious');
    const compact = await keep('Sıkı', 'compact');
    const plain = await keep('Eski');
    await signIn();
    const rowHeight = async (): Promise<number> =>
      (await itemRow(page, 'Birinci iş').boundingBox())?.height ?? 0;
    for (const [view, height] of [
      [spacious, 48],
      [compact, 32],
      [plain, 40],
    ] as const) {
      await page.goto(`${made.path}?view=${view.id}`);
      await projectReady(page, name);
      expect(await rowHeight(), view.name).toBe(height);
      await expect(page.getByRole('main').getByText('Modified')).toHaveCount(0);
    }
  });

  test('a device that had chosen Comfortable, the List’s 48 until now, starts the standard List at Spacious, once', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Devir');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stages');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Birinci iş', { parentId: plan.id });
    // Before the page's own scripts, as a device from before the release is: its choice stored, the carry-over not yet taken.
    await page.addInitScript(() => {
      if (localStorage.getItem('purlay.projects.density.carried') === null)
        localStorage.setItem('purlay.projects.density', 'comfortable');
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await expect(page).toHaveURL(/density=spacious/);
    const rowHeight = async (): Promise<number> =>
      (await itemRow(page, 'Birinci iş').boundingBox())?.height ?? 0;
    expect(await rowHeight()).toBe(48);
    // Chosen away from, it is the view's choice from now on: the device's value is not offered again.
    await page
      .getByRole('main')
      .getByRole('group', { name: 'Row density' })
      .getByRole('button', { name: 'Comfortable rows' })
      .click();
    await page.goto(made.path);
    await projectReady(page, name);
    await expect(page).not.toHaveURL(/density=/);
    expect(await rowHeight()).toBe(40);
  });

  test('the strip’s bar parts stand 2 px apart, furthest along first, and its numbers follow a status change @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Şerit');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stages');
    const statusOf = (word: string): string => {
      const found = made.detail.statuses.find((status) => status.name === word);
      if (found === undefined) throw new Error(`No status ${word}`);
      return found.id;
    };
    const titles = ['Bitti iş', 'Bekleyen iş', 'Süren iş', 'Başlanmamış iş'];
    const statuses = ['Done', 'Waiting', 'In progress', 'Not started'];
    for (const [at, title] of titles.entries())
      await addItem(owner, tenant.workspaceId, made.detail.id, title, {
        parentId: plan.id,
        statusId: statusOf(statuses[at] ?? 'Not started'),
      });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const measured = await strip(page);
    expect(measured.segmentGaps).toEqual([2, 2, 2]);
    await expect(page.locator('[data-summary-bar] [data-segment]')).toHaveCount(4);
    expect(
      await page
        .locator('[data-summary-bar] [data-segment]')
        .evaluateAll((parts) => parts.map((part) => part.getAttribute('data-segment'))),
    ).toEqual(['Done', 'Waiting', 'In progress', 'Not started']);
    await expect(page.locator('[data-work-summary]')).toContainText('1 of 4 items done');
    await expect(page.locator('[data-work-summary]')).toContainText('3 open');
    // A status changed in the List moves the strip at once, as it moves the head's progress.
    await itemRow(page, 'Başlanmamış iş')
      .getByRole('button', { name: /^Status of Başlanmamış iş/ })
      .click();
    await page.getByRole('menuitemradio', { name: /Done/ }).click();
    await expect(page.locator('[data-work-summary]')).toContainText('2 of 4 items done');
    await expect(page.locator('[data-work-summary]')).toContainText('2 open');
  });
});
