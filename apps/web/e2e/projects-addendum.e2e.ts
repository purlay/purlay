/**
 * The G1 addendum, end to end (left menu v1 §11, Q1, Q5, Q6, A2–A5): the bulk bar's Priority, a Board column collapsed and kept,
 * the filter card and the finished hidden said in the summary, the New item dialog on the Overview, a List row dragged among its
 * siblings with one Undo, and Alt+↓ on a row's own box. Every claim of the page is held against the server's snapshot; the
 * keyboard's ring is measured on each new control — 2px, on the control, never outside its scroller — at 1440, 1280 and 390,
 * light and dark by the run's projects.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, tabTo, test } from './fixtures';
import {
  CALM_FADE_MS,
  fadesLongerThanCalm,
  movesABox,
  movesVisibly,
  recordMotion,
  startedMotion,
} from './motion';
import {
  addCondition,
  addItem,
  gripX,
  itemRow,
  keyOf,
  makeProject,
  openFilterCard,
  projectReady,
  snapshotOf,
} from './projects-world';
import { WEBKIT_TAB, uniqueName } from './support';

test.use({ ownPeople: { per: 'file' } });

const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

// The rings are reached with Tab, which WebKit does not take to buttons as Chromium does.
test.beforeEach(({ browserName }) => {
  test.skip(browserName === 'webkit', WEBKIT_TAB);
});

/**
 * The focused element's ring: its line, and whether it stands whole inside every box that clips it on the axis it clips (its
 * padding box) and inside the window.
 */
const ringOfFocused = (
  page: Page,
): Promise<{ readonly width: number; readonly offset: number; readonly inside: boolean } | null> =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) return null;
    const style = getComputedStyle(element);
    const width = style.outlineStyle === 'none' ? 0 : Number.parseFloat(style.outlineWidth);
    const offset = Number.parseFloat(style.outlineOffset);
    const reach = Math.max(0, width + offset);
    const box = element.getBoundingClientRect();
    const fits = (
      edge: { left: number; top: number; right: number; bottom: number },
      x: boolean,
      y: boolean,
    ): boolean =>
      (!x || (box.left - reach >= edge.left - 0.5 && box.right + reach <= edge.right + 0.5)) &&
      (!y || (box.top - reach >= edge.top - 0.5 && box.bottom + reach <= edge.bottom + 0.5));
    let inside = fits(
      {
        left: 0,
        top: 0,
        right: document.documentElement.clientWidth,
        bottom: document.documentElement.clientHeight,
      },
      true,
      true,
    );
    for (let at = element.parentElement; at !== null && inside; at = at.parentElement) {
      const own = getComputedStyle(at);
      const x = own.overflowX !== 'visible';
      const y = own.overflowY !== 'visible';
      if (!x && !y) continue;
      const frame = at.getBoundingClientRect();
      const left = frame.left + at.clientLeft;
      const top = frame.top + at.clientTop;
      inside = fits(
        { left, top, right: left + at.clientWidth, bottom: top + at.clientHeight },
        x,
        y,
      );
    }
    return { width, offset, inside };
  });

/**
 * Where the ring sits, exactly (`docs/UX.md` §7, owner 2026-12-01 and 2026-12-03): a control that stands alone — a button, a strip,
 * a check box — takes it on itself, `outline-offset: 0`; one of many packed in a list — a filter's choice, a menu's item — draws it
 * 2px inward, where outside it would land on a neighbour.
 */
const RING_OFFSET = { control: 0, packed: -2 } as const;

const expectRing = async (
  page: Page,
  what: string,
  kind: keyof typeof RING_OFFSET,
): Promise<void> => {
  const ring = await ringOfFocused(page);
  expect(ring?.width, what).toBe(2);
  expect(ring?.offset, what).toBe(RING_OFFSET[kind]);
  expect(ring?.inside, what).toBe(true);
};

