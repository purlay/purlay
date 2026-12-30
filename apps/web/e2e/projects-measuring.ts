/**
 * What the projects' measuring files share (design §6.23, D-369): the worlds a test is seeded with, the two CPU speeds, the
 * probes that read a frame, a long task or a latency in the page, and how a figure is written for `budget:browser`. The tests
 * are in `projects-performance.e2e.ts` (the List, the saved views, the Board) and `projects-performance-plan.e2e.ts` (the
 * Timeline, the Calendar, a full Board column, the New item split): two files, so that each is a measuring shard of its own
 * (`MEASURING_SHARDS`, `playwright.config.ts`). Each measurement keeps the name it was written under.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { CDPSession, Page } from '@playwright/test';
import { expect, type Newcomer } from './fixtures';
import type { ApiClient } from './support';

export const ITEMS = 5_000;
/**
 * The worlds a test is seeded with (`PROJECT_WORLDS`): the large project, and the typical one of 300 items, whose To do column
 * holds over a hundred cards, every one drawn (a column is windowed from `WINDOW_ALL_BELOW`, 200).
 */
export const WORLD_ITEMS = { large: ITEMS, typical: 300 } as const;
/** The Calendar's month (D-406): this many items, each dated inside one month, which is what the Calendar opens on. */
export const CALENDAR_ITEMS = 1_000;
/** The labelled world (D-439): as the snapshot's volume test, a project's full palette with every item wearing three. */
const LABELS = 100;
const LABELS_EACH = 3;

/** The two speeds and the frame lines at each (D-369). */
export const PROFILES = [
  { cpu: 1, frameP95: 16.7, longTask: 50 },
  { cpu: 4, frameP95: 33.4, longTask: 100 },
] as const;
export type Profile = (typeof PROFILES)[number];

/** The name a run's numbers are kept under, so the runs with links are judged against their own. */
export const runName = (view: string, links: number, profile: Profile): string =>
  `projects-${view}${links === 0 ? '' : '-links'}-cpu${String(profile.cpu)}`;

/** The scroll's speed and how long it runs each way: a quick fling, the same on every display. */
export const SCROLL_PX_PER_SECOND = 3_000;
export const SCROLL_SECONDS_EACH_WAY = 3;
/** How far a frame may read over its line and still be the frame it is: a vsync timestamp's jitter, not a dropped frame. */
const JITTER_MS = 0.5;
/** The first panel and the first Board, at 1× (D-369). */
export const FIRST_OPEN_MS = 500;
/** How long after the first rows are drawn the first opening is clicked. */
export const LOOK_BEFORE_ACTING_MS = 1_000;
export const SWITCH_CACHED_MS = 150;
/** A cell's editor opened by F2 or Enter, its field drawn and focused, to its frame (D-448, spec §8). */
export const EDITOR_MS = 100;
/** Where the List keeps the branches a person left open (`project-work.ts`). */
export const EXPANDED_KEY = 'purlay.projects.expanded.';

const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN;
};

