/**
 * The projects' browser budgets (design §6.23 as amended by D-369, plan Task 3.19) on a project of 5 000 items — the
 * per-project cap, the preview's large project: 8 stages, 384 tasks, 4 608 sub-tasks, written by `aProjectWorld` in one
 * statement into a workspace of the test's own, as the preview seeds its own.
 *
 * Every test runs twice: with the CPU at its own speed and slowed four times (CDP), each from a fresh page load at that speed.
 *
 * - **Scrolling** the List with every branch open (5 000 rows) and a Board column of thousands, **a List row dragged** with its
 *   open branch, the rows parting, and **a card dragged**: frame
 *   time p95 ≤ 16.7 ms and no long task over 50 ms at 1×; p95 ≤ 33.4 ms and no long task over 100 ms at 4×. The scroll is
 *   driven by time, not by frames, so it is the same speed on any display and at any CPU speed: **3 000 px a second**, down
 *   for three seconds and back up for three (about 250 List rows each way).
 * - **The first opening** of the item panel and of the Board — the first that loads its chunk, unless the screen fetched it
 *   while idle — ≤ 500 ms at 1×. Both are clicked one second after the project's first rows are drawn (the time a person
 *   takes to look before acting), and before anything else is done on the page.
 * - At 4×, the rest of §6.23: **a branch** opened or closed ≤ 100 ms to the next painted frame; **a status change** in the
 *   document within 16 ms of the key and painted in the frame after; **the panel** opened again ≤ 100 ms to its first frame;
 *   **a view switch** with its chunk cached ≤ 150 ms; **a sort of three keys** from a column head, every row ordered again,
 *   ≤ 150 ms to its frame (D-432). **Layout shift** while the screen arrives, CLS ≤ 0.01, at both speeds.
 * - At 1×, the List **scrolled sideways** with every column shown at its widest, Item pinned: frame p95 ≤ 16.7 ms (D-433).
 * - On the typical project of 300 items, whose To do column of over a hundred cards is drawn whole (not windowed), **a card
 *   hovered, pressed, picked up, carried over the next column and put back with Escape**: no long task over the line of
 *   each speed, and the carry's frames under it.
 *
 * A frame's length is read from `requestAnimationFrame`, whose times are the display's vsync with a few tenths of a
 * millisecond of jitter: one 60 Hz frame reads 16.6 to 16.8 ms. A frame line is therefore held to within `JITTER_MS` of it,
 * so a run on a 60 Hz display that drops no frame passes, and one dropped frame (33 ms) does not. The display's own interval
 * is measured idle and written beside the figures (a 144 Hz display's is 6.9 ms).
 *
 * Each figure is taken in the page, from the input event's own time to the frame after the change is in the document, and
 * written as JSON to `test-results/performance/` and the report, as the other measuring files do. On a person's machine
 * every line above is asserted. On a shared runner (`CI`), where the same code measures several times slower and moves by
 * tens of percent between runs, the lines are not (D-49): there `bun run budget:browser` holds the medians of these files
 * against main's last runs and fails a regression that repeats (D-227).
 *
 * The project is a newcomer's, in a workspace of their own: five thousand items written into the run's shared workspace by
 * every run against the same server would bring it to its cap (`WORK_ITEMS_PER_WORKSPACE_MAX`) and refuse other tests'.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test, type Newcomer } from './fixtures';
import { chooseView, makeProject, populate, saveViews, snapshotOf } from './projects-world';
import { isNarrow, onEngine, type ApiClient } from './support';

const ITEMS = 5_000;
/**
 * The worlds a test is seeded with (`PROJECT_WORLDS`): the large project, and the typical one of 300 items, whose To do column
 * holds over a hundred cards, every one drawn (a column is windowed from `WINDOW_ALL_BELOW`, 200).
 */
const WORLD_ITEMS = { large: ITEMS, typical: 300 } as const;
/** The blocks links the second run of the List and the Board is given, between leaf tasks: link chips on the rows and cards. */
const LINKS = 2_000;

/**
 * The Timeline's links (D-403): each leaf blocks the next `TIMELINE_SPREAD`, a DAG of the size the grid is held to (10 000 links
 * over 5 000 items), so its arrows, its conflicts and its critical path are measured on a plan with a real shape.
 */
const TIMELINE_LINKS = 10_000;
const TIMELINE_SPREAD = 4;
/** The Calendar's month (D-406): this many items, each dated inside one month, which is what the Calendar opens on. */
const CALENDAR_ITEMS = 1_000;
/** Month switches in a Calendar run, each to a month with nothing and back to the one holding `CALENDAR_ITEMS`. */
const CALENDAR_SWITCHES = 8;

/** The two speeds and the frame lines at each (D-369). */
const PROFILES = [
  { cpu: 1, frameP95: 16.7, longTask: 50 },
  { cpu: 4, frameP95: 33.4, longTask: 100 },
] as const;
type Profile = (typeof PROFILES)[number];

/** Each List and Board run at each speed, once without links and once with `LINKS` (G2: the chips are drawn on the rows). */
const RUNS = PROFILES.flatMap((profile) => [0, LINKS].map((links) => ({ profile, links })));
/** How a run says it has links, in its title. */
const withLinks = (links: number): string =>
  links === 0 ? '' : `, with ${links.toLocaleString('en-US')} blocks links`;
/** The name a run's numbers are kept under, so the runs with links are judged against their own. */
const runName = (view: string, links: number, profile: Profile): string =>
  `projects-${view}${links === 0 ? '' : '-links'}-cpu${String(profile.cpu)}`;

/** The scroll's speed and how long it runs each way: a quick fling, the same on every display. */
const SCROLL_PX_PER_SECOND = 3_000;
const SCROLL_SECONDS_EACH_WAY = 3;
/** How far a frame may read over its line and still be the frame it is: a vsync timestamp's jitter, not a dropped frame. */
const JITTER_MS = 0.5;
/** The first panel and the first Board, at 1× (D-369). */
const FIRST_OPEN_MS = 500;
/** How long after the first rows are drawn the first opening is clicked. */
const LOOK_BEFORE_ACTING_MS = 1_000;
/** §6.23's lines, held at 4×. */
const BRANCH_MS = 100;
const NEXT_FRAME_WORK_MS = 16;
const NEXT_FRAME_MS = 16 + 17;
const SWITCH_CACHED_MS = 150;
/** A sort of three keys from a column head, the 5 000 rows ordered again, to its frame (D-432). */
const SORT_MS = 150;
const PANEL_MS = 100;
/**
 * The List with every column shown at its widest (D-433): about 2 560 px of columns, wider than any desk's frame, so the rows
 * scroll sideways with the box and Item pinned. Flung across `SIDEWAYS_TURNS` times, each as far as the columns reach.
 */
