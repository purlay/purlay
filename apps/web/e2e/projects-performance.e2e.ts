/**
 * The projects' browser budgets (design §6.23, plan Task 3.19) on a project of 5 000 items — the per-project cap, the
 * preview's large project: 8 stages, 384 tasks, 4 608 sub-tasks, written by `aProjectWorld` in one statement into this run's
 * workspace, as the preview seeds its own — with the performance profile: the CPU slowed four times.
 *
 * - **Scrolling** the List with every branch open (5 000 rows) and a Board column of thousands: frame time p95 ≤ 16.7 ms,
 *   no long task over 50 ms.
 * - **A branch opened or closed**: ≤ 100 ms to the next painted frame.
 * - **A status change**: the row repainted in the next frame — from the key to the frame that carries it, ≤ 16 ms of work
 *   and one frame (the keystroke's rule, `performance.e2e.ts`).
 * - **A card dragged**: frame time p95 ≤ 16.7 ms while it moves.
 * - **A view switch**: ≤ 150 ms with the view's chunk cached, the first ≤ 400 ms.
 * - **The item panel**: ≤ 100 ms to its first frame.
 * - **Layout shift** while the project's screen arrives: CLS ≤ 0.01.
 *
 * Each figure is taken in the page, from the input event's own time to the frame after the change is in the document, and
 * written as JSON to `test-results/performance/` and the report, as the other measuring files do. On a person's machine the
 * budget is the line. On a shared runner (`CI`) the lines are not asserted (D-49), and these figures are not yet among the
 * ones `bun run budget:browser` judges against main's runs: there they are recorded, not gated.
 *
 * The project is a newcomer's, in a workspace of their own: five thousand items written into the run's shared workspace by
 * every run against the same server would bring it to its cap (`WORK_ITEMS_PER_WORKSPACE_MAX`) and refuse other tests'.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CDPSession, Page } from '@playwright/test';
import { expect, test, type Newcomer } from './fixtures';
import { snapshotOf } from './projects-world';
import { isNarrow, onEngine, type ApiClient } from './support';

const ITEMS = 5_000;
const CPU_SLOWDOWN = 4;
const FRAME_BUDGET_MS = 16.7;
const LONG_TASK_MS = 50;
const BRANCH_MS = 100;
const NEXT_FRAME_WORK_MS = 16;
const NEXT_FRAME_MS = 16 + 17;
const SWITCH_CACHED_MS = 150;
const SWITCH_FIRST_MS = 400;
const PANEL_MS = 100;
const CLS_LINE = 0.01;
/** Where the List keeps the branches a person left open (`project-work.ts`). */
const EXPANDED_KEY = 'purlay.projects.expanded.';

const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN;
};

/** To the tenth of a millisecond: the resolution the page's clock gives, so a frame of 16.7 ms is not read as 16.700000001. */
const tenth = (value: number): number => Math.round(value * 10) / 10;

const summary = (values: readonly number[]): { p50: number; p95: number; max: number } => ({
  p50: tenth(percentile(values, 50)),
  p95: tenth(percentile(values, 95)),
  max: values.length === 0 ? Number.NaN : tenth(Math.max(...values)),
});

/** D-49: the line on a person's machine; on a shared runner `budget:browser` judges the number. */
const underTheLine = (value: number, line: number, what: string): void => {
  if (process.env['CI'] === undefined) expect(value, what).toBeLessThanOrEqual(line);
};