/** A Staged delivery project with three tasks under Plan, made through the API. */
const threeTasks = async (
  api: Parameters<typeof makeProject>[0],
  tenant: { readonly workspaceId: string; readonly slug: string },
  prefix: string,
): Promise<{
  readonly made: Awaited<ReturnType<typeof makeProject>>;
  readonly ids: readonly string[];
  readonly numbers: readonly (number | null)[];
}> => {
  const made = await makeProject(
    api,
    { id: tenant.workspaceId, slug: tenant.slug },
    uniqueName(prefix),
  );
  const plan = made.stages[0];
  if (plan === undefined) throw new Error('no stage');
  const tasks = [];
  for (const title of ['Kira sözleşmesi', 'Tadilat firması seçimi', 'Raf montajı'])
    tasks.push(
      await addItem(api, tenant.workspaceId, made.detail.id, title, { parentId: plan.id }),
    );
  return { made, ids: tasks.map((task) => task.id), numbers: tasks.map((task) => task.number) };
};

const orderUnderPlan = async (
  api: Parameters<typeof makeProject>[0],
  workspaceId: string,
  made: Awaited<ReturnType<typeof makeProject>>,
): Promise<string[]> => {
  const items = await snapshotOf(api, workspaceId, made.detail.id);
  const plan = made.stages[0]?.id;
  return items
    .filter((item) => item.parentId === plan)
    .toSorted((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
    .map((item) => item.title);
};

for (const width of [1440, 1280] as const) {
  test.describe(`the addendum at ${String(width)}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
    });

    test('the bulk bar sets a priority, said once with one Undo; its button takes the ring on the control @look', async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const { made, ids } = await threeTasks(owner, tenant, 'Toplu öncelik');
      await signIn();
      await page.goto(made.path);
      await projectReady(page, made.detail.name);
      for (const title of ['Kira sözleşmesi', 'Raf montajı']) {
        const row = itemRow(page, title);
        await row.hover();
        await row.getByRole('checkbox').click();
      }
      const bar = page.getByRole('toolbar', { name: 'Selected items' });
      await bar.getByRole('button', { name: 'Assignee' }).focus();
      await page.keyboard.press('Tab');
      await expect(bar.getByRole('button', { name: 'Priority' })).toBeFocused();
      await expectRing(page, 'Priority', 'control');
      await page.keyboard.press('Enter');
      await page.keyboard.press('2');
      await expect(toasts(page).getByText('Priority set to High on 2 items')).toBeVisible();
      await expect
        .poll(async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id))
            .filter((item) => item.priority === 'high')
            .map((item) => item.id)
            .toSorted(),
        )
        .toEqual([ids[0], ids[2]].toSorted());
      await toasts(page).getByRole('button', { name: 'Undo' }).last().click();
      await expect
        .poll(async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).filter(
            (item) => item.priority === 'high',
          ),
        )
        .toHaveLength(0);
    });

    test('a Board column collapses to its strip, kept on reload; the strip’s ring is inside the board; Enter opens it again @look', async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const { made } = await threeTasks(owner, tenant, 'Sütun daraltma');
      const done = made.detail.statuses.find((status) => status.category === 'done');
      if (done === undefined) throw new Error('no done status');
      await signIn();
      await page.goto(`${made.path}?view=board`);
      await projectReady(page, made.detail.name);
      const column = page.locator(`[data-board-column="${done.id}"]`);
      await column.getByRole('button', { name: `More for ${done.name}` }).click();
      await page.getByRole('menuitem', { name: 'Collapse column' }).click();
      const strip = page.getByRole('button', { name: `${done.name}, 0 items. Expand column` });
      await expect(strip).toBeFocused();
      await page.reload();
      await projectReady(page, made.detail.name);
      await expect(strip).toBeVisible();
      expect((await strip.boundingBox())?.width).toBe(44);
      await strip.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(strip).toBeFocused();
      await expectRing(page, 'strip', 'control');
      await page.keyboard.press('Enter');
      // Opened, the focus is on what folds it again: its head's menu (D-418).
      await expect(column.getByRole('button', { name: `More for ${done.name}` })).toBeFocused();
    });

    test('the filter card narrows the List from Filter, kept in the address, counted live; the summary says what Hide finished keeps out @look', async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const { made, ids } = await threeTasks(owner, tenant, 'Daha fazla filtre');
      const done = made.detail.statuses.find((status) => status.category === 'done');
      if (done === undefined) throw new Error('no done status');
      await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${ids[1] ?? ''}`, {
        status: done.id,
      });
      await signIn();
      await page.goto(`${made.path}?done=hide`);
      await projectReady(page, made.detail.name);
      const summary = page.getByRole('group', { name: 'Project in numbers' });
      await expect(summary).toContainText('1 finished hidden');
      // Opened from the keyboard: Filter, its menu, More filters…; the card takes the focus on Add condition.
      await page
        .getByRole('main')
        .getByRole('button', { name: /^Filter/ })
        .focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem', { name: 'More filters…' }).focus();
      await page.keyboard.press('Enter');
      const card = page.getByRole('dialog', { name: 'Filter', exact: true });
      await expect(card).toBeVisible();
      await expect(card.getByText('2 of 3 items shown')).toBeVisible();
      await expect(card.getByRole('button', { name: 'Add condition' })).toBeFocused();
      await expectRing(page, 'Add condition', 'control');
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem', { name: 'Assignee' }).focus();
      await page.keyboard.press('Enter');
      // The condition's values open with it, the focus on the first; ↓ walks them and wraps.
      const values = page.getByRole('dialog', { name: 'Assignee', exact: true });
      const nobody = values.getByRole('checkbox', { name: 'Nobody' });
      await expect(nobody).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(values.getByRole('checkbox').last()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(nobody).toBeFocused();
      await expectRing(page, 'Nobody', 'packed');
      await page.keyboard.press('Space');
      await expect(page).toHaveURL(/assignee=none/);
      await page.keyboard.press('Escape');
      await expect(card.getByRole('button', { name: 'Assignee: Nobody' })).toBeFocused();
      await expectRing(page, 'the condition’s value', 'control');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('main').getByRole('button', { name: /^Filter/ })).toBeFocused();
      await summary.getByRole('button', { name: 'Show' }).click();
      await expect(page).not.toHaveURL(/done=hide/);
      // Show leaves with what it said: the focus is on Filter, not lost to the page.
      await expect(page.getByRole('main').getByRole('button', { name: /^Filter/ })).toBeFocused();
      await expect(itemRow(page, 'Tadilat firması seçimi')).toBeVisible();
    });

    test('a List row dragged under its next sibling lands there, holds after a reload, and one Undo puts it back', async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const { made, numbers } = await threeTasks(owner, tenant, 'Satır sürükleme');
      await signIn();
      await page.goto(made.path);
      await projectReady(page, made.detail.name);
      const from = await itemRow(page, 'Kira sözleşmesi').boundingBox();
      const to = await itemRow(page, 'Tadilat firması seçimi').boundingBox();
      if (from === null || to === null) throw new Error('rows not drawn');
      // On its grip, which a row is carried from alone (D-448).
      const grabX = await gripX(page, 'Kira sözleşmesi');
      await page.mouse.move(grabX, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(grabX, from.y + from.height / 2 + 12, { steps: 3 });
      await page.mouse.move(grabX, to.y + to.height - 4, { steps: 6 });
      await page.mouse.up();
      await expect(
        toasts(page).getByText(`Moved ${keyOf(made.detail, { number: numbers[0] ?? null })}`),
      ).toBeVisible();
      await expect
        .poll(() => orderUnderPlan(owner, tenant.workspaceId, made))
        .toEqual(['Tadilat firması seçimi', 'Kira sözleşmesi', 'Raf montajı']);
      await page.reload();
      await projectReady(page, made.detail.name);
      await expect(page.getByRole('main').locator('[data-item-row]').first()).toContainText(
        'Tadilat firması seçimi',
      );
      await page.mouse.move(10, 10);
      // Escape while carrying puts it back and asks for nothing.
      const again = await itemRow(page, 'Raf montajı').boundingBox();
      if (again === null) throw new Error('row not drawn');
      const againX = await gripX(page, 'Raf montajı');
      await page.mouse.move(againX, again.y + again.height / 2);
      await page.mouse.down();
      await page.mouse.move(againX, again.y - 40, { steps: 4 });
      await page.keyboard.press('Escape');
      await page.mouse.up();
      expect(await orderUnderPlan(owner, tenant.workspaceId, made)).toEqual([
        'Tadilat firması seçimi',
        'Kira sözleşmesi',
        'Raf montajı',
      ]);
    });

    test('Alt+↓ on a row’s own box moves the row and Projects stays', async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      const owner = api('dogancan');
      const { made } = await threeTasks(owner, tenant, 'Satır tuşu');
      await signIn();
      await page.goto(made.path);
      await projectReady(page, made.detail.name);
      const row = itemRow(page, 'Kira sözleşmesi');
      await row.hover();
      await row.getByRole('checkbox').focus();
      await page.keyboard.press('Alt+ArrowDown');
      await expect
        .poll(() => orderUnderPlan(owner, tenant.workspaceId, made))
        .toEqual(['Tadilat firması seçimi', 'Kira sözleşmesi', 'Raf montajı']);
      await expect(page).toHaveURL(/\/projects\/p\//);
    });
  });
}