const EVERY_COLUMN_WIDEST =
  'cols=status,assignee,start,due,priority,estimate,createdBy,editedBy,edited' +
  '&w=title.720,status.240,assignee.280,start.160,due.160,priority.180,estimate.140,createdBy.240,editedBy.240,edited.160';
const SIDEWAYS_TURNS = 4;
/** At least this much room to scroll sideways, or the measure would be of a few frames. */
const SIDEWAYS_ROOM_PX = 1_000;
const CLS_LINE = 0.01;
/** Where the List keeps the branches a person left open (`project-work.ts`). */
const EXPANDED_KEY = 'purlay.projects.expanded.';

const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN;
};

/** To the tenth of a millisecond: the resolution the page's clock gives, so a frame of 16.7 ms is not read as 16.700000001. */
const tenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * The mean frame time over the fixed interaction (#1770): continuous, where the median sits on the display's refresh steps
 * (16.7, 33.3, 50 ms), so `budget:browser` judges smoothness by it.
 */
const meanOf = (values: readonly number[]): number =>
  values.length === 0
    ? Number.NaN
    : tenth(values.reduce((sum, value) => sum + value, 0) / values.length);

const summary = (values: readonly number[]): { p50: number; p95: number; max: number } => ({
  p50: tenth(percentile(values, 50)),
  p95: tenth(percentile(values, 95)),
  max: values.length === 0 ? Number.NaN : tenth(Math.max(...values)),
});

/** D-49: the line on a person's machine; on a shared runner `budget:browser` judges the number against main's. */
const underTheLine = (value: number, line: number, what: string): void => {
  if (process.env['CI'] === undefined) expect(value, what).toBeLessThanOrEqual(line);
};

const record = (name: string, project: string, numbers: unknown): void => {
  const folder = join(import.meta.dirname, '..', 'test-results', 'performance');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}-${project}.json`), JSON.stringify(numbers, null, 2));
};

/** The large project, in the workspace given, made and held by its one person. */
const seedLargeProject = (
  database: string,
  workspaceId: string,
  personId: string,
  links: number,
  dated = false,
  spread = 1,
  inMonth = false,
  shape: keyof typeof WORLD_ITEMS = 'large',
): string => {
  const script = `
    const { createDatabase, sql } = await import('./packages/db/src/index.ts');
    const { aProjectWorld, PROJECT_WORLDS } = await import('./apps/api/src/testing/projects-volume.ts');
    const [workspaceId, ownerId, links, dated, spread, shape, ...people] = process.argv.slice(1);
    const calendarItems = ${String(CALENDAR_ITEMS)};
    const database = createDatabase({ connectionString: process.env.DATABASE_URL, poolSize: 1 });
    try {
      const world = await database.transaction().execute(async (tx) => {
        const made = await aProjectWorld(tx, PROJECT_WORLDS[shape], { workspaceId, ownerId, people });
        // A chain through the leaves: each blocks the next in the order they were numbered, so the rows carry both chips.
        if (Number(links) > 0)
          await sql\`
            with leaves as (
              select id, row_number() over (order by number) as at
              from work_items where project_id = \${made.projectId} and depth = 3
            )
            insert into work_item_links (id, workspace_id, kind, source_id, target_id, created_by)
            select gen_random_uuid(), \${workspaceId}, 'blocks', source.id, target.id, \${ownerId}
            from leaves as source join leaves as target on target.at between source.at + 1 and source.at + \${sql.lit(Number(spread))}
            order by source.at, target.at limit \${sql.lit(Number(links))}\`.execute(tx);
        // The Timeline's run: the world writes due days only, every item a milestone; most get a start a few days before
        // their due day, one in five keeps its due day alone with an estimate (a bar whose start is assumed), one in five a
        // due day alone. So the grid draws what a real plan has: bars, assumed bars and milestones (D-398).
        if (dated === 'dated')
          await sql\`
            update work_items set
              starts_on = case when number % 5 in (0, 1) then null else due_on - (number % 9) end,
              estimate_minutes = case when number % 5 = 0 then 480 * (1 + number % 4) else estimate_minutes end
            where project_id = \${made.projectId} and depth > 1\`.execute(tx);
        // The Calendar's run (D-406): every item undated but the first \`calendarItems\` leaves, which fall inside the month today is
        // in, on its days 1 to 28, most as a span of up to four days and the rest on their due day alone.
        if (dated === 'month') {
          await sql\`
            update work_items set starts_on = null, due_on = null
            where project_id = \${made.projectId} and depth > 1\`.execute(tx);
          await sql\`
            with ranked as (
              select id, row_number() over (order by number) as at
              from work_items where project_id = \${made.projectId} and depth > 1
            )
            update work_items as item set
              due_on = date_trunc('month', current_date)::date + (ranked.at % 28)::int,
              starts_on = case when ranked.at % 5 in (0, 1) then null
                else date_trunc('month', current_date)::date + (ranked.at % 28)::int - (ranked.at % 4)::int end
            from ranked where item.id = ranked.id and ranked.at <= \${sql.lit(calendarItems)}\`.execute(tx);
        }
        return made;
      });
      console.log(JSON.stringify({ projectId: world.projectId, items: world.items }));
    } finally {
      await database.destroy();
    }
  `;
  const ran = spawnSync(
    'bun',
    [
      '--no-env-file',
      '-e',
      script,
      workspaceId,
      personId,
      String(links),
      dated ? (inMonth ? 'month' : 'dated') : 'due-only',
      String(spread),
      shape,
      personId,
    ],
    {
      cwd: join(import.meta.dirname, '../../..'),
      env: { ...process.env, DATABASE_URL: database },
      encoding: 'utf8',
    },
  );
  if (ran.status !== 0) throw new Error(`seeding the large project failed: ${ran.stderr}`);
  const made = JSON.parse(ran.stdout.trim().split('\n').at(-1) ?? '{}') as {
    projectId: string;
    items: number;
  };
  expect(made.items).toBe(WORLD_ITEMS[shape]);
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

/** The layout's shifts from the first paint, the ones a person's own input caused left out. */
const watchShifts = async (page: Page): Promise<void> => {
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
};

const layoutShiftOf = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __shifts: { total: number } }).__shifts.total);

/** What one interaction took: from its input to the change in the document, and to the frame after it. */
interface Latency {
  readonly toDocument: number;
  readonly toFrame: number;
}

/**
 * Waits, in the page, for the element `selector` names to be there (and, with `attribute`, to hold `value`), or with `gone` to
 * be there no more; notes the moment, then the next frame. Armed before the input, so nothing the input does is missed.
 */
const arm = (
  page: Page,
  selector: string,
  attribute: string | null = null,
  value = '',
  gone = false,
): Promise<void> =>
  page.evaluate(
    ({ selector: wanted, attribute: name, value: expected, gone: absent }) => {
      const held = window as unknown as { __latency: unknown; __input: number };
      held.__latency = null;
      const met = (): boolean => {
        const element = document.querySelector(wanted);
        if (element === null) return absent;
        if (absent) return false;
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
    { selector, attribute, value, gone },
  );

const taken = async (page: Page): Promise<Latency> => {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __latency: unknown }).__latency))
    .not.toBeNull();
  return await page.evaluate(() => (window as unknown as { __latency: Latency }).__latency);
};

