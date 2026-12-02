/**
 * The projects' screens photographed as the approved design draws them (2026-11-30), in the light and the dark theme: the
 * Overview, a project's List, its Board, an item's panel over the List, and the New project dialog.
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
import { isNarrow } from './support';

const PROJECT = 'Gebze depo kurulumu';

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
  const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
    name: 'Gebze Atölyesi',
    slug,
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

const snap = async (target: Locator, name: string, mask: Locator[] = []): Promise<void> => {
  await expect(target).toHaveScreenshot(name, { mask });
};

test.describe('the projects screens, photographed', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the Projects baselines are the wide window’s for now');
  });

  test('the Overview', async ({ newcomer, world }) => {
    const { page, slug } = await aWorld(newcomer, world.database, 'ayse-overview');
    // The grouped table, one switch from the dashboard the Overview opens as.
    await page.goto(`/w/${slug}/projects?view=table`);
    const main = page.getByRole('main');
    await expect(main.locator('[data-project-row]', { hasText: PROJECT })).toBeVisible();
    await still(page);
    // The week the Overview is read in moves with the day, the time its health was read with the clock.
    await snap(main, 'overview.png', [main.locator('h1 + div'), main.getByText(/^Health as of/)]);
  });

  test('a project’s List', async ({ newcomer, world }) => {
    const { page, made } = await aWorld(newcomer, world.database, 'ayse-list');
    await page.goto(made.path);
    await projectReady(page, PROJECT);
    await expect(itemRow(page, 'Yangın tüpü denetimi')).toBeVisible();
    await still(page);
    await snap(page.getByRole('main'), 'list.png');
  });

  test('a project’s Board', async ({ newcomer, world }) => {
    const { page, made } = await aWorld(newcomer, world.database, 'ayse-board');
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, PROJECT);
    await expect(
      page.getByRole('main').getByRole('listitem', { name: /Raf sistemi kurulumu/ }),
    ).toBeVisible();
    await still(page);
    await snap(page.getByRole('main'), 'board.png');
  });

  test('an item’s panel over the List', async ({ newcomer, world }) => {
    const { page, made, busy } = await aWorld(newcomer, world.database, 'ayse-panel');
    await page.goto(`${made.path}?item=${busy}`);
    const panel = page.locator('[data-item-panel]');
    await expect(panel.getByRole('list', { name: 'Comments' })).toContainText(
      'Çarşamba ışıklandırma ekibi geliyor.',
    );
    await expect(panel.locator('[data-sub-item]')).toHaveCount(2);
    await still(page);
    // When the item was made and when the comment was written are the day the test runs.
    await snap(page.getByRole('main'), 'panel.png', [
      panel.locator('time'),
      panel.getByRole('list', { name: 'Comments' }).getByRole('listitem').first(),
    ]);
  });

  test('the New project dialog', async ({ newcomer, world }) => {
    const { page, slug } = await aWorld(newcomer, world.database, 'ayse-dialog');
    await page.goto(`/w/${slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog.getByRole('radio', { name: /^Staged delivery/ })).toBeChecked();
    await still(page);
    // A date field draws its empty format in the machine's own language, not the page's.
    await snap(dialog, 'new-project.png', [
      dialog.getByRole('textbox', { name: 'Start' }),
      dialog.getByRole('textbox', { name: 'Due' }),
    ]);
  });
});
