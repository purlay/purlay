/**
 * The List's column heads resize, move and open their menu (D-440), end to end with real keys and a real mouse:
 *
 * - from the first row ↑ reaches the head; Shift+F10, the menu key and Alt+↓ open the column's menu (Alt+↓ never the next unread
 *   channel), Escape gives the focus back to the head;
 * - Width… from the menu: → and Shift+→ widen the column on the screen, Enter keeps it in the address, Escape puts it back;
 * - a grip dragged keeps the edge under the pointer, on the edge that moves (Item takes the room to spare at 1440), a double
 *   click gives the standard width back;
 * - a head dragged lands where its line is; Escape puts it back;
 * - a coarse pointer always sees the chevrons, and the grips are 24 px.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { uniqueName, type ApiClient, type Tenant } from './support';
import { makeProject, populate, projectReady } from './projects-world';

const grid = (page: Page): Locator => page.getByRole('main').getByRole('treegrid');
/** A head by the start of its name: a sorted head's name says its place too. */
const head = (page: Page, name: string): Locator =>
  grid(page).getByRole('columnheader', { name: new RegExp(`^${name}(,|$)`) });
const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const focusedHead = (page: Page): Promise<string | null> =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['headCol'] ?? null);

/** The columns whose name is cut short, or lies under a chevron that is seen. */
const unreadNames = (page: Page): Promise<(string | null)[]> =>
  page.locator('[role="columnheader"]:has([data-head-menu])').evaluateAll((heads) =>
    heads.flatMap((head) => {
      const word = head.querySelector('span.truncate');
      const chevron = head.querySelector('[data-head-menu]');
      if (word === null || chevron === null) return [];
      const words = document.createRange();
      words.selectNodeContents(word);
      const text = words.getBoundingClientRect();
      const mark = chevron.getBoundingClientRect();
      const cut = word.scrollWidth > word.clientWidth;
      const seen = getComputedStyle(chevron).opacity !== '0';
      const covered = seen && text.right > mark.left && text.left < mark.right;
      return cut || covered ? [word.textContent] : [];
    }),
  );