/** Every frame's length and every long task's while `act` runs. */
const framesWhile = async (
  page: Page,
  act: () => Promise<void>,
): Promise<{ readonly frames: readonly number[]; readonly long: readonly number[] }> => {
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
  return await page.evaluate(() => {
    const held = (
      window as unknown as { __probe: { frames: number[]; long: number[]; running: boolean } }
    ).__probe;
    held.running = false;
    return { frames: held.frames, long: held.long };
  });
};

interface Frames {
  readonly frames: { p50: number; p95: number; max: number; mean: number; count: number };
  readonly longTasks: number;
  readonly longestTask: number;
}

const framesOf = (frames: readonly number[], long: readonly number[]): Frames => ({
  frames: { ...summary(frames), mean: meanOf(frames), count: frames.length },
  longTasks: long.length,
  longestTask: long.length === 0 ? 0 : tenth(Math.max(...long)),
});

/** The display's own frame interval, idle: what one frame reads on this machine. */
const refreshInterval = async (page: Page): Promise<number> => {
  const idle = await framesWhile(page, async () => {
    await page.waitForTimeout(500);
  });
  return tenth(percentile(idle.frames, 50));
};

/**
 * Scrolls an element down at `SCROLL_PX_PER_SECOND` for `SCROLL_SECONDS_EACH_WAY` and back up as fast, each frame placing it
 * where the time says, so a slow frame scrolls further and the speed is the same whatever the frames are. Answers the
 * distance it went each way.
 */
const fling = (page: Page, selector: string): Promise<number> =>
  page.evaluate(
    ({ selector: scrolled, speed, seconds }) =>
      new Promise<number>((resolve, reject) => {
        const scroller = document.querySelector<HTMLElement>(scrolled);
        if (scroller === null) {
          reject(new Error(`nothing to scroll at ${scrolled}`));
          return;
        }
        const from = scroller.scrollTop;
        const each = seconds * 1000;
        let started = 0;
        const travel = (now: number): void => {
          if (started === 0) started = now;
          const elapsed = Math.min(now - started, each * 2);
          const out = elapsed <= each ? elapsed : each * 2 - elapsed;
          scroller.scrollTop = from + (out / 1000) * speed;
          if (elapsed >= each * 2) {
            resolve(speed * seconds);
            return;
          }
          requestAnimationFrame(travel);
        };
        requestAnimationFrame(travel);
      }),
    { selector, speed: SCROLL_PX_PER_SECOND, seconds: SCROLL_SECONDS_EACH_WAY },
  );

/**
 * `fling` across: the Timeline's days scrolled right at the same speed and back, for as long as the days reach (at most the
 * time a fling down takes), so no frame is spent pressed against the end.
 */
const flingAcross = (page: Page, selector: string, seconds: number): Promise<number> =>
  page.evaluate(
    ({ selector: scrolled, speed, seconds }) =>
      new Promise<number>((resolve, reject) => {
        const scroller = document.querySelector<HTMLElement>(scrolled);
        if (scroller === null) {
          reject(new Error(`nothing to scroll at ${scrolled}`));
          return;
        }
        const from = scroller.scrollLeft;
        const each = seconds * 1000;
        let started = 0;
        const travel = (now: number): void => {
          if (started === 0) started = now;
          const elapsed = Math.min(now - started, each * 2);
          const out = elapsed <= each ? elapsed : each * 2 - elapsed;
          scroller.scrollLeft = from + (out / 1000) * speed;
          if (elapsed >= each * 2) {
            resolve(speed * seconds);
            return;
          }
          requestAnimationFrame(travel);
        };
        requestAnimationFrame(travel);
      }),
    { selector, speed: SCROLL_PX_PER_SECOND, seconds },
  );

/**
 * The Timeline's zoom swept by Ctrl + wheel as a trackpad pinch sends it: in and out between a week and about a day, three times
 * each way and in once more, so it ends zoomed in; every notch a real wheel event at the pointer.
 */
const ZOOM_TURNS = 7;
/** After the last notch the zoom rests and the bars' labels are laid out again: measured too, with a few frames after it. */
const ZOOM_REST_MS = 400;
/** One notch of the sweep, and how many go one way before it turns: about 2.7 times in, then as far out. */
const ZOOM_NOTCH = 5;
const ZOOM_NOTCHES_EACH_WAY = 20;

/** A newcomer with a workspace of their own holding the large project; their browser, signed in. */
const aLargeWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  database: string,
  links: number,
  dated = false,
  spread = 1,
  inMonth = false,
  shape: keyof typeof WORLD_ITEMS = 'large',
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
  const projectId = seedLargeProject(
    database,
    workspace.id,
    person.userId,
    links,
    dated,
    spread,
    inMonth,
    shape,
  );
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

/** The frame lines of a profile, held to a run of frames. */
const framesUnderTheLine = (frames: Frames, profile: Profile, what: string): void => {
  underTheLine(frames.frames.p95, profile.frameP95 + JITTER_MS, `${what}: frame p95`);
  underTheLine(frames.longestTask, profile.longTask, `${what}: longest task`);
};

