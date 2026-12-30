/**
 * Projects' sidebar and its Overview as a person meets them, through the real frame (design §6.10): whose column is drawn on
 * which screen, the places and counts, the projects by name in the person's language with their health in words, the folded
 * archived ones, and each list's own loading, empty and failed states, which never take the screen with them.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { MeResponse, Project, ProjectOverview } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { NarrowPortContext, type NarrowPort } from '../shell/narrow';
import { person } from '../../testing/user';

installDom();

// A fold is remembered per person on the device: each test starts from the declaration's folds.
beforeEach(() => {
  localStorage.clear();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const id = (n: number): string =>
  `0199155c-${(0x7100 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

type Row = ProjectOverview['rows'][number];
const aRow = (n: number, name: string, health: Row['health']): Row => ({
  projectId: id(n),
  name,
  leadId: null,
  health,
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: health === 'done' ? 0 : 2,
  overdueItems: 0,
  // A project in use has items: one with none is drawn as empty, whatever its health.
  totalItems: 2,
  doneItems: health === 'done' ? 2 : 0,
  containerItems: 0,
  finishedAt: null,
});

const OVERVIEW: ProjectOverview = {
  rows: [
    aRow(1, 'Zeytin hasadı', 'on_track'),
    aRow(2, 'ışık bakımı', 'late'),
    aRow(3, 'İzmir ofisi', 'at_risk'),
    aRow(4, 'Iğdır deposu', 'done'),
    aRow(5, 'Çağrı merkezi', 'on_track'),
  ],
  noProjectCount: 7,
  myOpenCount: 4,
};

const anArchived = (n: number, name: string): Project => ({
  id: id(50 + n),
  name,
  key: `A${String(n)}`,
  description: '',
  leadId: null,
  startsOn: null,
  dueOn: null,
  archivedAt: '2026-11-01T08:00:00.000Z',
  templateName: 'Simple list',
  createdBy: IDS.alice,
  createdAt: '2026-09-09T08:00:00.000Z',
  updatedAt: '2026-11-01T08:00:00.000Z',
});

const serving = (modules: MeResponse['modules'], api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: () => Promise.resolve({ ...aSession(), modules: [...modules] }),
    projectOverview: () => Promise.resolve(OVERVIEW),
    workItems: () => Promise.resolve({ data: [], nextCursor: null }),
    ...api,
  });

const visit = async (
  path: string,
  api: Api = serving(['chat', 'projects']),
  locale?: 'tr',
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  // The module's screens and its sidebar (the manifest's `sidebar` chunk: the projects, the counts, New item) are chunks of
  // their own: read before the render, so a cold run (CI's, every file a fresh transpile) does not find the column still
  // loading after the turns `settle` waits (#1822, as #1810 for the screens).
  await Promise.all([import('./no-project-screen'), import('./projects-sidebar')]);
  const view = await renderApp(<Outlet />, {
    path,
    api,
    ...(locale === undefined ? {} : { locale }),
  });
  await settle();
  // On a busy machine the turns end while the column is still changing hands, none there or two: the one is waited for.
  if (path.startsWith('/w/acme/projects'))
    await view.findByRole('navigation', { name: /^(Projects|Projeler)$/ });
  return view;
};

const sidebarOf = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement =>
  view.getByRole('navigation', { name: /^(Projects|Projeler)$/ });

/** The rail, where Projects' places stand on a Projects screen (D-437, D-438). */
const railOf = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement =>
  view.getByRole('navigation', { name: /^(Places|Yerler)$/ });

const projectNames = (view: Awaited<ReturnType<typeof renderApp>>): string[] =>
  within(within(sidebarOf(view)).getByRole('region', { name: /^(Projects|Projeler)$/ }))
    .getAllByRole('listitem')
    // The health is said after the name, to a screen reader only: the name is what is seen.
    .map((row) => row.textContent.trim().replace(/, [^,]+$/, ''));

