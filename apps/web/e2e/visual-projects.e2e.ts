/**
 * The projects' screens photographed as the approved design draws them (2026-11-30), in the light and the dark theme: the
 * Overview (its table and its dashboard), a project's List, its Board, an item's panel over the List, a List cell's editors open
 * (its status and priority menus, its person and day pickers), and the New project dialog.
 *
 * A picture must hold only what the test put there, so each test is a newcomer with a fixed name (`nameAs`) in a workspace
 * of their own, with one project of fixed words and no date that moves with the day (`populate`); the one line that does —
 * the Overview's week — is masked. The narrow window is not photographed here yet: these baselines are the wide window's.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Newcomer } from './fixtures';
import {
  itemRow,
  makeProject,
  nameAs,
  populate,
  projectReady,
  type MadeProject,
} from './projects-world';
import { STILL, TOKEN_STEP } from '../screenshot-tolerance';
import { isNarrow } from './support';

const PROJECT = 'Gebze depo kurulumu';

/** The day on which the day picker's baselines were taken. */
const PICTURED_DAY = new Date('2026-12-21T12:00:00Z');

interface Photographed {
  readonly page: Page;
  readonly made: MadeProject;
  readonly busy: string;
  readonly slug: string;
}

/** A newcomer named Ayşe Yılmaz, in a workspace of her own holding one project, her browser open. */
const aWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  database: string,
  username: string,
): Promise<Photographed> => {
  const person = await newcomer('visual');
  nameAs(database, person.userId, username, 'Ayşe Yılmaz');
  const slug = `atolye-${crypto.randomUUID().slice(0, 8)}`;
  // Made as a browser in the tests' zone makes it (UTC, `playwright.config.ts`), so the Overview draws no notice for a
  // workspace with no zone (D-375).
  const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
    name: 'Gebze Atölyesi',
    slug,
    timeZone: 'UTC',
  });
  const made = await makeProject(person.api, workspace, PROJECT, { leadId: person.userId });
  const { busy } = await populate(person.api, workspace.id, made, person.userId);
  const page = await person.page();
  return { page, made, busy: busy.id, slug: workspace.slug };
};

/** Focus let go, the pointer off every row: a ring or a hover is not what these pictures are of. */
const still = async (page: Page): Promise<void> => {
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.evaluate(() => document.fonts.ready);
};

/**
 * A picture compared at a token step's colour distance (`screenshot-tolerance.ts`, #1830): `STILL` when nothing in it moves
 * with the day, `TOKEN_STEP` when a mask takes the width of the day's words. Soft: the test still fails, once its later pictures
 * were compared too, so one run shows every one that differs.
 */
const snap = async (
  target: Locator,
  name: string,
  tolerance: typeof STILL | typeof TOKEN_STEP,
  mask: Locator[] = [],
): Promise<void> => {
  await expect.soft(target).toHaveScreenshot(name, { ...tolerance, mask });
};

