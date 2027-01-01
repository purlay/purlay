/**
 * A card carried to the Board's edge brings the columns past it into view (#2245), at a desk and at a phone's width, where
 * the columns snap. Only a browser lays the columns out and scrolls them.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, snapshotOf } from './projects-world';
import { uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

/** Long enough for a board that scrolls by itself to have moved. */
const framesPass = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        let left = 30;
        const tick = (): void => {
          left -= 1;
          if (left === 0) done();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );

for (const size of [
  { width: 820, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`at ${String(size.width)}px a card picked up by the board’s edge, or carried above the board, scrolls nothing`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Durgun depo'),
      { leadId: tenant.userIds.dogancan },
    );
    const second = made.detail.statuses[1];
    if (second === undefined) throw new Error('a project has statuses');
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Yerinde kalan kart', {
      statusId: second.id,
    });
    await signIn();
    await page.setViewportSize(size);
    await page.goto(`${made.path}?view=board`);
    const card = page.locator('[data-board-card]', { hasText: 'Yerinde kalan kart' });
    const scroller = page.locator('[data-board-row]').locator('..');
    const scrolled = (): Promise<number> => scroller.evaluate((element) => element.scrollLeft);
    const board = await scroller.boundingBox();
    const at = await card.boundingBox();
    if (board === null || at === null) throw new Error('the board is not drawn');
    // The card's column is brought to the board's left edge, as after looking along the board.
    await scroller.evaluate(
      (element, to) => {
        element.scrollLeft = to;
      },
      at.x - board.x - 16,
    );
    await framesPass(page);
    const before = await scrolled();
    const from = await card.boundingBox();
    if (from === null) throw new Error('the card is not drawn');
    const x = board.x + 40;
    const y = from.y + from.height / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 70, { steps: 6 });
    await framesPass(page);
    expect(await scrolled()).toBe(before);
    // Above the board, at its side: the top bar is no edge of it.
    await page.mouse.move(board.x + board.width - 10, 20, { steps: 6 });
    await framesPass(page);
    expect(await scrolled()).toBe(before);
    await page.mouse.move(x, y, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
    expect(items.find((each) => each.id === item.id)?.statusId).toBe(second.id);
  });
}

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
    // Let go in the board's own padding, past the last column, which the scroll leads to.
    await page.mouse.move(board.x + board.width - 4, from.y + from.height / 2);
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

test('a card let go where the board holds no column goes nowhere', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    uniqueName('Boş depo'),
    { leadId: tenant.userIds.dogancan },
  );
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Bırakılan kart');
  await signIn();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${made.path}?view=board`);
  for (const status of made.detail.statuses.slice(-3)) {
    await page.getByRole('button', { name: `More for ${status.name}` }).click();
    await page.getByRole('menuitem', { name: 'Hide column' }).click();
  }
  const card = page.locator('[data-board-card]', { hasText: 'Bırakılan kart' });
  const scroller = page.locator('[data-board-row]').locator('..');
  const board = await scroller.boundingBox();
  const hidden = await page.locator('[data-board-row] > *').last().boundingBox();
  if (board === null || hidden === null) throw new Error('the board is not drawn');
  const statusNow = async (): Promise<string | undefined> => {
    const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
    return items.find((each) => each.id === item.id)?.statusId;
  };

  const places = [
    { x: board.x + board.width - 20, y: board.y + 200 },
    { x: hidden.x + hidden.width / 2, y: hidden.y + 12 },
    { x: board.x + board.width - 4, y: 20 },
  ];
  for (const place of places) {
    const from = await card.boundingBox();
    if (from === null) throw new Error('the card is not drawn');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(place.x, place.y, { steps: 8 });
    await page.mouse.up();
    await framesPass(page);
    await expect(card).toBeVisible();
    expect(await statusNow()).toBe(item.statusId);
  }
});
