/**
 * The Overview dashboard's cards line up in every state (owner, 2026-12-03; approved design v1.6): with full data, with one
 * project, with a project that has no work yet, with a widget hidden, when its counts fail and while they load. At 1440, 1280
 * and 390, every card's box is read and the grid is held to one rhythm:
 *
 * - each row starts on the grid's left edge and ends on its right one, so no widget leaves a hole;
 * - the gutters between cards, across and down, are the design's 24px (16px on a phone), and inside a column of two the same;
 * - the cards of a row end on one line, and their titles start on one;
 * - no card overlaps another, and nothing scrolls sideways;
 * - every full card has the same inner padding, and every compact (failed) card the same as the others;
 * - while the counts load, the skeleton's cards stand where the cards land.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { makeProject, populate } from './projects-world';
import { uniqueName } from './support';

interface Box {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly right: number;
  readonly bottom: number;
  readonly titleTop: number | null;
  readonly padding: string;
  readonly mini: boolean;
}

interface Layout {
  readonly grid: { readonly x: number; readonly right: number; readonly gap: number };
  /** A grid cell each: a card, or a column of cards. */
  readonly cells: readonly (Box & { readonly stack: readonly Box[] })[];
  readonly sideways: boolean;
  /** What reaches past the page's right edge, when something does: named in the failure. */
  readonly wide: readonly string[];
}

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const;
/** A pixel either way: boxes are fractional. */
const SLACK = 1.5;

const layoutOf = (page: Page): Promise<Layout> =>
  page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>('.work-dash [data-d~="dgrid"]');
    if (grid === null) throw new Error('no dashboard grid');
    const boxOf = (element: HTMLElement): Box => {
      const rect = element.getBoundingClientRect();
      const title = element.querySelector(':scope > [data-d~="w-h"]');
      const style = getComputedStyle(element);
      return {
        name: element.id === '' ? (element.dataset['d'] ?? '?') : element.id,
        x: rect.left,
        y: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        titleTop: title === null ? null : title.getBoundingClientRect().top,
        padding: style.padding,
        mini: (element.dataset['d'] ?? '').split(' ').includes('w-mini'),
      };
    };
    const rect = grid.getBoundingClientRect();
    const scroller = document.querySelector('main .overflow-auto');
    return {
      grid: {
        x: rect.left,
        right: rect.right,
        gap: Number.parseFloat(getComputedStyle(grid).rowGap),
      },
      cells: [...grid.children]
        .filter(
          (child): child is HTMLElement =>
            child instanceof HTMLElement && child.getClientRects().length > 0,
        )
        .map((child) => ({
          ...boxOf(child),
          stack: (child.dataset['d'] ?? '').split(' ').includes('w-stack')
            ? [...child.children]
                .filter(
                  (each): each is HTMLElement =>
                    each instanceof HTMLElement && each.getClientRects().length > 0,
                )
                .map(boxOf)
            : [],
        })),
      sideways:
        document.documentElement.scrollWidth > document.documentElement.clientWidth ||
        (scroller !== null && scroller.scrollWidth > scroller.clientWidth),
      wide:
        document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
        (scroller === null || scroller.scrollWidth <= scroller.clientWidth)
          ? []
          : [...document.body.querySelectorAll<HTMLElement>('*')]
              .filter(
                (each) =>
                  each.getBoundingClientRect().right > document.documentElement.clientWidth + 1,
              )
              // The closed drill sheet waits past the edge inside a frame that clips it: it scrolls nothing.
              .filter((each) => each.closest('[data-d~="drill-frame"]') === null)
              .slice(0, 6)
              .map(
                (each) =>
                  `${each.tagName.toLowerCase()}[${each.dataset['d'] ?? each.className}] ${each.textContent.slice(0, 30)}`,
              ),
    };
  });

