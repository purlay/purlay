/**
 * Three things a smoke test found on a phone and at a desk, held as measures in the browser (part of #1691):
 * the Timeline's outline on a phone is wide enough to read an item's title and a stage's name; the Board's columns start where the
 * page's own text starts, at both widths; and a column's name is cut only when the head has no more room, never while it has.
 */
import type { Page } from '@playwright/test';
import type { ProjectDetail } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

/** A name as long as a person's own: what the smoke test's column held, and what was cut to "Bekleme lis…" at a desk. */
const LONG_STATUS = 'Bekleme listesi';

/** The least a phone's outline may be: a key, and a title that reads (the design's 96px held the key alone). */
const PHONE_OUTLINE_MIN_PX = 160;

const leftOf = (page: Page, selector: string): Promise<number> =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => element.getBoundingClientRect().left);

test.describe('the smoke test’s layout defects', () => {
  test('on a phone the Timeline’s outline names its stage and its item, not their first letter', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('Zaman çizelgesi');
    const made = await makeProject(
      api('dogancan'),
      { id: tenant.workspaceId, slug: tenant.slug },
      name,
    );
    const [stage] = made.stages;
    if (stage === undefined) throw new Error('no stage');
    await addItem(api('dogancan'), tenant.workspaceId, made.detail.id, 'Kira sözleşmesi', {
      parentId: stage.id,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(`${made.path}?view=timeline`);
    await projectReady(page, name).catch(() => undefined);
    const rows = page.locator('[data-timeline-row]');
    await expect(rows.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const outline = rows.first().getByRole('gridcell').first();
    expect((await outline.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(PHONE_OUTLINE_MIN_PX);
    for (const title of [stage.title, 'Kira sözleşmesi']) {
      // A stage's name is drawn twice, one per width; the one a phone shows.
      const shown = page
        .locator('[data-timeline-row]')
        .getByText(title, { exact: true })
        .locator('visible=true')
        .first();
      await expect(shown, `${title} is drawn in the outline`).toBeVisible();
      const box = await shown.boundingBox();
      expect(box?.width ?? 0, `${title} has room to be read`).toBeGreaterThanOrEqual(48);
    }
    for (const row of await rows.all())
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    test(`at ${String(viewport.width)} the Board’s column wells start where the page’s title starts, their pill and cards 8 inside, and a name with room is whole`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const name = uniqueName('Pano hizası');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
        templateId: 'simple-list',
      });
      const [first] = made.detail.statuses;
      if (first === undefined) throw new Error('no status');
      await owner.put<ProjectDetail>(
        `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/statuses`,
        {
          statuses: made.detail.statuses.map((status) => ({
            id: status.id,
            name: status.id === first.id ? LONG_STATUS : status.name,
            category: status.category,
          })),
        },
      );
      await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi');
      await page.setViewportSize(viewport);
      await signIn();
      await page.goto(`${made.path}?view=board`);
      await projectReady(page, name);

      const column = page.locator('[data-board-column]').first();
      const text = await leftOf(page, 'main h1');
      const well = await column.evaluate((e) => e.getBoundingClientRect().left);
      const pill = await column
        .locator('[data-column-pill]')
        .evaluate((e) => e.getBoundingClientRect().left);
      const card = await column
        .locator('[data-board-body] > *')
        .first()
        .evaluate((e) => e.getBoundingClientRect().left);
      // A container starts on the page's text, as the List's table and the numbers above it do; what it holds sits inside (D-418).
      expect(well, 'the column’s well starts at the page’s text').toBeCloseTo(text, 0);
      expect(pill - text, 'the head’s pill sits 8 inside the well').toBeCloseTo(8, 0);
      expect(card - text, 'the first card sits 8 inside the well').toBeCloseTo(8, 0);

      const title = column.locator('header [title]').first();
      await expect(title).toHaveText(LONG_STATUS);
      if (viewport.width >= 1440) {
        const cut = await title.evaluate((e) => e.scrollWidth - e.clientWidth);
        expect(cut, 'the name is whole where the head has room for it').toBeLessThanOrEqual(0);
      }
      await expect(title).toHaveAttribute('title', LONG_STATUS);
    });
  }

  test('at 1104 a column at its least width, 240, shows In progress and İncelemede whole, the count inside the pill (D-418)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Pano adları');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      templateId: 'simple-list',
    });
    const open = made.detail.statuses.filter((status) => status.category === 'open');
    const rest = made.detail.statuses.filter((status) => status.category !== 'open');
    // Five columns, more than 1104 holds at their least width, so every column is 240.
    await owner.put<ProjectDetail>(
      `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/statuses`,
      {
        statuses: [
          ...open.map((status, place) => ({
            id: status.id,
            name: place === 0 ? 'Not started' : place === 1 ? 'In progress' : status.name,
            category: status.category,
          })),
          ...(open.length < 2 ? [{ name: 'In progress', category: 'open' }] : []),
          { name: 'İncelemede', category: 'open' },
          { name: 'Bekliyor', category: 'open' },
          ...rest.map((status) => ({
            id: status.id,
            name: status.name,
            category: status.category,
          })),
        ],
      },
    );
    // A project with no items shows its empty state, not columns.
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi');
    await page.setViewportSize({ width: 1104, height: 900 });
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);

    for (const status of ['In progress', 'İncelemede']) {
      const column = page.locator('[data-board-column]', {
        has: page.locator('[data-column-pill]', { hasText: status }),
      });
      const width = await column.evaluate((e) => e.getBoundingClientRect().width);
      expect(width, `${status}’s column is at its least width`).toBeCloseTo(240, 0);
      const title = column.locator('[data-column-pill] [title]');
      await expect(title).toHaveText(status);
      const cut = await title.evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(cut, `${status} is whole in its pill`).toBeLessThanOrEqual(0);
      await expect(column.locator('[data-column-pill] [data-column-count]')).toBeVisible();
    }
  });
});