const record = (name: string, project: string, numbers: unknown): void => {
  const folder = join(import.meta.dirname, '..', 'test-results', 'performance');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}-${project}.json`), JSON.stringify(numbers, null, 2));
};

/** The large project, in the workspace given, made and held by its one person. */
const seedLargeProject = (database: string, workspaceId: string, personId: string): string => {
  const script = `
    const { createDatabase } = await import('./packages/db/src/index.ts');
    const { aProjectWorld, PROJECT_WORLDS } = await import('./apps/api/src/testing/projects-volume.ts');
    const [workspaceId, ownerId, ...people] = process.argv.slice(1);
    const database = createDatabase({ connectionString: process.env.DATABASE_URL, poolSize: 1 });
    try {
      const world = await database
        .transaction()
        .execute((tx) => aProjectWorld(tx, PROJECT_WORLDS.large, { workspaceId, ownerId, people }));
      console.log(JSON.stringify({ projectId: world.projectId, items: world.items }));
    } finally {
      await database.destroy();
    }
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script, workspaceId, personId, personId], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`seeding the large project failed: ${ran.stderr}`);
  const made = JSON.parse(ran.stdout.trim().split('\n').at(-1) ?? '{}') as {
    projectId: string;
    items: number;
  };
  expect(made.items).toBe(ITEMS);
  return made.projectId;
};

/** Every input's own time, kept by the page, so a latency starts when the person acted and not when Playwright asked. */
const watchInputs = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const held = window as unknown as { __input: number };
    held.__input = 0;
    // The last of them: a click acts when the button comes up, a drop when the card is let go.
    for (const type of ['keydown', 'pointerdown', 'pointerup']) {
      document.addEventListener(
        type,
        (event) => {
          held.__input = event.timeStamp;
        },
        true,
      );
    }
  });
};

/** What one interaction took: from its input to the change in the document, and to the frame after it. */
interface Latency {
  readonly toDocument: number;
  readonly toFrame: number;
}

/**
 * Waits, in the page, for the element `selector` names to be there (and, with `attribute`, to hold `value`); notes the
 * moment, then the next frame. Armed before the input, so nothing the input does is missed.
 */
const arm = (
  page: Page,
  selector: string,
  attribute: string | null = null,
  value = '',
): Promise<void> =>
  page.evaluate(
    ({ selector: wanted, attribute: name, value: expected }) => {
      const held = window as unknown as { __latency: unknown; __input: number };
      held.__latency = null;
      const met = (): boolean => {
        const element = document.querySelector(wanted);
        if (element === null) return false;
        return name === null || element.getAttribute(name) === expected;
      };
      const watcher = new MutationObserver(() => {
        if (!met()) return;
        watcher.disconnect();
        const dom = performance.now();
        requestAnimationFrame(() => {
          held.__latency = {
            toDocument: dom - held.__input,
            toFrame: performance.now() - held.__input,
          };
        });
      });
      watcher.observe(document.body, { subtree: true, childList: true, attributes: true });
    },
    { selector, attribute, value },
  );

const taken = async (page: Page): Promise<Latency> => {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __latency: unknown }).__latency))
    .not.toBeNull();
  return await page.evaluate(() => (window as unknown as { __latency: Latency }).__latency);
};

interface Frames {
  readonly frames: { p50: number; p95: number; max: number; count: number };
  readonly longTasks: number;
  readonly longestTask: number;
}

/** Every frame's length and every long task while `act` runs. */
const framesWhile = async (page: Page, act: () => Promise<void>): Promise<Frames> => {
  await page.evaluate(() => {
    const probe = { frames: [] as number[], long: [] as number[], running: true, last: 0 };
    (window as unknown as { __probe: typeof probe }).__probe = probe;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) probe.long.push(entry.duration);
    });
    observer.observe({ type: 'longtask' });
    const tick = (now: number): void => {
      if (probe.last > 0) probe.frames.push(now - probe.last);
      probe.last = now;
      if (probe.running) requestAnimationFrame(tick);
      else observer.disconnect();
    };
    requestAnimationFrame(tick);
  });
  await act();
  const probe = await page.evaluate(() => {
    const held = (
      window as unknown as { __probe: { frames: number[]; long: number[]; running: boolean } }
    ).__probe;
    held.running = false;
    return { frames: held.frames, long: held.long };
  });
  return {
    frames: { ...summary(probe.frames), count: probe.frames.length },
    longTasks: probe.long.length,
    longestTask: probe.long.length === 0 ? 0 : tenth(Math.max(...probe.long)),
  };
};