/** Holds the layout to the grid's rhythm; returns the rows' measures for the report. */
const expectAligned = (layout: Layout, state: string): string[] => {
  const { grid, cells } = layout;
  const notes: string[] = [];
  expect(layout.sideways, `${state}: nothing scrolls sideways`).toBe(false);
  expect(cells.length, `${state}: the grid holds cards`).toBeGreaterThan(0);
  // Rows: cells that start on the same line.
  const rows: (typeof cells)[number][][] = [];
  for (const cell of cells.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find((each) => Math.abs((each[0]?.y ?? 0) - cell.y) <= SLACK);
    if (row === undefined) rows.push([cell]);
    else row.push(cell);
  }
  rows.forEach((row, index) => {
    const sorted = row.toSorted((a, b) => a.x - b.x);
    const first = sorted[0];
    const last = sorted.at(-1);
    if (first === undefined || last === undefined) return;
    const label = `${state}, row ${String(index + 1)} (${sorted.map((each) => each.name).join(' | ')})`;
    expect(
      Math.abs(first.x - grid.x),
      `${label}: starts on the grid's left edge`,
    ).toBeLessThanOrEqual(SLACK);
    expect(
      Math.abs(last.right - grid.right),
      `${label}: ends on the grid's right edge`,
    ).toBeLessThanOrEqual(SLACK);
    for (let at = 1; at < sorted.length; at++) {
      const before = sorted[at - 1];
      const cell = sorted[at];
      if (before === undefined || cell === undefined) continue;
      expect(
        Math.abs(cell.x - before.right - grid.gap),
        `${label}: the gutter across`,
      ).toBeLessThanOrEqual(SLACK);
    }
    const bottom = Math.max(...sorted.map((each) => each.bottom));
    for (const cell of sorted) {
      expect(
        Math.abs(cell.bottom - bottom),
        `${label}: ${cell.name} ends on the row's line`,
      ).toBeLessThanOrEqual(SLACK);
      const titles = sorted.flatMap((each) => (each.titleTop === null ? [] : [each.titleTop]));
      if (titles.length > 1)
        expect(
          Math.max(...titles) - Math.min(...titles),
          `${label}: titles start on one line`,
        ).toBeLessThanOrEqual(SLACK);
      // A column of cards: the same gutter between them, its last card down to the row's line.
      for (let at = 1; at < cell.stack.length; at++) {
        const above = cell.stack[at - 1];
        const below = cell.stack[at];
        if (above === undefined || below === undefined) continue;
        expect(
          Math.abs(below.y - above.bottom - grid.gap),
          `${label}: the gutter inside ${cell.name}`,
        ).toBeLessThanOrEqual(SLACK);
      }
      const lastInStack = cell.stack.at(-1);
      if (lastInStack !== undefined)
        expect(
          Math.abs(lastInStack.bottom - bottom),
          `${label}: ${lastInStack.name} ends on the row's line`,
        ).toBeLessThanOrEqual(SLACK);
    }
    const next = rows[index + 1];
    if (next !== undefined) {
      const top = Math.min(...next.map((each) => each.y));
      expect(Math.abs(top - bottom - grid.gap), `${label}: the gutter down`).toBeLessThanOrEqual(
        SLACK,
      );
    }
    notes.push(
      `${label}: x ${first.x.toFixed(0)}–${last.right.toFixed(0)}, top ${first.y.toFixed(0)}, height ${(bottom - first.y).toFixed(0)}`,
    );
  });
  // No card overlaps another.
  const cards = cells.flatMap((cell) => (cell.stack.length > 0 ? cell.stack : [cell]));
  for (let a = 0; a < cards.length; a++)
    for (let b = a + 1; b < cards.length; b++) {
      const one = cards[a];
      const two = cards[b];
      if (one === undefined || two === undefined) continue;
      const overlaps =
        one.x < two.right - SLACK &&
        two.x < one.right - SLACK &&
        one.y < two.bottom - SLACK &&
        two.y < one.bottom - SLACK;
      expect(overlaps, `${state}: ${one.name} and ${two.name} do not overlap`).toBe(false);
    }
  // One inner padding for every full card, one for every compact card (the line "Coming later" is not a card).
  const framed = cards.filter((card) => card.name !== 'w-later');
  for (const group of [framed.filter((card) => !card.mini), framed.filter((card) => card.mini)]) {
    const paddings = new Set(group.map((card) => card.padding));
    expect(
      paddings.size,
      `${state}: one inner padding (${[...paddings].join(', ')})`,
    ).toBeLessThanOrEqual(1);
  }
  return notes;
};

/** The widgets a person can hide, by id and title. */
const WIDGETS = [
  ['health', 'Portfolio health'],
  ['att', 'Needs attention'],
  ['week', 'This week'],
  ['burn', 'Items done against scope'],
  ['status', 'Open items by status'],
  ['heat', 'Items due, next 6 weeks'],
  ['plan', 'Plan checks'],
] as const;

/** Hides a widget through its own menu, as a person does. */
const hide = async (page: Page, id: string, title: string): Promise<void> => {
  await page.setViewportSize(SIZES[0]);
  await page
    .locator(`#w-${id}`)
    .getByRole('button', { name: `${title}: options` })
    .click();
  await page.getByRole('menuitem', { name: 'Hide from my dashboard' }).click();
  await expect(page.locator(`#w-${id}`)).toHaveCount(0);
};

