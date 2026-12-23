/**
 * A Board column of `WINDOW_ALL_BELOW` cards or more draws only the cards in sight, each in a row of one fixed height
 * (`--size-card-row*`, `ui/windowed-rows.tsx`). Its cards keep the view's density's air (Board design v1, D-394): 8 px inside
 * and 4 apart compact, 12 and 8 comfortable, 16 and 8 spacious, and the fullest card is whole, as tall as the same card in a
 * column that is not windowed. Measured in the browser, both themes.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, copiesOf, makeProject } from './projects-world';
import { isNarrow, uniqueName } from './support';

/** `WINDOW_ALL_BELOW` (`ui/windowed-rows.tsx`): the column of that many cards is windowed. */
const WINDOWED = 200;

interface Measured {
  readonly padding: string;
  readonly height: number;
  readonly clipped: number;
}

const measure = async (card: Locator): Promise<Measured> =>
  await card.evaluate((element) => ({
    padding: getComputedStyle(element).paddingTop,
    height: element.getBoundingClientRect().height,
    clipped: element.scrollHeight - element.clientHeight,
  }));

const gapBetween = async (first: Locator, second: Locator): Promise<number> => {
  const a = await first.boundingBox();
  const b = await second.boundingBox();
  if (a === null || b === null) throw new Error('a card is not drawn');
  return Math.round(b.y - (a.y + a.height));
};

const column = (page: Page, index: number): Locator =>
  page.locator('[data-board-column]').nth(index);

test.describe('a windowed Board column', () => {
  test.skip(({ page }) => isNarrow(page), 'measured at a desk width');

  test('keeps the density’s padding and gap, and its fullest card whole @look', async ({
    page,
    signIn,
    api,
    tenant,
    world,
  }) => {
    test.setTimeout(180_000);
    const owner = api('dogancan');
    const name = uniqueName('Pencere');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stages');
    const statusNamed = (status: string): string => {
      const found = made.detail.statuses.find((each) => each.name === status);
      if (found === undefined) throw new Error(`no status ${status}`);
      return found.id;
    };
    // The fullest card a column draws: urgent, due, assigned, under a stage. One leads the windowed column, one stands alone.
    const fullest = {
      parentId: plan.id,
      priority: 'urgent',
      dueOn: '2020-01-06',
      assigneeId: tenant.userIds.dogancan,
    };
    const leadItem = await addItem(
      owner,
      tenant.workspaceId,
      made.detail.id,
      // Long enough to take the title's lines in every density, as the fullest card does.
      'Raf sistemi kurulumu, depo ve arşiv odası, yangın merdiveni — Iğdır şubesi',
      {
        ...fullest,
      },
    );
    const aloneItem = await addItem(
      owner,
      tenant.workspaceId,
      made.detail.id,
      'Yangın tüpü denetimi, acil çıkış levhaları ve tahliye planı — Iğdır şubesi',
      {
        ...fullest,
        statusId: statusNamed('In progress'),
      },
    );
    // The rest of the windowed column: one plain card made through the API, and copies of it written into the database.
    const plain = await addItem(owner, tenant.workspaceId, made.detail.id, 'İş 1', {
      parentId: plan.id,
    });
    copiesOf(world.database, plain, WINDOWED - 2, 'İş ', 2);
    // And both of a card's dependency chips on the windowed one: it is held back and holds another back, so its foot is as
    // long as a foot gets. In a windowed column it stays one line, its last chips giving way, and the card its row's height.
    const links = (from: string, to: string): Promise<unknown> =>
      owner.post(`/api/workspaces/${tenant.workspaceId}/work-items/${from}/links`, {
        kind: 'blocks',
        otherId: to,
      });
    await links(plain.id, leadItem.id);
    await links(leadItem.id, aloneItem.id);
    await signIn();

    const check = async (density: string, padding: string, gap: number): Promise<void> => {
      await page.goto(`${made.path}?view=board&density=${density}`);
      const windowed = column(page, 0).locator('[data-board-card]');
      await expect(windowed.first()).toBeVisible();
      // Windowed: its cards are cells of a grid's rows, not items of a list.
      await expect(windowed.first()).toHaveAttribute('role', 'gridcell');
      // The lead card carries both chips (Blocked and Blocks), the longest foot a card has.
      await expect(windowed.first().locator('[data-chip]')).toHaveCount(2);
      const alone = column(page, 1).locator('[data-board-card]').first();
      await expect(alone).toHaveAttribute('role', 'listitem');
      const lead = await measure(windowed.first());
      const natural = await measure(alone);
      expect({ padding: lead.padding, natural: natural.padding }).toEqual({
        padding,
        natural: padding,
      });
      expect(lead.clipped, 'the fullest windowed card is not cut off').toBeLessThanOrEqual(0);
      expect(Math.round(lead.height), 'as tall as the fullest card left to its own height').toBe(
        Math.round(natural.height),
      );
      expect(await gapBetween(windowed.nth(0), windowed.nth(1))).toBe(gap);
      expect(await gapBetween(windowed.nth(1), windowed.nth(2))).toBe(gap);
    };

    await check('comfortable', '12px', 8);
    await check('compact', '8px', 4);
    await check('spacious', '16px', 8);
  });
});

/**
 * On a phone a compact card's menu is its one control, a finger's 44 in the card's top right corner (#1711): the whole target
 * lies inside the card and inside the windowed column, so the column's scroller clips none of it, the top row's too.
 */
test.describe('a windowed Board column on a phone', () => {
  test('keeps the top compact card’s menu whole: 44 square, inside its card and its scroller @look', async ({
    page,
    signIn,
    api,
    tenant,
    world,
  }) => {
    test.setTimeout(120_000);
    const owner = api('dogancan');
    const name = uniqueName('Telefon kartı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const plain = await addItem(owner, tenant.workspaceId, made.detail.id, 'İş 1', {
      parentId: made.stages[0]?.id,
    });
    copiesOf(world.database, plain, WINDOWED - 1, 'İş ', 2);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(`${made.path}?view=board&density=compact`);
    const card = column(page, 0).locator('[data-board-card]').first();
    await expect(card).toHaveAttribute('role', 'gridcell');
    await card.scrollIntoViewIfNeeded();
    const fit = await card.evaluate((element) => {
      const menu = element.querySelector<HTMLElement>('[data-item-menu]');
      if (menu === null) return null;
      let scroller = element.parentElement;
      while (scroller !== null && getComputedStyle(scroller).overflowY === 'visible')
        scroller = scroller.parentElement;
      const target = menu.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const clip = scroller?.getBoundingClientRect() ?? box;
      const inside = (outer: DOMRect): boolean =>
        target.top >= outer.top &&
        target.bottom <= outer.bottom &&
        target.left >= outer.left &&
        target.right <= outer.right;
      // Each corner of the target, past its own rounding, is what a press there reaches: the card's corner clips none of it.
      const corners = [
        [target.left + 4, target.top + 4],
        [target.right - 4, target.top + 4],
        [target.left + 4, target.bottom - 4],
        [target.right - 4, target.bottom - 4],
      ].every(([x = 0, y = 0]) => menu.contains(document.elementFromPoint(x, y)));
      return {
        size: [target.width, target.height],
        inCard: inside(box),
        inScroller: inside(clip),
        corners,
      };
    });
    expect(fit).toEqual({ size: [44, 44], inCard: true, inScroller: true, corners: true });
  });
});