/** Scrolls an element down and back up a stride a frame, as a fling does, `strides` frames each way. */
const fling = (page: Page, selector: string, stride: number, strides: number): Promise<number> =>
  page.evaluate(
    ({ selector: scrolled, stride: step, strides: count }) =>
      new Promise<number>((resolve, reject) => {
        const scroller = document.querySelector<HTMLElement>(scrolled);
        if (scroller === null) {
          reject(new Error(`nothing to scroll at ${scrolled}`));
          return;
        }
        let frame = 0;
        const travel = (): void => {
          frame += 1;
          scroller.scrollTop += frame <= count ? step : -step;
          if (frame >= count * 2) {
            resolve(scroller.scrollHeight);
            return;
          }
          requestAnimationFrame(travel);
        };
        requestAnimationFrame(travel);
      }),
    { selector, stride, strides },
  );

/** A newcomer with a workspace of their own holding the large project; their browser, signed in. */
const aLargeWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  database: string,
): Promise<{
  page: Page;
  slug: string;
  projectId: string;
  client: ApiClient;
  workspaceId: string;
}> => {
  const person = await newcomer('scale');
  const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
    name: 'Hacim',
    slug: `hacim-${crypto.randomUUID().slice(0, 8)}`,
  });
  const projectId = seedLargeProject(database, workspace.id, person.userId);
  return {
    page: await person.page(),
    slug: workspace.slug,
    projectId,
    client: person.api,
    workspaceId: workspace.id,
  };
};

const slowed = async (cdp: CDPSession, rate: number): Promise<void> => {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
};