/** Every widget back, as the View menu's Show hidden widgets does. */
const showAll = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('purlay.projects.dashboard.hidden.')) localStorage.removeItem(key);
  });
  await page.reload();
};

const ready = async (page: Page): Promise<void> => {
  await expect(page.locator('#w-health')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
};

/** Each size in turn, the layout read and held after the page settles there. */
const atEverySize = async (page: Page, state: string): Promise<void> => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    // A resize redraws the burn-up from its observer; one frame later the grid is still.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    // The burn-up takes its new width from a resize observer and a render: wait until the page has settled at this size.
    await expect
      .poll(async () => (await layoutOf(page)).wide.join(' | '), {
        timeout: 5_000,
        message: `${state} at ${String(size.width)}: nothing reaches past the right edge`,
      })
      .toBe('');
    const notes = expectAligned(await layoutOf(page), `${state} at ${String(size.width)}`);
    test.info().annotations.push({ type: 'layout', description: notes.join('\n') });
  }
};

test.describe('the Overview dashboard’s cards line up', () => {
  test.use({ reducedMotion: 'reduce' });
  // Each state is read at three sizes, after a world is made.
  test.describe.configure({ timeout: 240_000 });

  test('with full data, a widget hidden, the counts failed, and while they load', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Hizalı depo'),
      {
        leadId: tenant.userIds.dogancan,
      },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    const path = `/w/${tenant.slug}/projects?view=dashboard`;

    await page.goto(path);
    await ready(page);
    await atEverySize(page, 'full');

    // Each widget hidden in turn: the other of its pair takes the row, and no column is left empty.
    for (const [id, title] of WIDGETS) {
      await hide(page, id, title);
      await atEverySize(page, `${title} hidden`);
      await showAll(page);
    }

    // The counts fail: every compact card is the same, the grid as tidy.
    await page.route('**/project-dashboard?*', (route) =>
      route.fulfill({ status: 503, body: '{}' }),
    );
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(/couldn’t load/);
    await atEverySize(page, 'counts failed');
    // Failed, and Plan checks hidden: the calendar's column would be empty, so the calendar takes the row.
    await hide(page, 'plan', 'Plan checks');
    await atEverySize(page, 'counts failed, Plan checks hidden');
    await showAll(page);

    // While they load: the skeleton's cards stand where the cards land.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.unroute('**/project-dashboard?*');
    await page.route('**/project-dashboard?*', async (route) => {
      await held;
      await route.continue();
    });
    await page.setViewportSize(SIZES[0]);
    await page.reload();
    await expect(page.locator('.work-dash [aria-busy="true"]')).toBeVisible();
    const loading = await layoutOf(page);
    expectAligned(loading, 'loading at 1440');
    release();
    await ready(page);
    const loaded = await layoutOf(page);
    for (const at of [0, 1, 2]) {
      const before = loading.cells[at];
      const after = loaded.cells[at];
      if (before === undefined || after === undefined) continue;
      expect(
        Math.abs(before.y - after.y),
        `the card ${String(at + 1)} lands where its skeleton stood`,
      ).toBeLessThanOrEqual(SLACK);
      expect(Math.abs(before.x - after.x)).toBeLessThanOrEqual(SLACK);
      expect(Math.abs(before.right - after.right)).toBeLessThanOrEqual(SLACK);
    }
    test.info().annotations.push({
      type: 'skeleton',
      description: `hero ${String(Math.round((loading.cells[0]?.bottom ?? 0) - (loading.cells[0]?.y ?? 0)))} → ${String(Math.round((loaded.cells[0]?.bottom ?? 0) - (loaded.cells[0]?.y ?? 0)))} px tall`,
    });
  });

  test('with one project, and with a project that has no work yet', async ({ newcomer }) => {
    const person = await newcomer('layout');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Hizalama Atölyesi',
      slug: `hizala-${crypto.randomUUID().slice(0, 8)}`,
    });
    const made = await makeProject(person.api, workspace, 'Tek proje', { leadId: person.userId });
    await populate(person.api, workspace.id, made, person.userId);
    const own = await person.page();
    await own.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await ready(own);
    await atEverySize(own, 'one project');

    // A second project with no work yet: no stages' progress, no dates, a calm Needs attention.
    await makeProject(person.api, workspace, 'Henüz boş proje', {
      templateId: 'simple-list',
      leadId: person.userId,
    });
    await own.reload();
    await ready(own);
    await atEverySize(own, 'one project and one with no work');
  });
});
