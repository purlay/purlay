/**
 * The browser budgets of a Board cut across its columns (D-542, #2286), on the project of 5 000 items and at 4× CPU
 * (`projects-performance.e2e.ts` says what a figure is and how it is held).
 *
 * - **Another grouping across**, to its frame: D-445's 150 ms.
 * - **A band folded and opened**, to the frame: 100 ms.
 * - **Scrolling**, the columns' heads and a band's held, and **a card carried** over another column: the Board's frame lines.
 *   The cards in the document stay a windowful, on a shared runner too.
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
/** At most this many cards in the document, of the 5 000: what the frame shows of every column and the window keeps around it. */
const CARDS_DRAWN_MAX = 120;
/** Of each act, half one way and half back. */
const TURNS = 10;
const DRAGS = 3;

/** What cuts the columns across, changed from the Group menu to Assignee and back to Priority. */
const regrouped = async (page: Page, board: Locator): Promise<readonly Latency[]> => {
  const button = page.getByRole('main').getByRole('button', { name: /^Group\b/ });
  const first = board.locator('[data-board-band]').first();
  const measured: Latency[] = [];
  for (let turn = 0; turn < TURNS; turn++) {
    const was = await first.getAttribute('data-board-band');
    await button.click();
    await page.getByRole('menuitem', { name: 'Sub-group' }).click();
    const choice = page
      .getByRole('menu', { name: 'Sub-group' })
      .getByRole('menuitemradio', { name: turn % 2 === 0 ? 'Assignee' : 'Priority' });
    await expect(choice).toBeVisible();
    await arm(page, `[data-board-band="${String(was)}"]`, null, '', true);
    await choice.click();
    measured.push(await taken(page));
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.waitForTimeout(250);
  }
  return measured;
};

/** The first band folded and opened again by a press on its name. */
const folded = async (page: Page, board: Locator): Promise<readonly Latency[]> => {
  const fold = String(
    await board.locator('[data-board-band]').first().getAttribute('data-board-band'),
  );
  const head = `[data-board-band="${fold}"] button[aria-expanded]`;
  const measured: Latency[] = [];
  for (let turn = 0; turn < TURNS; turn++) {
    await arm(page, head, 'aria-expanded', String(turn % 2 === 1));
    await board.locator(head).first().click();
    measured.push(await taken(page));
    await page.waitForTimeout(150);
  }
  return measured;
};

/** A card of the first column carried over the second's and put back with Escape. */
const carried = async (
  page: Page,
  board: Locator,
): Promise<Awaited<ReturnType<typeof framesWhile>>> => {
  const cell = board.locator('[data-board-cell]');
  const from = await cell.first().locator('[data-board-card]').first().boundingBox();
  const to = await cell.nth(1).boundingBox();
  if (from === null || to === null) throw new Error('nothing to drag');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const moved = await framesWhile(page, async () => {
    await page.mouse.move(to.x + to.width / 2, to.y + 400, { steps: 40 });
  });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(400);
  return moved;
};

test.describe('a Board cut across at 5 000 items (D-542)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(({ page }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the budgets do not depend on the width; measured at the wide one');
  });

  for (const profile of PROFILES.filter(({ cpu }) => cpu > 1))
    test(`at ${String(profile.cpu)}× CPU: cut across anew, a band folded, scrolled, and a card carried`, async ({
      newcomer,
      world,
    }, info) => {
      test.setTimeout(300_000);
      const { page, slug, projectId } = await aLargeWorld(newcomer, world.database, 0);
      await watchInputs(page);
      const cdp = await page.context().newCDPSession(page);
      await slowed(cdp, profile.cpu);
      await page.goto(`/w/${slug}/projects/p/${projectId}?view=board&subgroup=priority`);
      const main = page.getByRole('main');
      const board = main.locator('[data-board-row]');
      await expect(board.locator('[data-board-card]').first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(LOOK_BEFORE_ACTING_MS);

      const grouping = await regrouped(page, board);
      const fold = await folded(page, board);
      const scroller = '[role="region"][data-scrolls-rows]';
      const scrolled = await framesWhile(page, async () => {
        await fling(page, scroller);
      });
      const cardsDrawn = await board.locator('[data-board-card]').count();
      const frames: number[] = [];
      const long: number[] = [];
      for (let turn = 0; turn < DRAGS; turn++) {
        const moved = await carried(page, board);
        frames.push(...moved.frames);
        long.push(...moved.long);
      }
      await slowed(cdp, 1);

      const numbers = {
        items: ITEMS,
        cpuSlowdown: profile.cpu,
        cardsDrawn,
        grouping: {
          toDocument: summary(grouping.map((one) => one.toDocument)),
          toFrame: summary(grouping.map((one) => one.toFrame)),
          toPainted: summary(grouping.map((one) => one.toPainted)),
        },
        fold: {
          toDocument: summary(fold.map((one) => one.toDocument)),
          toFrame: summary(fold.map((one) => one.toFrame)),
          toPainted: summary(fold.map((one) => one.toPainted)),
        },
        scroll: framesOf(scrolled.frames, scrolled.long),
        drag: framesOf(frames, long),
      };
      say(`projects-board-bands-cpu${String(profile.cpu)}`, info, numbers);

      expect(numbers.cardsDrawn, 'cards in the document').toBeLessThanOrEqual(CARDS_DRAWN_MAX);
      framesUnderTheLine(numbers.scroll, profile, 'Board of bands scrolled');
      framesUnderTheLine(numbers.drag, profile, 'card carried on a Board of bands');
      underTheLine(numbers.grouping.toFrame.p95, GROUPING_MS, 'cut across anew: to its frame');
      underTheLine(numbers.fold.toFrame.p95, FOLD_MS, 'a band folded: to its frame');
    });
});
