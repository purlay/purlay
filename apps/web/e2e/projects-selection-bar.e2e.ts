/**
 * The bar for chosen rows fits its list at every width from 721 up (#2520): whole, every button of it pressed where it is drawn,
 * and what has no room on it one press further, in "⋯". The List, the Board and My work, in English and Turkish, the sidebar
 * open (at 900 it leaves the list the least room there is) and closed.
 *
 * What stays on the bar is measured, so no test says which action is where: only that each is in one of the two places.
 */
import type { Browser, BrowserContextOptions, Locator, Page } from '@playwright/test';
import type { ChangeWorkItemsRequest } from '@purlay/types';
import { expectFocused } from './arrows';
import { expect, test } from './fixtures';
import {
  addItem,
  copiesOf,
  itemRow,
  makeProject,
  projectReady,
  snapshotOf,
} from './projects-world';
import { isNarrow, uniqueName, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const HEIGHT = 900;
const WIDTHS = [721, 740, 900, 1024, 1440] as const;
/** A finger's target (UX §13). */
const TOUCH_PX = 44;

interface Words {
  readonly locale: string;
  readonly bar: string;
  readonly more: string;
  readonly clear: string;
  readonly actions: readonly string[];
  readonly mine: readonly string[];
}
const ENGLISH: Words = {
  locale: 'en-US',
  bar: 'Selected items',
  more: 'More',
  clear: 'Clear selection',
  actions: ['Status', 'Assignee', 'Priority', 'Due date', 'Estimate', 'Move', 'Delete'],
  mine: ['Mark done', 'Due date', 'Move to'],
};
const TURKISH: Words = {
  locale: 'tr-TR',
  bar: 'Seçili işler',
  more: 'Daha fazla',
  clear: 'Seçimi temizle',
  actions: ['Durum', 'Atanan kişi', 'Öncelik', 'Son tarih', 'Tahmin', 'Taşı', 'Sil'],
  mine: ['Bitti yap', 'Son tarih', 'Taşı'],
};

const barOf = (page: Page, words: Words): Locator =>
  page.getByRole('toolbar', { name: words.bar, exact: true });

/** What of the bar cannot be seen or pressed whole: the bar past its list's frame, a button past it or under something. */
const notWhole = (bar: Locator): Promise<string[]> =>
  bar.evaluate((element: HTMLElement) => {
    const frame = element.offsetParent?.getBoundingClientRect();
    if (frame === undefined) return ['no frame'];
    const past = (box: DOMRect): boolean => box.left < frame.left || box.right > frame.right;
    const said = past(element.getBoundingClientRect()) ? ['the bar'] : [];
    for (const button of element.querySelectorAll('button')) {
      const box = button.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const pressed = [box.left + 2, box.left + box.width / 2, box.right - 2].every((x) =>
        button.contains(document.elementFromPoint(x, middle)),
      );
      if (past(box) || !pressed)
        said.push(button.getAttribute('aria-label') ?? button.textContent.trim());
    }
    return said;
  });

/** The bar's buttons with less than 44 for a finger: by where it lands, not the box drawn, which a press area may reach past. */
const smallForAFinger = (bar: Locator): Promise<string[]> =>
  bar.evaluate(
    (element, reach) =>
      [...element.querySelectorAll('button')].flatMap((button) => {
        const box = button.getBoundingClientRect();
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        const answers = [
          [x - reach, y],
          [x + reach, y],
          [x, y - reach],
          [x, y + reach],
        ].every(([left = 0, top = 0]) => button.contains(document.elementFromPoint(left, top)));
        return answers ? [] : [button.getAttribute('aria-label') ?? button.textContent];
      }),
    TOUCH_PX / 2 - 1,
  );

/** The actions neither on the bar nor in its "⋯". */
const unreachable = async (
  page: Page,
  words: Words,
  actions: readonly string[],
): Promise<string[]> => {
  const bar = barOf(page, words);
  // Read in one look: button by button, the bar could be measured again between two of them.
  const onBar = await bar
    .getByRole('button')
    .evaluateAll((all) =>
      all.map((button) => button.getAttribute('aria-label') ?? button.textContent.trim()),
    );
  const missing = actions.filter((name) => !onBar.includes(name));
  if (missing.length === 0 || !onBar.includes(words.more)) return missing;
  await bar.getByRole('button', { name: words.more, exact: true }).click();
  const menu = page.getByRole('menu', { name: words.more, exact: true });
  await expect(menu).toBeVisible();
  const left: string[] = [];
  for (const name of missing)
    if ((await menu.getByRole('menuitem', { name, exact: true }).count()) === 0) left.push(name);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  return left;
};

/** The page drawn at a new width, its bar measured for it: a list's new size is told within the frame that draws it. */
const drawnAt = async (page: Page, width: number): Promise<void> => {
  await page.waitForFunction((wanted) => window.innerWidth === wanted, width);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
};

/** At each width: the bar whole, its Clear on it, and every action on it or in "⋯". */
const fitsAt = async (
  page: Page,
  words: Words,
  actions: readonly string[],
  widths: readonly number[] = WIDTHS,
): Promise<void> => {
  const bar = barOf(page, words);
  for (const width of widths) {
    await page.setViewportSize({ width, height: HEIGHT });
    await drawnAt(page, width);
    await expect.poll(() => notWhole(bar), `past the frame at ${String(width)}`).toEqual([]);
    await expect(bar.getByRole('button', { name: words.clear, exact: true })).toBeVisible();
    expect(await unreachable(page, words, actions), `out of reach at ${String(width)}`).toEqual([]);
  }
};

/** At each width: the bar whole, and 44 for a finger on every button of it. */
const fingerFitsAt = async (page: Page, bar: Locator): Promise<void> => {
  for (const width of [721, 900, 1024, 1440]) {
    await page.setViewportSize({ width, height: HEIGHT });
    // From 721 to 900 the sidebar comes a frame late: the bar is whole without it, then cut until it is measured for its list.
    await drawnAt(page, width);
    await expect.poll(() => notWhole(bar), `past the frame at ${String(width)}`).toEqual([]);
    expect(await smallForAFinger(bar), `at ${String(width)}`).toEqual([]);
  }
};

/** The person's session in a browser of another language or pointer. */
const onScreen = async (
  browser: Browser,
  from: Page,
  options: BrowserContextOptions,
  run: (page: Page) => Promise<void>,
): Promise<void> => {
  const { baseURL, ignoreHTTPSErrors } = test.info().project.use;
  const context = await browser.newContext({
    storageState: await from.context().storageState(),
    reducedMotion: 'reduce',
    ...(baseURL === undefined ? {} : { baseURL }),
    ...(ignoreHTTPSErrors === undefined ? {} : { ignoreHTTPSErrors }),
    ...options,
  });
  try {
    await run(await context.newPage());
  } finally {
    await context.close();
  }
};

/** Every change of many items is refused for each of them, so My work's bar says how many are left, with Retry. */
const refuseChanges = (page: Page, items: string): Promise<unknown> =>
  page.route(`**${items}/changes`, (route) => {
    const { changes } = route.request().postDataJSON() as ChangeWorkItemsRequest;
    return route.fulfill({
      status: 200,
      json: {
        results: changes.map(({ itemId }) => ({
          itemId,
          outcome: 'refused',
          error: { code: 'WORK_ITEM_CHANGED', message: 'refused' },
        })),
      },
    });
  });

/** Each test sets its own widths, so the narrow project would only run them again. */
test.skip(({ page }) => isNarrow(page), 'sets its own widths');

const TITLES = ['Kira sözleşmesi', 'Raf montajı', 'Tabela tasarımı'] as const;

/** A Blank project of three items, and how the server holds them. */
const threeItems = async (
  owner: ApiClient,
  tenant: Tenant,
): Promise<{
  readonly path: string;
  readonly name: string;
  readonly held: () => ReturnType<typeof snapshotOf>;
}> => {
  const name = uniqueName('Seçim çubuğu');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  for (const title of TITLES) await addItem(owner, tenant.workspaceId, made.detail.id, title);
  return {
    path: made.path,
    name,
    held: () => snapshotOf(owner, tenant.workspaceId, made.detail.id),
  };
};

const chooseRow = async (page: Page, title: string): Promise<void> => {
  await itemRow(page, title).hover();
  await itemRow(page, title).getByRole('checkbox').click();
};

/** The List at 900 with the first two rows chosen, the sidebar open. */
const chosenAt900 = async (page: Page, path: string, name: string): Promise<void> => {
  await page.setViewportSize({ width: 900, height: HEIGHT });
  await page.goto(path);
  await projectReady(page, name);
  await chooseRow(page, TITLES[0]);
  await chooseRow(page, TITLES[1]);
};

test.describe('the bar for chosen rows fits its list', () => {
  for (const words of [ENGLISH, TURKISH]) {
    test(`on the List and the Board, from 721 to 1440 (${words.locale})`, async ({
      browser,
      page: signedIn,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(90_000);
      const made = await threeItems(api('dogancan'), tenant);
      await signIn();
      const screen = { viewport: { width: 1440, height: HEIGHT }, locale: words.locale };
      await onScreen(browser, signedIn, screen, async (page) => {
        await page.goto(made.path);
        await projectReady(page, made.name);
        await chooseRow(page, TITLES[0]);
        await fitsAt(page, words, words.actions);

        await page.goto(`${made.path}?view=board`);
        await projectReady(page, made.name);
        await page
          .locator('[data-board-card]')
          .filter({ hasText: TITLES[0] })
          .click({ modifiers: ['ControlOrMeta'] });
        await fitsAt(page, words, words.actions);
      });
    });
  }

  test('with the sidebar closed, and with 1440’s room only Estimate is in “⋯”', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await page.goto(made.path);
    await projectReady(page, made.name);
    await chooseRow(page, TITLES[0]);
    const bar = barOf(page, ENGLISH);
    // "⋯" and Clear are the two with no words. The List keeps Estimate in "⋯" at every width (#2939).
    const onBar = ENGLISH.actions.filter((name) => name !== 'Estimate');
    await expect(bar.getByRole('button')).toHaveText([...onBar, '', '']);
    await bar.getByRole('button', { name: ENGLISH.more, exact: true }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Estimate']);
    await page.keyboard.press('Escape');
    await page
      .getByRole('complementary', { name: 'Workspace' })
      .getByRole('button', { name: 'Hide sidebar' })
      .click();
    await fitsAt(page, ENGLISH, ENGLISH.actions, [900, 1024, 1440]);
  });

  test('on My work, with what could not be changed and Retry on it too', async ({
    browser,
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('bar-fits');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Bar fits',
      slug: `bar-fits-${crypto.randomUUID().slice(0, 8)}`,
    });
    const items = `/api/workspaces/${workspace.id}/work-items`;
    for (const title of TITLES) await person.api.post(items, { title, assigneeId: person.userId });
    for (const [pass, words] of [ENGLISH, TURKISH].entries()) {
      const screen = { viewport: { width: 1440, height: HEIGHT }, locale: words.locale };
      await onScreen(browser, await person.page(), screen, async (page) => {
        await page.goto(`/w/${workspace.slug}/projects/mine`);
        for (const title of TITLES) await chooseRow(page, title);
        await fitsAt(page, words, words.mine);

        await refuseChanges(page, items);
        const bar = barOf(page, words);
        const buttons = bar.getByRole('button');
        const before = await buttons.count();
        await bar.getByRole('button', { name: words.mine[0] ?? '', exact: true }).click();
        await expect(buttons).toHaveCount(before + 1);
        await fitsAt(page, words, words.mine);

        // At 900 Move to is a submenu of "⋯": a section pressed in it takes the chosen items, and the bar goes with them.
        await page.setViewportSize({ width: 900, height: HEIGHT });
        await bar.getByRole('button', { name: words.more, exact: true }).click();
        const moveTo = words.mine[2] ?? '';
        const entry = page.getByRole('menuitem', { name: moveTo, exact: true });
        await expect(entry).toBeVisible();
        // The toast about the refused change stands where the menu opens: under it, or the entry could not be pressed.
        expect(
          await entry.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
            return element.contains(document.elementFromPoint(x, y));
          }),
        ).toBe(true);
        await page.getByRole('menuitem', { name: moveTo, exact: true }).click();
        const sections = page.getByRole('menu', { name: moveTo, exact: true });
        // Another section each time: the items are in the first one already when the second language comes.
        await sections.getByRole('menuitem').nth(pass).click();
        await expect(bar).toHaveCount(0);
      });
    }

    const touch = {
      viewport: { width: 1440, height: HEIGHT },
      hasTouch: true,
      locale: ENGLISH.locale,
    };
    await onScreen(browser, await person.page(), touch, async (page) => {
      await page.goto(`/w/${workspace.slug}/projects/mine`);
      for (const title of TITLES) await itemRow(page, title).getByRole('checkbox').click();
      await refuseChanges(page, items);
      const bar = barOf(page, ENGLISH);
      await bar.getByRole('button', { name: 'Mark done', exact: true }).click();
      await expect(bar.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
      await fingerFitsAt(page, bar);
    });
  });
});