const say = (name: string, project: string, numbers: unknown): void => {
  record(name, project, numbers);
  test.info().annotations.push({ type: name, description: JSON.stringify(numbers) });
  process.stdout.write(`${name} ${project} ${JSON.stringify(numbers)}\n`);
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

  for (const { profile, links } of RUNS) {
    test(`the List at ${String(profile.cpu)}× CPU${withLinks(links)}: the first panel, scrolling every branch open, a branch opened and closed, a status change, the panel again, the layout`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(300_000);
      const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
        newcomer,
        world.database,
        links,
      );
      const items = await snapshotOf(client, workspaceId, projectId);
      const parents = new Set(items.map((item) => item.parentId).filter((id) => id !== null));
      await watchInputs(page);
      await watchShifts(page);
      // Every branch open, as a person who opened them all left it on this device: the List is 5 000 rows.
      await page.addInitScript(
        ({ key, open }) => {
          localStorage.setItem(key, JSON.stringify(open));
        },
        { key: EXPANDED_KEY + projectId, open: [...parents] },
      );
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await page.goto(`/w/${slug}/projects/p/${projectId}`);
      const grid = page.getByRole('main').getByRole('treegrid');
      await expect(grid.locator('[data-item-row]').first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const layoutShift = await layoutShiftOf(page);
      const refresh = await refreshInterval(page);
      const height = await grid.evaluate((element) => element.scrollHeight);

      // The panel, opened from a row ten times, closed by Escape between; the first is the page's first.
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

      const scrolled = await framesWhile(page, async () => {
        await fling(page, '[role="treegrid"]');
      });

      // A branch: the first stage, Aşama 1 — Plan, at the top of the List, of 624 items, closed and opened again, ten times.
      // The List is brought back to its top first: a click on a row under the fold in the panel's turns scrolls it into view,
      // and how far depends on the head's height; the windowed List draws no heading scrolled that far past.
      const branch: Latency[] = [];
      const stageButton = '[data-stage-row] button[aria-expanded]';
      await grid.evaluate((element) => {
        element.scrollTop = 0;
      });
      await expect(page.locator(stageButton).first()).toBeVisible();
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

      // Rows carried among their siblings, the rows parting as they go, and dropped, the pointer moving as a hand does (addendum
      // A4, g1c triage §4): twice a sub-task six rows down among its siblings, then a task with its open branch of sub-tasks past
      // the next task and its branch. Each drop is held to have moved the place, so the frames are those of a parting List.
      const dragFrames: number[] = [];
      const dragLong: number[] = [];
      for (const [carried, rows] of [
        ['[data-item-row][aria-level="3"]', 6],
        ['[data-item-row][aria-level="3"]', 6],
        ['[data-item-row][aria-expanded="true"]', 15],
      ] as const) {
        await grid.evaluate((element) => {
          element.scrollTop = 0;
        });
        const row = grid.locator(carried).first();
        const id = await row.getAttribute('data-item-id');
        if (id === null) throw new Error('drag source has no item id');
        const path = `/api/workspaces/${workspaceId}/work-items/${id}`;
        const readItem = (): Promise<{ rank: string; parentId: string | null }> => client.get(path);
        const before = await readItem();
        const source = grid.locator(`[data-item-id="${id}"]`);
        await source.scrollIntoViewIfNeeded();
        const from = await source.boundingBox();
        if (!from) throw new Error('drag source is not visible');
        await page.mouse.move(from.x + 300, from.y + from.height / 2);
        await page.mouse.down();
        const moved = await framesWhile(page, async () => {
          await page.mouse.move(from.x + 300, from.y + from.height / 2 + 12, { steps: 3 });
          await page.mouse.move(from.x + 300, from.y + from.height / 2 + rows * from.height, {
            steps: 40,
          });
        });
        dragFrames.push(...moved.frames);
        dragLong.push(...moved.long);
        await page.mouse.up();
        // Edge scrolling can unmount the placeholder. Check the saved order of the
        // same item after the drop, outside the frame measurement.
        await expect
          .poll(
            async () => {
              const after = await readItem();
              return after.parentId === before.parentId && after.rank > before.rank;
            },
            { message: 'the carried item moved down among its siblings' },
          )
          .toBe(true);
        await page.waitForTimeout(600);
      }
      // A sort of three keys from the heads (D-432): Priority, then Due and Item added; then Item turned, ten times, so each
      // click orders all 5 000 rows again by the whole chain. The head says the new direction in the commit that orders them.
      await grid.evaluate((element) => {
        element.scrollTop = 0;
      });
      // A head's name grows its place once it is sorted ("Due, sorted 2nd, ascending"): matched from its start.
      const head = (name: string): Locator =>
        grid.getByRole('columnheader', { name: new RegExp(`^${name}(,|$)`) });
      await head('Priority').click();
      await head('Due').click({ modifiers: ['Shift'] });
      await head('Item').click({ modifiers: ['Shift'] });
      await expect(
        grid.locator('[role="columnheader"][aria-label="Item, sorted 3rd, ascending"]'),
      ).toHaveCount(1);
      const sort: Latency[] = [];
      for (let turn = 0; turn < 10; turn++) {
        const way = turn % 2 === 0 ? 'descending' : 'ascending';
        await arm(page, `[role="columnheader"][aria-label="Item, sorted 3rd, ${way}"]`);
        await grid
          .locator('[role="columnheader"][aria-label^="Item, sorted 3rd"]')
          .click({ modifiers: ['Shift'] });
        sort.push(await taken(page));
        await page.waitForTimeout(250);
      }
      // Sideways at 1× (D-433): every column shown at its widest, so the rows run past the frame, Item pinned at its left, and
      // the rows in the middle of the List flung right and back, a fling as long as the columns reach, four times.
      const sideways =
        profile.cpu === 1
          ? await (async (): Promise<{ frames: readonly number[]; long: readonly number[] }> => {
              await page.goto(`/w/${slug}/projects/p/${projectId}?${EVERY_COLUMN_WIDEST}`);
              await expect(grid.locator('[data-item-row]').first()).toBeVisible({
                timeout: 30_000,
              });
              await expect(page.locator('[data-list-frame][data-pinned]')).toHaveCount(1);
              await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
              const room = await grid.evaluate((element) => {
                element.scrollTop = element.scrollHeight / 2;
                element.scrollLeft = 0;
                return element.scrollWidth - element.clientWidth;
              });
              expect(room).toBeGreaterThan(SIDEWAYS_ROOM_PX);
              return await framesWhile(page, async () => {
                for (let turn = 0; turn < SIDEWAYS_TURNS; turn++)
                  await flingAcross(page, '[role="treegrid"]', room / SCROLL_PX_PER_SECOND);
              });
            })()
          : null;
      await slowed(cdp, 1);

      const again = panel.slice(1);
      const numbers = {
        items: ITEMS,
        rows: items.length,
        cpuSlowdown: profile.cpu,
        refreshIntervalMs: refresh,
        scrollPxPerSecond: SCROLL_PX_PER_SECOND,
        scrollSecondsEachWay: SCROLL_SECONDS_EACH_WAY,
        listHeightPx: height,
        layoutShift,
        scroll: framesOf(scrolled.frames, scrolled.long),
        branch: {
          toDocument: summary(branch.map((one) => one.toDocument)),
          toFrame: summary(branch.map((one) => one.toFrame)),
        },
        status: {
          toDocument: summary(status.map((one) => one.toDocument)),
          toFrame: summary(status.map((one) => one.toFrame)),
        },
        drag: framesOf(dragFrames, dragLong),
        sort: {
          toDocument: summary(sort.map((one) => one.toDocument)),
          toFrame: summary(sort.map((one) => one.toFrame)),
        },
        ...(sideways === null ? {} : { sideways: framesOf(sideways.frames, sideways.long) }),
        panel: {
          firstToFrame: tenth(panel[0]?.toFrame ?? Number.NaN),
          toDocument: summary(again.map((one) => one.toDocument)),
          toFrame: summary(again.map((one) => one.toFrame)),
        },
      };
      say(runName('list', links, profile), info.project.name, numbers);

      framesUnderTheLine(numbers.scroll, profile, 'List scroll');
      framesUnderTheLine(numbers.drag, profile, 'List row drag');
      underTheLine(numbers.layoutShift, CLS_LINE, 'layout shift');
      if (profile.cpu === 1) {
        underTheLine(numbers.panel.firstToFrame, FIRST_OPEN_MS, 'the first panel');
        if (numbers.sideways !== undefined)
          framesUnderTheLine(numbers.sideways, profile, 'List sideways scroll, every column');
        return;
      }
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
      underTheLine(numbers.panel.toFrame.p95, PANEL_MS, 'the panel again: its first frame');
      underTheLine(numbers.sort.toFrame.p95, SORT_MS, 'a sort of three keys: to its frame');
    });

    // The saved views are measured on their own project, once at each speed.
    if (links === 0) {
      test(`a view change at ${String(profile.cpu)}× CPU: thirteen saved views, the line sliding and the content moving (views spec §8)`, async ({
        newcomer,
      }, info) => {
        test.setTimeout(180_000);
        const person = await newcomer('views');
        const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
          name: 'Görünümler',
          slug: `gorunum-${crypto.randomUUID().slice(0, 8)}`,
        });
        const made = await makeProject(person.api, workspace, 'Depo açılışı — İzmir', {
          leadId: person.userId,
        });
        await populate(person.api, workspace.id, made, person.userId);
        const saved = await saveViews(person.api, workspace.id, made.detail.id, 13);
        const page = await person.page();
        const cdp = await page.context().newCDPSession(page);
        await page.goto(made.path);
        const bar = page.getByRole('main').getByRole('navigation', { name: 'Views' });
        await expect(bar.getByRole('link', { name: 'List', exact: true })).toBeVisible({
          timeout: 30_000,
        });
        // Every chunk the changes need is fetched first: the gate is the change, not the network.
        for (const name of ['Board', 'List'])
          await bar.getByRole('link', { name, exact: true }).click();
        await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
        await slowed(cdp, profile.cpu);
        // List, Board and the saved views the bar shows, in turn: sixteen changes, each given time to finish moving.
        const shown = await bar
          .locator('a[data-tab]:not([hidden])')
          .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('data-tab') ?? ''));
        const order = [...shown, ...shown, ...shown, ...shown].slice(0, 16);
        const changed = await framesWhile(page, async () => {
          for (const id of order) {
            await bar.locator(`a[data-tab="${id}"]`).click();
            await page.waitForTimeout(400);
          }
        });
        await slowed(cdp, 1);
        const numbers = {
          cpuSlowdown: profile.cpu,
          savedViews: saved.length,
          changes: order.length,
          viewChange: framesOf(changed.frames, changed.long),
        };
        say(`projects-view-change-cpu${String(profile.cpu)}`, info.project.name, numbers);
        framesUnderTheLine(numbers.viewChange, profile, 'view change');
      });
    }

    test(`the Board at ${String(profile.cpu)}× CPU${withLinks(links)}: the first switch, the views switched, a column of thousands scrolled, cards dragged`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(300_000);
      const { page, slug, projectId } = await aLargeWorld(newcomer, world.database, links);
      await watchInputs(page);
      await watchShifts(page);
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await page.goto(`/w/${slug}/projects/p/${projectId}`);
      const main = page.getByRole('main');
      await expect(main.locator('[data-stage-row]').first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const layoutShift = await layoutShiftOf(page);
      const refresh = await refreshInterval(page);

      // The view switch: the first to the Board, then List and Board in turn, each cached.
      const switches: { first: Latency | null; cached: Latency[] } = { first: null, cached: [] };
      for (let turn = 0; turn < 9; turn++) {
        const toBoard = turn % 2 === 0;
        await arm(page, toBoard ? '[data-board-column]' : '[role="treegrid"]');
        await chooseView(page, toBoard ? 'Board' : 'List');
        const latency = await taken(page);
        if (turn === 0) switches.first = latency;
        else switches.cached.push(latency);
        await page.waitForTimeout(300);
      }
      // On the Board now.
      const toDo = main.locator('[data-board-column]').first();
      await expect(toDo.locator('[role="grid"]')).toBeVisible();
      const cards = await toDo.locator('[role="gridcell"]').count();
      const columnScrolled = await framesWhile(page, async () => {
        await fling(page, '[data-board-column] [role="grid"]');
      });

      // Three cards dragged from the first column to the second, the pointer moving as a hand does.
      const target = main.locator('[data-board-column]').nth(1);
      const dragFrames: number[] = [];
      const dragLong: number[] = [];
      const settles: Latency[] = [];
      for (let turn = 0; turn < 3; turn++) {
        const card = toDo.locator('[role="gridcell"]').first();
        const from = await card.boundingBox();
        const to = await target.boundingBox();
        if (from === null || to === null) throw new Error('nothing to drag');
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        const moved = await framesWhile(page, async () => {
          await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 40 });
        });
        dragFrames.push(...moved.frames);
        dragLong.push(...moved.long);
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

      const numbers = {
        items: ITEMS,
        cpuSlowdown: profile.cpu,
        refreshIntervalMs: refresh,
        scrollPxPerSecond: SCROLL_PX_PER_SECOND,
        scrollSecondsEachWay: SCROLL_SECONDS_EACH_WAY,
        layoutShift,
        firstColumnCards: cards,
        columnScroll: framesOf(columnScrolled.frames, columnScrolled.long),
        drag: {
          ...framesOf(dragFrames, dragLong),
          dropToFrame: summary(settles.map((one) => one.toFrame)),
        },
        viewSwitch: {
          firstToFrame: tenth(switches.first?.toFrame ?? Number.NaN),
          cachedToFrame: summary(switches.cached.map((one) => one.toFrame)),
        },
      };
      say(runName('board', links, profile), info.project.name, numbers);

      framesUnderTheLine(numbers.columnScroll, profile, 'Board column scroll');
      framesUnderTheLine(numbers.drag, profile, 'card drag');
      underTheLine(numbers.layoutShift, CLS_LINE, 'layout shift');
      if (profile.cpu === 1) {
        underTheLine(numbers.viewSwitch.firstToFrame, FIRST_OPEN_MS, 'the first Board');
        return;
      }
      underTheLine(numbers.viewSwitch.cachedToFrame.p95, SWITCH_CACHED_MS, 'cached view switch');
    });
  }

  // The Timeline (D-398): every branch open, its 5 000 rows scrolled down and back, its days across and back, and its zoom
  // swept in and out by Ctrl + wheel around the pointer; at each speed, the frames held to the same lines as the List's. Once
  // without links and once with `TIMELINE_LINKS` of them and the critical path on (D-403): the arrows are drawn for the rows in
  // sight on every frame of the sweep.
  for (const { profile, links } of PROFILES.flatMap((each) =>
    [0, TIMELINE_LINKS].map((count) => ({ profile: each, links: count })),
  )) {
    test(`the Timeline at ${String(profile.cpu)}× CPU${links === 0 ? '' : `, with ${links.toLocaleString('en-US')} blocks links and the critical path`}: scrolling every branch open, down and across, and the zoom swept by Ctrl + wheel`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(300_000);
      const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
        newcomer,
        world.database,
        links,
        true,
        TIMELINE_SPREAD,
      );
      const items = await snapshotOf(client, workspaceId, projectId);
      const parents = new Set(items.map((item) => item.parentId).filter((id) => id !== null));
      await page.addInitScript(
        ({ key, open }) => {
          localStorage.setItem(key, JSON.stringify(open));
        },
        { key: EXPANDED_KEY + projectId, open: [...parents] },
      );
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await page.goto(`/w/${slug}/projects/p/${projectId}?view=timeline`);
      const grid = page.getByRole('main').getByRole('treegrid');
      await expect(grid.locator('[data-timeline-row]').first()).toBeVisible({ timeout: 30_000 });
      // Every item a row, under the row that names the columns.
      await expect(grid).toHaveAttribute('aria-rowcount', String(ITEMS + 1));
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const refresh = await refreshInterval(page);
      const scroller = '[data-timeline-scroller]';
      if (links > 0) {
        await page.getByRole('main').getByRole('button', { name: 'Critical path' }).click();
        // The path is found and its line says so; arrows are in the page for the rows in sight.
        await expect(page.getByText(/Critical path, ringed: /)).toBeVisible();
        await expect(page.locator('[data-timeline-arrows]')).toBeAttached();
      }

      const down = await framesWhile(page, async () => {
        await fling(page, scroller);
      });
      // Across at a day's zoom, where the days reach furthest: from the first day, as far as they go, at least a second of
      // travel each way.
      const zoom = page.getByRole('main').getByRole('group', { name: 'Zoom' });
      await zoom.getByRole('button', { name: 'Day' }).click();
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const room = await page.locator(scroller).evaluate((element) => {
        element.scrollLeft = 0;
        return element.scrollWidth - element.clientWidth;
      });
      const acrossSeconds = Math.min(SCROLL_SECONDS_EACH_WAY, room / SCROLL_PX_PER_SECOND);
      expect(acrossSeconds).toBeGreaterThanOrEqual(2);
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const across = await framesWhile(page, async () => {
        await flingAcross(page, scroller, acrossSeconds);
      });
      // Back at a week's zoom, into the middle of the rows, over the lane, where a person zooms.
      await zoom.getByRole('button', { name: 'Week' }).click();
      await grid.evaluate((element) => {
        element.scrollTop = element.scrollHeight / 2;
      });
      // The jump draws a new window of rows; what is measured is the zoom, from a grid at rest.
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const box = await grid.boundingBox();
      if (box === null) throw new Error('the Timeline is not on the page');
      await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
      await page.keyboard.down('Control');
      let notches = 0;
      const swept = await framesWhile(page, async () => {
        for (; notches < ZOOM_NOTCHES_EACH_WAY * ZOOM_TURNS; notches += 1) {
          const inward = Math.floor(notches / ZOOM_NOTCHES_EACH_WAY) % 2 === 0;
          await page.mouse.wheel(0, inward ? -ZOOM_NOTCH : ZOOM_NOTCH);
        }
        await page.waitForTimeout(ZOOM_REST_MS);
      });
      await page.keyboard.up('Control');
      // The sweep ends zoomed in: a day is wider than the week's 16 px it opened at.
      const width = await grid.evaluate((element) =>
        Number.parseFloat(element.style.getPropertyValue('--day')),
      );
      expect(width).toBeGreaterThan(16 * 2);
      await slowed(cdp, 1);

      const numbers = {
        items: ITEMS,
        rows: items.length,
        links,
        cpuSlowdown: profile.cpu,
        refreshIntervalMs: refresh,
        scrollPxPerSecond: SCROLL_PX_PER_SECOND,
        scrollSecondsEachWay: SCROLL_SECONDS_EACH_WAY,
        acrossSeconds: tenth(acrossSeconds),
        zoomNotches: notches,
        scroll: framesOf(down.frames, down.long),
        across: framesOf(across.frames, across.long),
        zoom: framesOf(swept.frames, swept.long),
      };
      say(
        `projects-timeline${links === 0 ? '' : '-links'}-cpu${String(profile.cpu)}`,
        info.project.name,
        numbers,
      );
      framesUnderTheLine(numbers.scroll, profile, 'Timeline scroll down');
      framesUnderTheLine(numbers.across, profile, 'Timeline scroll across');
      framesUnderTheLine(numbers.zoom, profile, 'Timeline zoom');
    });
  }
  // The Calendar (D-406): a month holding `CALENDAR_ITEMS` dated items, over 5 000 in the project. List to Calendar and back, so
  // the month is drawn from nothing nine times; the month changed to one with nothing and back, which draws it again; and three
  // chips dragged across the days, the pointer moving as a hand does, a real write each time.
  for (const profile of PROFILES) {
    test(`the Calendar at ${String(profile.cpu)}× CPU: a month of ${CALENDAR_ITEMS.toLocaleString('en-US')} dated items drawn, the month changed and a chip dragged`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(300_000);
      const { page, slug, projectId } = await aLargeWorld(
        newcomer,
        world.database,
        0,
        true,
        1,
        true,
      );
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await watchInputs(page);
      await page.goto(`/w/${slug}/projects/p/${projectId}`);
      const main = page.getByRole('main');
      await expect(main.locator('[data-stage-row], [data-item-row]').first()).toBeVisible({
        timeout: 30_000,
      });
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const refresh = await refreshInterval(page);

      // The view switch: the first to the Calendar loads its chunk; then List and Calendar in turn, each cached.
      const switches: { first: Latency | null; cached: Latency[] } = { first: null, cached: [] };
      for (let turn = 0; turn < 9; turn++) {
        const toCalendar = turn % 2 === 0;
        await arm(page, toCalendar ? '[data-calendar-day]' : '[role="treegrid"]');
        await chooseView(page, toCalendar ? 'Calendar' : 'List');
        const latency = await taken(page);
        if (turn === 0) switches.first = latency;
        else switches.cached.push(latency);
        await page.waitForTimeout(300);
      }
      // On the Calendar now, with its month drawn.
      const grid = main.getByRole('grid');
      await expect(grid).toHaveAttribute('aria-label', /1,?000 items/);
      const dense = (await grid.getAttribute('aria-label')) ?? '';

      // The month changed to the next, which holds nothing, and back to the one that holds them all: the second is measured.
      const months: Latency[] = [];
      for (let turn = 0; turn < CALENDAR_SWITCHES; turn++) {
        await main.getByRole('button', { name: 'Next month' }).click();
        await expect(grid).not.toHaveAttribute('aria-label', dense);
        await page.waitForTimeout(300);
        await arm(page, '[role="grid"]', 'aria-label', dense);
        await main.getByRole('button', { name: 'Previous month' }).click();
        months.push(await taken(page));
        await page.waitForTimeout(300);
      }

      // Three chips dragged to days further on, one after the other.
      const dragFrames: number[] = [];
      const dragLong: number[] = [];
      for (let turn = 0; turn < 3; turn++) {
        const chip = main.locator('[data-calendar-chip]').nth(turn * 4);
        const target = main.locator('[data-calendar-day]').nth(30 + turn);
        const from = await chip.boundingBox();
        const to = await target.boundingBox();
        if (from === null || to === null) throw new Error('nothing to drag');
        await page.mouse.move(from.x + 12, from.y + from.height / 2);
        await page.mouse.down();
        const moved = await framesWhile(page, async () => {
          await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 40 });
        });
        dragFrames.push(...moved.frames);
        dragLong.push(...moved.long);
        await page.mouse.up();
        await page.waitForTimeout(600);
      }
      await slowed(cdp, 1);

      const numbers = {
        items: ITEMS,
        datedItems: CALENDAR_ITEMS,
        cpuSlowdown: profile.cpu,
        refreshIntervalMs: refresh,
        drag: framesOf(dragFrames, dragLong),
        monthSwitch: summary(months.map((one) => one.toFrame)),
        viewSwitch: {
          firstToFrame: tenth(switches.first?.toFrame ?? Number.NaN),
          cachedToFrame: summary(switches.cached.map((one) => one.toFrame)),
        },
      };
      say(runName('calendar', 0, profile), info.project.name, numbers);

      framesUnderTheLine(numbers.drag, profile, 'chip drag');
      if (profile.cpu === 1) {
        underTheLine(numbers.viewSwitch.firstToFrame, FIRST_OPEN_MS, 'the first Calendar');
        return;
      }
      underTheLine(
        numbers.viewSwitch.cachedToFrame.p95,
        SWITCH_CACHED_MS,
        'cached Calendar switch',
      );
      underTheLine(numbers.monthSwitch.p95, SWITCH_CACHED_MS, 'month switch');
    });
  }
});