test.describe('the projects screens, photographed', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the Projects baselines are the wide window’s for now');
  });

  test('the Overview @look', async ({ newcomer, world }) => {
    const { page, slug } = await aWorld(newcomer, world.database, 'ayse-overview');
    // The grouped table, one switch from the dashboard the Overview opens as.
    await page.goto(`/w/${slug}/projects?view=table`);
    const main = page.getByRole('main');
    await expect(main.locator('[data-project-row]', { hasText: PROJECT })).toBeVisible();
    await still(page);
    // The week the Overview is read in moves with the day, the time its health was read with the clock.
    await snap(main, 'overview.png', TOKEN_STEP, [
      main.locator('h1 + div'),
      main.getByText(/^Health as of/),
    ]);
  });

  test('the Overview’s dashboard @look', async ({ newcomer, world }) => {
    const { page, slug } = await aWorld(newcomer, world.database, 'ayse-dashboard');
    await page.goto(`/w/${slug}/projects?view=dashboard`);
    const main = page.getByRole('main');
    await expect(main.locator('#w-att')).toContainText(PROJECT);
    await expect(main.locator('#w-burn')).toBeVisible();
    await still(page);
    // What moves with the day is masked: the head's week and clock, every date a widget prints, and the charts drawn along
    // the calendar (the burn-up, the fortnight, the six weeks). The rest — the hero's ring, legend and figures, Needs
    // attention, This week, the status, the plan checks, the cards' frames and the layout — is the picture.
    await snap(main, 'dashboard.png', TOKEN_STEP, [
      page.locator('.work-dash-head [data-d~="sub"]'),
      main.locator('[data-d~="w-sub"]'),
      main.locator('time'),
      // The recorded-since note wraps where its day's width puts the break, so the sentence is the mask, not the day alone.
      main.locator('[data-d~="rec17"]'),
      main.locator('[data-d~="att-next"]'),
      main.locator('[data-d~="st-sub"]'),
      main.locator('[data-d~="fig"]'),
      main.locator('[data-d~="wk-next"]'),
      main.locator('#w-burn'),
      main.locator('#w-due'),
      main.locator('[data-d~="heat"]'),
      main.locator('#w-stage [data-d~="sp-cur"]'),
      main.locator('[data-d~="pc-list"]'),
    ]);
  });

  test('a project’s List @look', async ({ newcomer, world }) => {
    const { page, made } = await aWorld(newcomer, world.database, 'ayse-list');
    await page.goto(made.path);
    await projectReady(page, PROJECT);
    await expect(itemRow(page, 'Yangın tüpü denetimi')).toBeVisible();
    await still(page);
    await snap(page.getByRole('main'), 'list.png', STILL);
  });

  test('a project’s Board @look', async ({ newcomer, world }) => {
    const { page, made } = await aWorld(newcomer, world.database, 'ayse-board');
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, PROJECT);
    await expect(
      page.getByRole('main').getByRole('listitem', { name: /Raf sistemi kurulumu/ }),
    ).toBeVisible();
    await still(page);
    await snap(page.getByRole('main'), 'board.png', STILL);
  });

  test('an item’s panel over the List @look', async ({ newcomer, world }) => {
    const { page, made, busy } = await aWorld(newcomer, world.database, 'ayse-panel');
    await page.goto(`${made.path}?item=${busy}`);
    const panel = page.locator('[data-item-panel]');
    await expect(panel.getByRole('list', { name: 'Comments' })).toContainText(
      'Çarşamba ışıklandırma ekibi geliyor.',
    );
    await expect(panel.locator('[data-sub-item]')).toHaveCount(2);
    await still(page);
    // When the item was made and when the comment was written are the day the test runs.
    await snap(page.getByRole('main'), 'panel.png', TOKEN_STEP, [
      panel.locator('time'),
      panel.getByRole('list', { name: 'Comments' }).getByRole('listitem').first(),
    ]);
  });

  test('a List cell’s editors, open over their cells (D-448) @look', async ({
    newcomer,
    world,
  }) => {
    const { page, made } = await aWorld(newcomer, world.database, 'ayse-cell-editors');
    // The day picker's quick choices print the day they land on, and a mask is as wide as the words under it: a week whose
    // days are wider or narrower than the picture's was red with nothing changed (#2724). The page's day is the picture's.
    await page.clock.setFixedTime(PICTURED_DAY);
    await page.goto(`${made.path}?cols=status,assignee,due,priority`);
    await projectReady(page, PROJECT);
    const row = itemRow(page, 'Yangın tüpü denetimi');
    const card = page.locator('[data-cell-editor]');
    /** A cell's editor opened by the keys, photographed with its cell, then closed by Escape. */
    const photograph = async (
      column: string,
      name: string,
      mask: (open: Locator) => Locator[] = () => [],
    ): Promise<void> => {
      await row.focus();
      const cell = row.locator(`[data-cell="${column}"]`);
      for (let step = 0; step < 6; step++) {
        if (await cell.evaluate((element) => element === document.activeElement)) break;
        await page.keyboard.press('ArrowRight');
      }
      await page.keyboard.press('Enter');
      await expect(card).toBeVisible();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await snap(card, name, STILL, mask(card));
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
    };
    await photograph('status', 'cell-status-menu.png');
    await photograph('priority', 'cell-priority-menu.png');
    await photograph('assignee', 'cell-person-picker.png');
    // The quick choices' days are masked, and as wide on every run by the page's day; the month is its due date's, 2020.
    await photograph('due', 'cell-day-picker.png', (open) => [
      open.locator('button:not([data-day]) span.tabular-nums'),
    ]);
  });

  test('the New project dialog @look', async ({ newcomer, world }) => {
    const { page, slug } = await aWorld(newcomer, world.database, 'ayse-dialog');
    await page.goto(`/w/${slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog.getByRole('radio', { name: /^Staged delivery/ })).toBeChecked();
    await still(page);
    // The start and the due date are today and four months on, which move with the day the test runs.
    await snap(dialog, 'new-project.png', STILL, [
      dialog.getByRole('button', { name: /^Start: / }),
      dialog.getByRole('button', { name: /^Due: / }),
    ]);
  });
});