/** The bar's box, its list's left and the panel's: where the bar stands beside the open panel. */
const besidePanel = (
  page: Page,
  bar: Locator,
): Promise<{ readonly over: number; readonly offMiddle: number }> =>
  bar.evaluate((element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    const list = element.offsetParent;
    const panel = document.querySelector('[data-item-panel]')?.getBoundingClientRect();
    if (list === null || panel === undefined) return { over: 1, offMiddle: 1 };
    const left = list.getBoundingClientRect().left + list.clientLeft;
    return {
      over: Math.max(0, box.right - panel.left, left - box.left),
      // Half a pixel is the browser's rounding.
      offMiddle: Math.floor(Math.abs(box.left + box.width / 2 - (left + panel.left) / 2)),
    };
  });

test.describe('the bar beside the open item panel', () => {
  for (const width of [1440, 1024])
    test(`stands in what the panel leaves of the list, and never comes under the mouse that opened it (${String(width)})`, async ({
      browser,
      page: signedIn,
      signIn,
      api,
      tenant,
      world,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const name = uniqueName('Panelin yanı');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
        templateId: 'blank',
      });
      const model = await addItem(owner, tenant.workspaceId, made.detail.id, 'Koli 1');
      copiesOf(world.database, model, 39, 'Koli ', 2);
      await signIn();
      const screen = { viewport: { width, height: HEIGHT }, locale: ENGLISH.locale };
      await onScreen(browser, signedIn, screen, async (page) => {
        await page.goto(made.path);
        await projectReady(page, name);
        await page.locator('[data-item-row]').first().focus();
        await page.keyboard.press('Space');
        const bar = barOf(page, ENGLISH);
        await expect(bar).toBeVisible();

        // The lowest row whose title the bar leaves to be pressed: beside it where the list has the room, else over it.
        const at = await bar.evaluate((element: HTMLElement) => {
          const points = [...document.querySelectorAll('[data-item-row] [title]')].map((title) => {
            const box = title.getBoundingClientRect();
            return { title, x: box.left + 6, y: box.top + box.height / 2 };
          });
          const pressed = points.findLast(({ title, x, y }) =>
            title.contains(document.elementFromPoint(x, y)),
          );
          const { top, bottom } = element.getBoundingClientRect();
          return pressed === undefined
            ? null
            : { x: pressed.x, y: pressed.y, isBeside: top < pressed.y && pressed.y < bottom };
        });
        if (at === null) throw new Error('no row to press');
        expect(at.isBeside).toBe(width === 1440);
        await page.mouse.click(at.x, at.y);
        await expect(page.locator('[data-item-panel]')).toBeVisible();
        const isOnBar = (): Promise<boolean> =>
          bar.evaluate(
            (element, { x, y }) => element.contains(document.elementFromPoint(x, y)),
            at,
          );
        await drawnAt(page, width);
        expect(await isOnBar()).toBe(false);

        await page.mouse.move(at.x, 200);
        await expect
          .poll(() => besidePanel(page, bar), { message: 'beside the panel' })
          .toEqual({ over: 0, offMiddle: 0 });
        expect(await unreachable(page, ENGLISH, ENGLISH.actions)).toEqual([]);
        await expect(page.locator('[data-item-panel]')).toBeVisible();
      });
    });
});

