/**
 * A project's screen (#1875) and My work (#2479) in a short window (D-492), end to end: at 200 % zoom (720 × 450), on a short
 * desk window, on a phone on its side and at 400 % (360 × 225) each view keeps 340 px (a phone's 280), or the whole of the
 * scrolled area where that is less, and the screen scrolls to all of it; with room to spare the screen does not scroll.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Newcomer } from './fixtures';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';
import { addItem, makeProject } from './projects-world';

test.use({ ownPeople: { others: ['carol'], per: 'file' } });

const FLOOR = 340;
const PHONE_FLOOR = 280;
/** Narrower than this a window is a phone's. */
const PHONE = 640;
/** Enough rows that every view has more than it shows. */
const ITEMS = 24;
const MINE = 14;

const SHORT = [
  { width: 720, height: 450 },
  { width: 1280, height: 600 },
  { width: 844, height: 390 },
  { width: 360, height: 225 },
] as const;

const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const viewBox = (page: Page): Locator => page.locator('[data-view-content]').locator('..');
/** The screen's own scroller: two boxes out of the screen. */
const scroller = (page: Page): Locator =>
  page.locator('[data-screen="project"]').locator('..').locator('..');

/**
 * Lays the screen out as the older browsers served do (Chrome before 129, Firefox before 133, Safari before 18.4; D-113): a
 * size container there holds its `fixed` descendants too.
 */
const contain = (inside: Locator): Promise<void> =>
  inside.evaluate((view) => {
    for (let at = view.parentElement; at !== null; at = at.parentElement)
      if (getComputedStyle(at).containerType !== 'normal') at.style.contain = 'layout';
  });

/** The view's height, what the screen's scroller shows, and how far it can scroll. */
const room = async (page: Page): Promise<{ box: number; shown: number; beyond: number }> => {
  const box = Math.round((await viewBox(page).boundingBox())?.height ?? 0);
  const { shown, all } = await scroller(page).evaluate((one) => ({
    shown: one.clientHeight,
    all: one.scrollHeight,
  }));
  return { box, shown, beyond: all - shown };
};

/** Whether the whole of `target` is inside the window, with nothing that scrolls or clips between them hiding it. */
const inSight = (target: Locator): Promise<boolean> =>
  target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + Math.min(box.width / 2, 40),
      box.top + box.height / 2,
    );
    return box.top >= 0 && box.bottom <= innerHeight + 0.5 && hit !== null && element.contains(hit);
  });

const aProject = async ({
  signIn,
  api,
  tenant,
}: {
  signIn: () => Promise<void>;
  api: (persona: 'carol') => ApiClient;
  tenant: Tenant;
}): Promise<{ readonly path: string; readonly name: string }> => {
  // Seeded by someone else: the write budget is per person, and the page's writes are dogancan's. A member, so she leads it:
  // only a project's lead, an owner or an admin takes the template's fields off.
  const owner = api('carol');
  const name = uniqueName('Kısa pencere');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    leadId: tenant.userIds.carol,
  });
  // Due this month, the one the Calendar opens on.
  const month = wallClock().toISOString().slice(0, 8);
  for (let at = 1; at <= ITEMS; at += 1)
    await addItem(owner, tenant.workspaceId, made.detail.id, `Saha işi ${String(at)}`, {
      parentId: made.stages[0]?.id,
      dueOn: `${month}${String(at).padStart(2, '0')}`,
    });
  await signIn();
  return { path: made.path, name };
};

