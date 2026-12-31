/**
 * The projects' browser budgets (design §6.23 as amended by D-369, plan Task 3.19) on a project of 5 000 items — the
 * per-project cap, the preview's large project: 8 stages, 384 tasks, 4 608 sub-tasks, written by `aProjectWorld` in one
 * statement into a workspace of the test's own, as the preview seeds its own.
 *
 * This file is the List, the saved views and the Board; the Timeline, the Calendar, a full Board column and the New item
 * split are in `projects-performance-plan.e2e.ts`, the shared probes in `projects-measuring.ts`. They are two files so that
 * each is a measuring shard of its own (`MEASURING_SHARDS`, `playwright.config.ts`).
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
 * - At 1×, the List **scrolled sideways** with every column shown at its widest, Item pinned: frame p95 ≤ 16.7 ms (D-433);
 *   and on that List **a column resized** by its grip, carried narrower and back: frame p95 ≤ 16.7 ms (D-440).
 *
 * - The List of **eight fields** grouped by Priority and by a field: D-445's 150 ms at 4×; and at both speeds, on a shared runner
 *   too, the Group menu closed styles fewer elements again than the List holds (#2182).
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
import type { Locator, Page } from '@playwright/test';
import { messageId, type ProjectSnapshot } from '@purlay/types';
import { expect, test } from './fixtures';
import {
  aLargeWorld,
  arm,
  EDITOR_MS,
  EXPANDED_KEY,
  FIRST_OPEN_MS,
  fling,
  flingAcross,
  framesOf,
  framesUnderTheLine,
  framesWhile,
  ITEMS,
  type Latency,
  LOOK_BEFORE_ACTING_MS,
  PROFILES,
  refreshInterval,
  restyledWhile,
  runName,
  SCROLL_PX_PER_SECOND,
  SCROLL_SECONDS_EACH_WAY,
  slowed,
  summary,
  SWITCH_CACHED_MS,
  taken,
  tenth,
  underTheLine,
  watchInputs,
} from './projects-measuring';
import { chooseView, makeProject, populate, saveViews, snapshotOf } from './projects-world';
import { isNarrow, onEngine, say, wallClock } from './support';

/** The blocks links the second run of the List and the Board is given, between leaf tasks: link chips on the rows and cards. */
const LINKS = 2_000;

/** Each List and Board run at each speed, once without links and once with `LINKS` (G2: the chips are drawn on the rows). */
const RUNS = PROFILES.flatMap((profile) => [0, LINKS].map((links) => ({ profile, links })));
/** How a run says it has links, in its title. */
const withLinks = (links: number): string =>
  links === 0 ? '' : `, with ${links.toLocaleString('en-US')} blocks links`;

/** §6.23's lines, held at 4×. */
const BRANCH_MS = 100;
const NEXT_FRAME_WORK_MS = 16;
const NEXT_FRAME_MS = 16 + 17;
/** A sort of three keys from a column head, the 5 000 rows ordered again, to its frame (D-432). */
const SORT_MS = 150;
const PANEL_MS = 100;
/** The List grouped again, by priority and back by status, its 5 000 rows sorted into groups anew, to its frame (D-445). */
const GROUPING_MS = 150;
/**
 * On the List of eight fields, a grouping by a select field to its frame, median, at most this many times Priority's measured on
 * the same page turn about (D-457, F6): a field's groups are read once a pass, so they cost what the List's own do. Measured
 * at 1.01–1.04 over three spaced runs of the turn onto the grouping alone (#2189); what is above is the run-to-run spread of
 * ten samples a side.
 */
const FIELD_GROUPING_RATIO = 1.1;
/** A group folded and opened from its heading, its rows drawn again from the groups already made, to its frame (D-445). */
const FOLD_MS = 100;
/**
 * The List with every column shown at its widest (D-433): about 2 560 px of columns, wider than any desk's frame, so the rows
 * scroll sideways with the box and Item pinned. Flung across `SIDEWAYS_TURNS` times, each as far as the columns reach.
 */
const EVERY_COLUMN_WIDEST =
  'cols=status,assignee,start,due,priority,estimate,createdBy,editedBy,edited' +
  '&w=title.720,status.240,assignee.280,start.160,due.160,priority.180,estimate.140,createdBy.240,editedBy.240,edited.160';
const SIDEWAYS_TURNS = 4;
/** A time before any item's: a change sent against it is refused as stale by the server itself (409 `WORK_ITEM_CHANGED`). */
const STALE_AT = '2000-01-01T00:00:00.000Z';
/** Somebody who is not the viewer, as the item read again after a refusal names its writer. */
const SOMEONE_ELSE = '0199155c-ffff-7b7f-8c11-2a4d3f9e1b70';
/** The same-field conflict's dialog, from the item's answer to its frame (D-448, plan PR 9b): a line of D-369's. */
const CONFLICT_MS = 100;