test('on a phone every action is on the sheet or in its “⋯”, each with 44 for a finger', async ({
  browser,
  page: signedIn,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  const made = await threeItems(api('dogancan'), tenant);
  await signIn();
  for (const words of [ENGLISH, TURKISH]) {
    const screen = {
      viewport: { width: 1024, height: HEIGHT },
      hasTouch: true,
      locale: words.locale,
    };
    await onScreen(browser, signedIn, screen, async (page) => {
      await page.goto(made.path);
      await projectReady(page, made.name);
      await itemRow(page, TITLES[0]).getByRole('checkbox').click();
      const bar = barOf(page, words);
      const more = bar.getByRole('button', { name: words.more, exact: true });
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await drawnAt(page, width);
        await expect(more).toBeVisible();
        expect(await smallForAFinger(bar), `at ${String(width)}`).toEqual([]);
        expect(await unreachable(page, words, words.actions), `at ${String(width)}`).toEqual([]);
        // Closed by Escape, "⋯" has the focus and says its name over the button above it. The focus comes a moment after the menu
        // is gone: taken away before that, it would come back and the name with it.
        await expect(more).toBeFocused();
        await more.blur();
        await expect(page.getByRole('tooltip')).toHaveCount(0);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBe(0);
      }
    });
  }
});

