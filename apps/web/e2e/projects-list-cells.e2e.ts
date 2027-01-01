/**
 * The List's cells and its keyboard grid (D-446) end to end, with real keys against the real API:
 *
 * - a keyboard-only walk down a grouped List of 300 items (windowed: over `WINDOW_ALL_BELOW` lines) in one column, past every
 *   group's heading and over more than three screens, into the row of totals and back by the page keys: the focus is never on
 *   the page and never under the column heads, the held group heading or the totals (#1951: ↓ reaches the totals);
 * - Tab and Shift+Tab leave the grid from a cell and come back to it;
 * - the ring: an item row's 2px inward ring shows its pixels along the row's left edge, unpinned and with the box and Item
 *   pinned (#1944), at a desk and on a phone; a cell's ring shows on the cell; the quick actions show on the row's focus and not
 *   on a cell's; forced colours keep both rings;
 * - axe finds nothing with a cell focused.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { aLargeWorld, EXPANDED_KEY } from './projects-measuring';
import { makeProject, populate, projectReady, snapshotOf } from './projects-world';
import { isNarrow, uniqueName } from './support';

test.use({ ownPeople: { per: 'file' } });

/** Every column shown, wide enough to run past a desk's frame: the box and Item pinned at its left (D-433). */
const PINNED =
  'cols=status,assignee,start,due,priority,estimate,createdBy,editedBy,edited' +
  '&w=title.720,status.240,assignee.280,start.160,due.160,priority.180,estimate.140,createdBy.240,editedBy.240,edited.160';

/** Where the focus is, against what covers the rows: the page, the head, the foot, or clear of them (or what it is under). */
const placeOfFocus = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) return 'the page';
    const grid = focused.closest('[role="treegrid"]');
    if (grid === null) return 'outside the List';
    if (focused.closest('[data-list-totals]') !== null) return 'the totals';
    if (focused.closest('[data-head-cell]') !== null) return 'the head';
    const box = focused.getBoundingClientRect();
    const head = grid.querySelector('[role="rowgroup"]')?.getBoundingClientRect().bottom ?? 0;
    const held = grid.querySelector('[data-stuck-heading] > div')?.getBoundingClientRect();
    const top = held === undefined ? head : Math.max(head, held.bottom);
    const foot = grid.querySelector('[data-list-totals]')?.getBoundingClientRect().top ?? Infinity;
    if (box.top < top - 0.5) return `under the head: ${box.top.toFixed(1)} < ${top.toFixed(1)}`;
    if (box.bottom > foot + 0.5)
      return `under the totals: ${box.bottom.toFixed(1)} > ${foot.toFixed(1)}`;
    return 'clear';
  });

/** The focused element's column, if it is a cell of a row (`data-cell`) or of the totals (`data-foot-cell`). */
const columnOfFocus = (page: Page): Promise<string | null> =>
  page.evaluate(
    () =>
      document.activeElement?.getAttribute('data-cell') ??
      document.activeElement?.getAttribute('data-foot-cell') ??
      null,
  );

/**
 * How many of the pixels just inside one edge of a box are the ring's colour: a 3px strip along its left edge (over its height
 * less 4px each end, the ring's corners) or along its top (over the part of it the List's frame shows, less 8px each end, past
 * the pinned columns' edge too), read from a screenshot drawn on a canvas in a blank page (the app's own security policy
 * refuses a `data:` image, rightly).
 */
const ringShare = async (
  page: Page,
  box: Locator,
  color: string,
  edge: 'left' | 'top',
): Promise<number> => {
  const rect = await box.boundingBox();
  const frame = await page.getByRole('main').getByRole('treegrid').boundingBox();
  if (rect === null || frame === null) throw new Error('no box to read the ring of');
  const left = Math.max(rect.x, frame.x) + 8;
  const right = Math.min(rect.x + rect.width, frame.x + frame.width) - 8;
  const clip =
    edge === 'left'
      ? { x: rect.x, y: rect.y + 4, width: 3, height: Math.max(1, rect.height - 8) }
      : { x: left, y: rect.y, width: Math.max(1, right - left), height: 3 };
  const png = await page.screenshot({ clip });
  const blank = await page.context().newPage();
  try {
    return await readShare(blank, png.toString('base64'), color, edge);
  } finally {
    await blank.close();
  }
};