/** The moment the page last had an item's own answer (`GET …/work-items/:id`), on the page's clock. */
const watchItemAnswers = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const held = window as unknown as { __answered: number };
    held.__answered = 0;
    const sent = window.fetch.bind(window);
    const noting = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const answer = await sent(input, init);
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && /\/work-items\/[^/?]+$/.test(url))
        held.__answered = performance.now();
      return answer;
    };
    // Put in its place as a property: the page calls `fetch` by name, and reaches this one.
    Object.defineProperty(window, 'fetch', { value: noting, configurable: true, writable: true });
  });
};
/** A column resize (D-440): Status's grip carried this many 4 px steps narrower and back, this many times. */
const RESIZE_STEPS = 36;
const RESIZE_STEP_PX = 4;
const RESIZE_TURNS = 4;
/** A head carried across its neighbours: far enough to pass several, short of the frame's edge, which would scroll. */
const CARRY_STEPS = 60;
const CARRY_STEP_PX = 6;
const CARRY_TURNS = 4;
/** At least this much room to scroll sideways, or the measure would be of a few frames. */
const SIDEWAYS_ROOM_PX = 1_000;
const CLS_LINE = 0.01;

/** Counts what changes in the List's rows from here on: an attribute, a word, an element. */
const watchRows = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const seen = { changes: 0 };
    (window as unknown as { __rows: typeof seen }).__rows = seen;
    const watcher = new MutationObserver((changes) => {
      seen.changes += changes.length;
    });
    for (const row of document.querySelectorAll('[data-item-row]'))
      watcher.observe(row, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
  });
const rowsSeen = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __rows: { changes: number } }).__rows.changes);

type Frames = Awaited<ReturnType<typeof framesWhile>>;
/**
 * The List of eight fields flung right over them and back, four times, then a head carried across its neighbours and back
 * (D-543), at 1× alone as the List's own are: a head carried draws the head row, and no row under it.
 */
const fieldsAcross = async (
  page: Page,
  grid: Locator,
): Promise<{
  readonly sideways: Frames;
  readonly carried: Frames;
  readonly rowsChanged: number;
}> => {
  const room = await grid.evaluate((element) => {
    element.scrollTop = element.scrollHeight / 2;
    element.scrollLeft = 0;
    return element.scrollWidth - element.clientWidth;
  });
  expect(room).toBeGreaterThan(SIDEWAYS_ROOM_PX);
  const sideways = await framesWhile(page, async () => {
    for (let turn = 0; turn < SIDEWAYS_TURNS; turn++)
      await flingAcross(page, '[role="treegrid"]', room / SCROLL_PX_PER_SECOND);
  });
  const box = await grid.locator('[data-head-col="status"]').boundingBox();
  if (box === null) throw new Error('Status has no head');
  const from = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await watchRows(page);
  await page.mouse.move(from, y);
  await page.mouse.down();
  const carried = await framesWhile(page, async () => {
    for (let turn = 0; turn < CARRY_TURNS; turn++)
      for (let step = 1; step <= CARRY_STEPS; step++) {
        const out = turn % 2 === 0 ? step : CARRY_STEPS - step;
        await page.mouse.move(from + out * CARRY_STEP_PX, y);
      }
  });
  const rowsChanged = await rowsSeen(page);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  return { sideways, carried, rowsChanged };
};

/** The List's head and the first group's stand over its first item: within so many rows of the top the first item is drawn. */
const ROWS_AT_THE_TOP = 10;
/**
 * Scrolls the List to its top and waits until its first rows are drawn. Until then the rows of the place it left stand there, and
 * the first of those would be taken for the List's first. Any row is asked for, not the page's first: the one with the focus
 * stays drawn wherever the List scrolls, and comes before the others.
 */