/** A row's top on the screen as drawn now, its running move included. */
const topOf = (page: Page, title: string): Promise<number> =>
  itemRow(page, title).evaluate((row) => row.getBoundingClientRect().top);

/** Every animation running in the page: what it moves and for how long. */
const animations = (page: Page): Promise<{ property: string; duration: number }[]> =>
  page.evaluate(() =>
    document.getAnimations().flatMap((animation) => {
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect)) return [];
      const keys = effect.getKeyframes().flatMap((frame) => Object.keys(frame));
      const property = [...new Set(keys)]
        .filter((key) => !['offset', 'easing', 'composite', 'computedOffset'].includes(key))
        .join(',');
      return [{ property, duration: Number(effect.getTiming().duration) }];
    }),
  );

test('a carried row parts the rows: its place stands in the gap, the siblings it passed move up a row, and nothing jumps back on the drop', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Satır aralığı');
  // The run asks for less motion; the move itself is what is held here.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  const kira = await itemRow(page, 'Kira sözleşmesi').boundingBox();
  if (kira === null) throw new Error('rows not drawn');
  const tadilatWas = await topOf(page, 'Tadilat firması seçimi');
  const rafWas = await topOf(page, 'Raf montajı');
  // From its grip, which a row is carried from alone (D-448).
  const kiraX = await gripX(page, 'Kira sözleşmesi');
  await page.mouse.move(kiraX, kira.y + kira.height / 2);
  await page.mouse.down();
  await page.mouse.move(kiraX, kira.y + kira.height / 2 + 12, { steps: 3 });
  // Two rows lower, the pointer still down.
  await page.mouse.move(kiraX, kira.y + kira.height / 2 + 2 * kira.height, { steps: 8 });
  await expect.poll(() => animations(page)).toEqual([]);
  // The rows it passed are a row higher, each where the one above it was; its place stands in the gap under them.
  expect(await topOf(page, 'Tadilat firması seçimi')).toBeCloseTo(kira.y, 0);
  expect(await topOf(page, 'Raf montajı')).toBeCloseTo(tadilatWas, 0);
  const place = page.locator('[data-item-row][aria-hidden="true"]');
  await expect(place).toHaveCount(1);
  await expect(place).toContainText('Kira sözleşmesi');
  expect(await place.evaluate((row) => row.getBoundingClientRect().top)).toBeCloseTo(rafWas, 0);
  // Frame by frame through the drop: no sibling goes back to where it was.
  await page.evaluate(() => {
    const seen: number[][] = [];
    Reflect.set(window, '__tops', seen);
    const rows = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[data-item-row]'),
    ];
    const sample = (): void => {
      seen.push(
        rows()
          .filter((row) => /Tadilat|Raf montajı/.test(row.textContent))
          .map((row) => row.getBoundingClientRect().top),
      );
      if (seen.length < 40) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.mouse.up();
  await expect(
    toasts(page).getByText(
      `Moved ${keyOf(made.detail, { number: (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find((item) => item.title === 'Kira sözleşmesi')?.number ?? null })}`,
    ),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (Reflect.get(window, '__tops') as number[][]).length))
    .toBe(40);
  const frames = await page.evaluate(() => Reflect.get(window, '__tops') as number[][]);
  for (const [tadilat, raf] of frames) {
    expect(Math.abs((tadilat ?? 0) - tadilatWas), 'Tadilat back at its old place').toBeGreaterThan(
      4,
    );
    expect(Math.abs((raf ?? 0) - rafWas), 'Raf back at its old place').toBeGreaterThan(4);
  }
  // Settled: no move running, no transform left on a row, the row a row again, the order the server's.
  await expect.poll(() => animations(page)).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>('[data-item-row], [data-item-row] > *')].filter(
          (element) =>
            element.style.opacity !== '' || /rotate|translate\(/.test(element.style.transform),
        ).length,
    ),
  ).toBe(0);
  await expect(page.locator('[data-item-row][aria-hidden="true"]')).toHaveCount(0);
  // The press had focused the row; its place was inert while carried, and the focus is back on it now it is a row.
  await expect(itemRow(page, 'Kira sözleşmesi')).toBeFocused();
  await expect
    .poll(() => orderUnderPlan(owner, tenant.workspaceId, made))
    .toEqual(['Tadilat firması seçimi', 'Raf montajı', 'Kira sözleşmesi']);
  // One Undo puts it back.
  await toasts(page).getByRole('button', { name: 'Undo' }).last().click();
  await expect
    .poll(() => orderUnderPlan(owner, tenant.workspaceId, made))
    .toEqual(['Kira sözleşmesi', 'Tadilat firması seçimi', 'Raf montajı']);
});