/** How long after a pickup or a cancel its long tasks are still collected: the observer reports a task after it ends. */
const LONG_TASK_REPORTED_MS = 200;
/** How many cards a column of the typical project must draw for its drag to say anything: over a hundred, every one drawn. */
const FULL_COLUMN_CARDS = 100;

test.describe('a Board column of a typical project, every card drawn (D-369)', () => {
  // The lift and the settle are motion: measured with it.
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

  // A column of thousands draws a window of cards; one of a hundred and more, under the window's threshold, draws them all, so
  // what a pickup, a move and a cancel cost with every card of a column in the page is measured here.
  for (const profile of PROFILES) {
    test(`at ${String(profile.cpu)}× CPU: a card hovered, pressed, picked up, carried over the next column's cards and put back with Escape, three times`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(180_000);
      const { page, slug, projectId } = await aLargeWorld(
        newcomer,
        world.database,
        0,
        false,
        1,
        false,
        'typical',
      );
      await watchInputs(page);
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await page.goto(`/w/${slug}/projects/p/${projectId}`);
      const main = page.getByRole('main');
      await expect(main.locator('[data-stage-row], [data-item-row]').first()).toBeVisible({
        timeout: 30_000,
      });
      await chooseView(page, 'Board');
      const column = main.locator('[data-board-column]').first();
      const target = main.locator('[data-board-column]').nth(1);
      await expect(column.locator('[data-board-card]').first()).toBeVisible();
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const cards = await column.locator('[data-board-card]').count();
      expect(cards).toBeGreaterThan(FULL_COLUMN_CARDS);
      const refresh = await refreshInterval(page);

      const hoverLong: number[] = [];
      const pressLong: number[] = [];
      const pickups: Latency[] = [];
      const pickupLong: number[] = [];
      const moveFrames: number[] = [];
      const moveLong: number[] = [];
      const cancels: Latency[] = [];
      const cancelLong: number[] = [];
      for (let turn = 0; turn < 3; turn++) {
        const from = await column.locator('[data-board-card]').nth(turn).boundingBox();
        const to = await target.boundingBox();
        if (from === null || to === null) throw new Error('nothing to drag');
        const x = from.x + from.width / 2;
        const y = from.y + from.height / 2;
        // The pointer comes onto the card from the board's edge: the card under it shows its quick buttons.
        await page.mouse.move(x, to.y - 8);
        const hovered = await framesWhile(page, async () => {
          await page.mouse.move(x, y, { steps: 4 });
          await page.waitForTimeout(LONG_TASK_REPORTED_MS);
        });
        hoverLong.push(...hovered.long);
        // Pressed: the card under the pointer becomes the pressed and focused one.
        const pressed = await framesWhile(page, async () => {
          await page.mouse.down();
          await page.waitForTimeout(LONG_TASK_REPORTED_MS);
        });
        pressLong.push(...pressed.long);
        // Picked up: the pointer goes past the slop and the card is lifted under it, timed from that move (one step, past the
        // slop), not from the press.
        await page.evaluate(() => {
          document.addEventListener(
            'pointermove',
            (event) => {
              (window as unknown as { __input: number }).__input = event.timeStamp;
            },
            { capture: true, once: true },
          );
        });
        const picked = await framesWhile(page, async () => {
          await arm(page, '[data-lifted-card]');
          await page.mouse.move(x + 12, y + 12);
          pickups.push(await taken(page));
          await page.waitForTimeout(LONG_TASK_REPORTED_MS);
        });
        pickupLong.push(...picked.long);
        // Carried over the next column's cards, the pointer moving as a hand does.
        const moved = await framesWhile(page, async () => {
          await page.mouse.move(to.x + to.width / 2, to.y + 400, { steps: 40 });
        });
        moveFrames.push(...moved.frames);
        moveLong.push(...moved.long);
        // Put back with Escape: the lifted card goes and every card is as it was.
        const cancelled = await framesWhile(page, async () => {
          await arm(page, '[data-lifted-card]', null, '', true);
          await page.keyboard.press('Escape');
          cancels.push(await taken(page));
          await page.waitForTimeout(LONG_TASK_REPORTED_MS);
        });
        cancelLong.push(...cancelled.long);
        await page.mouse.up();
        await page.waitForTimeout(600);
      }
      await slowed(cdp, 1);

      const longest = (long: readonly number[]): number =>
        long.length === 0 ? 0 : tenth(Math.max(...long));
      const numbers = {
        items: WORLD_ITEMS.typical,
        cpuSlowdown: profile.cpu,
        refreshIntervalMs: refresh,
        columnCards: cards,
        hover: { longTasks: hoverLong.length, longestTask: longest(hoverLong) },
        press: { longTasks: pressLong.length, longestTask: longest(pressLong) },
        pickup: {
          toFrame: summary(pickups.map((one) => one.toFrame)),
          longTasks: pickupLong.length,
          longestTask: longest(pickupLong),
        },
        move: framesOf(moveFrames, moveLong),
        cancel: {
          toFrame: summary(cancels.map((one) => one.toFrame)),
          longTasks: cancelLong.length,
          longestTask: longest(cancelLong),
        },
      };
      say(`projects-board-column-cpu${String(profile.cpu)}`, info.project.name, numbers);

      underTheLine(numbers.hover.longestTask, profile.longTask, 'hover: longest task');
      underTheLine(numbers.press.longestTask, profile.longTask, 'press: longest task');
      underTheLine(numbers.pickup.longestTask, profile.longTask, 'pickup: longest task');
      framesUnderTheLine(numbers.move, profile, 'card carried over a full column');
      underTheLine(numbers.cancel.longestTask, profile.longTask, 'cancel: longest task');
    });
  }
});