const toTheTop = async (grid: Locator): Promise<void> => {
  await grid.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect
    .poll(
      () =>
        grid
          .locator('[data-item-row]')
          .evaluateAll((rows) =>
            Math.min(...rows.map((row) => Number(row.getAttribute('aria-rowindex')))),
          ),
      { message: 'the rows at the top of the List are drawn' },
    )
    .toBeLessThanOrEqual(ROWS_AT_THE_TOP);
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
      await watchItemAnswers(page);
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

      // The keyboard's step (D-446): ↓ from a focused row to the next line, ten times, the tab stop moving with the focus.
      const rowStep: Latency[] = [];
      await firstRow.focus();
      const firstIndex = Number(await firstRow.getAttribute('aria-rowindex'));
      for (let turn = 1; turn <= 10; turn++) {
        await arm(
          page,
          `[role="row"][aria-rowindex="${String(firstIndex + turn)}"]`,
          'tabindex',
          '0',
        );
        await page.keyboard.press('ArrowDown');
        rowStep.push(await taken(page));
        await page.waitForTimeout(100);
      }
      // Its step along a row's cells, from the row the walk ended on: → into Item, then → cell by cell, the stop going along.
      const cellStep: Latency[] = [];
      const walked = page.locator(`[role="row"][aria-rowindex="${String(firstIndex + 10)}"]`);
      // A leaf or an open branch, whose → enters the cells (a closed one's would open it).
      await expect(walked).not.toHaveAttribute('aria-expanded', 'false');
      const cellsWalked = await walked
        .locator('[data-cell]')
        .evaluateAll((cells) => cells.map((cell) => cell.getAttribute('data-cell') ?? ''));
      expect(cellsWalked.length, 'an item row with cells').toBeGreaterThan(3);
      for (const column of cellsWalked.slice(0, 6)) {
        await arm(
          page,
          `[role="row"][aria-rowindex="${String(firstIndex + 10)}"] [data-cell="${column}"]`,
          'tabindex',
          '0',
        );
        await page.keyboard.press('ArrowRight');
        cellStep.push(await taken(page));
        await page.waitForTimeout(100);
      }
      // ↓ keeping the column: the cell below takes the stop.
      for (let turn = 1; turn <= 10; turn++) {
        await arm(
          page,
          `[role="row"][aria-rowindex="${String(firstIndex + 10 + turn)}"] [data-cell][tabindex="0"]`,
        );
        await page.keyboard.press('ArrowDown');
        cellStep.push(await taken(page));
        await page.waitForTimeout(100);
      }
      // A title edited in place (D-448), ten times along the column: F2 opens its editor (to its frame), Enter saves what is
      // typed (in the document at once, before the server answers: the optimistic paint), ↓ goes on to the next row's title.
      const editorOpen: Latency[] = [];
      const cellSaved: Latency[] = [];
      await page.keyboard.press('Escape');
      await walked.focus();
      await page.keyboard.press('ArrowRight');
      for (let turn = 0; turn < 10; turn++) {
        const index = String(firstIndex + 10 + turn);
        const row = `[role="row"][aria-rowindex="${index}"]`;
        await expect(page.locator(`${row} [data-cell="title"]`)).toBeFocused();
        await arm(page, `${row} [data-cell-editor] input`);
        await page.keyboard.press('F2');
        editorOpen.push(await taken(page));
        const renamed = `Yerinde ${index}`;
        await page.keyboard.type(renamed);
        await arm(page, `${row} span[title="${renamed}"]`);
        await page.keyboard.press('Enter');
        cellSaved.push(await taken(page));
        await page.waitForTimeout(150);
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(100);
      }
      // A priority chosen in place (D-448, plan PR 9a), ten times down the column: Enter opens the cell's menu (to its frame),
      // a digit chooses (Urgent, or None where it was Urgent), painted in the cell before the server answers.
      const menuOpen: Latency[] = [];
      const choicePainted: Latency[] = [];
      for (let step = 0; step < 8; step++) {
        const at = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'));
        if (at === 'priority') break;
        await page.keyboard.press('ArrowRight');
      }
      for (let turn = 0; turn < 10; turn++) {
        const row = `[role="row"][aria-rowindex="${String(firstIndex + 20 + turn)}"]`;
        const urgent = `${row} [data-cell="priority"] [data-priority="urgent"]`;
        await expect(page.locator(`${row} [data-cell="priority"]`)).toBeFocused();
        // The menu is put outside the row, beside the page's other layers: found by itself.
        await arm(page, '[data-cell-editor][role="menu"]');
        await page.keyboard.press('Enter');
        menuOpen.push(await taken(page));
        const wasUrgent = (await page.locator(urgent).count()) > 0;
        await arm(page, urgent, null, '', wasUrgent);
        await page.keyboard.press(wasUrgent ? '0' : '1');
        choicePainted.push(await taken(page));
        await expect(page.getByRole('menu')).toBeHidden();
        await page.waitForTimeout(150);
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(100);
      }
      // The same-field conflict's dialog (D-448, plan PR 9b), ten times down the column, from the item's answer read again
      // to the dialog's frame. The world has one person, so the other's write is the page's own network: each choice is sent
      // as stale (the server's own 409) and the item read again comes back as another's Urgent, or High where it was Urgent.
      const conflictOpen: number[] = [];
      await page.route('**/api/workspaces/*/work-items/*', async (route) => {
        const request = route.request();
        if (request.method() === 'PATCH') {
          const sent = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
          await route.continue({
            postData: JSON.stringify({ ...sent, expectedUpdatedAt: STALE_AT }),
          });
          return;
        }
        if (request.method() !== 'GET') {
          await route.fallback();
          return;
        }
        const answer = await route.fetch();
        const item = (await answer.json()) as { priority: string };
        // Its time is the server's own, so the item kept as theirs is still the one a later change is guarded by.
        await route.fulfill({
          response: answer,
          json: {
            ...item,
            priority: item.priority === 'urgent' ? 'high' : 'urgent',
            updatedBy: SOMEONE_ELSE,
          },
        });
      });
      // Ten rows further down, clear of the rows the drags below carry and pass over.
      for (let turn = 0; turn < 10; turn++) await page.keyboard.press('ArrowDown');
      for (let turn = 0; turn < 10; turn++) {
        const row = `[role="row"][aria-rowindex="${String(firstIndex + 40 + turn)}"]`;
        const cell = page.locator(`${row} [data-cell="priority"]`);
        await expect(cell).toBeFocused();
        // Low, or Medium where it is Low: a choice that is neither what the row holds nor what comes back.
        const isLow = ((await cell.textContent()) ?? '').includes('Low');
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menu')).toBeVisible();
        await arm(page, '[role="alertdialog"]');
        await page.keyboard.press(isLow ? '3' : '4');
        const opened = await taken(page);
        conflictOpen.push(
          await page.evaluate((toFrame) => {
            const held = window as unknown as { __input: number; __answered: number };
            return held.__input + toFrame - held.__answered;
          }, opened.toFrame),
        );
        await page.keyboard.press('Escape');
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        await expect(cell).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(
          page.locator(
            `[role="row"][aria-rowindex="${String(firstIndex + 41 + turn)}"] [data-cell="priority"]`,
          ),
        ).toBeFocused();
      }
      await page.unroute('**/api/workspaces/*/work-items/*');
      // The focus back on the first row, as the drags below found it: the focused row stays drawn wherever the List scrolls,
      // so it would come first among the rows they pick in the page's order, and carry a row from deeper in the List. The
      // List is brought to its top first and the row named by its place: `first()` of the rows drawn so deep down is not it.
      await page.keyboard.press('Escape');
      await grid.evaluate((element) => {
        element.scrollTop = 0;
      });
      const top = grid.locator(`[data-item-row][aria-rowindex="${String(firstIndex)}"]`);
      await expect(top).toBeVisible();
      await top.focus();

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
        await toTheTop(grid);
        const row = grid.locator(carried).first();
        const id = await row.getAttribute('data-item-id');
        if (id === null) throw new Error('drag source has no item id');
        const path = `/api/workspaces/${workspaceId}/work-items/${id}`;
        const readItem = (): Promise<{ rank: string; parentId: string | null }> => client.get(path);
        const before = await readItem();
        const source = grid.locator(`[data-item-id="${id}"]`);
        await source.scrollIntoViewIfNeeded();
        const from = await source.boundingBox();
        // Carried from its grip alone (D-448), which shows under the pointer.
        await source.hover();
        const grip = await source.locator('[data-drag-handle]').boundingBox();
        if (!from || !grip) throw new Error('drag source is not visible');
        const x = grip.x + grip.width / 2;
        await page.mouse.move(x, from.y + from.height / 2);
        await page.mouse.down();
        const moved = await framesWhile(page, async () => {
          await page.mouse.move(x, from.y + from.height / 2 + 12, { steps: 3 });
          await page.mouse.move(x, from.y + from.height / 2 + rows * from.height, {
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
      // Grouped (D-445): by priority and back by status from the Group menu, ten times, the chain of sorts still on; the
      // grouping drawn is the one whose first heading the change took away.
      const grouping: Latency[] = [];
      const groupButton = page.getByRole('main').getByRole('button', { name: /^Group\b/ });
      await groupButton.click();
      await page.getByRole('menuitemradio', { name: 'Status' }).click();
      await expect(grid.locator('[data-group-row]').first()).toBeVisible();
      for (let turn = 0; turn < 10; turn++) {
        const was = await grid.locator('[data-group-row]').first().getAttribute('data-group-row');
        await groupButton.click();
        const choice = page.getByRole('menuitemradio', {
          name: turn % 2 === 0 ? 'Priority' : 'Status',
        });
        await expect(choice).toBeVisible();
        await arm(page, `[data-group-row="${String(was)}"]`, null, '', true);
        await choice.click();
        grouping.push(await taken(page));
        await expect(page.getByRole('menu')).toBeHidden();
        await page.waitForTimeout(250);
      }
      // Grouped by status: the first group folded from its heading and opened again, ten times.
      const fold: Latency[] = [];
      const firstGroup = grid.locator('[data-group-row]').first();
      const foldKey = await firstGroup.getAttribute('data-group-row');
      for (let turn = 0; turn < 10; turn++) {
        const opening = turn % 2 === 1;
        await arm(page, `[data-group-row="${String(foldKey)}"]`, 'aria-expanded', String(opening));
        await firstGroup.locator('[data-group-pill]').click();
        fold.push(await taken(page));
        await page.waitForTimeout(150);
      }
      // Every group open, the grouped List flung as the plan's was, its heading held under the column heads as it goes.
      const groupedScroll = await framesWhile(page, async () => {
        await fling(page, '[role="treegrid"]');
      });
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
      // A column resized at 1× (D-440), on the same List of every column: Status's grip held and carried narrower and back,
      // a step of 4 px a move, four times. The width is written on the frame alone, so no row is drawn again.
      const resize =
        profile.cpu === 1
          ? await (async (): Promise<{ frames: readonly number[]; long: readonly number[] }> => {
              const grip = grid
                .getByRole('columnheader', { name: /^Status(,|$)/ })
                .locator('[data-grip]');
              const box = await grip.boundingBox();
              if (box === null) throw new Error('Status has no grip');
              const x = box.x + box.width / 2;
              const y = box.y + box.height / 2;
              await page.mouse.move(x, y);
              await page.mouse.down();
              const measured = await framesWhile(page, async () => {
                for (let turn = 0; turn < RESIZE_TURNS; turn++)
                  for (let step = 1; step <= RESIZE_STEPS; step++) {
                    const out = turn % 2 === 0 ? step : RESIZE_STEPS - step;
                    await page.mouse.move(x - out * RESIZE_STEP_PX, y);
                  }
              });
              await page.mouse.up();
              return measured;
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
        rowStep: {
          toDocument: summary(rowStep.map((one) => one.toDocument)),
          toFrame: summary(rowStep.map((one) => one.toFrame)),
        },
        cellStep: {
          toDocument: summary(cellStep.map((one) => one.toDocument)),
          toFrame: summary(cellStep.map((one) => one.toFrame)),
        },
        editorOpen: {
          toDocument: summary(editorOpen.map((one) => one.toDocument)),
          toFrame: summary(editorOpen.map((one) => one.toFrame)),
        },
        cellSaved: {
          toDocument: summary(cellSaved.map((one) => one.toDocument)),
          toFrame: summary(cellSaved.map((one) => one.toFrame)),
        },
        menuOpen: {
          toDocument: summary(menuOpen.map((one) => one.toDocument)),
          toFrame: summary(menuOpen.map((one) => one.toFrame)),
        },
        choicePainted: {
          toDocument: summary(choicePainted.map((one) => one.toDocument)),
          toFrame: summary(choicePainted.map((one) => one.toFrame)),
        },
        conflictOpen: { toFrame: summary(conflictOpen) },
        drag: framesOf(dragFrames, dragLong),
        sort: {
          toDocument: summary(sort.map((one) => one.toDocument)),
          toFrame: summary(sort.map((one) => one.toFrame)),
        },
        grouping: {
          toDocument: summary(grouping.map((one) => one.toDocument)),
          toFrame: summary(grouping.map((one) => one.toFrame)),
        },
        fold: {
          toDocument: summary(fold.map((one) => one.toDocument)),
          toFrame: summary(fold.map((one) => one.toFrame)),
        },
        groupedScroll: framesOf(groupedScroll.frames, groupedScroll.long),
        ...(sideways === null ? {} : { sideways: framesOf(sideways.frames, sideways.long) }),
        ...(resize === null ? {} : { resize: framesOf(resize.frames, resize.long) }),
        panel: {
          firstToFrame: tenth(panel[0]?.toFrame ?? Number.NaN),
          toDocument: summary(again.map((one) => one.toDocument)),
          toFrame: summary(again.map((one) => one.toFrame)),
        },
      };
      say(runName('list', links, profile), info, numbers);

      framesUnderTheLine(numbers.scroll, profile, 'List scroll');
      framesUnderTheLine(numbers.groupedScroll, profile, 'List scroll, grouped');
      framesUnderTheLine(numbers.drag, profile, 'List row drag');
      underTheLine(numbers.layoutShift, CLS_LINE, 'layout shift');
      if (profile.cpu === 1) {
        underTheLine(numbers.panel.firstToFrame, FIRST_OPEN_MS, 'the first panel');
        if (numbers.sideways !== undefined)
          framesUnderTheLine(numbers.sideways, profile, 'List sideways scroll, every column');
        if (numbers.resize !== undefined)
          framesUnderTheLine(numbers.resize, profile, 'List column resize drag');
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
      underTheLine(numbers.grouping.toFrame.p95, GROUPING_MS, 'a grouping change: to its frame');
      underTheLine(numbers.fold.toFrame.p95, FOLD_MS, 'a group folded or opened: to its frame');
      underTheLine(numbers.editorOpen.toFrame.p95, EDITOR_MS, 'a cell’s editor: to its frame');
      underTheLine(
        numbers.cellSaved.toDocument.p95,
        NEXT_FRAME_WORK_MS,
        'a cell saved: in the document',
      );
      underTheLine(numbers.menuOpen.toFrame.p95, EDITOR_MS, 'a cell’s menu: to its frame');
      underTheLine(
        numbers.choicePainted.toDocument.p95,
        NEXT_FRAME_WORK_MS,
        'a choice in a cell’s menu: in the document',
      );
      underTheLine(
        numbers.conflictOpen.toFrame.p95,
        CONFLICT_MS,
        'a same-field conflict’s dialog: from the item’s answer to its frame',
      );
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
        say(`projects-view-change-cpu${String(profile.cpu)}`, info, numbers);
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
      say(runName('board', links, profile), info, numbers);

      framesUnderTheLine(numbers.columnScroll, profile, 'Board column scroll');
      framesUnderTheLine(numbers.drag, profile, 'card drag');
      underTheLine(numbers.layoutShift, CLS_LINE, 'layout shift');
      if (profile.cpu === 1) {
        underTheLine(numbers.viewSwitch.firstToFrame, FIRST_OPEN_MS, 'the first Board');
        return;
      }
      underTheLine(numbers.viewSwitch.cachedToFrame.p95, SWITCH_CACHED_MS, 'cached view switch');
    });

    // The fields are measured on their own project, once at each speed.
    if (links === 0) {
      test(`the List at ${String(profile.cpu)}× CPU with eight fields (D-457): scrolling every branch open, a select field's editor opened and a choice saved`, async ({
        newcomer,
        world,
      }, info) => {
        test.setTimeout(300_000);
        const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
          newcomer,
          world.database,
          0,
          false,
          1,
          false,
          'large',
          false,
          true,
        );
        const { items, fields } = await client.get<ProjectSnapshot>(
          `/api/workspaces/${workspaceId}/projects/${projectId}/items`,
        );
        const parents = new Set(items.map((item) => item.parentId).filter((id) => id !== null));
        const select = fields?.find((field) => field.kind === 'select');
        if (select === undefined || fields === undefined)
          throw new Error('the world has no fields');
        await watchInputs(page);
        await page.addInitScript(
          ({ key, open }) => {
            localStorage.setItem(key, JSON.stringify(open));
          },
          { key: EXPANDED_KEY + projectId, open: [...parents] },
        );
        const cdp = await page.context().newCDPSession(page);
        await slowed(cdp, profile.cpu);
        // Every field calculated in the bottom row (F8), the dearest a number's extreme, so a save is counted on its worst day.
        const calcs = fields
          .map((field) => `f:${field.id}.${field.kind === 'number' ? 'max' : 'filled'}`)
          .join(',');
        await page.goto(`/w/${slug}/projects/p/${projectId}?calc=${calcs}`);
        const grid = page.getByRole('main').getByRole('treegrid');
        await expect(grid.locator('[data-item-row]').first()).toBeVisible({ timeout: 30_000 });
        await expect(
          page.getByRole('main').locator('[data-list-totals] [data-field-total]'),
          'the bottom row calculates each of the project’s fields',
        ).toHaveCount(fields.length);
        await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
        const refresh = await refreshInterval(page);

        const scrolled = await framesWhile(page, async () => {
          await fling(page, '[role="treegrid"]');
        });

        const across = profile.cpu === 1 ? await fieldsAcross(page, grid) : null;
        await grid.evaluate((element) => {
          element.scrollLeft = 0;
        });

        // A select field's cell, ten rows down its column: Enter opens its menu (to its frame), a digit chooses an option other
        // than the one the cell holds (in the document at once, before the server answers), the choice read back in the cell.
        await toTheTop(grid);
        const firstRow = grid.locator('[data-item-row]').first();
        await firstRow.focus();
        const firstIndex = Number(await firstRow.getAttribute('aria-rowindex'));
        const walked = page.locator(`[role="row"][aria-rowindex="${String(firstIndex + 10)}"]`);
        await expect(walked).not.toHaveAttribute('aria-expanded', 'false');
        await expect(
          walked.locator('[data-cell^="f:"]'),
          'the row draws a cell for each of the project’s fields',
        ).toHaveCount(fields.length);
        const selectColumn = `f:${select.id}`;
        await walked.focus();
        for (let step = 0; step < 20; step++) {
          const at = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'));
          if (at === selectColumn) break;
          await page.keyboard.press('ArrowRight');
        }
        const editorOpen: Latency[] = [];
        const fieldSaved: Latency[] = [];
        for (let turn = 0; turn < 10; turn++) {
          const row = `[role="row"][aria-rowindex="${String(firstIndex + 10 + turn)}"]`;
          const cell = page.locator(`${row} [data-cell="${selectColumn}"]`);
          await expect(cell).toBeFocused();
          // Options are named by their place from 0, each in a tone of its own (neutral, then blue): the first digit chooses
          // "Seçenek 0", the second "Seçenek 1", and the change is in the document when the cell draws that option's dot.
          const holdsFirst = ((await cell.textContent()) ?? '').includes('Seçenek 0');
          await arm(page, '[data-cell-editor][role="menu"]');
          await page.keyboard.press('Enter');
          editorOpen.push(await taken(page));
          await arm(
            page,
            `${row} [data-cell="${selectColumn}"] .text-pill-${holdsFirst ? 'blue' : 'neutral'}-dot`,
          );
          await page.keyboard.press(holdsFirst ? '2' : '1');
          fieldSaved.push(await taken(page));
          await expect(cell).toContainText(holdsFirst ? 'Seçenek 1' : 'Seçenek 0');
          await page.waitForTimeout(150);
          await page.keyboard.press('ArrowDown');
          await page.waitForTimeout(100);
        }
        // Grouped by a field (D-457, F6) beside the List's own priority, on the same page and turn about: Status, then the select
        // field and back, then Priority and back, the 5 000 rows sorted into groups anew each time; the grouping drawn is the one
        // whose first heading the change took away. Only the turn onto the grouping is kept, ten of each: the way back groups by
        // Status in both, and would hide half of what a field alone lost (#2189). Each is held to D-445's line, as a List without
        // fields is (#2182), and a field's to Priority's too (`FIELD_GROUPING_RATIO`).
        const fieldGrouping: Latency[] = [];
        const priorityGrouping: Latency[] = [];
        // From the List's top, where the first group's heading is drawn: the walk above left it rows down.
        await toTheTop(grid);
        const groupButton = page.getByRole('main').getByRole('button', { name: /^Group\b/ });
        await groupButton.click();
        await page.getByRole('menuitemradio', { name: 'Status' }).click();
        await expect(grid.locator('[data-group-row]').first()).toBeVisible();
        for (let turn = 0; turn < 40; turn++) {
          // Turns 0 and 1 by the field and back, 2 and 3 by Priority and back, and so on.
          const byField = turn % 4 < 2;
          const back = turn % 2 === 1;
          const was = await grid.locator('[data-group-row]').first().getAttribute('data-group-row');
          await groupButton.click();
          const choice = page.getByRole('menuitemradio', {
            name: back ? 'Status' : byField ? select.name : 'Priority',
          });
          await expect(choice).toBeVisible();
          await arm(page, `[data-group-row="${String(was)}"]`, null, '', true);
          await choice.click();
          const latency = await taken(page);
          if (!back) (byField ? fieldGrouping : priorityGrouping).push(latency);
          await expect(page.getByRole('menu')).toBeHidden();
          await page.waitForTimeout(250);
        }
        await slowed(cdp, 1);
        // The Group menu closed with nothing chosen: the page it stood over is as it was, so the List's cells are not styled
        // again. They were, twice, inside every grouping's time (#2182).
        const listElements = await grid.locator('*').count();
        await groupButton.click();
        await expect(page.getByRole('menu')).toBeVisible();
        await page.waitForTimeout(250);
        const restyledByMenu = await restyledWhile(page, async () => {
          await page.keyboard.press('Escape');
          await expect(page.getByRole('menu')).toBeHidden();
          await page.waitForTimeout(250);
        });

        const numbers = {
          items: ITEMS,
          rows: items.length,
          fields: fields.length,
          listElements,
          restyledByMenu,
          cpuSlowdown: profile.cpu,
          refreshIntervalMs: refresh,
          scroll: framesOf(scrolled.frames, scrolled.long),
          ...(across === null
            ? {}
            : {
                sideways: framesOf(across.sideways.frames, across.sideways.long),
                carried: framesOf(across.carried.frames, across.carried.long),
                rowsChangedWhileCarried: across.rowsChanged,
              }),
          editorOpen: {
            toDocument: summary(editorOpen.map((one) => one.toDocument)),
            toFrame: summary(editorOpen.map((one) => one.toFrame)),
          },
          fieldGrouping: {
            toDocument: summary(fieldGrouping.map((one) => one.toDocument)),
            toFrame: summary(fieldGrouping.map((one) => one.toFrame)),
          },
          priorityGrouping: {
            toDocument: summary(priorityGrouping.map((one) => one.toDocument)),
            toFrame: summary(priorityGrouping.map((one) => one.toFrame)),
          },
        };
        const saved = {
          cpuSlowdown: profile.cpu,
          fieldSaved: {
            toDocument: summary(fieldSaved.map((one) => one.toDocument)),
            toFrame: summary(fieldSaved.map((one) => one.toFrame)),
          },
        };
        say(runName('list-fields', 0, profile), info, numbers);
        say(`projects-field-saved-cpu${String(profile.cpu)}`, info, saved);

        // On a shared runner too: a count, not a time.
        expect(
          numbers.restyledByMenu,
          'elements styled again as the Group menu closes, against the List’s own',
        ).toBeLessThan(numbers.listElements);
        framesUnderTheLine(numbers.scroll, profile, 'List scroll, eight fields');
        if (across !== null) {
          expect(across.rowsChanged, 'rows touched while a head is carried').toBe(0);
          framesUnderTheLine(
            framesOf(across.sideways.frames, across.sideways.long),
            profile,
            'List sideways scroll, eight fields',
          );
          framesUnderTheLine(
            framesOf(across.carried.frames, across.carried.long),
            profile,
            'List column head carried',
          );
        }
        if (profile.cpu === 1) return;
        underTheLine(numbers.editorOpen.toFrame.p95, EDITOR_MS, 'a field’s editor: to its frame');
        underTheLine(
          numbers.priorityGrouping.toFrame.p95,
          GROUPING_MS,
          'a grouping by Priority with eight fields: to its frame',
        );
        underTheLine(
          numbers.fieldGrouping.toFrame.p95,
          GROUPING_MS,
          'a grouping by a field: to its frame',
        );
        underTheLine(
          numbers.fieldGrouping.toFrame.p50,
          numbers.priorityGrouping.toFrame.p50 * FIELD_GROUPING_RATIO,
          'a grouping by a field: to its frame, against Priority’s on the same List',
        );
        underTheLine(
          saved.fieldSaved.toDocument.p95,
          NEXT_FRAME_WORK_MS,
          'a field’s value saved: in the document',
        );
      });

      // F7: the Board whose cards show all eight fields, every item holding a value in each (the most a card draws): its first
      // opening, from a saved Board view, and cards dragged, against the Board above that shows none.
      test(`the Board at ${String(profile.cpu)}× CPU with eight fields on its cards (D-457, F7): the first opening, cards dragged`, async ({
        newcomer,
        world,
      }, info) => {
        test.setTimeout(300_000);
        const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
          newcomer,
          world.database,
          0,
          false,
          1,
          false,
          'large',
          false,
          true,
        );
        const { fields } = await client.get<ProjectSnapshot>(
          `/api/workspaces/${workspaceId}/projects/${projectId}/items`,
        );
        if (fields === undefined || fields.length === 0) throw new Error('the world has no fields');
        const viewName = 'Alanlı pano';
        await client.post(`/api/workspaces/${workspaceId}/projects/${projectId}/views`, {
          id: messageId(wallClock()),
          name: viewName,
          kind: 'board',
          visibility: 'personal',
          definition: {
            v: 1,
            columns: { order: fields.map((field) => `f:${field.id}`).toSorted() },
          },
        });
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

        // The first opening: the Board's chunk and its cards, each with its line of eight values.
        await arm(page, '[data-board-column] [data-card-values]');
        await main
          .getByRole('navigation', { name: 'Views' })
          .getByRole('link', { name: viewName, exact: true })
          .click();
        const first = await taken(page);
        const toDo = main.locator('[data-board-column]').first();
        await expect(toDo.locator('[role="grid"]')).toBeVisible();
        const valuesPerCard = await toDo
          .locator('[data-card-values]')
          .first()
          .locator('[data-card-value]')
          .count();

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
          const before = (await target.getAttribute('aria-label')) ?? '';
          const count = Number(
            /, ([\d,]+) items?$/.exec(before)?.[1]?.replaceAll(',', '') ?? 'NaN',
          );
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
          fields: fields.length,
          valuesPerCard,
          cpuSlowdown: profile.cpu,
          refreshIntervalMs: refresh,
          layoutShift,
          firstToFrame: tenth(first.toFrame),
          drag: {
            ...framesOf(dragFrames, dragLong),
            dropToFrame: summary(settles.map((one) => one.toFrame)),
          },
        };
        say(runName('board-fields', 0, profile), info, numbers);

        expect(
          valuesPerCard,
          'a card draws at most the project’s eight values',
        ).toBeLessThanOrEqual(8);
        framesUnderTheLine(numbers.drag, profile, 'card drag, eight fields');
        underTheLine(numbers.layoutShift, CLS_LINE, 'layout shift');
        if (profile.cpu === 1)
          underTheLine(numbers.firstToFrame, FIRST_OPEN_MS, 'the first Board, eight fields');
      });
    }
  }
});
