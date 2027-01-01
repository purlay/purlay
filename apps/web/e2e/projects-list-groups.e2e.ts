/**
 * The List grouped by priority and by due, its folds and its totals (D-445), end to end against the real API:
 *
 * - grouped by due, the late item heads the List under Overdue; folded, Overdue keeps its heading and hides its rows, and a
 *   reload brings it back folded (the folds are this device's, per person, project and grouping);
 * - the row of totals says what the server holds: as many items as the project's work, its late ones and its people;
 * - a column's menu groups by its column, and Fold every group / Open every group fold them all;
 * - axe finds nothing in any grouping, nor with a heading held under the column heads.
 */
import type { Locator, Page } from '@playwright/test';
import type { SnapshotItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { uniqueName, type ApiClient, type Tenant } from './support';
import {
  addItem,
  makeProject,
  pinToday,
  populate,
  projectReady,
  snapshotOf,
  type MadeProject,
} from './projects-world';

test.use({ ownPeople: { per: 'file' } });

const groupOf = (page: Page): string | null => new URL(page.url()).searchParams.get('group');
/** A group's heading row, by the title its pill says (after Urgent's mark, `!`). */
const groupRow = (page: Page, title: string): Locator =>
  page.getByRole('main').locator('[data-group-row]', {
    has: page.locator('[data-group-pill]', { hasText: new RegExp(`(^|!)${title}\\s*\\d+$`) }),
  });
const totals = (page: Page): Locator => page.getByRole('main').locator('[data-list-totals]');
/** The project's work in the snapshot the List reads: its items, never its stages (`isWork`). */
const workOf = async (
  client: ApiClient,
  workspaceId: string,
  made: MadeProject,
): Promise<readonly SnapshotItem[]> => {
  const containers = new Set(
    made.detail.types.filter((type) => type.contains).map((type) => type.id),
  );
  const items = await snapshotOf(client, workspaceId, made.detail.id);
  return items.filter((item) => !containers.has(item.typeId));
};

test.describe('the List’s groups and totals (D-445)', () => {
  const aProject = async (
    {
      signIn,
      api,
      tenant,
    }: {
      signIn: () => Promise<void>;
      api: (persona: 'dogancan') => ApiClient;
      tenant: Tenant;
    },
    lateMore = 0,
  ): Promise<{ readonly made: MadeProject; readonly name: string; readonly owner: ApiClient }> => {
    const owner = api('dogancan');
    const name = uniqueName('Gruplu depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    const [plan] = made.stages;
    // More late work, for a List taller than its frame: one at a time, as a person adds them.
    for (let at = 1; at <= lateMore; at += 1)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Sayım ${String(at)}`, {
        parentId: plan?.id,
        dueOn: '2020-02-03',
      });
    await signIn();
    return { made, name, owner };
  };

  test('grouped by due, Overdue folds, and a reload keeps it folded', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=due`);
    await projectReady(page, name);
    const overdue = groupRow(page, 'Overdue');
    await expect(overdue).toHaveAttribute('aria-expanded', 'true');
    await expect(
      page.getByRole('main').locator('[data-item-row]', { hasText: 'Yangın tüpü denetimi' }),
    ).toBeVisible();

    await overdue.locator('[data-group-pill]').click();
    await expect(overdue).toHaveAttribute('aria-expanded', 'false');
    await expect(
      page.getByRole('main').locator('[data-item-row]', { hasText: 'Yangın tüpü denetimi' }),
    ).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /^Overdue folded$/ })).toHaveCount(1);
    // A folded group keeps its count.
    await expect(overdue.locator('[data-group-pill]')).toHaveText(/Overdue\s*1/);

    await page.reload();
    await projectReady(page, name);
    await expect(groupRow(page, 'Overdue')).toHaveAttribute('aria-expanded', 'false');
    // The fold is the due grouping's: grouped by status, nothing is folded.
    await page.goto(`${made.path}?group=status`);
    await projectReady(page, name);
    await expect(
      page.getByRole('main').locator('[data-group-row][aria-expanded="false"]'),
    ).toHaveCount(0);
  });

  test('the row of totals says what the server holds', async ({ page, signIn, api, tenant }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { made, name, owner } = await aProject({ signIn, api, tenant });
    const work = await workOf(owner, tenant.workspaceId, made);
    // The page's day, held, so what is late is read against the same day the List reads it on.
    const today = await pinToday(page);
    await page.goto(made.path);
    await projectReady(page, name);
    const row = totals(page);
    await expect(row.locator('[data-total="title"]')).toHaveText(
      `${String(work.length)} items shown`,
    );
    const done = work.filter((item) => item.state === 'done').length;
    await expect(row.locator('[data-total="status"]')).toHaveText(
      `${String(Math.round((done / work.length) * 100))}% done`,
    );
    const late = work.filter(
      (item) => item.state === 'open' && item.dueOn !== null && item.dueOn < today,
    );
    await expect(row.locator('[data-total="due"]')).toHaveText(`${String(late.length)} late`);
    const people = new Set(
      work.flatMap((item) => (item.assigneeId === null ? [] : [item.assigneeId])),
    );
    await expect(row.locator('[data-total="assignee"]')).toHaveText(
      `${String(people.size)} ${people.size === 1 ? 'person' : 'people'}`,
    );
    // Folded, every item still counts.
    await page.goto(`${made.path}?group=priority`);
    await projectReady(page, name);
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Group\b/ })
      .click();
    await page.getByRole('menuitem', { name: 'Fold every group' }).click();
    await expect(page.getByRole('main').locator('[data-item-row]')).toHaveCount(0);
    // A screen reader is told what the menu did, as it is told of one fold.
    await expect(
      page.locator('[aria-live], [role="status"]').filter({ hasText: /^\d+ groups folded$/ }),
    ).toHaveCount(1);
    await expect(row.locator('[data-total="title"]')).toHaveText(
      `${String(work.length)} items shown`,
    );
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Group\b/ })
      .click();
    await page.getByRole('menuitem', { name: 'Open every group' }).click();
    await expect(page.getByRole('main').locator('[data-item-row]').first()).toBeVisible();
  });

  test('a column’s menu groups by its column; one it is grouped by already is off, with why', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(made.path);
    await projectReady(page, name);
    const priority = page
      .getByRole('main')
      .getByRole('treegrid')
      .getByRole('columnheader', { name: 'Priority' });
    await priority.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Group by priority' }).click();
    await expect.poll(() => groupOf(page)).toBe('priority');
    await expect(groupRow(page, 'Urgent')).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: /^Grouped by Priority\. \d+ groups?$/ }),
    ).toHaveCount(1);
    await priority.click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Group by priority' })).toBeDisabled();
    await page.keyboard.press('Escape');
  });

  test('the keys fold and open a group, and go between its heading and its items @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=priority`);
    await projectReady(page, name);
    const urgent = groupRow(page, 'Urgent');
    await urgent.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(urgent).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowRight');
    await expect(urgent).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowRight');
    const first = page
      .getByRole('main')
      .locator('[data-item-row]', { hasText: 'Raf sistemi kurulumu' });
    await expect(first).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(urgent).toBeFocused();
    // The heading's band is opaque over its row: the ring the keys show is drawn on the band, so it is seen.
    await expect(urgent.locator(':scope > [data-head-band]')).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(urgent).toHaveAttribute('aria-expanded', 'false');
  });

  test('a press on a heading’s pill, or on a held stage’s chevron, folds it and leaves the focus on its heading', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    const { made, name } = await aProject({ signIn, api, tenant }, 14);
    await page.goto(`${made.path}?group=priority`);
    await projectReady(page, name);
    // The focus on an item of Urgent, then the pointer on Urgent's pill: the item goes with the fold, the heading keeps the focus.
    await page
      .getByRole('main')
      .locator('[data-item-row]', { hasText: 'Raf sistemi kurulumu' })
      .focus();
    const urgent = groupRow(page, 'Urgent');
    await urgent.locator('[data-group-pill]').click();
    await expect(urgent).toHaveAttribute('aria-expanded', 'false');
    await expect(urgent).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toHaveAttribute('data-group-row', /.+/);
    // The plan: scrolled into Plan's work, its heading held; a press on the held chevron folds Plan, and the focus, on one of
    // its items, goes to Plan's own heading.
    await page.goto(made.path);
    await projectReady(page, name);
    const scroller = page
      .getByRole('main')
      .locator('.contain-strict:has([role="treegrid"]), [role="treegrid"].contain-strict')
      .first();
    await scroller.evaluate((element) => {
      element.scrollTop = 240;
    });
    const held = page.getByRole('main').locator('[data-stuck-heading]');
    await expect(held).toContainText('Plan');
    await page.getByRole('main').locator('[data-item-row]').nth(8).focus();
    await held.locator('button').first().click();
    const plan = page.getByRole('main').locator('[data-stage-row]').first();
    await expect(plan).toHaveAttribute('aria-expanded', 'false');
    await expect(plan).toBeFocused();
  });

  test('axe finds nothing in any grouping, nor with a heading held under the heads @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    // Six axe passes over five groupings: past the default 30 s on a loaded runner, as a11y.e2e.ts's sweeps are.
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 700 });
    const { made, name } = await aProject({ signIn, api, tenant }, 14);
    for (const group of ['', 'status', 'assignee', 'priority', 'due']) {
      await page.goto(group === '' ? made.path : `${made.path}?group=${group}`);
      await projectReady(page, name);
      await expectNoAxe(page.getByRole('main'));
    }
    // Scrolled past Overdue's heading: its copy is held under the column heads, hidden from a screen reader.
    const scroller = page
      .getByRole('main')
      .locator('.contain-strict:has([role="treegrid"]), [role="treegrid"].contain-strict')
      .first();
    await scroller.evaluate((element) => {
      element.scrollTop = 240;
    });
    const held = page.getByRole('main').locator('[data-stuck-heading]');
    await expect(held).toContainText('Overdue');
    await expect(held).toHaveAttribute('aria-hidden', 'true');
    await expect(held.locator('button')).toHaveAttribute('tabindex', '-1');
    await expectNoAxe(page.getByRole('main'));
    // Its chevron folds the group by pointer, and the real heading comes back into sight, folded. The focus, on a row the fold
    // takes away, goes to that heading rather than into the hidden copy or out of the List.
    await page.getByRole('main').locator('[data-item-row]').nth(8).focus();
    await held.locator('button').click();
    await expect(groupRow(page, 'Overdue')).toHaveAttribute('aria-expanded', 'false');
    await expect(groupRow(page, 'Overdue')).toBeInViewport();
    await expect(groupRow(page, 'Overdue')).toBeFocused();
  });

  test('a held heading stays pinned at the frame’s left, and spans it, while the rows scroll sideways (#1964)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(
      (page.viewportSize()?.width ?? 0) < 768,
      'a phone’s List has no columns to scroll sideways',
    );
    await page.setViewportSize({ width: 1024, height: 700 });
    const { made, name } = await aProject({ signIn, api, tenant }, 14);
    await page.goto(`${made.path}?group=due`);
    await projectReady(page, name);
    const scroller = page
      .getByRole('main')
      .locator('.contain-strict:has([role="treegrid"]), [role="treegrid"].contain-strict')
      .first();
    const room = await scroller.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(room, 'the List is wider than its frame').toBeGreaterThan(100);
    await scroller.evaluate((element) => {
      element.scrollTop = 240;
      element.scrollLeft = 300;
    });
    const held = page.getByRole('main').locator('[data-stuck-heading]');
    await expect(held).toContainText('Overdue');
    const real = groupRow(page, 'Overdue');
    // The real band, scrolled back into sight at the same sideways scroll, is where the held copy must be.
    const boxes = await scroller.evaluate((element) => {
      const frame = element.getBoundingClientRect();
      const band = element
        .querySelector('[data-stuck-heading] > div > div > *')
        ?.getBoundingClientRect();
      const chevron = element.querySelector('[data-stuck-heading] button')?.getBoundingClientRect();
      return {
        frameLeft: frame.left,
        frameRight: frame.left + element.clientWidth,
        bandLeft: band?.left ?? Number.NaN,
        bandRight: band?.right ?? Number.NaN,
        chevronLeft: chevron?.left ?? Number.NaN,
      };
    });
    expect(boxes.bandLeft).toBeCloseTo(boxes.frameLeft, 0);
    expect(boxes.bandRight).toBeCloseTo(boxes.frameRight, 0);
    expect(boxes.chevronLeft).toBeGreaterThanOrEqual(boxes.frameLeft);
    await expect(held.locator('[data-group-pill]')).toBeInViewport();
    await scroller.evaluate((element) => {
      element.scrollTop = 0;
    });
    const realLeft = await real
      .locator('button')
      .evaluate((button) => button.getBoundingClientRect().left);
    expect(realLeft).toBeCloseTo(boxes.chevronLeft, 0);
  });

  test('under the open Group menu nothing of the List takes the pointer: a press on a row closes the menu and does no more (#2182)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, 'a phone has no Group menu');
    await page.setViewportSize({ width: 1440, height: 900 });
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=status`);
    await projectReady(page, name);
    const title = page
      .getByRole('main')
      .locator('[data-item-row]')
      .first()
      .locator('span[title]')
      .first();
    const box = await title.boundingBox();
    if (box === null) throw new Error('no title');
    // The title's first words: the menu's card hangs over the end of a row, and a press on the card is the menu's own.
    const at = { x: box.x + 6, y: box.y + box.height / 2 };
    const underPointer = (): Promise<'the row' | 'the sheet' | 'something else'> =>
      page.evaluate(({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        if (hit?.matches('[data-list-frame]') === true) return 'the sheet';
        return hit?.closest('[data-item-row]') == null ? 'something else' : 'the row';
      }, at);
    expect(await underPointer()).toBe('the row');

    const button = page.getByRole('main').getByRole('button', { name: /^Group\b/ });
    await button.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect.poll(underPointer).toBe('the sheet');
    await page.mouse.click(at.x, at.y);
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page.locator('[data-item-panel]')).toHaveCount(0);
    expect(groupOf(page)).toBe('status');

    // The menu gone, the row takes the pointer again.
    await expect.poll(underPointer).toBe('the row');
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('[data-item-panel]')).toBeVisible();
  });

  test('no layer of the List rises over what covers it: with the Group menu or a dialog open its buttons, grips, heads, held heading and totals answer nothing (#2182)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, 'a phone has no Group menu');
    await page.setViewportSize({ width: 1024, height: 900 });
    const { made, name } = await aProject({ signIn, api, tenant }, 14);
    // The plan in its own order: its rows have a grip, and a stage's heading is held as they scroll.
    await page.goto(made.path);
    await projectReady(page, name);
    const main = page.getByRole('main');
    const grid = main.getByRole('treegrid');
    await grid.evaluate((element) => {
      element.scrollTop = 240;
      element.scrollLeft = 300;
    });
    await expect(main.locator('[data-stuck-heading]')).toContainText('Plan');
    // The row in the middle, clear of the held heading and of the totals; the places in it, and the List's own.
    const rowId = await grid.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const middle = element.ownerDocument.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return middle?.closest('[data-item-row]')?.getAttribute('data-item-id') ?? null;
    });
    if (rowId === null) throw new Error('no row in the middle of the List');
    const row = main.locator(`[data-item-row][data-item-id="${rowId}"]`);
    const title = row.locator('[data-cell="title"] span[title]');
    const places: Readonly<Record<string, Locator>> = {
      'the pinned Item cell': title,
      'a row’s quick button': row.locator('[data-row-ground="quick"] button').last(),
      'a row’s grip': row.locator('[data-drag-handle]'),
      'a column’s head': main.locator('[data-head-col="title"]'),
      'a column’s grip': main.locator('[data-head-col="title"] [data-grip]').last(),
      'the held heading': main.locator('[data-stuck-heading] > div > div > *'),
      'the held heading’s chevron': main.locator('[data-stuck-heading] button').first(),
      'the totals': main.locator('[data-list-totals] [data-total="title"]'),
    };
    interface Point {
      readonly x: number;
      readonly y: number;
    }
    /** Whether the place itself takes the pointer, once it has been moved there. */
    const takes = async (place: Locator, at: Point): Promise<boolean> => {
      await page.mouse.move(at.x, at.y);
      return await place.evaluate(
        (element, { x, y }) => element.contains(document.elementFromPoint(x, y)),
        at,
      );
    };
    // By the title's first words: the quick buttons come up over its end.
    const hoverRow = (): Promise<void> => title.hover({ position: { x: 6, y: 6 } });
    await hoverRow();
    const points: { readonly what: string; readonly at: Point }[] = [];
    for (const [what, place] of Object.entries(places)) {
      await expect(place, what).toBeVisible();
      const box = await place.boundingBox();
      if (box === null) throw new Error(`${what} is not drawn`);
      const at = {
        x: box.x + (place === title ? 6 : box.width / 2),
        y: box.y + box.height / 2,
      };
      // The place is under the point while nothing covers it, or its silence later would say nothing.
      await expect.poll(() => takes(place, at), what).toBe(true);
      points.push({ what, at });
    }
    // The foot's last pixels, where a sideways scroll bar stands: the List's own box, whatever it draws there.
    const frame = await grid.boundingBox();
    if (frame === null) throw new Error('no List');
    const foot = { x: frame.x + frame.width / 2, y: frame.y + frame.height - 2 };
    expect(await takes(grid, foot)).toBe(true);
    points.push({ what: 'the scroll bar’s place', at: foot });

    // What stands over the page itself lets the pointer through here, or a point it happens to hang over would say nothing of
    // the List: at every place the sheet alone is what is met. The List's viewport is a stacking context (`contain-strict`), so
    // whatever stands in it, on any layer, stands under the sheet beside it.
    const covered = async (by: string): Promise<void> => {
      const through = await page.addStyleTag({
        content: 'body > :not(#root), body > :not(#root) * { pointer-events: none !important; }',
      });
      for (const { what, at } of points) {
        await page.mouse.move(at.x, at.y);
        await expect
          .poll(
            () =>
              page.evaluate(
                ({ x, y }) =>
                  document.elementFromPoint(x, y)?.matches('[data-list-frame]') === true,
                at,
              ),
            `${what} is under the sheet, with ${by} open`,
          )
          .toBe(true);
      }
      await through.evaluate((style) => {
        (style as Element).remove();
      });
    };
    // Opened by the keys, the pointer left on the row, whose buttons show.
    await hoverRow();
    await main.getByRole('button', { name: /^Group\b/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents)).toBe('none');
    await covered('the Group menu');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();

    await hoverRow();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await covered('the palette’s dialog');
  });

  test('a heading’s band says under the pointer that it folds: the pointer cursor, the chevron’s ground (#1965) @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, 'a phone has no pointer to hover with');
    await page.setViewportSize({ width: 1440, height: 700 });
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=due`);
    await projectReady(page, name);
    const band = groupRow(page, 'Overdue');
    const chevronGround = band.locator('button > span').first();
    const ground = (): Promise<string> =>
      chevronGround.evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.mouse.move(1, 1);
    const resting = await ground();
    // Far from the chevron and the pill, where a press folds the group too.
    const box = await band.boundingBox();
    if (box === null) throw new Error('no band');
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
    await expect.poll(ground).not.toBe(resting);
    const cursor = await page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return hit === null ? 'none' : getComputedStyle(hit).cursor;
      },
      { x: box.x + box.width * 0.6, y: box.y + box.height / 2 },
    );
    expect(cursor).toBe('pointer');
  });
});
