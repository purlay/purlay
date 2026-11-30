/**
 * The product on a server that runs projects alone (`MODULES=projects`, design §8): one product door, the Overview as the front
 * door, projects' own sidebar, Updates and the palette's find from the core, and no request to any route chat claims. Run by
 * `bun run test:modules-projects` against a server of its own (`playwright.config.ts`); the full suite leaves this file out,
 * because its servers run every module.
 *
 * The unit test of the frame (`chatless-shell.test.tsx`) answers from a fake; this is a real browser, a real server that
 * answers chat's routes as not found, and the page's own requests.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openNav, shellReady, uniqueName } from './support';

/** The route templates chat's manifest claims, as the server reads one: `:name` is a segment, a trailing `**` the rest. */
const CHAT_ROUTES: readonly RegExp[] = (
  JSON.parse(
    execFileSync(
      'bun',
      [
        '--no-env-file',
        '-e',
        "const { bundledModules } = await import('./apps/api/src/composition'); console.log(JSON.stringify(bundledModules.filter((module) => module.manifest.id === 'chat').flatMap((module) => module.manifest.routes ?? [])));",
      ],
      { cwd: join(import.meta.dirname, '../../..'), encoding: 'utf8' },
    ),
  ) as string[]
).map((template) => {
  const segments = template.split('/').map((segment) => {
    if (segment === '**') return '(?:.*)';
    return segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp(`^${segments.join('/').replace(/\/\(\?:\.\*\)$/, '(?:/.*)?')}$`);
});

/** What a page of this test must not do: every request to a route of chat, and every error the console or the page reported. */
const watch = (page: Page): { chat: string[]; errors: string[] } => {
  const seen = { chat: [] as string[], errors: [] as string[] };
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (CHAT_ROUTES.some((route) => route.test(pathname))) {
      seen.chat.push(`${request.method()} ${pathname}`);
    }
  });
  page.on('console', (message) => {
    if (message.type() === 'error') seen.errors.push(message.text());
  });
  page.on('pageerror', (error) => seen.errors.push(error.message));
  return seen;
};

