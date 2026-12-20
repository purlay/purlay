/**
 * The projects' browser budgets that are not the List's or the Board's (`projects-performance.e2e.ts` has those, and says what
 * a figure is and how it is held): the Timeline and the Calendar on the project of 5 000 items, a full Board column of the
 * typical project of 300 items, the New item split, and the List with Labels shown. A file of its own so that it is a
 * measuring shard of its own (`MEASURING_SHARDS`, `playwright.config.ts`); every measurement is written under the name it
 * always was.
 *
 * - On the typical project of 300 items, whose To do column of over a hundred cards is drawn whole (not windowed), **a card
 *   hovered, pressed, picked up, carried over the next column and put back with Escape**: no long task over the line of
 *   each speed, and the carry's frames under it.
 * - At 4×, the List with **Labels shown** on a world whose every item wears three of a hundred labels (D-439): its scroll held
 *   to the List's frame lines, a labels editor opened ≤ 100 ms to its frame, and the List grouped by label no more than a
 *   quarter slower to its frame than grouped by priority, the two measured turn about on the same List. Here rather than
 *   beside the List's own runs: the second shard's pass, measured again and then against main, is near its job's limit.
 */
import { expect, test } from './fixtures';
import {
  aLargeWorld,
  arm,
  CALENDAR_ITEMS,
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
  runName,
  say,
  SCROLL_PX_PER_SECOND,
  SCROLL_SECONDS_EACH_WAY,
  slowed,
  summary,
  SWITCH_CACHED_MS,
  taken,
  tenth,
  underTheLine,
  watchInputs,
  WORLD_ITEMS,
} from './projects-measuring';
import { chooseView, snapshotOf } from './projects-world';
import { isNarrow, onEngine } from './support';

/**
 * The Timeline's links (D-403): each leaf blocks the next `TIMELINE_SPREAD`, a DAG of the size the grid is held to (10 000 links
 * over 5 000 items), so its arrows, its conflicts and its critical path are measured on a plan with a real shape.
 */
const TIMELINE_LINKS = 10_000;
const TIMELINE_SPREAD = 4;
/** Month switches in a Calendar run, each to a month with nothing and back to the one holding `CALENDAR_ITEMS`. */
const CALENDAR_SWITCHES = 8;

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