describe('whose sidebar the column draws', () => {
  test('on a screen of projects, projects’ own, and no channel list', async () => {
    const view = await visit('/w/acme/projects');
    const sidebar = sidebarOf(view);
    // Overview, My work and No project are the rail's places, not the sidebar's rows (D-437, D-438).
    expect(
      within(railOf(view)).getByRole('link', { name: 'Overview' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      within(railOf(view)).getByRole('link', { name: /^No project ?, 7 items$/ }),
    ).toBeDefined();
    for (const moved of ['Overview', 'My work', 'No project'])
      expect(within(sidebar).queryByRole('link', { name: new RegExp(`^${moved}`) })).toBeNull();
    expect(view.queryByRole('navigation', { name: 'Channels' })).toBeNull();
    // The workspace's band and the account row are still the shell's.
    expect(view.getAllByRole('button', { name: /Switch workspace/ })).toHaveLength(1);
    await expectNoAxeViolations(sidebar);
  });

  test('offers New project to a member, and not to a guest, who sees projects and changes nothing in them', async () => {
    const member = await visit('/w/acme/projects');
    expect(
      within(sidebarOf(member)).getByRole('link', { name: 'New project' }).getAttribute('href'),
    ).toBe('/w/acme/projects/new');
    member.unmount();
    const session = aSession();
    const guest = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        me: () =>
          Promise.resolve({
            ...session,
            modules: ['chat', 'projects'],
            memberships: session.memberships.map((membership) => ({
              ...membership,
              role: 'member' as const,
              access: {
                kind: 'guest' as const,
                historySince: '2026-11-01T08:00:00.000Z',
                expiresAt: null,
              },
            })),
          }),
      }),
    );
    const sidebar = sidebarOf(guest);
    expect(within(sidebar).getByRole('region', { name: 'Projects' })).toBeDefined();
    expect(within(sidebar).queryByRole('link', { name: 'New project' })).toBeNull();
  });

  test('on a channel, chat’s lists, and projects asks nothing', async () => {
    let asked = 0;
    const view = await visit(
      `/w/acme/c/${IDS.api}`,
      serving(['chat', 'projects'], {
        projectOverview: () => {
          asked += 1;
          return Promise.resolve(OVERVIEW);
        },
      }),
    );
    expect(view.getAllByRole('navigation', { name: 'Channels' }).length).toBeGreaterThan(0);
    expect(view.queryByRole('navigation', { name: 'Projects' })).toBeNull();
    expect(asked).toBe(0);
  });

  test('with projects alone, an address of chat is not found in words without chat, beside projects’ own sidebar', async () => {
    const view = await visit('/w/acme/inbox', serving(['projects']));
    expect(view.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeDefined();
    expect(view.getByRole('link', { name: 'Go to your start page' })).toBeDefined();
    expect(view.container.textContent).not.toMatch(/channel/i);
    // The tab says so too, not the place of a module this server does not run.
    expect(document.title).toBe('Nothing here · acme-eng · Purlay');
    expect(within(sidebarOf(view)).getByRole('region', { name: 'Projects' })).toBeDefined();
    // Not found is a core screen: the rail holds Projects' door, and its places stand only on its own screens (D-438).
    expect(within(railOf(view)).getByRole('link', { name: 'Projects' })).toBeDefined();
    expect(within(railOf(view)).queryByRole('link', { name: 'Overview' })).toBeNull();
    expect(view.queryByRole('navigation', { name: 'People' })).toBeNull();
  });

  test('on a settings page, the settings’ own column, as before', async () => {
    const view = await visit('/w/acme/settings');
    expect(await view.findByRole('heading', { level: 1, name: 'Profile' })).toBeDefined();
    expect(view.queryByRole('navigation', { name: 'Projects' })).toBeNull();
  });
});