test.describe('the List’s column heads (D-440)', () => {
  const aProject = async ({
    signIn,
    api,
    tenant,
  }: {
    signIn: () => Promise<void>;
    api: (persona: 'dogancan') => ApiClient;
    tenant: Tenant;
  }): Promise<{ readonly path: string; readonly name: string }> => {
    const owner = api('dogancan');
    const name = uniqueName('Başlıklı depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    return { path: made.path, name };
  };

  test('the keys open the column menu and resize from it: Shift+F10, the menu key, Alt+↓, Width…', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    await grid(page).locator('[aria-rowindex="2"]').focus();
    await page.keyboard.press('ArrowUp');
    // Item, Status, Assignee, Due.
    for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowRight');
    expect(await focusedHead(page)).toBe('due');
    const menu = page.getByRole('menu', { name: 'Due column' });
    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeVisible();
    // As the item's menu opened from the keys (D-417): the menu holds the focus, ↓ reaches its first entry.
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Sort ascending' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    expect(await focusedHead(page)).toBe('due');
    await page.keyboard.press('ContextMenu');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    // Alt+↓ is the next unread channel elsewhere: on a head it opens the menu and the screen stays.
    const here = page.url();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(menu).toBeVisible();
    expect(page.url()).toBe(here);
    // Width…: the arrows widen the column on the screen, Enter keeps it.
    await menu.getByRole('menuitem', { name: 'Width…' }).press('Enter');
    await expect(menu).toHaveCount(0);
    await expect.poll(() => focusedHead(page)).toBe('due');
    const before = (await head(page, 'Due').boundingBox())?.width ?? 0;
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(head(page, 'Due')).toContainText('132px');
    expect(Math.round((await head(page, 'Due').boundingBox())?.width ?? 0)).toBe(
      Math.round(before) + 36,
    );
    expect(param(page, 'w')).toBeNull();
    await page.keyboard.press('Enter');
    await expect.poll(() => param(page, 'w')).toBe('due.132');
    // Enter kept the width and sorted nothing.
    expect(param(page, 'sort')).toBeNull();
    // Again, and Escape puts it back.
    await page.keyboard.press('Shift+F10');
    await menu.getByRole('menuitem', { name: 'Width…' }).press('Enter');
    await expect.poll(() => focusedHead(page)).toBe('due');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    expect(param(page, 'w')).toBe('due.132');
    expect(Math.round((await head(page, 'Due').boundingBox())?.width ?? 0)).toBe(132);
    expect(await focusedHead(page)).toBe('due');
  });

  test('a grip dragged keeps the edge under the pointer, Escape puts it back, a double click resets it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    // At 1440 the columns leave room in the frame: Item takes it, so Status's grip is on its start edge.
    const grip = head(page, 'Status').locator('[data-grip]');
    await expect(grip).toHaveAttribute('data-grip', 'start');
    const box = await grip.boundingBox();
    if (box === null) throw new Error('no grip');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    // 24 px, not more: in a narrow frame Item is at its least width, and the "+" that adds a field takes a 36 px track of the room
    // the columns could grow into (D-457), so Status can grow by less than that. What this holds is the rule while there is room:
    // the edge stays under the pointer.
    await page.mouse.move(x - 24, y, { steps: 10 });
    const during = await head(page, 'Status').boundingBox();
    expect(Math.abs((during?.x ?? 0) - (x - 24))).toBeLessThanOrEqual(2);
    expect(param(page, 'w')).toBeNull();
    await page.mouse.up();
    await expect.poll(() => param(page, 'w')).toBe('status.152');
    // The press that ended the drag sorted nothing.
    expect(param(page, 'sort')).toBeNull();
    // Escape in a drag puts the width back.
    const again = await grip.boundingBox();
    if (again === null) throw new Error('no grip');
    await page.mouse.move(again.x + again.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(again.x + again.width / 2 + 24, y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(Math.round((await head(page, 'Status').boundingBox())?.width ?? 0)).toBe(152);
    expect(param(page, 'w')).toBe('status.152');
    await grip.dblclick();
    await expect.poll(() => param(page, 'w')).toBeNull();
    expect(param(page, 'sort')).toBeNull();
  });

  test('a head dragged lands where its line is; Escape puts it back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    const from = await head(page, 'Priority').boundingBox();
    const to = await head(page, 'Status').boundingBox();
    if (from === null || to === null) throw new Error('no heads');
    const y = from.y + from.height / 2;
    await page.mouse.move(from.x + 20, y);
    await page.mouse.down();
    await page.mouse.move(to.x + 10, y, { steps: 8 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(param(page, 'cols')).toBeNull();
    expect(param(page, 'sort')).toBeNull();
    await page.mouse.move(from.x + 20, y);
    await page.mouse.down();
    await page.mouse.move(to.x + 10, y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => param(page, 'cols')).toBe('priority,status,assignee,due,estimate');
    expect(param(page, 'sort')).toBeNull();
    await expect(grid(page).locator('[data-head-col]').nth(1)).toHaveAttribute(
      'data-head-col',
      'priority',
    );
  });

  test('a coarse pointer always sees the chevrons, and the grips are 24 px wide', async ({
    browser,
    signIn,
    api,
    tenant,
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    const { path, name } = await aProject({ signIn, api, tenant });
    // A tablet's window: the person's session in a context whose pointer is a finger.
    const baseURL = test.info().project.use.baseURL;
    const context = await browser.newContext({
      storageState: await page.context().storageState(),
      ...(baseURL === undefined ? {} : { baseURL }),
      viewport: { width: 1180, height: 820 },
      hasTouch: true,
    });
    const tablet = await context.newPage();
    try {
      await tablet.goto(path);
      await projectReady(tablet, name);
      const chevrons = tablet.locator('[data-head-menu]');
      await expect(chevrons.first()).toBeVisible();
      for (const opacity of await chevrons.evaluateAll((each) =>
        each.map((one) => getComputedStyle(one).opacity),
      ))
        expect(opacity).toBe('1');
      expect(
        Math.round((await tablet.locator('[data-grip]').first().boundingBox())?.width ?? 0),
      ).toBe(24);
      // The chevron that always stands there leaves every column's name whole (#2245), a sorted column's too: its arrow
      // stands where the chevron does.
      expect(await unreadNames(tablet)).toEqual([]);
      // One sort, and a chain of two, whose arrows carry their places.
      for (const sort of ['due', 'priority', 'estimate', 'due,priority']) {
        const sorted = sort.split(',').length;
        await tablet.goto(`${path}${path.includes('?') ? '&' : '?'}sort=${sort}`);
        await projectReady(tablet, name);
        await expect(tablet.locator('[role="columnheader"][data-sorted]')).toHaveCount(sorted);
        expect(await unreadNames(tablet)).toEqual([]);
        await expect(
          tablet.locator('[role="columnheader"][data-sorted] [data-sort-mark]:visible'),
        ).toHaveCount(sorted);
      }
    } finally {
      await context.close();
    }
  });

  test('a hovered head covers no part of its column’s name', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.goto(path);
    await projectReady(page, name);
    // A column narrowed until its name and the chevron have nothing to spare between them.
    await page.goto(`${path}${path.includes('?') ? '&' : '?'}w=priority.80`);
    await projectReady(page, name);
    await head(page, 'Priority').hover();
    await expect(head(page, 'Priority').locator('[data-head-menu]')).toHaveCSS('opacity', '1');
    expect(await unreadNames(page)).toEqual([]);

    // A mouse's sorted column says its direction once: the arrow after the name, the chevron a chevron.
    await page.goto(`${path}${path.includes('?') ? '&' : '?'}sort=priority`);
    await projectReady(page, name);
    await head(page, 'Priority').hover();
    await expect(head(page, 'Priority').locator('[data-sort-mark]:visible')).toHaveCount(1);
  });
});