test.describe('a project of 5 000 items (design §6.23): the Timeline and the Calendar', () => {
  // The budgets are about motion too: the settle, the lift, the panel's slide.
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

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
          // What is judged (#1937): the cancel's frame restyles and lays out the board, and a press's key-up, sent at once
          // after its key-down, moved that work before the frame's callbacks or not, so `toFrame` read 13-40 or 65-143 ms.
          toPainted: summary(cancels.map((one) => one.toPainted)),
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

/** The labelled List (D-439): Labels shown first after Item, at its own width, so the cell the keys reach first is it. */
const LABELS_SHOWN = 'cols=labels,status,assignee,due,priority';
/**
 * Grouped by label, against grouped by priority on the same List in the same run: a hundred and one groups to five, so up to
 * a quarter slower. Held side by side rather than to the List test's grouping line, measured on its sorted List.
 */
const LABEL_GROUPING_FACTOR = 1.25;
/** The one speed the labelled List is measured at: 4×, where the lines are. */
const LABELS_PROFILE = PROFILES.find((profile) => profile.cpu === 4);

test.describe('the List with Labels shown on a project of 5 000 items (D-439)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

  test('at 4× CPU, every item wearing three of a hundred labels: scrolling every branch open, a labels editor opened, grouped by label beside priority', async ({
    newcomer,
    world,
  }, info) => {
    test.setTimeout(240_000);
    if (LABELS_PROFILE === undefined) throw new Error('PROFILES has no 4× speed');
    const profile = LABELS_PROFILE;
    const { page, slug, projectId, client, workspaceId } = await aLargeWorld(
      newcomer,
      world.database,
      0,
      false,
      1,
      false,
      'large',
      true,
    );
    const items = await snapshotOf(client, workspaceId, projectId);
    const parents = new Set(items.map((item) => item.parentId).filter((id) => id !== null));
    await watchInputs(page);
    await page.addInitScript(
      ({ key, open }) => {
        localStorage.setItem(key, JSON.stringify(open));
      },
      { key: EXPANDED_KEY + projectId, open: [...parents] },
    );
    const cdp = await page.context().newCDPSession(page);
    await slowed(cdp, profile.cpu);
    await page.goto(`/w/${slug}/projects/p/${projectId}?${LABELS_SHOWN}`);
    const grid = page.getByRole('main').getByRole('treegrid');
    await expect(grid.locator('[data-item-row] [data-cell="labels"]').first()).toBeVisible({
      timeout: 30_000,
    });
    await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
    const refresh = await refreshInterval(page);

    const scrolled = await framesWhile(page, async () => {
      await fling(page, '[role="treegrid"]');
    });

    // A labels editor opened by Enter from its cell, ten rows down the column, closed by Escape between; each turn waits for
    // the focus on its row's cell, and the List is let settle after a close, as the List's own editor turns are.
    await grid.evaluate((element) => {
      element.scrollTop = 0;
    });
    const firstRow = grid.locator('[data-item-row]').first();
    await firstRow.focus();
    const firstIndex = Number(await firstRow.getAttribute('aria-rowindex'));
    for (let step = 0; step < 4; step++) {
      const at = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'));
      if (at === 'labels') break;
      await page.keyboard.press('ArrowRight');
    }
    const editorOpen: Latency[] = [];
    for (let turn = 0; turn < 10; turn++) {
      const cell = page.locator(
        `[role="row"][aria-rowindex="${String(firstIndex + turn)}"] [data-cell="labels"]`,
      );
      await expect(cell).toBeFocused();
      await arm(page, '[data-cell-editor] [role="listbox"]');
      await page.keyboard.press('Enter');
      editorOpen.push(await taken(page));
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-cell-editor]')).toHaveCount(0);
      await expect(cell).toBeFocused();
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
    }

    // Grouped by label (each item under its first: a hundred groups and No label) and, turn about on the same List, by
    // priority, each from status, five times each. Measured side by side, a busy machine slows both alike.
    await page.keyboard.press('Escape');
    const byLabel: Latency[] = [];
    const byPriority: Latency[] = [];
    const groupButton = page.getByRole('main').getByRole('button', { name: /^Group\b/ });
    const groupBy = async (name: RegExp, into: Latency[] | null): Promise<void> => {
      const was = await grid.locator('[data-group-row]').first().getAttribute('data-group-row');
      await groupButton.click();
      const choice = page.getByRole('menuitemradio', { name });
      await expect(choice).toBeVisible();
      await arm(page, `[data-group-row="${String(was)}"]`, null, '', true);
      await choice.click();
      const latency = await taken(page);
      into?.push(latency);
      await expect(page.getByRole('menu')).toBeHidden();
      // Settled between measures, as the List's grouping turns are.
      await page.waitForTimeout(250);
    };
    await groupButton.click();
    await page.getByRole('menuitemradio', { name: 'Status' }).click();
    await expect(grid.locator('[data-group-row]').first()).toBeVisible();
    for (let turn = 0; turn < 5; turn++) {
      await groupBy(/^Label/, byLabel);
      await groupBy(/^Status/, null);
      await groupBy(/^Priority/, byPriority);
      await groupBy(/^Status/, null);
    }
    await slowed(cdp, 1);

    const numbers = {
      items: ITEMS,
      rows: items.length,
      cpuSlowdown: profile.cpu,
      refreshIntervalMs: refresh,
      scroll: framesOf(scrolled.frames, scrolled.long),
      editorOpen: {
        toDocument: summary(editorOpen.map((one) => one.toDocument)),
        toFrame: summary(editorOpen.map((one) => one.toFrame)),
      },
      byLabel: {
        toDocument: summary(byLabel.map((one) => one.toDocument)),
        toFrame: summary(byLabel.map((one) => one.toFrame)),
      },
      byPriority: {
        toDocument: summary(byPriority.map((one) => one.toDocument)),
        toFrame: summary(byPriority.map((one) => one.toFrame)),
      },
    };
    say(runName('list-labels', 0, profile), info.project.name, numbers);
    framesUnderTheLine(numbers.scroll, profile, 'List scroll, Labels shown');
    underTheLine(numbers.editorOpen.toFrame.p95, EDITOR_MS, 'a labels editor: to its frame');
    underTheLine(
      numbers.byLabel.toFrame.p50,
      numbers.byPriority.toFrame.p50 * LABEL_GROUPING_FACTOR,
      'grouped by label: to its frame, against grouped by priority on the same List',
    );
  });
});
