/**
 * The List's column heads resize, move and open their menu (D-440), end to end with real keys and a real mouse:
 *
 * - from the first row ↑ reaches the head; Shift+F10, the menu key and Alt+↓ open the column's menu (Alt+↓ never the next unread
 *   channel), Escape gives the focus back to the head;
 * - Width, Set with the arrow keys, from the menu: → and Shift+→ widen the column on the screen, Enter keeps it in the address, Escape puts it back;
 * - a grip dragged keeps the edge under the pointer, on the edge that moves (Item takes the room to spare at 1440), a double
 *   click gives the standard width back;
 * - a head dragged lands where its line is; Escape puts it back;
 * - a coarse pointer always sees the chevrons, and the grips are 24 px.
 */
import type { Browser, BrowserContextOptions, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { uniqueName, type ApiClient, type Tenant } from './support';
import { makeProject, populate, projectReady } from './projects-world';

test.use({ ownPeople: { per: 'file' } });

const grid = (page: Page): Locator => page.getByRole('main').getByRole('treegrid');
/** A head by the start of its name: a sorted head's name says its place too. */
const head = (page: Page, name: string): Locator =>
  grid(page).getByRole('columnheader', { name: new RegExp(`^${name}(,|$)`) });
const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const focusedHead = (page: Page): Promise<string | null> =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['headCol'] ?? null);

/**
 * The menu is gone and the focus is on its head again. The menu gives the focus back a turn after it leaves the page, so a key
 * pressed, or the focus read, between the two is not the head's (#2087).
 */
const menuClosedOnto = async (page: Page, menu: Locator, column: string): Promise<void> => {
  await expect(menu).toHaveCount(0);
  await expect.poll(() => focusedHead(page)).toBe(column);
};

/**
 * The columns whose name is cut short, or lies under its menu's button: one that is seen, and for a finger one that answers
 * there whether it is seen or not.
 */
const unreadNames = (page: Page): Promise<(string | null)[]> =>
  page.locator('[role="columnheader"]:has([data-head-menu])').evaluateAll((heads) =>
    heads.flatMap((head) => {
      const word = head.querySelector('span.truncate');
      const button = head.querySelector('[data-head-menu]');
      if (word === null || button === null) return [];
      const words = document.createRange();
      words.selectNodeContents(word);
      const text = words.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const cut = word.scrollWidth > word.clientWidth;
      const there =
        matchMedia('(pointer: coarse)').matches || getComputedStyle(button).opacity !== '0';
      const covered = there && text.right > box.left + 0.5 && text.left < box.right - 0.5;
      return cut || covered ? [word.textContent] : [];
    }),
  );

/** Where each head's name is drawn: what a pointer passing over the heads must not move. */
// Each name's place in its own head: the screen around the head row may move (a connection's bar above it), a name not.
const namePlaces = (page: Page): Promise<string[]> =>
  page.locator('[role="columnheader"] span.truncate').evaluateAll((words) =>
    words.map((word) => {
      const { x, width } = word.getBoundingClientRect();
      const head = word.closest('[role="columnheader"]')?.getBoundingClientRect().x ?? 0;
      return `${word.textContent}:${String(Math.round(x - head))}:${String(Math.round(width))}`;
    }),
  );

/**
 * Another address of the List on the page already loaded, as the application's own link goes there, so a test loads once.
 * What was open is let go first.
 */
