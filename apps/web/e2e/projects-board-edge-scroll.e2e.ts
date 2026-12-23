/**
 * A card carried to the Board's edge brings the columns past it into view (#2245), at a desk and at a phone's width, where
 * the columns snap. Only a browser lays the columns out and scrolls them.
 */
import { expect, test } from './fixtures';
import { addItem, makeProject, snapshotOf } from './projects-world';
import { uniqueName } from './support';

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`at ${String(size.width)}px a card held at the edge scrolls the board to its last column and is let go there`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Kenar depo'),
      { leadId: tenant.userIds.dogancan },
    );
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kenara taşınan kart');
    await signIn();
    await page.setViewportSize(size);
    await page.goto(`${made.path}?view=board`);
    const card = page.locator('[data-board-card]', { hasText: 'Kenara taşınan kart' });
    const scroller = page.locator('[data-board-row]').locator('..');
    const from = await card.boundingBox();
    const board = await scroller.boundingBox();
    if (from === null || board === null) throw new Error('the board is not drawn');
    const most = await scroller.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(most).toBeGreaterThan(0);

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(board.x + board.width - 24, from.y + from.height / 2, { steps: 8 });
    // The pointer is held still from here: the board goes on by itself.
    await expect
      .poll(async () => await scroller.evaluate((element) => element.scrollLeft))
      .toBeGreaterThanOrEqual(most - 1);
    await page.mouse.up();

    const last = made.detail.statuses.at(-1);
    await expect
      .poll(async () => {
        const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
        return items.find((each) => each.id === item.id)?.statusId;
      })
      .toBe(last?.id);
  });
}
