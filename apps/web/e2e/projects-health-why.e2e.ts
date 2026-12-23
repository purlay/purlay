/**
 * Health says why (plan G5, design §6.15, §6.31), in the browser: a project held by a late item of another project reads
 * "Waiting on a late item" and names the item, its blocker, the blocker's project and how late it is; a stage with more estimated
 * work than working time left reads "Short of time" with the hours; an On-track project with a blocked item says what it waits
 * on in the muted ink, never as a warning. The sidebar's mark and the project's head read the same health.
 *
 * The world is made through the API against the page's own today, so the words follow the day the test runs; what is asserted
 * is what the rules give, never a fixed date.
 */
import type { Locator, Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, tabTo, test, type Newcomer } from './fixtures';
import { addItem, makeProject, pinToday, type MadeProject } from './projects-world';
import { isNarrow } from './support';

/** A day `days` after `day` (before when negative). */
const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const PROJECTS = {
  supplier: 'Tedarikçi sözleşmeleri',
  onboarding: 'Customer onboarding — Northwind',
  mobile: 'Mobile app 3.2',
  website: 'Website redesign',
  photo: 'Ürün fotoğraf çekimi',
} as const;

interface HealthWorld {
  readonly page: Page;
  readonly slug: string;
  readonly today: string;
  readonly paths: Readonly<Record<keyof typeof PROJECTS, string>>;
}

/**
 * A newcomer's workspace with one project in each reason G5 adds and the projects that hold them:
 * - Northwind's *Data import* waits on *Northwind DPA imzası* of Tedarikçi sözleşmeleri, five days late, and *Go-live rehearsal*
 *   waits on *Data import* (a chain of two);
 * - Mobile app 3.2's first stage holds 100 h of estimated work for one person, due in ten days;
 * - Website redesign's *Content draft* waits on *Brand photography* of Ürün fotoğraf çekimi, due tomorrow (On track).
 */
export const aHealthWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
): Promise<HealthWorld> => {
  const person = await newcomer('health');
  const page = await person.page();
  const today = await pinToday(page);
  const api = person.api;
  const workspace = await api.post<{ id: string; slug: string }>('/api/workspaces', {
    name: 'Kuzey Lojistik',
    slug: `kuzey-${crypto.randomUUID().slice(0, 8)}`,
    timeZone: 'UTC',
  });
  const blank = async (name: string, dueOn: string): Promise<MadeProject> =>
    await makeProject(api, workspace, name, {
      templateId: 'blank',
      leadId: person.userId,
      dueOn,
    });
  const link = async (blocker: WorkItem, blocked: WorkItem): Promise<void> => {
    await api.post(`/api/workspaces/${workspace.id}/work-items/${blocker.id}/links`, {
      kind: 'blocks',
      otherId: blocked.id,
    });
  };

  const supplier = await blank(PROJECTS.supplier, dayAfter(today, 30));
  const onboarding = await blank(PROJECTS.onboarding, dayAfter(today, 45));
  const dpa = await addItem(api, workspace.id, supplier.detail.id, 'Northwind DPA imzası', {
    dueOn: dayAfter(today, -5),
  });
  const dataImport = await addItem(api, workspace.id, onboarding.detail.id, 'Data import', {
    dueOn: dayAfter(today, 20),
  });
  const rehearsal = await addItem(api, workspace.id, onboarding.detail.id, 'Go-live rehearsal', {
    dueOn: dayAfter(today, 40),
  });
  await link(dpa, dataImport);
  await link(dataImport, rehearsal);

  // Staged delivery's first stage falls due 14 days after the start: started four days ago, it is due in ten.
  const mobile = await makeProject(api, workspace, PROJECTS.mobile, {
    leadId: person.userId,
    startsOn: dayAfter(today, -4),
    dueOn: dayAfter(today, 120),
  });
  const firstStage = mobile.stages[0];
  if (firstStage === undefined) throw new Error('Staged delivery made no stage');
  for (const title of ['Login flow', 'Offline sync', 'Push settings', 'Crash fixes']) {
    const made = await addItem(api, workspace.id, mobile.detail.id, title, {
      parentId: firstStage.id,
      assigneeId: person.userId,
    });
    await api.patch(`/api/workspaces/${workspace.id}/work-items/${made.id}`, {
      estimateMinutes: 25 * 60,
    });
  }

  const photo = await blank(PROJECTS.photo, dayAfter(today, 30));
  const website = await blank(PROJECTS.website, dayAfter(today, 60));
  const brand = await addItem(api, workspace.id, photo.detail.id, 'Brand photography', {
    dueOn: dayAfter(today, 1),
  });
  const content = await addItem(api, workspace.id, website.detail.id, 'Content draft', {
    dueOn: dayAfter(today, 30),
  });
  await link(brand, content);

  return {
    page,
    slug: workspace.slug,
    today,
    paths: {
      supplier: supplier.path,
      onboarding: onboarding.path,
      mobile: mobile.path,
      website: website.path,
      photo: photo.path,
    },
  };
};