const visit = async (page: Page, url: string): Promise<void> => {
  await page.keyboard.press('Escape');
  await page.evaluate((to) => {
    history.replaceState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, url);
  await expect(page.getByRole('menu')).toHaveCount(0);
  const sorted = new URL(page.url()).searchParams.get('sort');
  await expect(grid(page).locator('[role="columnheader"][data-sorted]')).toHaveCount(
    sorted === null ? 0 : sorted.split(',').length,
  );
};

/** A page of its own, loaded on the project once, for a screen the fixtures' page is not: a finger's, or another language's. */
const onScreen = async (
  browser: Browser,
  from: Page,
  options: BrowserContextOptions,
  project: { readonly path: string; readonly name: string },
  run: (page: Page) => Promise<void>,
): Promise<void> => {
  const baseURL = test.info().project.use.baseURL;
  const context = await browser.newContext({
    storageState: await from.context().storageState(),
    ...(baseURL === undefined ? {} : { baseURL }),
    ...options,
  });
  try {
    const page = await context.newPage();
    await page.goto(project.path);
    await projectReady(page, project.name);
    await run(page);
  } finally {
    await context.close();
  }
};

/**
 * A finger's tap on a head of the List as `reset` leaves it, at the place `across` picks. Taken again where the head stood
 * elsewhere after the tap than at its measure: a bar above the List had come or gone between the two.
 */
const tapHead = async (
  page: Page,
  head: Locator,
  reset: () => Promise<void>,
  across: (box: { x: number; width: number }) => Promise<number> | number,
): Promise<void> => {
  await expect(async () => {
    await reset();
    // The frame scrolls sideways at some widths: the head is brought into it before a finger meets it.
    await head.evaluate((one) => {
      one.scrollIntoView({ inline: 'center', block: 'nearest' });
    });
    const box = await head.boundingBox();
    if (box === null) throw new Error('no box');
    await page.touchscreen.tap(await across(box), box.y + box.height / 2);
    expect((await head.boundingBox())?.y).toBe(box.y);
  }).toPass();
};

/** Hovers `target` until `button` reads `opacity`: a bar above the List may move the head from under the pointer once. */
const hoverUntil = async (target: Locator, button: Locator, opacity: string): Promise<void> => {
  await expect(async () => {
    await target.hover({ force: true });
    await expect(button).toHaveCSS('opacity', opacity, { timeout: 1000 });
  }).toPass();
};

/**
 * The menu buttons in view that do not answer across 44 px of their own column and the head's height, or that answer under
 * the head, over the first row. (44 px of height needs a taller head: `tree-view.tsx` sets its 36.)
 */
const smallTargets = (page: Page): Promise<(string | null | undefined)[]> =>
  page.locator('[data-head-menu]').evaluateAll((buttons) =>
    buttons.flatMap((button) => {
      const column = button.closest('[role="columnheader"]');
      const head = column?.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
      if (head === undefined || x + 22 > innerWidth) return [];
      const hits = (atX: number, atY: number): boolean =>
        button.contains(document.elementFromPoint(atX, atY));
      const answers = [
        [x - 21, y],
        [x + 21, y],
        [x, head.top + 1],
        [x, head.bottom - 2],
      ].every(([atX, atY]) => hits(atX ?? 0, atY ?? 0));
      const own = box.left >= head.left - 0.5 && box.right <= head.right + 0.5;
      return answers && own && !hits(x, head.bottom + 1)
        ? []
        : [column?.getAttribute('data-head-col')];
    }),
  );

/** The grips in view that something else answers over, at their middle or either side of it. */
const coveredGrips = (page: Page): Promise<(string | null | undefined)[]> =>
  page.locator('[data-grip]').evaluateAll((grips) =>
    grips.flatMap((grip) => {
      const box = grip.getBoundingClientRect();
      const y = box.top + box.height / 2;
      if (box.right > innerWidth) return [];
      const whole = [box.left + 2, box.left + box.width / 2, box.right - 2].every(
        (x) => document.elementFromPoint(x, y) === grip,
      );
      return whole ? [] : [grip.closest('[role="columnheader"]')?.getAttribute('data-head-col')];
    }),
  );

/** The sorted arrows in view that something opaque is drawn over. */
const hiddenArrows = (page: Page): Promise<number> =>
  page
    .locator('[data-sorted] [data-head-slot]')
    .evaluateAll(
      (slots) =>
        slots.filter(
          (slot) =>
            slot.querySelector('[data-sort-mark]') === null ||
            getComputedStyle(slot.querySelector('[data-head-menu]') ?? slot).opacity !== '0',
        ).length,
    );

/** The columns whose head does not stand over their cells. */
const offCells = (page: Page): Promise<(string | null)[]> =>
  page.locator('[role="columnheader"][data-head-col]').evaluateAll((heads) => {
    const row = [...document.querySelectorAll('[role="row"]')].find(
      (each) => each.querySelectorAll('[role="gridcell"]').length >= heads.length,
    );
    const lefts = [...(row?.querySelectorAll('[role="gridcell"]') ?? [])].map(
      (cell) => cell.getBoundingClientRect().left,
    );
    return row === undefined
      ? ['no row']
      : heads.flatMap((head) => {
          const { left } = head.getBoundingClientRect();
          return lefts.some((each) => Math.abs(each - left) <= 1)
            ? []
            : [head.getAttribute('data-head-col')];
        });
  });

/** A List's address with more said to it. */
const at = (path: string, query: string): string =>
  query === '' ? path : `${path}${path.includes('?') ? '&' : '?'}${query}`;

/** The orders a head's name must stay whole under: none, each narrow column's, and a chain of two. */
const ORDERS = [
  '',
  'sort=due',
  'sort=priority',
  'sort=estimate',
  'sort=due,priority',
  'sort=estimate,due',
];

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

  test('the keys open the column menu and resize from it: Shift+F10, the menu key, Alt+↓, Width', async ({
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
    await menuClosedOnto(page, menu, 'due');
    await page.keyboard.press('ContextMenu');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await menuClosedOnto(page, menu, 'due');
    // Alt+↓ is the next unread channel elsewhere: on a head it opens the menu and the screen stays.
    const here = page.url();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(menu).toBeVisible();
    expect(page.url()).toBe(here);
    // The width mode: the arrows widen the column on the screen, Enter keeps it.
    const setWidth = page.getByRole('menuitem', { name: 'Set with the arrow keys' });
    await menu.getByRole('menuitem', { name: 'Width' }).press('Enter');
    await setWidth.press('Enter');
    await menuClosedOnto(page, menu, 'due');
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
    await menu.getByRole('menuitem', { name: 'Width' }).press('Enter');
    await setWidth.press('Enter');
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
    // With text selected on the page, as a person may have it: WebKit would drag the selection from the menu's button.
    await page.evaluate(() => {
      window.getSelection()?.selectAllChildren(document.body);
    });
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

  // A browser moves a finger's click to what answers near it: at a column's edge that must still be the column's own. The rule
  // is held in `column-head.test.tsx`; here only that Chromium, which moves such clicks, meets it at the edges it missed.
  test('a finger at a head’s edge acts on that column alone: its sort, or its menu', async ({
    browser,
    browserName,
    signIn,
    api,
    tenant,
    page,
  }) => {
    test.skip(browserName !== 'chromium', 'WebKit moves no click to a neighbouring head');
    const project = await aProject({ signIn, api, tenant });
    // A desk's touch screen: the frame has room, so a grip stands before its column, over the neighbour.
    const screen = { viewport: { width: 1440, height: 844 }, hasTouch: true, locale: 'en-US' };
    await onScreen(browser, page, screen, project, async (tablet) => {
      const wrong: string[] = [];
      // From a column's left edge for a positive offset, from its right for a negative one.
      for (const [column, off] of [
        ['title', -3],
        ['priority', -3],
        ['estimate', 1],
      ] as const) {
        await tapHead(
          tablet,
          tablet.locator(`[data-head-col="${column}"]`),
          () => visit(tablet, project.path),
          (box) => (off > 0 ? box.x + off : box.x + box.width + off),
        );
        const acted = async (): Promise<string> => {
          const sorted = param(tablet, 'sort');
          const opened = await tablet.evaluate(() =>
            document.querySelector('[data-menu-open]')?.getAttribute('data-head-col'),
          );
          if (typeof opened === 'string') return `menu ${opened}`;
          return sorted === null ? 'nothing' : `sort ${sorted.replace('-', '')}`;
        };
        await expect
          .poll(acted)
          .not.toBe('nothing')
          // Nothing done is told below, with every other edge.
          .catch(() => undefined);
        const did = await acted();
        if (did !== `sort ${column}` && did !== `menu ${column}`)
          wrong.push(`${column} ${String(off)}: ${did}`);
      }
      expect(wrong).toEqual([]);
    });
  });

  for (const locale of ['en-US', 'tr-TR']) {
    test(`a mouse reads every head’s name whole, at rest and hovered (${locale}) @look`, async ({
      browser,
      signIn,
      api,
      tenant,
      page,
    }) => {
      const project = await aProject({ signIn, api, tenant });
      const { path } = project;
      const screen = { viewport: { width: 1440, height: 900 }, locale };
      await onScreen(browser, page, screen, project, async (desk) => {
        for (const order of ORDERS) {
          await visit(desk, at(path, order));
          expect(await unreadNames(desk), `${order} at rest`).toEqual([]);
          const places = await namePlaces(desk);
          const heads = desk.locator('[role="columnheader"]:has([data-head-menu])');
          for (const one of await heads.all()) {
            const sorted = (await one.getAttribute('data-sorted')) !== null;
            // On the name, as a person sorting goes: a sorted column keeps its arrow in sight.
            const button = one.locator('[data-head-menu]');
            await hoverUntil(one.locator('span.truncate'), button, sorted ? '0' : '1');
            expect(await hiddenArrows(desk), `${order} hovered`).toBe(0);
            expect(await unreadNames(desk), `${order} hovered`).toEqual([]);
            expect(await namePlaces(desk), `${order} hovered`).toEqual(places);
            // On the button itself the chevron stands over the type, or over the arrow.
            await hoverUntil(button, button, '1');
            expect(await unreadNames(desk), `${order} hovered`).toEqual([]);
            expect(await namePlaces(desk), `${order} hovered`).toEqual(places);
          }
        }
        // From the keyboard a focused head shows its chevron, a sorted one its arrow.
        await visit(desk, at(path, 'sort=priority'));
        await desk.mouse.move(0, 0);
        await desk.locator('[data-head-col="due"]').focus();
        await desk.keyboard.press('ArrowRight');
        await expect(desk.locator('[data-head-col="priority"]')).toBeFocused();
        await expect(desk.locator('[data-head-col="priority"] [data-head-menu]')).toHaveCSS(
          'opacity',
          '0',
        );
        await desk.keyboard.press('ArrowLeft');
        await expect(desk.locator('[data-head-col="due"] [data-head-menu]')).toHaveCSS(
          'opacity',
          '1',
        );
        // A column narrowed until its name and the chevron have nothing to spare between them.
        await visit(desk, at(path, 'w=priority.88'));
        await hoverUntil(
          desk.locator('[data-head-col="priority"]'),
          desk.locator('[data-head-col="priority"] [data-head-menu]'),
          '1',
        );
        expect(await unreadNames(desk), 'priority.88 hovered').toEqual([]);
        // Narrowed past its name a column cuts it, and still neither moves it nor lays its button over it.
        await visit(
          desk,
          at(path, 'w=status.96,assignee.44,due.80,priority.44,estimate.64&sort=priority'),
        );
        const places = await namePlaces(desk);
        await desk.locator('[data-head-col="due"]').hover();
        expect(await namePlaces(desk)).toEqual(places);
      });
    });

    const tabletScreen = { viewport: { width: 1180, height: 820 }, hasTouch: true, locale };

    test(`a finger has a 44 px menu button on every head, over no name (${locale}) @look`, async ({
      browser,
      signIn,
      api,
      tenant,
      page,
    }) => {
      const project = await aProject({ signIn, api, tenant });
      const { path } = project;
      await onScreen(browser, page, tabletScreen, project, async (tablet) => {
        for (const order of ORDERS) {
          await visit(tablet, at(path, order));
          await expect(tablet.locator('[data-head-menu]').first()).toBeAttached();
          expect(await unreadNames(tablet), order).toEqual([]);
          expect(await smallTargets(tablet), order).toEqual([]);
          const sorted = order === '' ? 0 : order.split(',').length;
          await expect(
            tablet.locator('[role="columnheader"][data-sorted] [data-sort-mark]:visible'),
          ).toHaveCount(sorted);
          // The button is seen on every head but a sorted one, whose arrow it leaves in sight.
          expect(
            await tablet
              .locator('[data-head-menu]')
              .evaluateAll(
                (buttons) => buttons.filter((one) => getComputedStyle(one).opacity === '0').length,
              ),
          ).toBe(sorted);
        }
        await visit(tablet, path);
        expect(
          Math.round((await tablet.locator('[data-grip]').first().boundingBox())?.width ?? 0),
        ).toBe(24);
        expect(await coveredGrips(tablet)).toEqual([]);
        expect(await offCells(tablet)).toEqual([]);
        // Columns as narrow as they go: the name is cut short of the button, never under it.
        await visit(tablet, at(path, 'w=status.96,assignee.44,due.80,priority.44,estimate.64'));
        // The address did narrow them.
        await expect
          .poll(async () =>
            Math.round(
              (await tablet.locator('[data-head-col="priority"]').boundingBox())?.width ?? 0,
            ),
          )
          .toBe(44);
        expect(await smallTargets(tablet)).toEqual([]);
        expect(await offCells(tablet)).toEqual([]);
        expect(
          await tablet.locator('[role="columnheader"]:has([data-head-menu])').evaluateAll((heads) =>
            heads.flatMap((head) => {
              const word = head.querySelector('span.truncate')?.getBoundingClientRect();
              const box = head.querySelector('[data-head-menu]')?.getBoundingClientRect();
              if (word === undefined || box === undefined || word.width === 0) return [];
              return word.left < box.right - 0.5 && word.right > box.left + 0.5
                ? [head.getAttribute('data-head-col')]
                : [];
            }),
          ),
        ).toEqual([]);
      });
    });

    // On its name, beside its button, and on the grip that lies over its end.
    test(`a finger’s tap sorts the column it lands on (${locale})`, async ({
      browser,
      signIn,
      api,
      tenant,
      page,
    }) => {
      const project = await aProject({ signIn, api, tenant });
      await onScreen(browser, page, tabletScreen, project, async (tablet) => {
        for (const column of ['status', 'due', 'priority', 'estimate']) {
          const head = tablet.locator(`[data-head-col="${column}"]`);
          for (const spot of ['name', 'beside', 'grip'] as const) {
            await tapHead(
              tablet,
              head,
              () => visit(tablet, project.path),
              async (box) => {
                const word = await head.locator('span.truncate').boundingBox();
                if (word === null) throw new Error('no name');
                return {
                  name: word.x + word.width / 2,
                  // The name's first pixels, beside the menu's button.
                  beside: word.x + 2,
                  grip: box.x + box.width - 12,
                }[spot];
              },
            );
            await expect.poll(() => param(tablet, 'sort'), `${column} ${spot}`).toContain(column);
            expect(param(tablet, 'w'), `${column} ${spot}`).toBeNull();
          }
        }
      });
    });

    test(`a finger sets widths from the menu, and the width mode moves no name (${locale})`, async ({
      browser,
      signIn,
      api,
      tenant,
      page,
    }) => {
      const project = await aProject({ signIn, api, tenant });
      await onScreen(browser, page, tabletScreen, project, async (tablet) => {
        // At either edge of a column the box of the button stays, empty.
        for (const column of ['status', 'estimate']) {
          await visit(tablet, project.path);
          const head = tablet.locator(`[data-head-col="${column}"]`);
          // In its own head, as `namePlaces` reads it.
          const nameAt = (): Promise<number> =>
            head
              .locator('span.truncate')
              .evaluate(
                (word) =>
                  word.getBoundingClientRect().x -
                  (word.closest('[role="columnheader"]')?.getBoundingClientRect().x ?? 0),
              );
          await head.locator('[data-head-menu]').tap();
          await tablet.keyboard.press('Escape');
          await expect(tablet.getByRole('menu')).toHaveCount(0);
          const rest = await nameAt();
          await head.locator('[data-head-menu]').tap();
          // Width is the menu's last line, and the arrow keys its own last one.
          await tablet.getByRole('menuitem').last().tap();
          await tablet.getByRole('menuitem').last().tap();
          await expect(head).toHaveAttribute('data-width-mode', '');
          expect(await nameAt(), column).toBe(rest);
        }
        await visit(
          tablet,
          at(project.path, 'w=status.96,assignee.44,due.80,priority.44,estimate.64'),
        );
        // A narrow neighbour's button covers a column's grip: the menu still widens and resets any column by a tap alone, so
        // none is held narrow.
        const narrowed = tablet.locator('[data-head-col="due"]');
        const width = async (): Promise<number> =>
          Math.round((await narrowed.boundingBox())?.width ?? 0);
        await narrowed.locator('[data-head-menu]').tap();
        await tablet.getByRole('menuitem').last().tap();
        const widths = tablet.getByRole('menu').last().getByRole('menuitem');
        await expect(widths).toHaveCount(4);
        // Narrower, Wider, Reset width, the arrow keys.
        await widths.nth(1).tap();
        await expect.poll(width).toBe(112);
        await widths.nth(2).tap();
        await expect.poll(width).toBe(96);
      });
    });
  }
});