/** The share of the strip's two outermost lines of pixels (the ring is 2px) near `wanted`. */
const readShare = (
  blank: Page,
  data: string,
  wanted: string,
  edge: 'left' | 'top',
): Promise<number> =>
  blank.evaluate(
    async ({ data, wanted, edge }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      if (context === null) return 0;
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      const [r = 0, g = 0, b = 0] = (wanted.match(/\d+/g) ?? []).map(Number);
      const width = edge === 'left' ? Math.min(2, image.width) : image.width;
      const height = edge === 'top' ? Math.min(2, image.height) : image.height;
      let matching = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const at = (y * image.width + x) * 4;
          const near =
            Math.abs((pixels[at] ?? 0) - r) <= 24 &&
            Math.abs((pixels[at + 1] ?? 0) - g) <= 24 &&
            Math.abs((pixels[at + 2] ?? 0) - b) <= 24;
          if (near) matching++;
        }
      return width * height === 0 ? 0 : matching / (width * height);
    },
    { data, wanted, edge },
  );

/** The work focus colour as the page draws it. */
const focusColour = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.color = 'var(--work-focus)';
    document.querySelector('.work-type')?.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });

test.describe('the List’s cells and keyboard grid (D-446)', () => {
  test.beforeEach(({ page }) => {
    // The phone's rows have no cells; the one phone check sets its own size below.
    test.skip(isNarrow(page), 'walked at a desk');
  });

  test('a keyboard walk down a grouped List of 300 items in one column: past every heading, over three screens, into the totals and back, never under the heads, the held heading or the totals', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(240_000);
    const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
      newcomer,
      world.database,
      0,
      false,
      1,
      false,
      'typical',
    );
    const items = await snapshotOf(client, workspaceId, projectId);
    const parents = new Set(items.map((item) => item.parentId).filter((id) => id !== null));
    await page.addInitScript(
      ({ key, open }) => {
        localStorage.setItem(key, JSON.stringify(open));
      },
      { key: EXPANDED_KEY + projectId, open: [...parents] },
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/w/${slug}/projects/p/${projectId}?group=status`);
    const grid = page.getByRole('main').getByRole('treegrid');
    await expect(grid.locator('[data-item-row]').first()).toBeVisible({ timeout: 30_000 });
    const lines = Number(await grid.getAttribute('aria-rowcount'));
    expect(lines, 'a windowed List').toBeGreaterThan(200);

    // Into the grid by the keyboard: its one stop is the first line, a group's heading.
    await grid.locator('[aria-rowindex="2"]').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const column = await columnOfFocus(page);
    expect(column, 'a cell past Item').not.toBeNull();
    expect(column).not.toBe('title');

    let headings = 0;
    let reachedTotals = false;
    for (let step = 0; step < lines + 5 && !reachedTotals; step++) {
      await page.keyboard.press('ArrowDown');
      const place = await placeOfFocus(page);
      expect(place, `step ${String(step)}`).not.toBe('the page');
      expect(['clear', 'the totals'], `step ${String(step)}: ${place}`).toContain(place);
      const now = await page.evaluate(() => ({
        heading: document.activeElement?.hasAttribute('data-group-row') === true,
        item: document.activeElement?.closest('[data-item-row]') !== null,
      }));
      if (now.heading) headings++;
      // On an item's row the column is kept; on a heading (one cell across) the row itself has the focus.
      if (now.item) expect(await columnOfFocus(page), `step ${String(step)}`).toBe(column);
      reachedTotals = place === 'the totals';
    }
    expect(reachedTotals, '↓ reaches the totals (#1951)').toBe(true);
    expect(await columnOfFocus(page)).toBe(column);
    expect(headings, 'every group heading passed').toBeGreaterThanOrEqual(2);
    const screens = await grid.evaluate((element) => element.scrollTop / element.clientHeight);
    expect(screens, 'more than three screens walked').toBeGreaterThan(3);

    // Back up from the totals into the body, in the same column; ⌘/Ctrl+Home to the top, then down by pages.
    await page.keyboard.press('ArrowUp');
    expect(await placeOfFocus(page)).toBe('clear');
    expect(await columnOfFocus(page), 'the column kept from the totals').toBe(column);
    await page.keyboard.press('Control+Home');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-rowindex'))).toBe(
      '2',
    );
    let pages = 0;
    for (let step = 0; step < 40; step++) {
      const before = await page.evaluate(() =>
        document.activeElement?.closest('[role="row"]')?.getAttribute('aria-rowindex'),
      );
      await page.keyboard.press('PageDown');
      const place = await placeOfFocus(page);
      expect(['clear'], `page ${String(step)}: ${place}`).toContain(place);
      const after = await page.evaluate(() =>
        document.activeElement?.closest('[role="row"]')?.getAttribute('aria-rowindex'),
      );
      if (after === before) break;
      pages++;
    }
    expect(pages).toBeGreaterThan(3);
    // Escape lets the column go: the row itself has the focus, and ↑ walks rows.
    await page.keyboard.press('Escape');
    expect(await columnOfFocus(page)).toBeNull();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('row');
  });

  test('a focused cell stays focused, and keeps the stop, when someone’s rename sorts its row elsewhere', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Sıralı depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}?sort=title`);
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    // The first of a stage's items in the order of their titles: a rename to "Zz…" sorts it after its siblings.
    const row = grid.locator('[data-item-row][aria-level="2"]').first();
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    const before = Number(await row.getAttribute('aria-rowindex'));
    const moved = grid.locator(`[data-item-id="${itemId}"]`);
    await row.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const cell = moved.locator('[data-cell][tabindex="0"]');
    await expect(cell).toBeFocused();
    const column = await cell.getAttribute('data-cell');
    await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`, {
      title: 'Zz son sırada',
    });
    // The screen reads its project again as when the window takes the focus back.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect
      .poll(async () => Number(await moved.getAttribute('aria-rowindex')))
      .toBeGreaterThan(before);
    await expect(moved.locator(`[data-cell="${column ?? ''}"]`)).toBeFocused();
    await expect(moved.locator(`[data-cell="${column ?? ''}"]`)).toHaveAttribute('tabindex', '0');
    await expect(
      grid.locator(
        '[role="row"][tabindex="0"], [data-cell][tabindex="0"], [data-head-cell][tabindex="0"], [data-foot-cell][tabindex="0"]',
      ),
    ).toHaveCount(1);
  });

  test('Tab and Shift+Tab leave the grid from a cell and come back to it; the cell is the one stop', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Hücre depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    const row = grid.locator('[data-item-row]').first();
    await row.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const cell = row.locator('[data-cell][tabindex="0"]');
    await expect(cell).toBeFocused();
    await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement?.closest('[role="treegrid"]')),
    ).toBeNull();
    await page.keyboard.press('Shift+Tab');
    await expect(cell).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.evaluate(() => document.activeElement?.closest('[role="treegrid"]')),
    ).toBeNull();
    await page.keyboard.press('Tab');
    await expect(cell).toBeFocused();
  });

  test('an item row’s ring shows along its edge, unpinned and pinned, at a desk and on a phone (#1944); a cell’s ring shows on the cell; quick actions only on the row’s focus @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Halka depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    const grid = page.getByRole('main').getByRole('treegrid');
    const row = grid.locator('[data-item-row]').first();
    const quick = row.getByRole('group');
    /** The row focused by the keyboard: ↓ then ↑ onto it, so the ring is the keyboard's. */
    const keyedOnto = async (target: Locator): Promise<void> => {
      await target.focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await expect(target).toBeFocused();
    };

    for (const path of [made.path, `${made.path}?${PINNED}`]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await projectReady(page, name);
      if (path !== made.path) {
        await expect(page.locator('[data-list-frame][data-pinned]')).toHaveCount(1);
        // Scrolled sideways, so the pinned box and Item stand over the columns under them.
        await grid.evaluate((element) => {
          element.scrollLeft = 200;
        });
      }
      const colour = await focusColour(page);
      await keyedOnto(row);
      await page.mouse.move(0, 0);
      // Its top edge runs the frame's width, under the pinned box and Item too; its left edge, scrolled sideways, is out of sight.
      expect(
        await ringShare(page, row, colour, 'top'),
        `the row's ring at ${path}`,
      ).toBeGreaterThan(0.9);
      if (path === made.path)
        expect(await ringShare(page, row, colour, 'left'), 'the row’s left edge').toBeGreaterThan(
          0.9,
        );
      await expect(quick).toHaveCSS('opacity', '1');
      // A cell: its own ring, the row's gone, the quick actions out of its way.
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      const cell = row.locator('[data-cell][tabindex="0"]');
      await expect(cell).toBeFocused();
      await expect(cell).toHaveCSS('outline-style', 'solid');
      await expect(cell).toHaveCSS('outline-width', '2px');
      await expect(cell).toHaveCSS('outline-offset', '-2px');
      expect(await ringShare(page, cell, colour, 'left'), 'the cell’s ring').toBeGreaterThan(0.9);
      await expect(quick).toHaveCSS('opacity', '0');
      await expectNoAxe(page.getByRole('main'));
      await page.keyboard.press('Escape');
      await expect(row).toBeFocused();
    }

    // Forced colours: the rings are outlines, which forced colours keep.
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(made.path);
    await projectReady(page, name);
    await keyedOnto(row);
    expect(
      await row.evaluate(
        (element) =>
          getComputedStyle(element.querySelector(':scope > [data-row-box]') ?? element, '::before')
            .outlineStyle,
      ),
    ).toBe('solid');
    await page.emulateMedia({ forcedColors: 'none' });

    // A phone's row: the same ring along its edge.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(made.path);
    await projectReady(page, name);
    await keyedOnto(row);
    expect(
      await ringShare(page, row, await focusColour(page), 'left'),
      'the row’s ring on a phone',
    ).toBeGreaterThan(0.9);
  });

  test('under the pointer a cell that edits is one rounded well, not an outline, and the quick actions stand inline on the row’s own fill, chosen or not (D-458) @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Kuyu depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);
    const row = page.getByRole('main').getByRole('treegrid').locator('[data-item-row]').first();
    const cell = row.locator('[data-edits]').first();
    const quick = row.getByRole('group');
    /** The fade under the quick actions ends in the row's fill, whatever the row's state. */
    const fadeEndsInRowFill = (): Promise<boolean> =>
      row.evaluate((element) => {
        const box = element.querySelector(':scope > [data-row-box]');
        const group = element.querySelector('[role="group"]');
        if (box === null || group === null) return false;
        return getComputedStyle(group).backgroundImage.includes(
          getComputedStyle(box).backgroundColor,
        );
      });

    await cell.hover();
    const well = await cell.evaluate((element) => {
      const after = getComputedStyle(element, '::after');
      return { fill: after.backgroundColor, edge: after.borderTopWidth };
    });
    expect(well.fill, 'the well’s fill').not.toBe('rgba(0, 0, 0, 0)');
    // Preflight gives every box a solid style at no width: the frame is gone when its width is.
    expect(well.edge, 'no outline around it').toBe('0px');
    await expect(quick).toHaveCSS('opacity', '1');
    await expect(quick).toHaveCSS('box-shadow', 'none');
    await expect.poll(fadeEndsInRowFill, { message: 'the fade on the hovered row' }).toBe(true);
    /** Where the quick actions stand: past the title's line, and before the title cell's inner end (its border not counted). */
    const quickPlace = (): Promise<{ past: number; end: number } | null> =>
      row.evaluate((element) => {
        const cellBox = element.querySelector('[data-cell="title"]');
        // The title's line: its key, its words and the marks after them.
        const line = cellBox?.querySelector('span[title]')?.parentElement;
        const first = element.querySelector('[role="group"] button:first-child');
        const last = element.querySelector('[role="group"] button:last-child');
        if (
          cellBox === null ||
          line === null ||
          line === undefined ||
          first === null ||
          last === null
        )
          return null;
        const inner =
          cellBox.getBoundingClientRect().left + cellBox.clientLeft + cellBox.clientWidth;
        return {
          past: first.getBoundingClientRect().left - line.getBoundingClientRect().right,
          end: inner - last.getBoundingClientRect().right,
        };
      });
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    /** Renames the row's item and hovers it again once the screen shows the new title. */
    const retitle = async (title: string): Promise<void> => {
      await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`, { title });
      // The screen reads its project again as when the window takes the focus back.
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(row.locator('[data-cell="title"] span[title]').first()).toHaveAttribute(
        'title',
        title,
      );
      await cell.hover();
    };
    // A short title: the quick actions follow it, 24 px past its words.
    await retitle('Kısa');
    const short = await quickPlace();
    expect(short, 'the title, its cell and the quick actions').not.toBeNull();
    expect(Math.round(short?.past ?? 0), 'just past a short title').toBe(24);
    expect(short?.end ?? 0, 'inside the cell').toBeGreaterThan(4);
    // A title that fills its cell: they stop 4 px from its end, over the title's last words.
    await retitle('Uzun başlık '.repeat(16).trim());
    const long = await quickPlace();
    expect(Math.round(long?.end ?? 0), 'at the cell’s end').toBe(4);
    expect(long?.past ?? 0, 'over the title’s end').toBeLessThan(0);

    await row.getByRole('checkbox').click();
    await cell.hover();
    await expect.poll(fadeEndsInRowFill, { message: 'the fade on a chosen row' }).toBe(true);
  });
});