describe('projects’ sidebar', () => {
  test('My work’s count is the person’s open work: it follows a change, and is gone when the read fails, never stale', async () => {
    let answer: () => Promise<ProjectOverview> = () => Promise.resolve(OVERVIEW);
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], { projectOverview: () => answer() }),
    );
    // The count stands at the corner of My work's place on the rail (D-437, D-438), said as what it counts (MW4).
    const mine = (): HTMLElement => within(railOf(view)).getByRole('link', { name: /^My work/ });
    expect(mine().textContent).toBe('My work4, 4 open items');
    // A small neutral chip, a tone off the rail, ringed in the rail's colour as the inbox's count is (D-438): no accent, no
    // white chip.
    const badge = within(mine()).getByText('4').closest<HTMLElement>('[data-rail-tally]');
    for (const wanted of [
      'h-4',
      'min-w-4',
      'bg-work-nav-count',
      'border-marker',
      'border-nav-rail',
    ]) {
      expect(badge?.className.split(' ')).toContain(wanted);
    }
    for (const gone of ['bg-accent', 'bg-table-surface']) {
      expect(badge?.className.split(' ')).not.toContain(gone);
    }
    answer = (): Promise<ProjectOverview> => Promise.resolve({ ...OVERVIEW, myOpenCount: 5 });
    await act(async () => {
      await view.world.client.invalidateQueries({ queryKey: ['work-items'] });
    });
    await settle();
    expect(mine().textContent).toBe('My work5, 5 open items');
    answer = (): Promise<ProjectOverview> => Promise.reject(new ApiError(0, 'NETWORK', 'offline'));
    await act(async () => {
      await view.world.client.invalidateQueries({ queryKey: ['work-items'] });
    });
    await settle();
    expect(mine().textContent).toBe('My work');
    view.unmount();
  });

  test('with its places on the rail, the Projects section heads the column, a step under the workspace’s band (D-437)', async () => {
    const view = await visit('/w/acme/projects');
    const sections = [...sidebarOf(view).querySelectorAll('[data-nav-section]')];
    expect(sections[0]?.getAttribute('aria-labelledby')).not.toBeNull();
    expect(
      within(sections[0] as HTMLElement).getByRole('heading', { name: 'Projects' }),
    ).toBeDefined();
    // 8px under the band as the design draws it: the list's own 4px, which keep a row's focus ring whole, and the section's 4px.
    expect(sections[0]?.className.split(' ')).toContain('mt-1');
    expect(sections[0]?.parentElement?.className.split(' ')).toContain('pt-1');
  });

  test('lists the projects in use by health, late first as the Overview groups them, each health said in words', async () => {
    const english = await visit('/w/acme/projects');
    expect(projectNames(english)).toEqual([
      'ışık bakımı',
      'İzmir ofisi',
      'Çağrı merkezi',
      'Zeytin hasadı',
      'Iğdır deposu',
    ]);
    expect(
      within(sidebarOf(english))
        .getAllByRole('link')
        .map((link) => link.textContent)
        .filter((words) => words.includes(', ')),
    ).toEqual([
      'ışık bakımı, Late',
      'İzmir ofisi, At risk',
      'Çağrı merkezi, On track',
      'Zeytin hasadı, On track',
      'Iğdır deposu, Done',
    ]);
    english.unmount();
  });

  test('a mark is the overview’s health: a project held by a late item of another project is at risk (plan G5)', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () =>
          Promise.resolve({
            ...OVERVIEW,
            rows: [
              {
                ...aRow(9, 'Kuzey kurulumu', 'at_risk'),
                reason: {
                  code: 'blocked_by_late',
                  item: 'Veri aktarımı',
                  blocker: 'API anahtarları',
                  project: 'Güvenlik',
                  archived: false,
                  days: 5,
                },
              },
            ],
          }),
      }),
    );
    const marks = within(sidebarOf(view))
      .getAllByRole('link')
      .map((link) => link.textContent)
      .filter((words) => words.includes('Kuzey kurulumu, '));
    expect(new Set(marks)).toEqual(new Set(['Kuzey kurulumu, At risk']));
    view.unmount();
  });

  test('a project reached for with the keyboard is read ahead: its detail, snapshot and views are asked for, and a read that fails leaves the screen as it was', async () => {
    const asked: string[] = [];
    const failing =
      (name: string) =>
      (_workspaceId: string, projectId: string): Promise<never> => {
        asked.push(`${name}:${projectId}`);
        return Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'));
      };
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        project: failing('project'),
        projectSnapshot: failing('snapshot'),
        projectViews: failing('views'),
      }),
    );
    const link = within(sidebarOf(view)).getByRole('link', { name: /^ışık bakımı/ });
    act(() => {
      link.focus();
    });
    await settle();
    expect([...asked].sort()).toEqual([`project:${id(2)}`, `snapshot:${id(2)}`, `views:${id(2)}`]);
    expect(projectNames(view)).toHaveLength(5);
    view.unmount();
  });

  test('within one health, by name as the person’s language sorts them', async () => {
    const same = serving(['chat', 'projects'], {
      projectOverview: () =>
        Promise.resolve({
          ...OVERVIEW,
          rows: OVERVIEW.rows.map((row) => ({ ...row, health: 'on_track' as const })),
        }),
    });
    const english = await visit('/w/acme/projects', same);
    // English reads I and İ as one letter and ı as another, after it.
    expect(projectNames(english)).toEqual([
      'Çağrı merkezi',
      'Iğdır deposu',
      'İzmir ofisi',
      'ışık bakımı',
      'Zeytin hasadı',
    ]);
    english.unmount();
    // Turkish reads I and ı as one letter, and İ and i as the next one.
    const turkish = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () =>
          Promise.resolve({
            ...OVERVIEW,
            rows: OVERVIEW.rows.map((row) => ({ ...row, health: 'on_track' as const })),
          }),
      }),
      'tr',
    );
    expect(projectNames(turkish)).toEqual([
      'Çağrı merkezi',
      'Iğdır deposu',
      'ışık bakımı',
      'İzmir ofisi',
      'Zeytin hasadı',
    ]);
    // The rail's places in the person's language, a count said as what it counts.
    expect(within(railOf(turkish)).getByRole('link', { name: 'Genel bakış' })).toBeDefined();
    expect(within(railOf(turkish)).getByRole('link', { name: /^Projesiz ?, 7 iş$/ })).toBeDefined();
  });

  test('a project with no items yet is drawn and said as empty, not as on track', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () =>
          Promise.resolve({
            ...OVERVIEW,
            rows: [{ ...aRow(9, 'Yeni fikir', 'on_track'), totalItems: 0, openItems: 0 }],
          }),
      }),
    );
    expect(
      within(sidebarOf(view)).getByRole('link', { name: 'Yeni fikir , No items yet' }),
    ).toBeDefined();
  });

  test('a name cut to the column can still be read whole', async () => {
    const long = `${'Uzun bir proje adı '.repeat(6)}son`;
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.resolve({ ...OVERVIEW, rows: [aRow(9, long, 'on_track')] }),
      }),
    );
    expect(within(sidebarOf(view)).getByTitle(`${long} — On track`).textContent).toContain(long);
  });

  test('with no project in use, says so, and a No project count of nothing is left off (left menu v1 §3)', async () => {
    const view = await visit(
      '/w/acme/projects/none',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
      }),
    );
    expect(within(sidebarOf(view)).getByText('No projects yet')).toBeDefined();
    expect(within(railOf(view)).getByRole('link', { name: 'No project' })).toBeDefined();
  });

  test('while the projects load, the places are there and the list waits quietly', async () => {
    const view = await visit(
      '/w/acme/projects/none',
      serving(['chat', 'projects'], { projectOverview: () => new Promise(() => undefined) }),
    );
    expect(within(railOf(view)).getByRole('link', { name: 'Overview' })).toBeDefined();
    // No count is guessed while it is not known.
    expect(within(railOf(view)).getByRole('link', { name: 'No project' })).toBeDefined();
    expect(within(sidebarOf(view)).getByRole('status')).toBeDefined();
  });

  test('a section under a list that waits waits with it, so the rows arriving push nothing down (D-369)', async () => {
    let answer: (overview: ProjectOverview) => void = () => undefined;
    const view = await visit(
      '/w/acme/projects/none',
      serving(['chat', 'projects'], {
        projectOverview: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
        projects: () =>
          Promise.resolve({ data: [anArchived(1, 'Yaz kampanyası')], nextCursor: null }),
      }),
    );
    const sidebar = sidebarOf(view);
    expect(within(sidebar).getByRole('status')).toBeDefined();
    expect(within(sidebar).queryByRole('button', { name: /^Archived/ })).toBeNull();
    answer(OVERVIEW);
    await settle();
    expect(projectNames(view)).toHaveLength(5);
    expect(within(sidebar).getByRole('button', { name: /^Archived/ })).toBeDefined();
  });

  test('a list that failed is said where it stands, and the sections under it are drawn', async () => {
    const view = await visit(
      '/w/acme/projects/none',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down')),
      }),
    );
    const sidebar = sidebarOf(view);
    expect(within(sidebar).getByRole('alert')).toBeDefined();
    expect(within(sidebar).getByRole('button', { name: /^Archived/ })).toBeDefined();
  });

  test('a list that cannot load says so with Retry where it stands, and the screen beside it stays', async () => {
    let fail = true;
    const view = await visit(
      '/w/acme/projects/none',
      serving(['chat', 'projects'], {
        projectOverview: () =>
          fail
            ? Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'))
            : Promise.resolve(OVERVIEW),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
      }),
    );
    const sidebar = sidebarOf(view);
    expect(within(sidebar).getByRole('alert').textContent).toContain(
      'The projects could not be loaded.',
    );
    expect(view.getByRole('heading', { level: 1, name: 'No project' })).toBeDefined();
    fail = false;
    await person().click(within(sidebar).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(projectNames(view)).toHaveLength(5);
  });

  test('the archived projects are folded, their first page asked for at once for the count beside the name, by name', async () => {
    let asked = 0;
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projects: (_workspace, query) => {
          asked += 1;
          expect(query).toEqual({ archived: true });
          return Promise.resolve({
            data: [anArchived(1, 'Yaz kampanyası'), anArchived(2, 'Bahar kataloğu')],
            nextCursor: null,
          });
        },
      }),
    );
    await settle();
    const toggle = within(sidebarOf(view)).getByRole('button', {
      name: 'Archived 2 archived projects',
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(asked).toBe(1);
    await person().click(toggle);
    await settle();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(asked).toBe(1);
    const archived = view.container.querySelector('#nav-projects-archived');
    expect(
      [...(archived?.querySelectorAll('li') ?? [])].map((row) => row.textContent.trim()),
    ).toEqual(['Bahar kataloğu', 'Yaz kampanyası']);
  });

  test('more archived than a page: Show more asks for the next page after the last, and the list holds both, by name', async () => {
    const asked: unknown[] = [];
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projects: (_workspace, query) => {
          asked.push(query);
          return Promise.resolve(
            query?.before === undefined
              ? { data: [anArchived(1, 'Yaz kampanyası')], nextCursor: anArchived(1, '').id }
              : { data: [anArchived(2, 'Bahar kataloğu')], nextCursor: null },
          );
        },
      }),
    );
    await settle();
    await person().click(within(sidebarOf(view)).getByRole('button', { name: /^Archived/ }));
    await settle();
    await person().click(within(sidebarOf(view)).getByRole('button', { name: 'Show more' }));
    await settle();
    expect(asked).toEqual([{ archived: true }, { archived: true, before: anArchived(1, '').id }]);
    const archived = view.container.querySelector('#nav-projects-archived');
    expect(
      [...(archived?.querySelectorAll('li') ?? [])].map((row) => row.textContent.trim()),
    ).toEqual(['Bahar kataloğu', 'Yaz kampanyası']);
    expect(within(sidebarOf(view)).queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  test('archived projects that cannot load say so where they stand, and Retry asks again', async () => {
    let down = true;
    let asked = 0;
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projects: () => {
          asked += 1;
          return down
            ? Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'))
            : Promise.resolve({ data: [anArchived(1, 'Yaz kampanyası')], nextCursor: null });
        },
      }),
    );
    await settle();
    await person().click(within(sidebarOf(view)).getByRole('button', { name: /^Archived/ }));
    await settle();
    const archived = view.container.querySelector<HTMLElement>('#nav-projects-archived');
    if (archived === null) throw new Error('no archived section');
    expect(archived.textContent).toContain('The projects could not be loaded.');
    const before = asked;
    down = false;
    await person().click(within(archived).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBe(before + 1);
    expect([...archived.querySelectorAll('li')].map((row) => row.textContent.trim())).toEqual([
      'Yaz kampanyası',
    ]);
  });

  test('with no archived project, the open section says so', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
      }),
    );
    await person().click(within(sidebarOf(view)).getByRole('button', { name: /^Archived/ }));
    await settle();
    expect(within(sidebarOf(view)).getByText('No archived projects')).toBeDefined();
  });
});