test.describe('the New item split on a project of 5 000 items (buttons v1 §9)', () => {
  // The press, the menu's opening and closing and the glyph's morph are motion: measured with it.
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

  for (const profile of PROFILES) {
    test(`at ${String(profile.cpu)}× CPU: New item pressed, its menu opened, a kind chosen and the default changed, ten times`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(300_000);
      const { page, slug, projectId } = await aLargeWorld(newcomer, world.database, 0);
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await page.goto(`/w/${slug}/projects/p/${projectId}`);
      const main = page.getByRole('main');
      await expect(main.locator('[data-stage-row], [data-item-row]').first()).toBeVisible({
        timeout: 30_000,
      });
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
      const refresh = await refreshInterval(page);
      const split = main.getByRole('group', { name: 'New item' });
      // New item opens the New item dialog in full (D-385): its first opening loads its chunk and the editor's, outside what
      // this measures, so it is opened once before.
      const dialog = page.getByRole('dialog', { name: 'New item' });
      await split.getByRole('button', { name: 'New item' }).click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      const pressed = await framesWhile(page, async () => {
        for (let turn = 0; turn < 10; turn++) {
          await split.getByRole('button', { name: 'New item' }).click();
          await expect(dialog).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await split.getByRole('button', { name: 'Other kinds of item' }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          // Stage and Task in turn: the default changes every time, so the glyph morphs every time.
          await page.keyboard.press(turn % 2 === 0 ? '1' : '2');
          await expect(dialog).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        }
      });
      const numbers = {
        items: ITEMS,
        cpuSlowdown: profile.cpu,
        refreshIntervalMs: refresh,
        split: framesOf(pressed.frames, pressed.long),
      };
      say(`projects-buttons-cpu${String(profile.cpu)}`, info.project.name, numbers);
      framesUnderTheLine(numbers.split, profile, 'New item split');
    });
  }
});
