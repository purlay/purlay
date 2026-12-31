/**
 * The browser budgets of a List grouped by two things (D-542, #2286), on the project of 5 000 items and at 4× CPU
 * (`projects-performance.e2e.ts` says what a figure is and how it is held): one level and two measured turn about on the same
 * page, so the machine's own load falls on both. A file of its own as each measuring file is; it runs with the third shard,
 * the second being near its job's limit.
 *
 * - **A new first grouping**, the 5 000 rows sorted into groups anew and each group dealt into its sub-groups, to its frame:
 *   D-445's 150 ms, and the median at most a tenth over one level's.
 * - **A group folded and opened, and a sub-group**, to the frame: 100 ms.
 * - **Scrolling**, both headings held: the List's frame lines. The rows in the document stay a windowful, a shared runner's too.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  aLargeWorld,
  arm,
  fling,
  framesOf,
  framesUnderTheLine,
  framesWhile,
  ITEMS,
  type Latency,
  LOOK_BEFORE_ACTING_MS,
  PROFILES,
  slowed,
  summary,
  taken,
  underTheLine,
  watchInputs,
} from './projects-measuring';
import { isNarrow, onEngine, say } from './support';

const GROUPING_MS = 150;
const FOLD_MS = 100;
/** Two levels' median against one's: the second only deals out what the first put in order. */
const TWO_LEVELS_RATIO = 1.1;
/** At most this many rows in the document, of the 5 000: what the frame shows and the window keeps around it. */
const ROWS_DRAWN_MAX = 80;
const ROUNDS = 2;
/** Of each act in a round, half one way and half back. */
const TURNS = 10;

const LEVELS = {
  one: 'group=status',
  two: 'group=status&subgroup=assignee',
} as const;
type Level = keyof typeof LEVELS;

/** The first grouping changed from the Group menu, to Priority and back; the grouping drawn is the one whose heading left. */
const regrouped = async (page: Page, grid: Locator): Promise<readonly Latency[]> => {
  const button = page.getByRole('main').getByRole('button', { name: /^Group\b/ });
  const first = grid.locator('[data-group-row]').first();
  const measured: Latency[] = [];
  for (let turn = 0; turn < TURNS; turn++) {
    const was = await first.getAttribute('data-group-row');
    await button.click();
    const choice = page.getByRole('menuitemradio', {
      name: turn % 2 === 0 ? 'Priority' : 'Status',
    });
    await expect(choice).toBeVisible();
    await arm(page, `[data-group-row="${String(was)}"]`, null, '', true);
    await choice.click();
    measured.push(await taken(page));
    await expect(page.getByRole('menu')).toBeHidden();
    await page.waitForTimeout(250);
  }
  return measured;
};

/** The first heading of a level folded and opened again by a press on its name. */
const folded = async (page: Page, grid: Locator, level: 1 | 2): Promise<readonly Latency[]> => {
  const key = await grid
    .locator(`[data-group-row][aria-level="${String(level)}"]`)
    .first()
    .getAttribute('data-group-row');
  const heading = `[data-group-row="${String(key)}"]`;
  const measured: Latency[] = [];
  for (let turn = 0; turn < TURNS; turn++) {
    await arm(page, heading, 'aria-expanded', String(turn % 2 === 1));
    await grid.locator(heading).locator('[data-group-pill], [data-group-name]').click();
    measured.push(await taken(page));
    await page.waitForTimeout(150);
  }
  return measured;
};

const timed = (
  measured: readonly Latency[],
): Readonly<Record<'toDocument' | 'toFrame', ReturnType<typeof summary>>> => ({
  toDocument: summary(measured.map((one) => one.toDocument)),
  toFrame: summary(measured.map((one) => one.toFrame)),
});

test.describe('a List of two levels at 5 000 items (D-542)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

  for (const profile of PROFILES.filter(({ cpu }) => cpu > 1))
    test(`at ${String(profile.cpu)}× CPU: grouped anew, a group and a sub-group folded, scrolled, beside one level`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(540_000);
      const { page, slug, projectId } = await aLargeWorld(newcomer, world.database, 0);
      await watchInputs(page);
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      const grid = page.getByRole('main').getByRole('treegrid');
      const grouping: Record<Level, Latency[]> = { one: [], two: [] };
      const fold: Record<Level, Latency[]> = { one: [], two: [] };
      const foldSub: Latency[] = [];
      const frames: number[] = [];
      const long: number[] = [];
      let rowsDrawn = 0;
      const order: readonly Level[] = ['one', 'two'];
      for (let round = 0; round < ROUNDS; round++)
        for (const level of round % 2 === 0 ? order : order.toReversed()) {
          await page.goto(`/w/${slug}/projects/p/${projectId}?${LEVELS[level]}`);
          await expect(grid.locator('[data-group-row]').first()).toBeVisible({ timeout: 30_000 });
          await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);
          grouping[level].push(...(await regrouped(page, grid)));
          fold[level].push(...(await folded(page, grid, 1)));
          if (level === 'one') continue;
          foldSub.push(...(await folded(page, grid, 2)));
          const scrolled = await framesWhile(page, async () => {
            await fling(page, '[role="treegrid"]');
          });
          frames.push(...scrolled.frames);
          long.push(...scrolled.long);
          rowsDrawn = Math.max(rowsDrawn, await grid.getByRole('row').count());
        }
      await slowed(cdp, 1);

      const numbers = {
        items: ITEMS,
        cpuSlowdown: profile.cpu,
        rowsDrawn,
        grouping: { one: timed(grouping.one), two: timed(grouping.two) },
        fold: { one: timed(fold.one), two: timed(fold.two), subGroup: timed(foldSub) },
        scroll: framesOf(frames, long),
      };
      say(`projects-list-two-levels-cpu${String(profile.cpu)}`, info, numbers);

      expect(numbers.rowsDrawn, 'rows in the document').toBeLessThanOrEqual(ROWS_DRAWN_MAX);
      framesUnderTheLine(numbers.scroll, profile, 'List of two levels scrolled');
      underTheLine(
        numbers.grouping.two.toFrame.p95,
        GROUPING_MS,
        'two levels grouped anew: to its frame',
      );
      underTheLine(
        numbers.grouping.two.toFrame.p50,
        numbers.grouping.one.toFrame.p50 * TWO_LEVELS_RATIO,
        'two levels grouped anew: to its frame, against one level on the same List',
      );
      underTheLine(
        numbers.fold.two.toFrame.p95,
        FOLD_MS,
        'a group of two levels folded: to its frame',
      );
      underTheLine(numbers.fold.subGroup.toFrame.p95, FOLD_MS, 'a sub-group folded: to its frame');
    });
});