describe('the workspace menu where chat is not run', () => {
  test('offers no channels to mark read: there are none', async () => {
    const view = await visit('/w/acme/projects', serving(['projects']));
    await person().click(view.getByRole('button', { name: /Switch workspace/ }));
    const items = view.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items.some((item) => /channel/i.test(item))).toBe(false);
    expect(items).toContain('Copy workspace link');
  });
});

describe('every project archived', () => {
  const allArchived = (): Api =>
    serving(['chat', 'projects'], {
      projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
      projects: () =>
        Promise.resolve({
          data: [anArchived(1, 'Yaz kampanyası'), anArchived(2, 'Eski intranet')],
          nextCursor: null,
        }),
    });

  test('the Overview and the sidebar say they are all archived, not that there are none, and lead to them', async () => {
    const view = await visit('/w/acme/projects', allArchived());
    const main = view.getByRole('main');
    expect(within(main).queryByRole('heading', { name: 'No projects yet' })).toBeNull();
    expect(within(main).getByRole('heading', { name: 'Every project is archived' })).toBeDefined();
    const sidebar = sidebarOf(view);
    expect(within(sidebar).queryByText('No projects yet')).toBeNull();
    expect(within(sidebar).getByText('Every project is archived')).toBeDefined();
    // The archived section is open, its names there.
    const toggle = within(sidebar).getByRole('button', { name: /^Archived/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(sidebar).getByText('Yaz kampanyası')).toBeDefined();
    await person().click(within(main).getByRole('button', { name: 'Show the archived projects' }));
    await settle();
    expect(document.activeElement === toggle).toBe(true);
    await expectNoAxeViolations(main);
  });

  test('on a phone, Show the archived projects opens the menu with focus on Archived, not on its first control', async () => {
    const narrow: NarrowPort = () => ({
      matches: true,
      addEventListener: (): void => undefined,
      removeEventListener: (): void => undefined,
    });
    const view = await renderApp(
      <NarrowPortContext.Provider value={narrow}>
        <Outlet />
      </NarrowPortContext.Provider>,
      { path: '/w/acme/projects', api: allArchived() },
    );
    await settle();
    await person().click(
      await within(view.getByRole('main')).findByRole('button', {
        name: 'Show the archived projects',
      }),
    );
    await settle();
    const panel = view.getByRole('dialog', { name: 'Workspace' });
    const toggle = await within(panel).findByRole('button', { name: /^Archived/ });
    await settle();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement === toggle).toBe(true);
  });

  test('with none archived either, it is the empty state as before', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
      }),
    );
    expect(
      within(view.getByRole('main')).getByRole('heading', { name: 'No projects yet' }),
    ).toBeDefined();
  });
});