test.describe('a project of 5 000 items (design §6.23)', () => {
  // The budgets are about motion too: the settle, the lift, the panel's slide.
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

  test('the List: scrolling every branch open, a branch opened and closed, a status change, the panel, the layout', async ({
    newcomer,
    world,
  }, info) => {
    test.setTimeout(300_000);
    const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
      newcomer,
      world.database,
    );
    const items = await snapshotOf(client, workspaceId, projectId);
    const parents = new Set(items.map((item) => item.parentId).filter((id) => id !== null));
    await watchInputs(page);
    // Every branch open, as a person who opened them all left it on this device: the List is 5 000 rows.
    await page.addInitScript(
      ({ key, open }) => {
        localStorage.setItem(key, JSON.stringify(open));
      },
      { key: EXPANDED_KEY + projectId, open: [...parents] },
    );
    // The layout's shifts from the first paint, the ones a person's own input caused left out.
    await page.addInitScript(() => {
      const shifts = { total: 0 };
      (window as unknown as { __shifts: typeof shifts }).__shifts = shifts;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[]) {
          if (!entry.hadRecentInput) shifts.total += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const cdp = await page.context().newCDPSession(page);
    await slowed(cdp, CPU_SLOWDOWN);
    await page.goto(`/w/${slug}/projects/p/${projectId}`);
    const grid = page.getByRole('main').getByRole('treegrid');
    await expect(grid.locator('[data-item-row]').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1_000);
    const layoutShift = await page.evaluate(
      () => (window as unknown as { __shifts: { total: number } }).__shifts.total,
    );
    const height = await grid.evaluate((element) => element.scrollHeight);

    // Scrolling: down and back over about 1 400 rows, 90px a frame.
    const scroll = await framesWhile(page, async () => {
      await fling(page, '[role="treegrid"]', 90, 360);
    });

    // A branch: a stage of 624 items closed and opened again, ten times.
    const branch: Latency[] = [];
    // The first stage's heading, Aşama 1 — Plan, the top of the List.
    const stageButton = '[data-stage-row] button[aria-expanded]';
    for (let turn = 0; turn < 10; turn++) {
      const opening = turn % 2 === 1;
      await arm(page, stageButton, 'aria-expanded', String(opening));
      await page.locator(stageButton).first().click();
      branch.push(await taken(page));
      await page.waitForTimeout(150);
    }

    // A status change by the status menu's number key, back and forth between the two open statuses, ten times.
    const status: Latency[] = [];
    const firstRow = grid.locator('[data-item-row]').first();
    const title = (await firstRow.locator('span[title]').first().getAttribute('title')) ?? '';
    const statusButton = `[data-item-row] button[aria-label^="Status of ${title}:"]`;
    for (let turn = 0; turn < 10; turn++) {
      const [key, name] = turn % 2 === 0 ? ['2', 'In progress'] : ['1', 'Yapılacak'];
      await page.locator(statusButton).first().click();
      await expect(page.getByRole('menu')).toBeVisible();
      await arm(page, statusButton, 'aria-label', `Status of ${title}: ${name}`);
      await page.keyboard.press(key);
      status.push(await taken(page));
      await expect(page.getByRole('menu')).toBeHidden();
      await page.waitForTimeout(250);
    }

    // The panel, opened from a row ten times, closed by Escape between.
    const panel: Latency[] = [];
    for (let turn = 0; turn < 10; turn++) {
      const row = grid.locator('[data-item-row]').nth(turn + 2);
      await arm(page, '[data-item-panel]');
      await row.locator('span[title]').first().click();
      panel.push(await taken(page));
      await expect(page.locator('[data-item-panel]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-item-panel]')).toBeHidden();
      await page.waitForTimeout(150);
    }
    await slowed(cdp, 1);

    const numbers = {
      items: ITEMS,
      rows: items.length,
      cpuSlowdown: CPU_SLOWDOWN,
      listHeightPx: height,
      layoutShift,
      scroll,
      branch: {
        toDocument: summary(branch.map((one) => one.toDocument)),
        toFrame: summary(branch.map((one) => one.toFrame)),
      },
      status: {
        toDocument: summary(status.map((one) => one.toDocument)),
        toFrame: summary(status.map((one) => one.toFrame)),
      },
      panel: {
        // The first opening loads the panel's chunk; it is held to the same line as the rest.
        firstToFrame: tenth(panel[0]?.toFrame ?? Number.NaN),
        toDocument: summary(panel.map((one) => one.toDocument)),
        toFrame: summary(panel.map((one) => one.toFrame)),
      },
    };
    record('projects-list', info.project.name, numbers);
    info.annotations.push({ type: 'projects-list', description: JSON.stringify(numbers) });
    process.stdout.write(`projects-list ${info.project.name} ${JSON.stringify(numbers)}\n`);

    underTheLine(numbers.scroll.frames.p95, FRAME_BUDGET_MS, 'List scroll: frame p95');
    underTheLine(numbers.scroll.longestTask, LONG_TASK_MS, 'List scroll: longest task');
    underTheLine(numbers.branch.toFrame.p95, BRANCH_MS, 'branch open/close: to the next frame');
    underTheLine(
      numbers.status.toDocument.p95,
      NEXT_FRAME_WORK_MS,
      'status change: in the document',
    );
    underTheLine(
      numbers.status.toFrame.p95,
      NEXT_FRAME_MS,
      'status change: the frame that carries it',
    );
    underTheLine(numbers.panel.toFrame.p95, PANEL_MS, 'panel: its first frame');
    underTheLine(numbers.layoutShift, CLS_LINE, 'layout shift');
  });

  test('the Board: a column of thousands scrolled, cards dragged, and the views switched', async ({
    newcomer,
    world,
  }, info) => {
    test.setTimeout(300_000);
    const { page, slug, projectId } = await aLargeWorld(newcomer, world.database);
    await watchInputs(page);
    const cdp = await page.context().newCDPSession(page);
    await slowed(cdp, CPU_SLOWDOWN);
    await page.goto(`/w/${slug}/projects/p/${projectId}`);
    const main = page.getByRole('main');
    await expect(main.locator('[data-stage-row]').first()).toBeVisible({ timeout: 30_000 });

    // The view switch: the first to the Board loads its chunk; then List and Board in turn, each cached.
    const switches: { first: Latency | null; cached: Latency[] } = { first: null, cached: [] };
    for (let turn = 0; turn < 9; turn++) {
      const toBoard = turn % 2 === 0;
      await arm(page, toBoard ? '[data-board-column]' : '[role="treegrid"]');
      await main.getByRole('tab', { name: toBoard ? 'Board' : 'List' }).click();
      const latency = await taken(page);
      if (turn === 0) switches.first = latency;
      else switches.cached.push(latency);
      await page.waitForTimeout(300);
    }
    // On the Board now.
    const toDo = main.locator('[data-board-column]').first();
    await expect(toDo.locator('[role="grid"]')).toBeVisible();
    const cards = await toDo.locator('[role="gridcell"]').count();
    const columnScroll = await framesWhile(page, async () => {
      await fling(page, '[data-board-column] [role="grid"]', 60, 240);
    });

    // Three cards dragged from the first column to the second, the pointer moving as a hand does.
    const target = main.locator('[data-board-column]').nth(1);
    const drags: Frames[] = [];
    const settles: Latency[] = [];
    for (let turn = 0; turn < 3; turn++) {
      const card = toDo.locator('[role="gridcell"]').first();
      const from = await card.boundingBox();
      const to = await target.boundingBox();
      if (from === null || to === null) throw new Error('nothing to drag');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      drags.push(
        await framesWhile(page, async () => {
          await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 40 });
        }),
      );
      // Landed when its new column counts it: the card itself may be drawn outside that column's window.
      const before = (await target.getAttribute('aria-label')) ?? '';
      const count = Number(/, ([\d,]+) items?$/.exec(before)?.[1]?.replaceAll(',', '') ?? 'NaN');
      await arm(
        page,
        '[data-board-column]:nth-child(2)',
        'aria-label',
        before.replace(/[\d,]+ items?$/, `${(count + 1).toLocaleString('en-US')} items`),
      );
      await page.mouse.up();
      settles.push(await taken(page));
      await page.waitForTimeout(600);
    }
    await slowed(cdp, 1);

    const dragFrames = drags.flatMap((one) => [one.frames.p95]);
    const numbers = {
      items: ITEMS,
      cpuSlowdown: CPU_SLOWDOWN,
      firstColumnCards: cards,
      columnScroll,
      drag: {
        framesP95: summary(dragFrames),
        longTasks: drags.reduce((sum, one) => sum + one.longTasks, 0),
        longestTask: Math.max(...drags.map((one) => one.longestTask)),
        dropToFrame: summary(settles.map((one) => one.toFrame)),
      },
      viewSwitch: {
        firstToFrame: tenth(switches.first?.toFrame ?? Number.NaN),
        cachedToFrame: summary(switches.cached.map((one) => one.toFrame)),
      },
    };
    record('projects-board', info.project.name, numbers);
    info.annotations.push({ type: 'projects-board', description: JSON.stringify(numbers) });
    process.stdout.write(`projects-board ${info.project.name} ${JSON.stringify(numbers)}\n`);

    underTheLine(
      numbers.columnScroll.frames.p95,
      FRAME_BUDGET_MS,
      'Board column scroll: frame p95',
    );
    underTheLine(
      numbers.columnScroll.longestTask,
      LONG_TASK_MS,
      'Board column scroll: longest task',
    );
    underTheLine(
      numbers.drag.framesP95.max,
      FRAME_BUDGET_MS,
      'card drag: frame p95, the worst drag',
    );
    underTheLine(numbers.viewSwitch.firstToFrame, SWITCH_FIRST_MS, 'first view switch');
    underTheLine(numbers.viewSwitch.cachedToFrame.p95, SWITCH_CACHED_MS, 'cached view switch');
  });
});