const open = async (page: Page, path: string, name: string, query: string): Promise<void> => {
  await page.goto(`${path}?${query}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  // Rows, cards, bars or days: each view draws items by their names.
  await expect(viewBox(page).getByText('Saha işi', { exact: false }).first()).toBeAttached();
};

test.describe('a project’s screen in a short window (#1875)', () => {
  for (const view of ['list', 'board', 'timeline', 'calendar']) {
    test(`the ${view} view keeps its room, and the screen scrolls to the whole of it @look`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const { path, name } = await aProject({ signIn, api, tenant });
      // One load a view: the room is the stylesheet's, and follows the window.
      await open(page, path, name, `view=${view}`);
      for (const size of SHORT) {
        const at = `${view} ${String(size.width)}×${String(size.height)}`;
        await page.setViewportSize(size);
        await expect
          .poll(async () => {
            const { box, shown } = await room(page);
            return box - Math.min(size.width < PHONE ? PHONE_FLOOR : FLOOR, shown);
          }, at)
          .toBeGreaterThanOrEqual(0);
        await scroller(page).evaluate((one) => {
          one.scrollTop = one.scrollHeight;
        });
        const frame = await viewBox(page).boundingBox();
        expect((frame?.y ?? 0) + (frame?.height ?? 0), at).toBeLessThanOrEqual(size.height + 0.5);
        // What the view holds still to the window (a phone's chosen rows' sheet, a carried row) is placed by the window, in
        // an older browser too.
        await contain(viewBox(page));
        expect(
          await viewBox(page).evaluate((one) => {
            const probe = one.appendChild(document.createElement('i'));
            probe.style.cssText = 'position:fixed;bottom:0;left:0;width:1px;height:1px';
            const { bottom, left } = probe.getBoundingClientRect();
            probe.remove();
            return [Math.round(bottom), Math.round(left)];
          }),
          at,
        ).toEqual([size.height, 0]);
      }
    });
  }

  // A phone's view keeps less: at 390 × 844 what is left under the head is enough, and nothing moves.
  test('a phone’s screen stays still where the view has its room, and shows rows where it has not', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { path, name } = await aProject({ signIn, api, tenant });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, path, name, 'view=list&group=none');
    expect((await room(page)).beyond).toBe(0);
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, path, name, 'view=list&group=none');
    await scroller(page).evaluate((one) => {
      one.scrollTop = one.scrollHeight;
    });
    await expect
      .poll(async () => {
        const rows = await page.locator('[data-item-row]').all();
        const seen = await Promise.all(rows.slice(0, 6).map((row) => inSight(row)));
        return seen.filter(Boolean).length;
      })
      .toBeGreaterThanOrEqual(2);
  });

  test('with room to spare the screen does not scroll', async ({ page, signIn, api, tenant }) => {
    const { path, name } = await aProject({ signIn, api, tenant });
    for (const view of ['list', 'timeline']) {
      for (const size of [
        { width: 1440, height: 900 },
        { width: 1280, height: 800 },
      ]) {
        await page.setViewportSize(size);
        await open(page, path, name, `view=${view}`);
        expect((await room(page)).beyond, `${view} ${String(size.width)}`).toBe(0);
      }
    }
  });

  test('the keys keep the focused row in sight', async ({ page, signIn, api, tenant }) => {
    await page.setViewportSize({ width: 720, height: 450 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await open(page, path, name, 'view=list&group=none');
    const rows = page.locator('[data-item-row]');
    await rows.first().focus();
    for (let step = 0; step < 12; step += 1) await page.keyboard.press('ArrowDown');
    await expect.poll(() => inSight(page.locator('[data-item-row]:focus'))).toBe(true);
    await page.keyboard.press('End');
    await expect.poll(() => inSight(page.locator(':focus'))).toBe(true);
    await page.keyboard.press('Home');
    await expect.poll(() => inSight(page.locator(':focus'))).toBe(true);
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('j');
    await expect.poll(() => inSight(page.locator(':focus'))).toBe(true);
  });

  test('a wheel past a view’s end goes on to the screen, both ways', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 720, height: 450 });
    const { path, name } = await aProject({ signIn, api, tenant });
    for (const query of ['view=list&group=none', 'view=timeline']) {
      await open(page, path, name, query);
      const top = (): Promise<number> => scroller(page).evaluate((one) => one.scrollTop);
      const most = await scroller(page).evaluate((one) => one.scrollHeight - one.clientHeight);
      await scroller(page).evaluate((one) => {
        one.scrollTop = one.scrollHeight;
      });
      // Over the rows, well under the view's head.
      const over = async (): Promise<void> => {
        const box = await viewBox(page).boundingBox();
        await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, 450 - 80);
      };
      await over();
      await expect
        .poll(async () => {
          await page.mouse.wheel(0, -600);
          return await top();
        }, `${query} up`)
        .toBe(0);
      await over();
      await expect
        .poll(async () => {
          await page.mouse.wheel(0, 600);
          return await top();
        }, `${query} down`)
        .toBe(most);
    }
  });

  test('a row dragged in a List half under the window’s foot reaches the rows past it @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await open(page, path, name, 'view=list&group=none');
    const grid = page.getByRole('treegrid');
    const row = page.locator('[data-item-row]').first();
    await row.hover();
    const from = await row.locator('[data-drag-handle]').boundingBox();
    if (from === null) throw new Error('no handle');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, 598, { steps: 8 });
    // The whole List is in the window now, and its edge scrolls it.
    await expect.poll(() => grid.evaluate((one) => one.scrollTop)).toBeGreaterThan(200);
    // The carried copy is drawn at the pointer, in an older browser too.
    await contain(viewBox(page));
    const copy = await page.locator('.fixed.z-popover').boundingBox();
    expect(Math.abs((copy?.y ?? 0) + (copy?.height ?? 0) / 2 - 598)).toBeLessThan(
      copy?.height ?? 0,
    );
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  for (const size of [
    { width: 1280, height: 600 },
    { width: 720, height: 450 },
  ]) {
    test(`the chosen rows’ bar stands in the window at ${String(size.width)}×${String(size.height)}`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      await page.setViewportSize(size);
      const { path, name } = await aProject({ signIn, api, tenant });
      await open(page, path, name, 'view=list&group=none');
      await page.locator('[data-item-row]').first().getByRole('checkbox').click();
      const bar = page.locator('[data-selection-bar]');
      await expect
        .poll(async () => {
          const box = await bar.boundingBox();
          return box !== null && box.y >= 0 && box.y + box.height <= size.height + 0.5;
        })
        .toBe(true);
    });
  }

  test('a phone’s held row brings its bar into the window @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 360, height: 225 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await open(page, path, name, 'view=list&group=none');
    const row = page.locator('[data-item-row]').first();
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    if (box === null) throw new Error('no row');
    await row.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      isPrimary: true,
      button: 0,
      clientX: box.x + 40,
      clientY: box.y + 10,
    });
    await contain(viewBox(page));
    await expect
      .poll(async () => {
        const bar = await page.locator('[data-selection-bar]').boundingBox();
        return bar === null ? null : Math.round(bar.y + bar.height);
      })
      .toBe(225);
  });

  // The toast stands over the bar wherever the screen's scroll has taken it.
  for (const size of [
    { width: 1280, height: 600 },
    { width: 844, height: 390 },
  ]) {
    test(`a toast keeps off the chosen rows’ bar as the screen is scrolled, at ${String(size.width)}×${String(size.height)}`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      await page.setViewportSize(size);
      const { path, name } = await aProject({ signIn, api, tenant });
      await open(page, path, name, 'view=list&group=none');
      await page.locator('[data-item-row]').first().getByRole('checkbox').click();
      const bar = page.locator('[data-selection-bar]');
      await bar.getByRole('button', { name: 'Status' }).click();
      await page.getByRole('menuitemradio', { name: /^Done/ }).click();
      const toast = page.locator('[data-toast]').first();
      await expect(toast).toBeVisible();
      for (const end of ['foot', 'head', 'foot']) {
        await scroller(page).evaluate((one, to) => {
          one.scrollTop = to === 'foot' ? one.scrollHeight : 0;
        }, end);
        await expect
          .poll(async () => {
            const over = await toast.boundingBox();
            const under = await bar.boundingBox();
            if (over === null || under === null) return null;
            return Math.max(0, Math.round(over.y + over.height - under.y));
          }, end)
          .toBe(0);
      }
    });
  }

  test('an item added from the List’s own line is in the window, and views are left and come back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 720, height: 450 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await open(page, path, name, 'view=list');
    await scroller(page).evaluate((one) => {
      one.scrollTop = one.scrollHeight;
    });
    const grid = page.getByRole('treegrid');
    await grid.evaluate((one) => {
      one.scrollTop = one.scrollHeight;
    });
    // The head and the totals stay at the frame's edges, both in the window.
    await expect.poll(() => inSight(grid.locator('[data-head-col="title"]'))).toBe(true);
    await expect.poll(() => inSight(page.getByText(/items shown/))).toBe(true);
    await grid
      .getByRole('button', { name: /^Add item/ })
      .last()
      .click();
    await page.keyboard.type('Son eklenen iş');
    await page.keyboard.press('Enter');
    await expect
      .poll(() => inSight(grid.locator('[data-item-row]').filter({ hasText: 'Son eklenen iş' })))
      .toBe(true);
    await page.keyboard.press('Escape');
    for (const view of ['Board', 'List']) {
      await page
        .getByRole('navigation', { name: 'Views' })
        .getByRole('link', { name: view, exact: true })
        .click();
      await expect.poll(() => param(page, 'view')).toBe(view === 'Board' ? 'board' : null);
      // The view left stays drawn until the next is in.
      await expect(page.locator('[data-view-content]')).toHaveCount(1);
      await expect.poll(async () => (await room(page)).box).toBeGreaterThanOrEqual(338);
    }
  });

  test('the row’s menu closes as the screen scrolls it away, and an opened item is in the window', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 720, height: 450 });
    const { path, name } = await aProject({ signIn, api, tenant });
    await open(page, path, name, 'view=list&group=none');
    const row = page.locator('[data-item-row]').first();
    await scroller(page).evaluate((one) => {
      one.scrollTop = one.scrollHeight;
    });
    await row.click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await scroller(page).evaluate((one) => {
      one.scrollTop = 0;
    });
    await expect(page.getByRole('menu')).toHaveCount(0);
    // A link to the item: its panel is over the screen, wherever that is scrolled.
    await row.getByText('Saha işi 1', { exact: true }).click();
    await expect.poll(() => param(page, 'item')).not.toBeNull();
    await page.reload();
    await expect(page.getByRole('complementary', { name: /Saha işi 1/ })).toBeInViewport();
  });
});

test.describe('My work in a short window (#2479)', () => {
  /** A person with work of their own, in a workspace nothing else writes to, and their page. */
  const mine = async (
    newcomer: (label: string) => Promise<Newcomer>,
    count = MINE,
  ): Promise<Page> => {
    const person = await newcomer('mine-short');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Short mine',
      slug: `short-mine-${crypto.randomUUID().slice(0, 8)}`,
    });
    for (let at = 1; at <= count; at += 1)
      await person.api.post(`/api/workspaces/${workspace.id}/work-items`, {
        title: `Saha işi ${String(at)}`,
        assigneeId: person.userId,
      });
    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await expect(page.locator('[data-item-row]').first()).toBeVisible();
    return page;
  };
  const listRoom = (page: Page): Locator => page.getByRole('grid').locator('../../..');
  const screen = (page: Page): Locator => page.locator('[data-page-scrolls]');
  const beyond = (page: Page): Promise<number> =>
    screen(page).evaluate((one) => one.scrollHeight - one.clientHeight);

  test('the list keeps its room, the screen scrolls to it, and with room to spare it stays still @look', async ({
    newcomer,
  }) => {
    const page = await mine(newcomer);
    for (const size of SHORT) {
      const at = `${String(size.width)}×${String(size.height)}`;
      await page.setViewportSize(size);
      await expect
        .poll(async () => {
          const box = Math.round((await listRoom(page).boundingBox())?.height ?? 0);
          const shown = await screen(page).evaluate((one) => one.clientHeight);
          return box - Math.min(size.width < PHONE ? PHONE_FLOOR : FLOOR, shown);
        }, at)
        .toBeGreaterThanOrEqual(0);
      await screen(page).evaluate((one) => {
        one.scrollTop = one.scrollHeight;
      });
      const box = await listRoom(page).boundingBox();
      expect((box?.y ?? 0) + (box?.height ?? 0), at).toBeLessThanOrEqual(size.height + 0.5);
      await contain(listRoom(page));
      expect(
        await listRoom(page).evaluate((one) => {
          const probe = one.appendChild(document.createElement('i'));
          probe.style.cssText = 'position:fixed;bottom:0;left:0;width:1px;height:1px';
          const { bottom, left } = probe.getBoundingClientRect();
          probe.remove();
          return [Math.round(bottom), Math.round(left)];
        }),
        at,
      ).toEqual([size.height, 0]);
    }
    for (const size of [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      await expect.poll(() => beyond(page), String(size.width)).toBe(0);
    }
    await page.setViewportSize({ width: 375, height: 667 });
    for (const at of [0, 1])
      await expect.poll(() => inSight(page.locator('[data-item-row]').nth(at))).toBe(true);
  });

  test('a list of two rows ends under them, in its room (D-449)', async ({ newcomer }) => {
    const page = await mine(newcomer, 2);
    const frame = page.getByRole('grid').locator('../..');
    // Every section stands open with its add line, so only a tall window has room past two rows.
    await page.setViewportSize({ width: 1440, height: 1200 });
    const grid = page.getByRole('grid');
    await expect.poll(() => grid.evaluate((one) => one.scrollHeight - one.clientHeight)).toBe(0);
    await expect.poll(() => beyond(page)).toBe(0);
    const box = await frame.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThan(1100);
  });

  test('the keys, the chosen rows’ bar and a dragged row stay in the window', async ({
    newcomer,
  }) => {
    const page = await mine(newcomer);
    await page.setViewportSize({ width: 720, height: 450 });
    const rows = page.locator('[data-item-row]');
    await rows.first().focus();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowDown');
    await expect.poll(() => inSight(page.locator('[data-item-row]:focus'))).toBe(true);
    await screen(page).evaluate((one) => {
      one.scrollTop = 0;
    });
    await page.keyboard.press(' ');
    const bar = page.locator('[data-selection-bar]');
    await expect
      .poll(async () => {
        const box = await bar.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= 450.5;
      })
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);

    // Here the list is half under the window's foot until the drag brings the screen to it.
    const grid = page.getByRole('grid');
    await grid.evaluate((one) => {
      one.scrollTop = 0;
    });
    await screen(page).evaluate((one) => {
      one.scrollTop = 0;
    });
    // The first item's row by its place, not the first drawn: the list is drawn in windows. Hovering brings it into sight.
    const first = page.locator('[data-item-row][data-index="0"]');
    await first.hover();
    const from = await first.boundingBox();
    if (from === null) throw new Error('no row');
    await page.mouse.move(from.x + from.width / 3, from.y + from.height / 2);
    await page.mouse.down();
    const foot = (): Promise<number> =>
      grid.evaluate((one) => Math.round(one.getBoundingClientRect().bottom));
    expect(await foot()).toBeGreaterThan(450);
    await page.mouse.move(from.x + from.width / 3 + 30, 448, { steps: 8 });
    // The whole list is in the window now, and its edge scrolls it.
    await expect.poll(foot).toBeLessThanOrEqual(450);
    await expect.poll(() => grid.evaluate((one) => one.scrollTop)).toBeGreaterThan(200);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});