/** The contrast of an element's text on the ground it is drawn on, read as the browser computes both, in a theme. */
const contrastOf = (page: Page, selector: string, theme: string): Promise<number> =>
  page.evaluate(
    ([chosen, target]) => {
      document.documentElement.dataset['theme'] = chosen;
      const element = document.querySelector(target);
      if (element === null) throw new Error(`nothing is ${target}`);
      const rgb = (value: string): number[] =>
        (/rgba?\(([^)]+)\)/.exec(value)?.[1] ?? '0,0,0,0')
          .split(/[\s,/]+/)
          .filter((part) => part !== '')
          .map(Number);
      let ground: HTMLElement | null = element instanceof HTMLElement ? element : null;
      let background = [255, 255, 255, 1];
      while (ground !== null) {
        const found = rgb(getComputedStyle(ground).backgroundColor);
        if ((found[3] ?? 1) > 0) {
          background = found;
          break;
        }
        ground = ground.parentElement;
      }
      const ink = rgb(getComputedStyle(element).color);
      const alpha = ink[3] ?? 1;
      const mixed = [0, 1, 2].map(
        (at) => (ink[at] ?? 0) * alpha + (background[at] ?? 0) * (1 - alpha),
      );
      const luminance = (channels: readonly number[]): number => {
        const [r = 0, g = 0, b = 0] = channels.map((value) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [light = 0, dark = 0] = [luminance(mixed), luminance(background)].toSorted(
        (a, b) => b - a,
      );
      return (light + 0.05) / (dark + 0.05);
    },
    [theme, selector] as const,
  );

test.describe('health says why', () => {
  test.beforeEach(({ page }) => {
    test.skip(
      isNarrow(page),
      'the Table is the wide window’s; the cards are held by the unit tests',
    );
  });

  test('the Table says what holds each project, the reason heard with its row, and the quiet line holds its contrast in every theme @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    const world = await aHealthWorld(newcomer);
    const { page } = world;
    await page.goto(`/w/${world.slug}/projects?view=table`);
    const main = page.getByRole('main');
    const row = (name: string): Locator =>
      main
        .locator('[data-project-row]')
        .filter({ has: page.locator('[data-project-name]', { hasText: name }) });
    await expect(row(PROJECTS.onboarding)).toContainText('Waiting on a late item');
    await expect(row(PROJECTS.onboarding)).toContainText(
      'Data import waits on Northwind DPA imzası (Tedarikçi sözleşmeleri), 5 days late',
    );
    await expect(row(PROJECTS.mobile)).toContainText('Short of time');
    await expect(row(PROJECTS.mobile)).toContainText('needs 100h of work and has');
    await expect(row(PROJECTS.website)).toContainText(
      'Waiting on Brand photography (Ürün fotoğraf çekimi), due',
    );
    // The supplier's own overdue item is its reason.
    await expect(row(PROJECTS.supplier)).toContainText('1 item overdue');

    // The keyboard reaches the rows, and a row's description is the reason a screen reader reads with it.
    await tabTo(page, main.locator('[data-project-row]').first(), 60);
    const website = row(PROJECTS.website);
    const described = await website.evaluate((element) =>
      (element.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
    expect(described).toContain('Waiting on Brand photography (Ürün fotoğraf çekimi), due');

    await website.evaluate((element) => {
      document
        .getElementById(element.getAttribute('aria-describedby') ?? '')
        ?.setAttribute('data-g5-quiet', '');
    });
    for (const theme of ['light', 'dark', 'midnight'] as const) {
      const ratio = await contrastOf(page, '[data-g5-quiet]', theme);
      process.stdout.write(`the On-track cause in the ${theme} theme: ${ratio.toFixed(2)}:1\n`);
      expect(ratio, `${theme}: the quiet line`).toBeGreaterThanOrEqual(4.5);
    }
    await page.evaluate(() => {
      delete document.documentElement.dataset['theme'];
    });
    await expectNoAxe(main);
  });

  test('the sidebar’s mark, the project’s head and Needs attention read the same health @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    const world = await aHealthWorld(newcomer);
    const { page } = world;
    await page.goto(world.paths.onboarding);
    await expect(page.getByRole('heading', { level: 1, name: PROJECTS.onboarding })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Waiting on a late item');
    await expect(
      page
        .getByRole('navigation', { name: 'Projects' })
        .getByRole('link', { name: /^Customer onboarding — Northwind\s*, At risk$/ }),
    ).toBeVisible();
    await page.goto(`/w/${world.slug}/projects?view=dashboard`);
    const attention = page.locator('#w-att');
    await expect(attention).toContainText(PROJECTS.onboarding);
    await expect(attention).toContainText(PROJECTS.mobile);
    // The widgets this plan draws in. (The week's person buttons, `wk-person`, fail axe's label-in-name on main as it is: not
    // this plan's, reported apart.)
    await expectNoAxe(attention);
    await expectNoAxe(page.locator('#w-blocked'));
  });
});

const SHOTS = process.env['PURLAY_G5_SHOTS'];

test.describe('health says why: pictures', () => {
  test.skip(SHOTS === undefined, 'pictures only when PURLAY_G5_SHOTS names where to put them');

  test('the Overview, the dashboard and a project’s head, wide and at a phone’s width', async ({
    newcomer,
  }, testInfo) => {
    const world = await aHealthWorld(newcomer);
    const { page } = world;
    const theme = testInfo.project.name.includes('dark') ? 'dark' : 'light';
    const shoot = async (name: string): Promise<void> => {
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `${SHOTS ?? ''}/${SHOTS_TAG}-${name}-${theme}.png`,
        fullPage: true,
      });
    };
    for (const [width, label] of [
      [1440, 'desktop'],
      [390, 'phone'],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/w/${world.slug}/projects?view=table`);
      await expect(
        page.getByRole('main').getByText(PROJECTS.mobile).filter({ visible: true }).first(),
      ).toBeVisible();
      await shoot(`table-${label}`);
      await page.goto(`/w/${world.slug}/projects?view=dashboard`);
      await expect(page.locator('#w-att')).toBeVisible();
      await shoot(`dashboard-${label}`);
      await page.goto(world.paths.onboarding);
      await expect(
        page.getByRole('heading', { level: 1, name: PROJECTS.onboarding }),
      ).toBeVisible();
      await shoot(`head-${label}`);
    }
  });
});

const SHOTS_TAG = process.env['PURLAY_G5_TAG'] ?? 'shot';