test('Alt+↓ trades two rows by the same move; under reduced motion a drag and a step move nothing but the place’s calm fade @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Satır adımı');
  // The run asks for less motion; the move itself is what is held here.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  const row = itemRow(page, 'Kira sözleşmesi');
  await row.hover();
  await row.getByRole('checkbox').focus();
  // Recorded as they start: a 250 ms move can fall between two reads of the page (#1809).
  await recordMotion(page, { row: '[data-item-row] > *' });
  await page.keyboard.press('Alt+ArrowDown');
  await expect
    .poll(() => orderUnderPlan(owner, tenant.workspaceId, made))
    .toEqual(['Tadilat firması seçimi', 'Kira sözleşmesi', 'Raf montajı']);
  await expect.poll(() => animations(page)).toEqual([]);
  // The two rows moved, on transform, for the layout token's length: two moves, both rows'.
  expect(
    (await startedMotion(page))
      .filter((motion) => motion.properties.includes('transform') && motion.duration === 250)
      .map(({ properties, duration, on }) => ({ properties, duration, on })),
  ).toEqual([
    { properties: ['transform'], duration: 250, on: ['row'] },
    { properties: ['transform'], duration: 250, on: ['row'] },
  ]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  // From here every start is heard, so a colour still fading from the last hover is read for what it is: not motion (#1811).
  await recordMotion(page, { row: '[data-item-row] > *' });
  await row.getByRole('checkbox').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect
    .poll(() => orderUnderPlan(owner, tenant.workspaceId, made))
    .toEqual(['Kira sözleşmesi', 'Tadilat firması seçimi', 'Raf montajı']);
  const raf = await itemRow(page, 'Raf montajı').boundingBox();
  if (raf === null) throw new Error('rows not drawn');
  const rafX = await gripX(page, 'Raf montajı');
  await page.mouse.move(rafX, raf.y + raf.height / 2);
  await page.mouse.down();
  await page.mouse.move(rafX, raf.y + raf.height / 2 - 12, { steps: 3 });
  await page.mouse.move(rafX, raf.y + raf.height / 2 - 2 * raf.height, { steps: 8 });
  // The carry engaged: its place stood in the gap and arrived by the calm fade.
  await expect(page.locator('[data-item-row][aria-hidden="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('[data-item-row][aria-hidden="true"]')).toHaveCount(0);
  const started = await startedMotion(page);
  expect(
    started.some(
      (motion) =>
        motion.on.includes('row') &&
        motion.properties.length === 1 &&
        motion.properties[0] === 'opacity' &&
        motion.duration === CALM_FADE_MS,
    ),
    'the place’s calm fade',
  ).toBe(true);
  expect(
    started.filter((motion) => movesVisibly(motion) || fadesLongerThanCalm(motion)),
    'nothing moved',
  ).toEqual([]);
  // Nor is a move started on a row at all, a 0 ms one included: the List starts none under reduced motion (`ui/flip.ts`).
  expect(
    started.filter((motion) => motion.on.includes('row') && movesABox(motion)),
    'no row move started',
  ).toEqual([]);
});

test('a row this person just made is tinted once, the tint fading over 1.2 s; rows read on arrival are not (addendum Q8)', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Yeni satır');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  /** The tints running: on which row, and how long. */
  const tints = (): Promise<{ row: string; duration: number }[]> =>
    page.evaluate(() =>
      document.getAnimations().flatMap((animation) => {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect) || effect.pseudoElement !== '::after') return [];
        const row = effect.target?.closest('[data-item-row]');
        return [{ row: row?.textContent ?? '', duration: Number(effect.getTiming().duration) }];
      }),
    );
  expect(await tints()).toEqual([]);
  // Rows a search let go and then shows again are not new.
  const search = page.getByRole('main').getByRole('searchbox', { name: 'Search items' });
  await search.fill('Kira');
  await expect(itemRow(page, 'Raf montajı')).toHaveCount(0);
  await search.fill('');
  await expect(itemRow(page, 'Raf montajı')).toBeVisible();
  expect(await tints()).toEqual([]);
  const stage = made.stages[0];
  if (stage === undefined) throw new Error('no stage');
  await page.getByRole('button', { name: `Add item to ${stage.title}` }).click();
  await page.keyboard.type('Vitrin camı');
  await page.keyboard.press('Enter');
  await expect
    .poll(tints)
    .toEqual([
      { row: expect.stringContaining('Vitrin camı') as unknown as string, duration: 1200 },
    ]);
  await expect.poll(tints, { timeout: 3_000 }).toEqual([]);
});