describe('the Overview', () => {
  test('with no project in use: the empty state, and the line to the items with no project', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 7, myOpenCount: 0 }),
      }),
    );
    const main = view.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: 'Overview' })).toBeDefined();
    expect(within(main).getByRole('heading', { name: 'No projects yet' })).toBeDefined();
    const line = within(main).getByRole('link', { name: '7 items have no project' });
    await person().click(line);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none');
  });

  test('with no items anywhere, no line to nothing', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
      }),
    );
    expect(within(view.getByRole('main')).queryByRole('link', { name: /no project/ })).toBeNull();
  });

  test('with projects in use: how many stand in each health, as the table’s filters, words and not colour alone', async () => {
    const view = await visit('/w/acme/projects?view=table');
    const main = view.getByRole('main');
    const counts = within(within(main).getByRole('group', { name: 'Show projects' }))
      .getAllByRole('button')
      .map((choice) => choice.textContent.trim());
    // The healths add up to All; With overdue items is a filter of its own beside them.
    expect(counts).toEqual(['All5', 'Late1', 'At risk1', 'On track2', 'Done1']);
    expect(within(main).getByRole('button', { name: /^With overdue items/ })).toBeDefined();
    expect(within(main).getByText('5 projects')).toBeDefined();
    await expectNoAxeViolations(main);
  });

  test('that cannot load says so and can be asked again', async () => {
    let fail = true;
    const view = await visit(
      '/w/acme/projects?view=table',
      serving(['chat', 'projects'], {
        projectOverview: () =>
          fail
            ? Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'))
            : Promise.resolve(OVERVIEW),
      }),
    );
    const main = view.getByRole('main');
    expect(within(main).getByText('The overview could not be loaded')).toBeDefined();
    fail = false;
    await person().click(within(main).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(within(main).getByText('5 projects')).toBeDefined();
  });

  test('a project the find opened that is no longer in use is said so, and where archived ones are', async () => {
    const view = await visit(`/w/acme/projects?project=${id(77)}`);
    const card = within(view.getByRole('main')).getByRole('region', { name: 'Opened project' });
    expect(card.textContent).toContain('This project is not in use');
  });

  test('that failed on the server: ours, with its Request ID; Retry is the secondary beside New project, the primary for a guest who has none (D-441)', async () => {
    const down = (): Promise<never> =>
      Promise.reject(
        new ApiError(
          500,
          'INTERNAL',
          'down',
          {},
          undefined,
          [],
          null,
          null,
          null,
          null,
          null,
          '7f3a21c9-0b4e-4d2a-9c11-5e6f7a8b9c0d',
        ),
      );
    const tierOf = (element: HTMLElement): string =>
      element.className.split(' ').includes('bg-primary') ? 'primary' : 'other';
    const member = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], { projectOverview: down }),
    );
    const main = within(member.getByRole('main'));
    expect(main.getByRole('alert').textContent).toContain('Something went wrong on our side.');
    expect(main.getByRole('button', { name: /^Request ID 7f3a21c9/ })).toBeDefined();
    expect(tierOf(main.getByRole('link', { name: 'New project' }))).toBe('primary');
    expect(tierOf(main.getByRole('button', { name: 'Retry' }))).toBe('other');
    member.unmount();

    const session = aSession();
    const guest = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: down,
        me: () =>
          Promise.resolve({
            ...session,
            modules: ['chat', 'projects'],
            memberships: session.memberships.map((membership) => ({
              ...membership,
              role: 'member' as const,
              access: {
                kind: 'guest' as const,
                historySince: '2026-11-01T08:00:00.000Z',
                expiresAt: null,
              },
            })),
          }),
      }),
    );
    const guestMain = within(guest.getByRole('main'));
    expect(guestMain.queryByRole('link', { name: 'New project' })).toBeNull();
    expect(tierOf(guestMain.getByRole('button', { name: 'Retry' }))).toBe('primary');
    guest.unmount();
  });

  test('a refused day is said as the device’s clock, and a withdrawn module as gone, never as a server that did not answer', async () => {
    const clock = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.reject(new ApiError(400, 'VALIDATION_FAILED', 'today')),
      }),
    );
    expect(clock.getAllByText(/This device’s date looks wrong/)).toHaveLength(2);
    expect(clock.queryByText(/did not answer/)).toBeNull();
    clock.unmount();

    const gone = await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: () => Promise.reject(new ApiError(404, 'ROUTE_NOT_FOUND', 'gone')),
      }),
    );
    expect(gone.getAllByText(/This is no longer available/)).toHaveLength(2);
    expect(gone.queryByText(/did not answer/)).toBeNull();
    gone.unmount();
  });

  test('asks the overview once at each of its depths (design §6.15): the screen with the chains, the sidebar without, with the viewer’s own day', async () => {
    const asked: string[] = [];
    await visit(
      '/w/acme/projects',
      serving(['chat', 'projects'], {
        projectOverview: (_workspace, today, _signal, detail) => {
          asked.push(`${today} ${detail ?? 'health'}`);
          return Promise.resolve(OVERVIEW);
        },
      }),
    );
    expect(asked).toHaveLength(2);
    expect(asked.toSorted().map((each) => each.replace(/^\d{4}-\d{2}-\d{2} /, ''))).toEqual([
      'cause',
      'health',
    ]);
  });
});
