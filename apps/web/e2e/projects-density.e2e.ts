/**
 * Air in a project's List and Board (G1.density, dashboard spec v1.7 §8): comfortable, the default, gives a List row 48 px and
 * 32 px above a stage's heading; a Board's columns 20 px apart, its cards 16 px inside and 12 px apart. Compact keeps the v1.6
 * values (34 px rows, the polished 28 px above a heading, 10 px inside a card, 8 px between cards). Measured in the browser, both themes.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, stageRow } from './projects-world';
import { isNarrow, uniqueName } from './support';

const box = async (page: Page, selector: string, nth = 0): Promise<DOMRect> =>
  await page
    .locator(selector)
    .nth(nth)
    .evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);

test.describe('the density of a project’s List and Board', () => {
  test.skip(({ page }) => isNarrow(page), 'measured at a desk width; a phone has rows of its own');

  test('comfortable by default, compact on choice', async ({ page, signIn, api, tenant }) => {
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
    // The space above a heading: its cell's top padding, as the design's measure reads its group's (`rows.mjs`).
    const aboveHeading = async (): Promise<number> =>
      Number.parseFloat(
        await stageRow(page, 'Prepare')
          .locator('[role="gridcell"]')
          .first()
          .evaluate((element) => getComputedStyle(element).paddingTop),
      );
    expect(await rowHeight()).toBe(48);
    expect(await aboveHeading()).toBe(32);

    await page.goto(`${made.path}?view=board`);
    await expect(page.locator('[data-board-column]').first()).toBeVisible();
    const first = await box(page, '[data-board-column]', 0);
    const second = await box(page, '[data-board-column]', 1);
    expect(Math.round(second.x - (first.x + first.width))).toBe(20);
    const card = page.locator('[data-board-card]').first();
    const padding = await card.evaluate((element) => getComputedStyle(element).paddingTop);
    expect(padding).toBe('16px');
    const cards = page.locator('[data-board-column]').first().locator('[data-board-card]');
    const a = await cards.nth(0).boundingBox();
    const b = await cards.nth(1).boundingBox();
    expect(Math.round((b?.y ?? 0) - ((a?.y ?? 0) + (a?.height ?? 0)))).toBe(12);
    // Four columns at their narrowest and three gaps fit beside the sidebar at a desk, so a board of four never scrolls sideways
    // (this one has five statuses, and may).
    const scroller = page.locator('[data-board-column]').first().locator('xpath=..');
    const narrowest = await page
      .locator('[data-board-column]')
      .first()
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).minWidth));
    expect(4 * narrowest + 3 * 20).toBeLessThanOrEqual(
      await scroller.evaluate((element) => element.clientWidth),
    );

    await page.evaluate(() => {
      localStorage.setItem('purlay.projects.density', 'compact');
    });
    await page.goto(made.path);
    await projectReady(page, name);
    expect(await rowHeight()).toBe(34);
    // Compact keeps the product's polished 28 (v5.2), not the comfortable 32.
    expect(await aboveHeading()).toBe(28);
  });
});