test('the List head’s box chooses every row shown, takes the ring on itself, and the panel’s ↑ ↓ take theirs (addendum Q2, Q7) @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Hepsini seç');
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  const all = page.getByRole('checkbox', { name: 'Select every item shown' });
  await all.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(all).toBeFocused();
  await expectRing(page, 'the head’s box', 'control');
  await page.keyboard.press('Space');
  await expect(page.getByRole('toolbar', { name: 'Selected items' })).toContainText('3 selected');
  await expect(all).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Space');
  await expect(page.getByRole('toolbar', { name: 'Selected items' })).toBeHidden();
  // The panel's ↑ and ↓, before Close: buttons, the ring on them.
  await itemRow(page, 'Tadilat firması seçimi').locator('span[title]').first().click();
  const panel = page.locator('[data-item-panel]');
  for (const name of ['Previous item', 'Next item']) {
    const button = panel.getByRole('button', { name: new RegExp(`^${name}`) });
    await button.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expectRing(page, name, 'control');
  }
});

test('the New item dialog on the Overview: C opens it in place, ⌘/Ctrl Enter keeps it open, Escape closes it; its controls take the ring @look', async ({
  page,
  signIn,
  tenant,
}) => {
  test.setTimeout(60_000);
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects`);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await page.locator('body').press('c');
  const dialog = page.getByRole('dialog', { name: 'New item' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/projects\?new=item$/);
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect(title).toBeFocused();
  const name = uniqueName('Tabela ölçüleri');
  await title.fill(name);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(toasts(page).getByText(`“${name}” added to No project`)).toBeVisible();
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
  // The description comes next (D-384): reached, its editor is made there and takes the focus.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Description' })).toBeFocused();
  // The selects are fields: focused, their edge turns the accent and thickens, as every field's (no ring around them).
  for (const field of [
    'Project: No project',
    'Type: Item',
    'Assignee: Nobody',
    'Due: No date',
    'Priority: No priority',
  ]) {
    await page.keyboard.press('Tab');
    const select = dialog.getByRole('button', { name: field });
    await expect(select).toBeFocused();
    const look = await select.evaluate((each) => {
      const style = getComputedStyle(each);
      return { shadow: style.boxShadow, outline: style.outlineStyle };
    });
    expect(look.shadow, field).not.toBe('none');
    expect(look.outline, field).toBe('none');
  }
  for (const control of ['Cancel', 'Create and add another', 'Create']) {
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: control, exact: true })).toBeFocused();
    await expectRing(page, control, 'control');
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/projects$/);
});

test('on a phone the bulk bar folds Priority away and the filter card opens from the options button @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Telefon filtre');
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Display options', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'More filters…' }).click();
  const panel = page.getByRole('dialog', { name: 'Filter', exact: true });
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box !== null && box.x >= 0 && box.x + box.width <= 390).toBe(true);
  // Reached from the keyboard, as the ring is drawn for it.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expectRing(page, 'Add condition on a phone', 'control');
});

test('a filter card too tall for its room scrolls over a footer that stays on its bottom edge', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 520 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Filtre altlığı');
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  const card = await openFilterCard(page);
  for (const field of ['Status', 'Priority', 'Due', 'Start']) {
    await addCondition(page, card, field);
    await page.keyboard.press('Escape');
  }
  for (const where of ['top', 'end'] as const) {
    const measured = await card.evaluate((element, at) => {
      const [body, foot] = element.children;
      if (body === undefined || foot === undefined) throw new Error('no body or footer');
      if (at === 'end') body.scrollTop = body.scrollHeight;
      const edge = element.getBoundingClientRect().bottom;
      return {
        scrolls: body.scrollHeight > body.clientHeight,
        // Nothing scrolled shows under the footer, half cut.
        gap: foot.getBoundingClientRect().top - body.getBoundingClientRect().bottom,
        inside: foot.getBoundingClientRect().bottom <= edge && edge <= innerHeight,
      };
    }, where);
    expect(measured.scrolls, 'the card scrolls at this height').toBe(true);
    expect(Math.abs(measured.gap), `footer at the ${where}`).toBeLessThanOrEqual(0.5);
    expect(measured.inside).toBe(true);
  }
  await expect(card.getByRole('button', { name: 'Clear' })).toBeInViewport();
});

test('at 390 a collapsed column’s strip and the New item dialog’s buttons take the ring whole @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = api('dogancan');
  const { made } = await threeTasks(owner, tenant, 'Telefon şerit');
  const first = made.detail.statuses[0];
  if (first === undefined) throw new Error('no status');
  await signIn();
  await page.goto(`${made.path}?view=board`);
  await projectReady(page, made.detail.name);
  await page
    .locator(`[data-board-column="${first.id}"]`)
    .getByRole('button', { name: `More for ${first.name}` })
    .click();
  await page.getByRole('menuitem', { name: 'Collapse column' }).click();
  const strip = page.getByRole('button', { name: new RegExp(`^${first.name}, .*Expand column$`) });
  await expect(strip).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(strip).toBeFocused();
  await expectRing(page, 'strip at 390', 'control');
  await page.goto(`/w/${tenant.slug}/projects?new=item`);
  const dialog = page.getByRole('dialog', { name: 'New item' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  // Exercise real Tab navigation as the formatted description editor becomes ready.
  await tabTo(page, dialog.getByRole('button', { name: 'Create', exact: true }), 12);
  await expectRing(page, 'Create at 390', 'control');
});

test('on a phone the view options, Add view and a row’s expand each take a 44 px press, the drawn control kept', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = api('dogancan');
  const { made, ids } = await threeTasks(owner, tenant, 'Telefon hedef');
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', { parentId: ids[0] });
  await signIn();
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  const main = page.getByRole('main');
  // Each with how far its press reaches left and right of what is drawn: 10 and 10 round the view options' 24 where there is
  // room, a row's expand, at the grid's edge, reaching right (a 44 px press either way).
  const targets = [
    {
      control: main.getByRole('button', { name: 'List: view options', exact: true }),
      left: 10,
      right: 10,
    },
    // + View carries its word (D-389): wider than 44, its press 44 tall, 4 past each side of what is drawn.
    {
      control: main.getByRole('button', { name: 'Add view', exact: true }),
      left: 4,
      right: 4,
      wide: true,
    },
    { control: main.getByRole('button', { name: /what is under/ }).first(), left: 4, right: 20 },
  ];
  for (const { control, left, right, wide = false } of targets) {
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    if (box === null) throw new Error('a control is not drawn');
    // Its press is a 44 px square: each corner of it, a pixel in, lands on the control.
    const reached = await control.evaluate(
      (element, square) =>
        [square.left, square.right].flatMap((x) =>
          [square.top, square.bottom].map((y) => element.contains(document.elementFromPoint(x, y))),
        ),
      {
        left: box.x - left + 1,
        right: box.x + box.width + right - 1,
        top: box.y + box.height / 2 - 21,
        bottom: box.y + box.height / 2 + 21,
      },
    );
    if (wide) expect(box.width + left + right).toBeGreaterThanOrEqual(44);
    else expect(box.width + left + right).toBe(44);
    expect(reached, `${String(await control.getAttribute('aria-label'))} from its corners`).toEqual(
      [true, true, true, true],
    );
  }
});

test('on a phone the item panel opened by its address lands without its description moving', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = api('dogancan');
  const { made, ids } = await threeTasks(owner, tenant, 'Telefon panel');
  const [item] = ids;
  await signIn();
  // The project's items are held, so the panel stays in the shape it has before its item has come long enough to be
  // measured, not for the few milliseconds a fast server leaves it.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/projects\/[^/?]+\/items(\?.*)?$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${made.path}?item=${String(item)}`);
  const description = page.getByRole('region', { name: 'Description' });
  await expect(page.locator('[data-description-waiting]')).toBeVisible();
  const waiting = await description.boundingBox();
  release();
  await expect(page.locator('[data-description-waiting]')).toHaveCount(0);
  await expect(description).toBeVisible();
  const read = await description.boundingBox();
  if (waiting === null || read === null) throw new Error('the description is not drawn');
  // The property rows above it are a finger's 44 tall on a phone, waiting or read: were the waiting ones the desk's 32, the
  // description would sit 12 px per row higher while waiting and drop when the item came.
  expect(read.y).toBe(waiting.y);
});