test('on a phone a finger that closed “⋯” clears the choice with its next tap', async ({
  browser,
  page: signedIn,
  signIn,
  api,
  tenant,
}) => {
  const made = await threeItems(api('dogancan'), tenant);
  await signIn();
  const screen = {
    viewport: { width: 1024, height: HEIGHT },
    hasTouch: true,
    locale: ENGLISH.locale,
  };
  await onScreen(browser, signedIn, screen, async (page) => {
    await page.goto(made.path);
    await projectReady(page, made.name);
    await itemRow(page, TITLES[0]).getByRole('checkbox').tap();
    await page.setViewportSize({ width: 390, height: 844 });
    await drawnAt(page, 390);
    const bar = barOf(page, ENGLISH);
    await bar.getByRole('button', { name: ENGLISH.more, exact: true }).tap();
    const menu = page.getByRole('menu', { name: ENGLISH.more, exact: true });
    await expect(menu).toBeVisible();
    await page.touchscreen.tap(195, 60);
    await expect(menu).toHaveCount(0);
    expect(await smallForAFinger(bar)).toEqual([]);
    await bar.getByRole('button', { name: 'Clear selection', exact: true }).tap();
    await expect(bar).toHaveCount(0);
  });
});

test.describe('what the bar keeps in “⋯” at 900', () => {
  test('from the keys: a due date and a place, the focus back on “⋯” after each, held by the server', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await chosenAt900(page, made.path, made.name);
    const bar = barOf(page, ENGLISH);
    const more = bar.getByRole('button', { name: 'More', exact: true });
    const menu = page.getByRole('menu', { name: 'More', exact: true });
    const pick = async (name: string): Promise<void> => {
      await more.focus();
      await page.keyboard.press('Enter');
      await menu.getByRole('menuitem', { name, exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(menu).toHaveCount(0);
    };

    // Escape closes what "⋯" opened and nothing under it: the rows stay chosen.
    await pick('Due date');
    const days = page.getByRole('dialog', { name: 'Due date', exact: true });
    await expect(days.locator('[data-day]:focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(days).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(bar).toContainText('2 selected');

    await pick('Due date');
    await expect(days.locator('[data-day]:focus')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(more).toBeFocused();
    await expect
      .poll(async () => (await made.held()).filter((item) => item.dueOn !== null).length)
      .toBe(2);

    await pick('Move');
    const place = page.getByRole('combobox', { name: 'Move', exact: true });
    await expect(place).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(place).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(bar).toContainText('2 selected');

    await pick('Move');
    await expect(place).toBeFocused();
    await place.fill(TITLES[2]);
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await made.held()).filter((item) => item.parentId !== null).length)
      .toBe(2);
  });

  test('by the mouse: Delete puts both in the trash at once, and Undo brings both back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await chosenAt900(page, made.path, made.name);
    const bar = barOf(page, ENGLISH);
    const more = bar.getByRole('button', { name: 'More', exact: true });
    const menu = page.getByRole('menu', { name: 'More', exact: true });

    await more.click();
    await menu.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.locator('[data-work-toasts]')).toContainText('2 items moved to the trash');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await made.held()).length).toBe(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await made.held()).length).toBe(3);
  });

  for (const view of ['list', 'board'] as const)
    test(`with every item deleted from the bar, the page’s heading takes the focus (${view})`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const made = await threeItems(api('dogancan'), tenant);
      await signIn();
      await page.goto(view === 'list' ? made.path : `${made.path}?view=board`);
      await projectReady(page, made.name);
      for (const title of TITLES)
        if (view === 'list') await chooseRow(page, title);
        else
          await page
            .locator('[data-board-card]')
            .filter({ hasText: title })
            .click({ modifiers: ['ControlOrMeta'] });
      await barOf(page, ENGLISH).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect.poll(async () => (await made.held()).length).toBe(0);
      await expectFocused(page, page.getByRole('heading', { level: 1 }));
    });

  test('a finger has 44 on every button of the bar and every entry of “⋯”', async ({
    browser,
    page: signedIn,
    signIn,
    api,
    tenant,
  }) => {
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    const screen = {
      viewport: { width: 900, height: HEIGHT },
      hasTouch: true,
      locale: ENGLISH.locale,
    };
    await onScreen(browser, signedIn, screen, async (page) => {
      await page.goto(made.path);
      await projectReady(page, made.name);
      test.skip(
        !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
        'this engine draws a touch screen as a mouse’s',
      );
      await itemRow(page, TITLES[0]).getByRole('checkbox').click();
      const bar = barOf(page, ENGLISH);
      await fingerFitsAt(page, bar);
      await page.setViewportSize({ width: 900, height: HEIGHT });
      const more = bar.getByRole('button', { name: 'More', exact: true });
      await more.tap();
      const entries = page.getByRole('menu', { name: 'More', exact: true }).getByRole('menuitem');
      await expect(entries).not.toHaveCount(0);
      for (const entry of await entries.all())
        expect((await entry.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_PX);

      // A finger's wider "⋯" and Clear leave Priority no room at 900: it is a submenu here.
      await entries.filter({ hasText: 'Priority' }).tap();
      await page
        .getByRole('menu', { name: 'Priority', exact: true })
        .getByRole('menuitemradio', { name: /High/ })
        .tap();
      await expect
        .poll(async () => (await made.held()).filter((item) => item.priority === 'high').length)
        .toBe(1);
    });
  });

  test('the command palette and the shortcuts close what the bar opened, and give the focus back to the bar', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await chosenAt900(page, made.path, made.name);
    const bar = barOf(page, ENGLISH);
    for (const [opener, opened] of [
      ['Assignee', page.getByRole('menu', { name: 'Assignee', exact: true })],
      ['More', page.getByRole('menu', { name: 'More', exact: true })],
    ] as const)
      for (const keys of ['ControlOrMeta+k', 'ControlOrMeta+/']) {
        const button = bar.getByRole('button', { name: opener, exact: true });
        await button.click();
        await expect(opened).toBeVisible();
        await page.keyboard.press(keys);
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await expect(page.locator('[role="menu"]'), `${opener}, ${keys}`).toHaveCount(0);
        await expect(dialog.locator(':focus')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(button).toBeFocused();
      }

    // A picker opened from "⋯" closes too.
    const days = page.getByRole('dialog', { name: 'Due date', exact: true });
    await bar.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Due date', exact: true }).click();
    await expect(days).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('combobox')).toBeFocused();
    await expect(days).toHaveCount(0);
  });

  test('the toasts are under what the bar opens only while it is open @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await chosenAt900(page, made.path, made.name);
    const layers = (selector: string): Promise<number[]> =>
      page
        .locator(selector)
        .evaluateAll((all) => all.map((element) => Number(getComputedStyle(element).zIndex)));
    // With rows chosen and nothing open they are over everything, a dialog too.
    const usual = await layers('.toasts-layer');
    expect(usual.length).toBeGreaterThan(0);
    await expect(page.locator('.over-toasts')).toHaveCount(0);
    await barOf(page, ENGLISH).getByRole('button', { name: 'More', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'More', exact: true });
    await expect(menu).toBeVisible();
    const [raised = 0] = await layers('.over-toasts');
    for (const layer of await layers('.toasts-layer')) expect(layer).toBeLessThanOrEqual(raised);
    for (const layer of usual) expect(layer).toBeGreaterThan(raised);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    expect(await layers('.toasts-layer')).toEqual(usual);
  });

  test('a toast under a menu waits: its Undo is there with its full time once the menu closes', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await threeItems(api('dogancan'), tenant);
    // The toast's 12 seconds are the page's clock, run forward, never waited for.
    await page.clock.install();
    await signIn();
    await chosenAt900(page, made.path, made.name);
    const bar = barOf(page, ENGLISH);
    await bar.getByRole('button', { name: 'Priority', exact: true }).click();
    await page.getByRole('menuitemradio', { name: /^High/ }).click();
    const undo = page.locator('[data-work-toasts]').getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    await bar.getByRole('button', { name: 'Assignee', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Assignee', exact: true });
    await expect(menu).toBeVisible();
    await page.clock.runFor(30_000);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await page.clock.runFor(10_000);
    await expect(undo).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(undo).toHaveCount(0);
  });

  test('with a menu or a picker open, a window made narrower or wider leaves the focus on the bar', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await chosenAt900(page, made.path, made.name);
    const bar = barOf(page, ENGLISH);
    const more = bar.getByRole('button', { name: 'More', exact: true });
    const due = bar.getByRole('button', { name: 'Due date', exact: true });
    const days = page.getByRole('dialog', { name: 'Due date', exact: true });
    const fromMore = async (name: string): Promise<void> => {
      await page.setViewportSize({ width: 900, height: HEIGHT });
      await more.click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    };

    await more.click();
    await expect(page.getByRole('menu', { name: 'More', exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    // "⋯" stays, for what the List always keeps there, and the focus is on the bar.
    await expect(more).toBeVisible();
    await expect(bar.locator('button:focus')).toHaveCount(1);

    await fromMore('Due date');
    await expect(days.locator('[data-day]:focus')).toHaveCount(1);
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await expect(due).toBeFocused();

    await fromMore('Move');
    await expect(page.getByRole('combobox', { name: 'Move', exact: true })).toBeFocused();
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await expect(bar.getByRole('button', { name: 'Move', exact: true })).toBeFocused();

    await due.click();
    await expect(days.locator('[data-day]:focus')).toHaveCount(1);
    await page.setViewportSize({ width: 900, height: HEIGHT });
    await expect(more).toBeFocused();
  });

  test('the focus stays on the bar as a window made narrower or wider moves its button', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const made = await threeItems(api('dogancan'), tenant);
    await signIn();
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await page.goto(made.path);
    await projectReady(page, made.name);
    await chooseRow(page, TITLES[0]);
    const bar = barOf(page, ENGLISH);
    await bar.getByRole('button', { name: 'Delete', exact: true }).focus();
    await page.setViewportSize({ width: 900, height: HEIGHT });
    await expect(bar.getByRole('button', { name: 'More', exact: true })).toBeFocused();
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    // Delete is a button again, and "⋯", there at every width of the List, keeps the focus it was given.
    await expect(bar.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'More', exact: true })).toBeFocused();
  });
});

test('a toast stands above the bar of chosen items, in the page’s middle, at 1440 and 390 (#2749)', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const made = await threeItems(api('dogancan'), tenant);
  await signIn();
  await chosenAt900(page, made.path, made.name);
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  const bar = barOf(page, ENGLISH);
  await bar.getByRole('button', { name: 'Priority', exact: true }).click();
  await page.getByRole('menuitemradio', { name: /^Urgent/ }).click();
  const toast = page.locator('[data-work-toasts] > *').first();
  // Held by the focus, so it stands while the window is made narrower.
  await toast.getByRole('button', { name: 'Undo', exact: true }).focus();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: HEIGHT });
    await expect
      .poll(async () => {
        const [said, under] = [await toast.boundingBox(), await bar.boundingBox()];
        if (said === null || under === null) return null;
        const gap = under.y - (said.y + said.height);
        const aside = said.x + said.width / 2 - (under.x + under.width / 2);
        return { above: gap >= 0 && gap <= 24, middle: Math.abs(aside) <= 1 };
      })
      .toEqual({ above: true, middle: true });
  }
});