test.describe('a server with projects alone', () => {
  test('opens on the Overview behind one door, with projects’ sidebar, Updates, the find, and nothing of chat', async ({
    page,
    signIn,
    world,
    api,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const seen = watch(page);
    const slug = world.workspace.slug;
    const workItems = `/api/workspaces/${world.workspace.id}/work-items`;
    // Somebody gives the viewer an item, before the page is open: Updates is where it is told.
    const title = uniqueName('Iğdır sayımı');
    await api('alice').post(workItems, {
      title,
      assigneeId: world.personas.dogancan.userId,
    });

    await signIn();
    await page.goto(`/w/${slug}`);
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects$`));
    await shellReady(page);
    const me = await page.evaluate(async () => {
      const response = await fetch('/api/me');
      return (await response.json()) as unknown;
    });
    expect(me).toMatchObject({ modules: ['projects'] });
    await expect(
      page.getByRole('main').getByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeVisible();
    await expectNoAxe();

    // One door, the core's Updates under the hairline, no place of chat.
    const sidebar = await openNav(page);
    const rail = page.getByRole('navigation', { name: 'Places' });
    await expect(rail.getByRole('link', { name: 'Projects' })).toBeVisible();
    await expect(rail.getByRole('link', { name: /^Updates/ })).toBeVisible();
    for (const name of ['Chat', 'Inbox', 'Saved', 'Drafts and sent', 'Search', 'Open questions']) {
      await expect(rail.getByRole('link', { name, exact: true })).toHaveCount(0);
    }
    // Projects' own sidebar: its places, and no channel.
    const projects = sidebar.getByRole('navigation', { name: 'Projects' });
    await expect(projects.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(projects.getByRole('link', { name: /^No project/ })).toBeVisible();
    await expect(sidebar.getByRole('navigation', { name: 'Channels' })).toHaveCount(0);

    // Updates from the core, in the person's words, opening the item's place.
    await rail.getByRole('link', { name: /^Updates/ }).click();
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Updates' })).toBeVisible();
    const row = main.getByRole('button', { name: title }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText('assigned you');
    await expectNoAxe();
    await row.click();
    // The item itself, above the list, focused.
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects/none\\?item=[0-9a-f-]{36}$`));
    const opened = main.getByRole('region', { name: /Opened item/ });
    await expect(opened.getByRole('listitem')).toContainText(title);
    await expect(opened.getByRole('listitem')).toBeFocused();
    // The List view in its theme and width: colour contrast is the browser's to judge, not the unit test's.
    await expectNoAxe();

    // The palette's find, from the core: a section of projects' own, opened from another screen.
    await page.goto(`/w/${slug}/projects`);
    await expect(main.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    await page.keyboard.type('sayımı');
    await expect(palette.getByRole('option', { name: new RegExp(title) })).toBeVisible();
    await expect(palette.getByRole('option', { name: /Search messages/ })).toHaveCount(0);
    await expectNoAxe(palette);
    // Opening the hit opens that item, focused.
    await palette.getByRole('option', { name: new RegExp(title) }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects/none\\?item=[0-9a-f-]{36}$`));
    await expect(
      main.getByRole('region', { name: /Opened item/ }).getByRole('listitem'),
    ).toBeFocused();

    // The address of a screen of chat is not found.
    await page.goto(`/w/${slug}/inbox`);
    await expect(page.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeVisible();

    expect(seen.chat, 'requests to a route of chat').toEqual([]);
    expect(seen.errors, 'errors in the console').toEqual([]);
  });

  test('a project opened from the palette, then each health chosen: the table follows the counter, and a reload keeps it', async ({
    page,
    signIn,
    world,
    api,
  }) => {
    test.setTimeout(60_000);
    const slug = world.workspace.slug;
    const projectsPath = `/api/workspaces/${world.workspace.id}/projects`;
    // A project past its own date is late; one with no date and no items is on track.
    const late = uniqueName('Geç kalan fuar');
    const calm = uniqueName('Sakin arşiv düzeni');
    await api('dogancan').post(projectsPath, {
      templateId: 'simple-list',
      name: late,
      dueOn: '2020-01-06',
    });
    await api('dogancan').post(projectsPath, { templateId: 'simple-list', name: calm });

    await signIn();
    await page.goto(`/w/${slug}/projects`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await page.keyboard.type(late.slice(0, 12));
    await expect(palette.getByRole('option', { name: new RegExp(`^${late}`) })).toBeVisible();
    await palette.getByRole('option', { name: new RegExp(`^${late}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects\\?project=[0-9a-f-]{36}$`));

    const table = main.getByRole('table');
    const counter = (name: string): Locator =>
      main
        .getByRole('group', { name: 'Show projects' })
        .getByRole('button', { name: new RegExp(`^${name}`) });
    const named = (name: string): Locator => table.locator('[data-project-row]', { hasText: name });

    // On track leaves the late project out: the table shows on-track rows only, and the opened one is let go.
    await counter('On track').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects\\?health=on_track$`));
    await expect(counter('On track')).toHaveAttribute('aria-pressed', 'true');
    await expect(named(calm)).toBeVisible();
    await expect(named(late)).toHaveCount(0);
    for (const health of await table
      .locator('[data-project-row] [role="img"]')
      .evaluateAll((marks) => marks.map((mark) => mark.getAttribute('aria-label')))) {
      expect(health).toBe('On track');
    }
    // A reload keeps the counter's choice.
    await page.reload();
    await expect(counter('On track')).toHaveAttribute('aria-pressed', 'true');
    await expect(named(late)).toHaveCount(0);

    // Late, then Done and At risk: each filters.
    await counter('Late').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects\\?health=late$`));
    await expect(named(late)).toBeVisible();
    await expect(named(calm)).toHaveCount(0);
    for (const name of ['Done', 'At risk']) {
      await counter(name).click();
      await expect(counter(name)).toHaveAttribute('aria-pressed', 'true');
      await expect(named(late)).toHaveCount(0);
      await expect(named(calm)).toHaveCount(0);
    }

    // Opened again and filtered by its own health, it stays marked among the rows.
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type(late.slice(0, 12));
    await palette.getByRole('option', { name: new RegExp(`^${late}`) }).click();
    await counter('Late').click();
    await expect(page).toHaveURL(new RegExp(`project=[0-9a-f-]{36}&health=late$`));
    await expect(named(late)).toHaveAttribute('aria-current', 'true');
    await page.reload();
    await expect(named(late)).toHaveAttribute('aria-current', 'true');
    await expect(counter('Late')).toHaveAttribute('aria-pressed', 'true');
  });
});