/** To the tenth of a millisecond: the resolution the page's clock gives, so a frame of 16.7 ms is not read as 16.700000001. */
export const tenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * The mean frame time over the fixed interaction (#1770): continuous, where the median sits on the display's refresh steps
 * (16.7, 33.3, 50 ms), so `budget:browser` judges smoothness by it.
 */
const meanOf = (values: readonly number[]): number =>
  values.length === 0
    ? Number.NaN
    : tenth(values.reduce((sum, value) => sum + value, 0) / values.length);

export const summary = (values: readonly number[]): { p50: number; p95: number; max: number } => ({
  p50: tenth(percentile(values, 50)),
  p95: tenth(percentile(values, 95)),
  max: values.length === 0 ? Number.NaN : tenth(Math.max(...values)),
});

/** D-49: the line on a person's machine; on a shared runner `budget:browser` judges the number against main's. */
export const underTheLine = (value: number, line: number, what: string): void => {
  if (process.env['CI'] === undefined) expect(value, what).toBeLessThanOrEqual(line);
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
  labelled = false,
  fielded = false,
): string => {
  const script = `
    const { createDatabase, sql } = await import('./packages/db/src/index.ts');
    const { aFieldSet, aLabelSet, aProjectWorld, PROJECT_WORLDS, VOLUME_FIELDS, VOLUME_TEXT_LENGTH } = await import('./apps/api/src/testing/projects-volume.ts');
    const [workspaceId, ownerId, links, dated, spread, shape, labelled, fielded, ...people] = process.argv.slice(1);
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
        // The labelled run (D-439): the volume test's palette, a hundred labels, every item wearing three.
        if (labelled === 'labelled') await aLabelSet(tx, made, ${String(LABELS)}, ${String(LABELS_EACH)});
        // The fielded run (D-457): the snapshot's volume test's eight fields, every item holding a value in each.
        if (fielded === 'fielded') await aFieldSet(tx, made, VOLUME_FIELDS, VOLUME_TEXT_LENGTH);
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
      labelled ? 'labelled' : 'bare',
      fielded ? 'fielded' : 'bare',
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
export const watchInputs = async (page: Page): Promise<void> => {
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

/**
 * What one interaction took: from its input to the change in the document, to the frame after it, and to that frame painted.
 * `toFrame` is read in the frame's animation callbacks, which run before its style, layout and paint: it holds that work only
 * when something forced it earlier, so where the work is large it reads one of two values (#1937). `toPainted` is read in the
 * first task after the frame, once its style, layout and paint are done, wherever they ran.
 */
export interface Latency {
  readonly toDocument: number;
  readonly toFrame: number;
  readonly toPainted: number;
}

/**
 * Waits, in the page, for the element `selector` names to be there (and, with `attribute`, to hold `value`), or with `gone` to
 * be there no more; notes the moment, then the next frame, then the task after it. Armed before the input, so nothing the
 * input does is missed.
 */
export const arm = (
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
          const input = held.__input;
          const frame = performance.now();
          // Posted from the frame's callbacks, the message is taken once the frame has run its style, layout and paint.
          const after = new MessageChannel();
          after.port1.onmessage = (): void => {
            after.port1.close();
            held.__latency = {
              toDocument: dom - input,
              toFrame: frame - input,
              toPainted: performance.now() - input,
            };
          };
          after.port2.postMessage(null);
        });
      });
      watcher.observe(document.body, { subtree: true, childList: true, attributes: true });
    },
    { selector, attribute, value, gone },
  );

export const taken = async (page: Page): Promise<Latency> => {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __latency: unknown }).__latency))
    .not.toBeNull();
  return await page.evaluate(() => (window as unknown as { __latency: Latency }).__latency);
};

/** Every frame's length and every long task's while `act` runs. */
export const framesWhile = async (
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

export const framesOf = (frames: readonly number[], long: readonly number[]): Frames => ({
  frames: { ...summary(frames), mean: meanOf(frames), count: frames.length },
  longTasks: long.length,
  longestTask: long.length === 0 ? 0 : tenth(Math.max(...long)),
});

/** The display's own frame interval, idle: what one frame reads on this machine. */
export const refreshInterval = async (page: Page): Promise<number> => {
  const idle = await framesWhile(page, async () => {
    await page.waitForTimeout(500);
  });
  return tenth(percentile(idle.frames, 50));
};

/**
 * How many elements the browser styled anew while `act` ran, from its own trace: the same count on a slow machine as on a fast
 * one, so a line on it holds on a shared runner too, where a time does not (D-49).
 */
export const restyledWhile = async (page: Page, act: () => Promise<void>): Promise<number> => {
  const browser = page.context().browser();
  if (browser === null) throw new Error('a persistent context has no browser to trace');
  await browser.startTracing(page, { categories: ['devtools.timeline'] });
  await act();
  const trace = JSON.parse((await browser.stopTracing()).toString('utf8')) as {
    readonly traceEvents: readonly {
      readonly name: string;
      readonly args?: { readonly elementCount?: number };
    }[];
  };
  const passes = trace.traceEvents.filter((event) => event.name === 'UpdateLayoutTree');
  // A trace that lost its events would pass any line.
  expect(passes.length, 'the trace holds the style passes').toBeGreaterThan(0);
  return passes.reduce((sum, event) => sum + (event.args?.elementCount ?? 0), 0);
};

/**
 * Scrolls an element down at `SCROLL_PX_PER_SECOND` for `SCROLL_SECONDS_EACH_WAY` and back up as fast, each frame placing it
 * where the time says, so a slow frame scrolls further and the speed is the same whatever the frames are. Answers the
 * distance it went each way.
 */
export const fling = (page: Page, selector: string): Promise<number> =>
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
export const flingAcross = (page: Page, selector: string, seconds: number): Promise<number> =>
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

/** A newcomer with a workspace of their own holding the large project; their browser, signed in. */
export const aLargeWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  database: string,
  links: number,
  dated = false,
  spread = 1,
  inMonth = false,
  shape: keyof typeof WORLD_ITEMS = 'large',
  labelled = false,
  fielded = false,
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
    labelled,
    fielded,
  );
  return {
    page: await person.page(),
    slug: workspace.slug,
    projectId,
    client: person.api,
    workspaceId: workspace.id,
  };
};

export const slowed = async (cdp: CDPSession, rate: number): Promise<void> => {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
};

/** The frame lines of a profile, held to a run of frames. */
export const framesUnderTheLine = (frames: Frames, profile: Profile, what: string): void => {
  underTheLine(frames.frames.p95, profile.frameP95 + JITTER_MS, `${what}: frame p95`);
  underTheLine(frames.longestTask, profile.longTask, `${what}: longest task`);
};
