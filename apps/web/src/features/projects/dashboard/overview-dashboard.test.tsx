/**
 * The Overview as a dashboard, through the screen (G0b, v1.6): it opens first; each widget draws the answer it reads, in both
 * languages; a legend row narrows every widget, is kept in the address and named in the head; what arrives later is said once;
 * a number opens the list it counts, kept in the history; and the Table is one switch away and remembered.
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  jest,
  setSystemTime,
  test,
} from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type {
  DashboardItemPage,
  MeResponse,
  ProjectDashboard,
  OverviewRow,
  ProjectEvent,
  ProjectEventPage,
  ProjectOverview,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { dashboardEn } from '../../../i18n/catalogue/dashboard-en';
import { dashboardExportEn } from '../../../i18n/catalogue/dashboard-export-en';
import { dashboardExportTr } from '../../../i18n/catalogue/dashboard-export-tr';
import { dashboardTr } from '../../../i18n/catalogue/dashboard-tr';
import type { Api } from '../../../data/api';
import { forgetPersonalData } from '../../../data/browser-storage';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { installDom } from '../../../testing/dom';
import { holdDay } from '../../../testing/hold-day';
import { IDS, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { createFormatters } from '../../../i18n/format';
import { person } from '../../../testing/user';
import { markMomentPlayed } from './moment';
import { expectElements } from '../../../testing/expect-elements';

installDom();

// The screen loads the dashboard when it is first shown; a cold load of it (slower under coverage) must not be what the
// first test waits on.
beforeAll(async () => {
  await import('./overview-dashboard');
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const id = (n: number): string =>
  `0199155c-${(0x7300 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);
const daysAgo = (n: number): string => {
  const at = new Date(`${TODAY}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() - n);
  return at.toISOString().slice(0, 10);
};

const ROWS: ProjectOverview['rows'] = [
  {
    projectId: id(1),
    name: 'Yeni şube açılışı',
    leadId: IDS.alice,
    health: 'late',
    reason: { code: 'project_overdue', date: daysAgo(2) },
    stage: null,
    stageDueOn: null,
    dueOn: daysAgo(2),
    date: daysAgo(2),
    daysOver: 2,
    openItems: 5,
    overdueItems: 3,
    totalItems: 9,
    doneItems: 4,
    containerItems: 0,
    finishedAt: null,
  },
  {
    projectId: id(2),
    name: 'Website redesign',
    leadId: IDS.bob,
    health: 'on_track',
    reason: null,
    stage: null,
    stageDueOn: null,
    dueOn: null,
    date: null,
    daysOver: null,
    openItems: 2,
    overdueItems: 0,
    totalItems: 3,
    doneItems: 1,
    containerItems: 0,
    finishedAt: null,
  },
];

/** A row of the overview the tests start from, by its place: the fixture is fixed, so it is there. */
const rowAt = (at: number): ProjectOverview['rows'][number] => {
  const found = ROWS[at];
  if (found === undefined) throw new Error(`no row ${String(at)}`);
  return found;
};

/** A row of the fixture as a project finished on `day` and done now: what a finish in the recorded week leaves. */
const doneAt = (at: number, day: string): ProjectOverview['rows'][number] => ({
  ...rowAt(at),
  health: 'done',
  reason: { code: 'all_done' },
  openItems: 0,
  overdueItems: 0,
  doneItems: rowAt(at).totalItems,
  finishedAt: `${day}T09:00:00.000Z`,
});

const counts = (projectId: string): ProjectDashboard['projects'][number] => ({
  projectId,
  templateName: null,
  templateId: null,
  finished: [],
  created: [],
  due: [],
  noDue: 0,
  status: { todo: 0, doing: 0, review: 0 },
  overdue: [],
  stages: [],
  next: null,
  lateForStage: { count: 0, first: null },
});

const DASHBOARD: ProjectDashboard = {
  today: TODAY,
  zone: 'UTC',
  window: { from: daysAgo(84), since: daysAgo(7), dueTo: TODAY },
  people: [],
  projects: [
    {
      ...counts(id(1)),
      finished: [{ day: daysAgo(1), count: 2 }],
      status: { todo: 3, doing: 1, review: 1 },
      overdue: [
        { assigneeId: IDS.alice, count: 2 },
        { assigneeId: null, count: 1 },
      ],
      noDue: 2,
    },
    { ...counts(id(2)), status: { todo: 2, doing: 0, review: 0 } },
  ],
};

const OVERVIEW: ProjectOverview = { rows: ROWS, noProjectCount: 0, myOpenCount: 0 };

/** The week as the server recorded it (D-375): these lines, the fixture's projects, recorded since long before the week. */
const recordedWeek = (
  events: readonly Partial<ProjectEvent>[],
  recordedSince = '2026-01-01T00:00:00.000Z',
): ProjectEventPage => ({
  recordedSince,
  events: events.map((given, index) => ({
    id: `0199155c-e${String(900 - index).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
    projectId: id(1),
    occurredAt: `${TODAY}T09:00:00.000Z`,
    kind: 'health_changed',
    fromHealth: 'on_track',
    toHealth: 'late',
    cause: 'project_overdue',
    subject: null,
    fromDate: null,
    toDate: null,
    actorId: null,
    ...given,
  })),
  projects: ROWS.map((row) => ({
    id: row.projectId,
    name: row.name,
    key: 'IZM',
    leadId: row.leadId,
    templateName: null,
    archived: false,
  })),
  people: [{ id: IDS.alice, username: 'ayse', displayName: 'Ayşe Kaya', avatarUrl: null }],
  nextCursor: null,
});
const VIEW_KEY = 'purlay.projects.overview.view';

const serving = (api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve(OVERVIEW),
    projectDashboard: () => Promise.resolve(DASHBOARD),
    projectEvents: () => Promise.resolve(recordedWeek([])),
    ...api,
  });

const visit = async (
  path = '/w/acme/projects',
  api: Api = serving(),
  locale?: 'tr',
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(<Outlet />, {
    path,
    api,
    ...(locale === undefined ? {} : { locale }),
  });
  await settle();
  return view;
};

/** The head's tab (the phone's row repeats it, hidden by the stylesheet, which the test's DOM does not apply). */
const headTab = (view: Awaited<ReturnType<typeof visit>>, name: string): HTMLElement => {
  const [first] = view.getAllByRole('tab', { name });
  if (first === undefined) throw new Error(`no tab ${name}`);
  return first;
};

/** A part of the rendered page by its selector, or the test fails. */
const part = (view: Awaited<ReturnType<typeof visit>>, selector: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

afterEach(() => {
  localStorage.removeItem(VIEW_KEY);
});

/** A row of the health legend, which is the health filter. */
const legend = (view: Awaited<ReturnType<typeof visit>>, name: RegExp): HTMLElement =>
  within(part(view, '#w-health')).getByRole('button', { name });

/** One of the hero's three figures. */
const figure = (view: Awaited<ReturnType<typeof visit>>, name: RegExp): HTMLElement =>
  within(view.getByRole('group', { name: /Work numbers|İş sayıları/ })).getByRole('button', {
    name,
  });

/** A row of Blocked work's drill (`project-dashboard/items?kind=blocked`): an open task of a project in use that waits. */
const blockedTask = (
  n: number,
  title: string,
  projectId: string,
): DashboardItemPage['data'][number] => ({
  id: id(n),
  projectId,
  key: `IZM-${String(n)}`,
  title,
  assigneeId: null,
  status: 'To do',
  kind: 'todo',
  dueOn: null,
  completedOn: null,
});

describe('the dashboard', () => {
  test('opens first, its numbers drawn from the answers: active, each health, overdue, the people, the status', async () => {
    const view = await visit();
    expect(headTab(view, 'Dashboard').getAttribute('aria-selected')).toBe('true');
    expect(legend(view, /^Late 1, 50%/).getAttribute('aria-pressed')).toBe('false');
    expect(
      within(part(view, '#w-health')).getByRole('img', { name: /1 late, 0 at risk, 1 on track/ }),
    ).toBeTruthy();
    expect(figure(view, /^Overdue items 3, in 1 project/)).toBeTruthy();
    // The head names the count and the week, no filter.
    expect(view.container.querySelector('[data-d~="sub"]')?.textContent).toMatch(
      /^2 active projects\. Last 7 days/,
    );
    // The people rows add up to the Overdue tile, nobody among them.
    const week = part(view, '#w-week');
    expect(within(week).getByRole('button', { name: /Nobody: 1 overdue/ })).toBeTruthy();
    expect(within(week).getByText('2')).toBeTruthy();
    const status = part(view, '#w-status');
    expect(within(status).getByText('7 open')).toBeTruthy();
  });

  test('the head’s “as of” is the workspace’s clock, as the lines under it are, not the device’s (r5 PM 2)', async () => {
    const zone = 'Pacific/Pago_Pago';
    const session = aSession();
    const before = Date.now();
    const view = await visit(
      '/w/acme/projects',
      serving({
        me: (): Promise<MeResponse> =>
          Promise.resolve({
            ...session,
            modules: ['chat', 'projects'],
            memberships: session.memberships.map((membership) => ({
              ...membership,
              timeZone: zone,
              effectiveTimeZone: zone,
            })),
          }),
      }),
    );
    const after = Date.now();
    // The head says it twice, the long line and the phone's short one.
    const times = [
      ...(view.container.querySelector('[data-d~="sub"]')?.textContent ?? '').matchAll(
        /as of (\d{2}:\d{2})/g,
      ),
    ].map((match) => match[1] ?? '');
    expect(times.length).toBeGreaterThan(0);
    // The device's zone is UTC here (`renderApp`); Pago Pago is eleven hours behind, so the two clocks never read alike.
    const there = createFormatters('en', zone);
    const here = createFormatters('en', 'UTC');
    for (const time of times) {
      expect([there.clock(new Date(before)), there.clock(new Date(after))]).toContain(time);
      expect([here.clock(new Date(before)), here.clock(new Date(after))]).not.toContain(time);
    }
  });

  describe('a workspace with no time zone (D-375, r5 O1)', () => {
    const withZone = (
      timeZone: string | null | undefined,
      role: 'owner' | 'admin' | 'member' = 'owner',
    ): Api => {
      const session = aSession();
      return serving({
        me: (): Promise<MeResponse> =>
          Promise.resolve({
            ...session,
            modules: ['chat', 'projects'],
            memberships: session.memberships.map((membership) => ({
              ...membership,
              role,
              ...(timeZone === undefined ? {} : { timeZone, effectiveTimeZone: timeZone ?? 'UTC' }),
            })),
          }),
      });
    };
    const notice = (view: Awaited<ReturnType<typeof visit>>): HTMLElement | null =>
      view.queryByText(/has no time zone/);
    afterEach(() => {
      for (const key of Object.keys(localStorage))
        if (key.includes('zone-notice')) localStorage.removeItem(key);
    });

    test('an owner or an admin is told once, with the way to Settings → General, and can put it away for good', async () => {
      for (const role of ['owner', 'admin'] as const) {
        const view = await visit('/w/acme/projects', withZone(null, role));
        expect(notice(view)?.textContent).toBe(
          'This workspace has no time zone, so its days are read in UTC. Set the time zone',
        );
        const link = view.getByRole('link', { name: 'Set the time zone' });
        expect(link.getAttribute('href')).toBe('/w/acme/settings/general');
        await expectNoAxeViolations(view.container);
        await person().click(view.getByRole('button', { name: 'Dismiss the time zone notice' }));
        expect(notice(view)).toBeNull();
        view.unmount();
        // Put away, it stays away on this device.
        const again = await visit('/w/acme/projects', withZone(null, role));
        expect(notice(again)).toBeNull();
        again.unmount();
        for (const key of Object.keys(localStorage))
          if (key.includes('zone-notice')) localStorage.removeItem(key);
      }
    });

    test('a member, a workspace with a zone and an older server that says nothing of it show no notice', async () => {
      for (const api of [
        withZone(null, 'member'),
        withZone('Europe/Istanbul'),
        withZone(undefined),
      ]) {
        const view = await visit('/w/acme/projects', api);
        expect(notice(view)).toBeNull();
        view.unmount();
      }
    });

    test('in Turkish too', async () => {
      const view = await visit('/w/acme/projects', withZone(null), 'tr');
      expect(
        view.getByText('Bu çalışma alanının saat dilimi yok; günleri UTC’ye göre okunuyor.'),
      ).toBeTruthy();
      expect(view.getByRole('link', { name: 'Saat dilimini ayarla' })).toBeTruthy();
    });
  });

  test('has no accessibility violations, the drill list open too', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboardItems: () => Promise.resolve({ data: [], nextCursor: null, people: [] }),
      }),
    );
    await expectNoAxeViolations(view.getByRole('main'));
    fireEvent.click(within(part(view, '#w-tiles')).getByRole('button', { name: /No due date/ }));
    await settle();
    await expectNoAxeViolations(view.getByRole('main'));
  });

  test('what arrives later is said once, in one line, and draws no card', async () => {
    const view = await visit();
    expect(view.container.querySelector('#w-blk')).toBeNull();
    expect(view.container.querySelector('#w-load')).toBeNull();
    expect(view.container.querySelector('#w-act')).toBeNull();
    const later = view.getByRole('note');
    expect(later.textContent).toContain('Coming later.');
    const what = within(later).getByRole('button', { name: 'What each needs' });
    fireEvent.click(what);
    expect(what.getAttribute('aria-expanded')).toBe('true');
    // Blocked work is built (G2): the line no longer promises it.
    expect(later.textContent).not.toContain('Blocked');
    // "No history yet" is said once per card: in the hero's title row (its whole in the tip), and This week's phone line.
    const note = view.getByText('No history yet, nothing compared with last week');
    expect(note.closest('[data-tip]')?.getAttribute('data-tip')).toBe(
      'Nothing on this card is compared with last week until the daily record has a week behind it.',
    );
    expect(
      view.getAllByText(/No history yet, so nothing here is compared with last week/),
    ).toHaveLength(1);
  });

  test('Blocked work: how many wait on open work, by project, the one due first in each with its blocker (G2.7)', async () => {
    const blocked: ProjectDashboard = {
      ...DASHBOARD,
      projects: [
        {
          ...counts(id(1)),
          blocked: {
            count: 3,
            first: {
              id: id(50),
              key: 'IZM-17',
              title: 'Mağaza tabelası',
              dueOn: daysAgo(4),
              blocker: { id: id(51), key: 'IZM-16', title: 'Belediye izni' },
            },
          },
        },
        {
          ...counts(id(2)),
          blocked: {
            count: 1,
            first: {
              id: id(52),
              key: 'TED-2',
              title: 'Sözleşme',
              dueOn: null,
              blocker: { id: id(53), key: null, title: 'Avukat görüşü' },
            },
          },
        },
      ],
    };
    const view = await visit(
      '/w/acme/projects',
      serving({ projectDashboard: () => Promise.resolve(blocked) }),
    );
    const widget = part(view, '#w-blocked');
    expect(within(widget).getByRole('heading', { name: 'Blocked work' })).toBeDefined();
    expect(widget.textContent).toContain('4 open items wait on open work, in 2 projects');
    expect(widget.textContent).toContain('Mağaza tabelası');
    expect(widget.textContent).toContain('IZM-16 Belediye izni');
    expect(widget.textContent).toContain('4 days late');
    // A project's row opens its List with Blocked only chosen.
    await person().click(within(widget).getByRole('link', { name: /Yeni şube açılışı/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`/projects/p/${id(1)}?blocked=1`);
  });

  test('Blocked work’s drill lists every blocked task of the projects shown, due first, each with what blocks it', async () => {
    const one: ProjectDashboard = {
      ...DASHBOARD,
      projects: [
        {
          ...counts(id(1)),
          blocked: {
            count: 2,
            first: {
              id: id(50),
              key: 'IZM-17',
              title: 'Mağaza tabelası',
              dueOn: daysAgo(4),
              blocker: { id: id(51), key: 'IZM-16', title: 'Belediye izni' },
            },
          },
        },
        counts(id(2)),
      ],
    };
    const asked: unknown[] = [];
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () => Promise.resolve(one),
        projectDashboardItems: (_workspace, query) => {
          asked.push(query);
          return Promise.resolve({
            data: [
              blockedTask(50, 'Mağaza tabelası', id(1)),
              blockedTask(60, 'Vitrin camı', id(1)),
              blockedTask(70, 'Başka projede', id(9)),
            ],
            nextCursor: null,
            people: [],
            blocked: {
              [id(50)]: { count: 1, first: { id: id(51), key: 'IZM-16', title: 'Belediye izni' } },
              [id(60)]: { count: 1, first: { id: id(51), key: 'IZM-16', title: 'Belediye izni' } },
              [id(70)]: { count: 1, first: { id: id(51), key: 'IZM-16', title: 'Belediye izni' } },
            },
          });
        },
      }),
    );
    const widget = part(view, '#w-blocked');
    await person().click(within(widget).getByRole('button', { name: /Show every blocked task/ }));
    await settle();
    // The tasks the card counts, by its own definition: the dashboard's list of them, never the plain list (G9.6 D1).
    expect(asked.at(-1)).toMatchObject({ kind: 'blocked', today: TODAY });
    const list = within(widget).getByRole('list', { name: 'Every blocked task' });
    expect(list.textContent).toContain('IZM-60');
    expect(list.textContent).toContain('Vitrin camı');
    expect(list.textContent).toContain('IZM-16 Belediye izni');
    // Only the projects the dashboard shows.
    expect(list.textContent).not.toContain('Başka projede');
  });

  test('Blocked work’s drill says how many of the blocked tasks it shows and loads the rest a page at a time', async () => {
    const many: ProjectDashboard = {
      ...DASHBOARD,
      projects: [
        {
          ...counts(id(1)),
          blocked: {
            count: 3,
            first: {
              id: id(50),
              key: 'IZM-17',
              title: 'Mağaza tabelası',
              dueOn: daysAgo(4),
              blocker: { id: id(51), key: 'IZM-16', title: 'Belediye izni' },
            },
          },
        },
        counts(id(2)),
      ],
    };
    const blockedBy = {
      count: 1,
      first: { id: id(51), key: 'IZM-16', title: 'Belediye izni' },
    };
    const asked: unknown[] = [];
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () => Promise.resolve(many),
        projectDashboardItems: (_workspace, query) => {
          asked.push(query);
          return Promise.resolve(
            query.after === undefined
              ? {
                  data: [
                    blockedTask(50, 'Mağaza tabelası', id(1)),
                    blockedTask(60, 'Vitrin camı', id(1)),
                  ],
                  nextCursor: `-_${id(60)}`,
                  people: [],
                  blocked: { [id(50)]: blockedBy, [id(60)]: blockedBy },
                }
              : {
                  data: [blockedTask(70, 'Raf montajı', id(1))],
                  nextCursor: null,
                  people: [],
                  blocked: { [id(70)]: blockedBy },
                },
          );
        },
      }),
    );
    const widget = part(view, '#w-blocked');
    await person().click(within(widget).getByRole('button', { name: /Show every blocked task/ }));
    await settle();
    expect(widget.textContent).toContain('Showing 2 of 3');
    expect(within(widget).queryByText('Raf montajı')).toBeNull();
    await person().click(within(widget).getByRole('button', { name: 'Load more' }));
    await settle();
    expect(asked.at(-1)).toMatchObject({ kind: 'blocked', after: `-_${id(60)}` });
    expect(within(widget).getByText('Raf montajı')).toBeTruthy();
    expect(widget.textContent).not.toContain('Showing');
    expect(within(widget).queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  test('Blocked work with nothing blocked says so in one line', async () => {
    const view = await visit();
    expect(part(view, '#w-blocked').textContent).toContain(
      'Nothing is blocked. Work that waits on open work shows here.',
    );
  });

  test('a legend row narrows the dashboard, is kept in the address and named in the head', async () => {
    const view = await visit();
    fireEvent.click(legend(view, /^Late 1/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?health=late');
    const status = part(view, '#w-status');
    expect(within(status).getByText('5 open')).toBeTruthy();
    expect(legend(view, /^Late 1/).getAttribute('aria-pressed')).toBe('true');
    expect(view.container.querySelector('[data-d~="sub"]')?.textContent).toMatch(
      /^1 of 2 active projects, late only\./,
    );
  });

  test('the overdue tile opens the list of exactly what it counts', async () => {
    const page: DashboardItemPage = {
      data: [
        {
          id: id(10),
          projectId: id(1),
          key: 'IZM-4',
          title: 'Tadilat firması seçimi',
          assigneeId: null,
          status: 'İncelemede',
          kind: 'review',
          dueOn: daysAgo(3),
          completedOn: null,
        },
      ],
      nextCursor: null,
      people: [],
    };
    const asked: string[] = [];
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboardItems: (_workspace, query) => {
          asked.push(query.kind);
          return Promise.resolve(page);
        },
      }),
    );
    fireEvent.click(figure(view, /^Overdue items 3/));
    await settle();
    expect(asked).toEqual(['overdue']);
    // The drill list is a step in the history.
    expect(window.history.state).toMatchObject({ dashboardDrill: 'open' });
    const sheet = part(view, '[data-d~="drill"]');
    expect(within(sheet).getByRole('heading', { name: 'Overdue items' })).toBeTruthy();
    expect(within(sheet).getByText('Tadilat firması seçimi')).toBeTruthy();
    expect(within(sheet).getByText('3 days late')).toBeTruthy();
    // Esc closes it, even with the close button's tip showing, and focus goes back to the tile that opened it.
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(sheet.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement?.textContent).toContain('Overdue items');
  });

  test('Table is one switch away, and the choice is remembered on this device', async () => {
    const view = await visit();
    fireEvent.click(headTab(view, 'Table'));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table');
    expect(JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null')).toBe('table');
    expect(view.getByRole('table')).toBeTruthy();
  });

  test('in Turkish: the head, the tiles and the widgets speak Turkish', async () => {
    const view = await visit('/w/acme/projects', serving(), 'tr');
    expect(headTab(view, 'Pano')).toBeTruthy();
    expect(view.getByRole('heading', { name: 'Portföy gidişatı' })).toBeTruthy();
    expect(legend(view, /^Gecikmiş 1, %50/)).toBeTruthy();
    expect(view.container.querySelector('[data-d~="sub"]')?.textContent).toMatch(
      /^2 etkin proje\. Son 7 gün/,
    );
    expect(view.getByRole('heading', { name: 'Dikkat isteyenler' })).toBeTruthy();
    expect(view.getByRole('heading', { name: 'Duruma göre açık işler' })).toBeTruthy();
  });

  test('when its counts cannot load, the health is still there, a Retry is offered, and no zero is drawn as a fact', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({ projectDashboard: () => Promise.reject(new Error('down')) }),
    );
    await settle();
    expect(view.getByRole('alert').textContent).toContain('Some numbers couldn’t load');
    // Health and the reasons come from the overview's rows: they stay.
    expect(legend(view, /^Late 1/).textContent).toContain('1');
    expect(within(part(view, '#w-att')).getByText('Yeni şube açılışı')).toBeTruthy();
    expect(within(part(view, '#w-health')).getAllByText('Couldn’t load')).toHaveLength(3);
    // Every widget that needs the counts says so and draws no digit: no "0 items finished", no "Nobody has an overdue item".
    for (const widget of [
      '#w-week',
      '#w-burn',
      '#w-status',
      '#w-heat',
      '#w-plan',
      '#w-stage',
      '#w-due',
    ]) {
      const section = part(view, widget);
      expect(within(section).getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(section.querySelector('[data-d~="lerr"]')?.textContent).not.toMatch(/\d/);
    }
    expect(view.queryByText(/Nobody has an overdue item/)).toBeNull();
    expect(view.container.querySelector('#w-tiles')).toBeNull();
    // Nothing exported or copied from counts that did not come: Export keeps its place in the head, disabled.
    expect(
      view.container.querySelector<HTMLButtonElement>('.work-dash-head [data-d~="slot"] button')
        ?.disabled,
    ).toBe(true);
  });

  test('with a Type chosen and the counts failed, the strip still counts the projects, never zeros', async () => {
    const view = await visit(
      '/w/acme/projects?type=staged-delivery',
      serving({ projectDashboard: () => Promise.reject(new Error('down')) }),
    );
    await settle();
    expect(
      within(part(view, '#w-health')).getByRole('img', { name: /1 late, 0 at risk, 1 on track/ }),
    ).toBeTruthy();
    expect(legend(view, /^Late 1/).textContent).toContain('1');
  });

  test('a refetch that fails keeps the numbers it had and says so', async () => {
    let fail = false;
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          fail ? Promise.reject(new Error('down')) : Promise.resolve(DASHBOARD),
      }),
    );
    fail = true;
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(view.getByRole('alert').textContent).toContain('could not be loaded');
    expect(within(part(view, '#w-status')).getByText('7 open')).toBeTruthy();
  });

  test('the health ring adds up to its centre, no work yet named in it, the legend and the Active tile', async () => {
    const [, onTrack] = ROWS;
    if (onTrack === undefined) throw new Error('no on-track row');
    const empty: ProjectOverview['rows'][number] = {
      ...onTrack,
      projectId: id(3),
      name: 'Boş proje',
      openItems: 0,
      totalItems: 0,
      doneItems: 0,
    };
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () => Promise.resolve({ ...OVERVIEW, rows: [...ROWS, empty] }),
        projectDashboard: () =>
          Promise.resolve({ ...DASHBOARD, projects: [...DASHBOARD.projects, counts(id(3))] }),
      }),
    );
    const health = part(view, '#w-health');
    expect(
      within(health).getByRole('img', { name: /1 late, 0 at risk, 1 on track, 1 no work yet/ }),
    ).toBeTruthy();
    // One denominator: the parts add up to the centre, their shares to 100.
    expect(legend(view, /^Late 1, 34%/)).toBeTruthy();
    expect(legend(view, /^On track 1, 33%/)).toBeTruthy();
    expect(legend(view, /^No work yet 1, 33%/)).toBeTruthy();
    expect(health.querySelector('[data-d~="mid"] b')?.textContent).toBe('3');
  });

  test('a drill list counts each project from the dashboard, past the first page of rows', async () => {
    const many = (projectId: string, from: number, count: number): DashboardItemPage['data'] =>
      Array.from({ length: count }, (_, index) => ({
        id: id(1000 + from + index),
        projectId,
        key: `K-${String(from + index)}`,
        title: `Item ${String(from + index)}`,
        assigneeId: null,
        status: 'To do',
        kind: 'todo' as const,
        dueOn: null,
        completedOn: null,
      }));
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              { ...counts(id(1)), status: { todo: 250, doing: 0, review: 0 } },
              { ...counts(id(2)), status: { todo: 30, doing: 0, review: 0 } },
            ],
          }),
        // The first page holds 200 of the first project's: the second project's rows are not read yet.
        projectDashboardItems: (_workspace, query) =>
          Promise.resolve(
            query.after === undefined
              ? { data: many(id(1), 0, 200), nextCursor: 'next', people: [] }
              : { data: [], nextCursor: 'next', people: [] },
          ),
      }),
    );
    const [todo] = within(part(view, '#w-status')).getAllByRole('button', { name: /^To do/ });
    if (todo === undefined) throw new Error('no To do segment');
    fireEvent.click(todo);
    await settle();
    const chips = within(part(view, '[data-d~="drill"]')).getByRole('group', { name: /project/i });
    const words = within(chips)
      .getAllByRole('button')
      .map((chip) => chip.textContent.trim());
    expect(words).toEqual(['All280', 'Yeni şube açılışı250', 'Website redesign30']);
  });

  test('a number that opens the table does not make it the default view, and lands on With overdue items', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboardItems: () => Promise.resolve({ data: [], nextCursor: null, people: [] }),
      }),
    );
    fireEvent.click(figure(view, /^Overdue items 3/));
    await settle();
    fireEvent.click(
      within(part(view, '[data-d~="drill"]')).getByRole('button', { name: /Open in the table/ }),
    );
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table&overdue=1');
    expect(localStorage.getItem(VIEW_KEY)).toBeNull();
    const filter = view.getByRole('button', { name: /^With overdue items/ });
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    // Only the late project has overdue items.
    expect(view.getByRole('table').textContent).toContain('Yeni şube açılışı');
    expect(view.getByRole('table').textContent).not.toContain('Website redesign');
    // The Table's line counts what it shows, never every project while one is listed (spec v1.7 §3).
    expect(view.container.querySelector('[data-d~="tline"]')?.textContent).toContain(
      'Showing 1 of 2 projects',
    );
  });

  test('Open in the table from a list narrowed to one project marks that project in the table', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        // Two projects in the list, so it offers a chip for each.
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              DASHBOARD.projects[0] ?? counts(id(1)),
              { ...counts(id(2)), overdue: [{ assigneeId: null, count: 1 }] },
            ],
          }),
        projectDashboardItems: () =>
          Promise.resolve({
            data: [
              {
                id: id(10),
                projectId: id(1),
                key: 'IZM-4',
                title: 'Tadilat firması seçimi',
                assigneeId: null,
                status: 'İncelemede',
                kind: 'review',
                dueOn: daysAgo(3),
                completedOn: null,
              },
            ],
            nextCursor: null,
            people: [],
          }),
      }),
    );
    fireEvent.click(figure(view, /^Overdue items 3/));
    await settle();
    const sheet = part(view, '[data-d~="drill"]');
    fireEvent.click(within(sheet).getByRole('button', { name: /^Yeni şube açılışı/ }));
    await settle();
    fireEvent.click(within(sheet).getByRole('button', { name: /Open in the table/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects?view=table&overdue=1&project=${id(1)}`,
    );
    expect(view.getByRole('table').querySelector('[aria-current="true"]')?.textContent).toContain(
      'Yeni şube açılışı',
    );
  });

  test('under a health filter the Overdue tile counts what the filter shows, as the widgets do', async () => {
    const view = await visit('/w/acme/projects?health=on_track');
    expect(figure(view, /^Overdue items 0/)).toBeTruthy();
    expect(within(part(view, '#w-week')).getByText('0 items')).toBeTruthy();
  });

  test('a project with no work yet: nothing claims it is on track, a zero is never in an alarm colour, nothing names a filter', async () => {
    const empty: ProjectOverview['rows'][number] = {
      ...rowAt(1),
      projectId: id(3),
      name: 'Boş proje',
      openItems: 0,
      totalItems: 0,
      doneItems: 0,
    };
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () =>
          Promise.resolve({ rows: [empty], noProjectCount: 0, myOpenCount: 0 }),
        projectDashboard: () => Promise.resolve({ ...DASHBOARD, projects: [counts(id(3))] }),
      }),
    );
    const attention = part(view, '#w-att');
    expect(attention.textContent).not.toContain('Every project here is on track');
    expect(attention.textContent).toContain('gets its health once it has items');
    expect(figure(view, /^Overdue items 0/).dataset['d']?.split(' ')).not.toContain('od');
    for (const tile of view.container.querySelectorAll<HTMLElement>('[data-d~="heat-tile"]'))
      expect(tile.dataset['d']?.split(' ').some((word) => word === 'od' || word === 'nd')).toBe(
        false,
      );
    expect(view.container.textContent).not.toContain('these filters');
    expect(part(view, '#w-heat').textContent).toContain('Nothing is due in the next 6 weeks.');
  });

  test('one item is an item; the dates of This week say they are dates', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              {
                ...counts(id(1)),
                finished: [{ day: TODAY, count: 1 }],
                due: [{ day: TODAY, count: 1 }],
              },
              counts(id(2)),
            ],
          }),
      }),
    );
    expect(figure(view, /^Due in the next 7 days 1/).textContent).toMatch(/1 item$/);
    expect(part(view, '#w-heat').textContent).toContain('1 item');
    expect(part(view, '#w-heat').textContent).not.toContain('1 items');
    expect(part(view, '#w-week').textContent).toMatch(/dates? in 7 days|No stage or project dates/);
  });

  test('under Late only, the footnote names the at-risk projects the filter hides too', async () => {
    const risky: ProjectOverview['rows'][number] = {
      ...rowAt(0),
      projectId: id(4),
      name: 'Kargo',
      health: 'at_risk',
      reason: { code: 'items_overdue', count: 1, date: daysAgo(1), title: null },
    };
    const view = await visit(
      '/w/acme/projects?health=late',
      serving({
        projectOverview: () =>
          Promise.resolve({ rows: [...ROWS, risky], noProjectCount: 0, myOpenCount: 0 }),
        projectDashboard: () =>
          Promise.resolve({ ...DASHBOARD, projects: [...DASHBOARD.projects, counts(id(4))] }),
      }),
    );
    expect(part(view, '#w-att [data-d~="att-more"]').textContent).toContain(
      'Not listed: 1 at risk and 1 on track.',
    );
  });

  test('Needs attention says what a held project waits on under its Why, in the quiet ink (plan G5)', async () => {
    const held: OverviewRow = {
      ...rowAt(0),
      cause: {
        item: { id: id(60), title: 'Kurulum' },
        blocker: {
          id: id(61),
          title: 'Tedarikçi onayı',
          projectId: id(62),
          projectName: 'Satın alma',
          projectArchived: false,
          dueOn: daysAgo(4),
        },
        via: 1,
        daysLate: 4,
      },
    };
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () =>
          Promise.resolve({ rows: [held, ...ROWS.slice(1)], noProjectCount: 0, myOpenCount: 0 }),
      }),
    );
    expect(part(view, '#w-att [data-d~="att-cause"]').textContent).toBe(
      'Waiting on Tedarikçi onayı (Satın alma), 4 days late, via 1 more',
    );
  });

  test('on paper every list shows all of its rows and the page is light; afterwards the screen is as it was', async () => {
    const late = Array.from({ length: 7 }, (_, at) => ({
      ...rowAt(0),
      projectId: id(20 + at),
      name: `Geciken proje ${String(at + 1)}`,
    }));
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () => Promise.resolve({ rows: late, noProjectCount: 0, myOpenCount: 0 }),
        projectDashboard: () =>
          Promise.resolve({ ...DASHBOARD, projects: late.map((row) => counts(row.projectId)) }),
      }),
    );
    const root = document.documentElement;
    root.dataset['theme'] = 'dark';
    const rows = (): number => part(view, '#w-att').querySelectorAll('[data-d~="att-row"]').length;
    expect(rows()).toBe(5);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(rows(), 'every project on paper').toBe(7);
    expect(root.dataset['theme']).toBe('light');
    // A second beforeprint (a print dialog asked again) keeps the screen's theme to come back to.
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    await settle();
    expect(root.dataset['theme']).toBe('dark');
    expect(rows(), 'back to the five on screen').toBe(5);
  });

  test('both answers are read again when the window comes back into focus', async () => {
    let overviews = 0;
    let dashboards = 0;
    await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () => {
          overviews += 1;
          return Promise.resolve(OVERVIEW);
        },
        projectDashboard: () => {
          dashboards += 1;
          return Promise.resolve(DASHBOARD);
        },
      }),
    );
    const before = [overviews, dashboards];
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(overviews).toBeGreaterThan(before[0] ?? 0);
    expect(dashboards).toBeGreaterThan(before[1] ?? 0);
  });

  test('the load moment plays once: a return from the Table draws the numbers as they are', async () => {
    const view = await visit();
    fireEvent.click(headTab(view, 'Table'));
    await settle();
    fireEvent.click(headTab(view, 'Dashboard'));
    await settle();
    expect(part(view, '.work-dash').getAttribute('data-d')).not.toContain('anim');
    expect(part(view, '#w-health [data-d~="mid"] b').textContent).toBe('2');
  });

  test('one template is one Type, in whichever language its projects were made', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              { ...counts(id(1)), templateName: 'Staged delivery', templateId: 'staged-delivery' },
              { ...counts(id(2)), templateName: 'Aşamalı teslim', templateId: 'staged-delivery' },
            ],
          }),
      }),
    );
    await person().click(view.getByRole('button', { name: /^Type/ }));
    await settle();
    const choices = view.getAllByRole('menuitemradio').map((each) => each.textContent.trim());
    expect(choices.filter((each) => /Staged delivery|Aşamalı teslim/.test(each))).toEqual([
      'Staged delivery',
    ]);
  });

  test('in the Weekly review the layout tabs still have one selected: the view the review goes back to', async () => {
    for (const [path, selected] of [
      ['/w/acme/projects?review=1', 'Dashboard'],
      ['/w/acme/projects?review=1&view=table', 'Table'],
    ] as const) {
      const view = await visit(path);
      const tablist = view.getAllByRole('tablist', { name: 'Overview layout' })[0];
      if (tablist === undefined) throw new Error('no tablist');
      const chosen = within(tablist)
        .getAllByRole('tab')
        .filter((tab) => tab.getAttribute('aria-selected') === 'true')
        .map((tab) => tab.textContent.trim());
      expect(chosen).toEqual([selected]);
      view.unmount();
    }
  });

  test('with its counts failed, the Weekly review offers no summary or file to take away', async () => {
    const view = await visit(
      '/w/acme/projects?review=1',
      serving({ projectDashboard: () => Promise.reject(new Error('down')) }),
    );
    await settle();
    expect(view.getByRole('heading', { name: 'Summary, last 7 days' })).toBeTruthy();
    expect(view.getByText('Item numbers couldn’t load.')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Copy summary' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  test('the due calendar is one tab stop: the arrows walk the days, Home and End go to the ends', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [{ ...counts(id(1)), due: [{ day: daysAgo(-3), count: 4 }] }, counts(id(2))],
          }),
      }),
    );
    const days = within(part(view, '#w-heat')).getAllByRole('button', { name: /items? due/ });
    const first = days[0];
    if (first === undefined) throw new Error('no day');
    expect(days.filter((day) => day.tabIndex === 0)).toHaveLength(1);
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    fireEvent.keyDown(document.activeElement ?? first, { key: 'ArrowDown' });
    expectFocusOn(days[8] ?? null);
    fireEvent.keyDown(document.activeElement ?? first, { key: 'End' });
    expectFocusOn(days.at(-1) ?? null);
    fireEvent.keyDown(document.activeElement ?? first, { key: 'Home' });
    expectFocusOn(first);
    expectElements(
      days.filter((day) => day.tabIndex === 0),
      [first],
    );
  });
});

const daysAhead = (n: number): string => daysAgo(-n);

/** The overview and the counts of the given rows alone, each project counting nothing unless told. */
const only = (
  rows: ProjectOverview['rows'],
  projects: ProjectDashboard['projects'] = rows.map((row) => counts(row.projectId)),
): Api =>
  serving({
    projectOverview: () => Promise.resolve({ rows, noProjectCount: 0, myOpenCount: 0 }),
    projectDashboard: () => Promise.resolve({ ...DASHBOARD, projects }),
  });

describe('the words say what the numbers are', () => {
  test('one date across one project is one date', async () => {
    const soon = { ...rowAt(1), dueOn: daysAhead(3), date: daysAhead(3) };
    const view = await visit('/w/acme/projects', only([soon]));
    expect(part(view, '#w-due').textContent).toContain('1 date across 1 project');
    expect(part(view, '#w-due').textContent).not.toContain('1 dates');
  });

  test('a due date passed with one item open says one item, and one day late is a day', async () => {
    const late = {
      ...rowAt(0),
      reason: { code: 'project_overdue' as const, date: daysAgo(1) },
      dueOn: daysAgo(1),
      date: daysAgo(1),
      daysOver: 1,
      openItems: 1,
      overdueItems: 0,
    };
    const view = await visit('/w/acme/projects', only([late]));
    expect(part(view, '#w-due').textContent).toContain('1 day late, 1 open');
    expect(part(view, '#w-due').textContent).not.toContain('1 days late');
  });

  test('a project finished after its due date says so on screen, as its export does', async () => {
    const finished: ProjectOverview['rows'][number] = {
      ...rowAt(1),
      name: 'Ofis taşıma',
      health: 'done',
      reason: { code: 'all_done' },
      dueOn: daysAgo(5),
      date: daysAgo(5),
      daysOver: null,
      openItems: 0,
      totalItems: 3,
      doneItems: 3,
      finishedAt: `${daysAgo(1)}T12:00:00.000Z`,
    };
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () =>
          Promise.resolve({ rows: [rowAt(0), finished], noProjectCount: 0, myOpenCount: 0 }),
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              {
                projectId: id(2),
                kind: 'finished',
                fromHealth: 'on_track',
                toHealth: 'done',
                cause: 'items_done',
                occurredAt: `${daysAgo(1)}T12:00:00.000Z`,
                toDate: daysAgo(5),
              },
            ]),
          ),
      }),
    );
    const week = part(view, '#w-week').textContent;
    expect(week).toContain('Finished late.');
    expect(week).toContain('4 days after the due date');
  });

  test('a status with a few items is never drawn as 0%', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [{ ...counts(id(1)), status: { todo: 300, doing: 0, review: 1 } }],
          }),
      }),
    );
    const status = part(view, '#w-status').textContent;
    expect(status).toContain('<1%');
    expect(status).not.toMatch(/(^|[^\d<])0%/);
  });

  test('with only finished projects nothing claims a project is on track, and no "0 dates" heads an empty list', async () => {
    const finished: ProjectOverview['rows'][number] = {
      ...rowAt(1),
      health: 'done',
      reason: { code: 'all_done' },
      openItems: 0,
      doneItems: 3,
      finishedAt: `${daysAgo(30)}T12:00:00.000Z`,
    };
    const view = await visit('/w/acme/projects', only([finished]));
    expect(part(view, '#w-att').textContent).not.toContain('on track');
    expect(part(view, '#w-week').textContent).not.toContain('0 dates in 7 days');
  });

  test('the footnote names only what it leaves out: no zero clause', async () => {
    const view = await visit();
    expect(part(view, '#w-att [data-d~="att-more"]').textContent).toMatch(
      /^Not listed: 1 on track\.See all/,
    );
  });

  test('a Type no project has: the card is the whole body, says why, and its chip takes the Type away', async () => {
    const view = await visit('/w/acme/projects?type=software-team');
    const card = part(view, '[data-d~="nomatch"]');
    expect(
      within(card).getByRole('heading', { name: 'No project matches these filters' }),
    ).toBeTruthy();
    expect(view.container.querySelector('#w-att')).toBeNull();
    expect(view.container.querySelector('#w-health')).toBeNull();
    expect(card.querySelector('p')?.textContent).toBe(
      'Nothing is hidden by mistake: no active project meets every filter at once. The dashboard shows nothing rather than ten cards of zeros.',
    );
    // Taking the only filter away is Clear filters: no Closest line.
    expect(card.textContent).not.toContain('Closest');
    await person().click(within(card).getByRole('button', { name: 'Remove the Type filter' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    expectFocusOn(view.getByRole('button', { name: /^Type/ }));
  });

  test('a lead and a Type that keep nothing: her active projects named, and each nearer result one press away', async () => {
    const view = await visit(
      `/w/acme/projects?lead=${IDS.alice}&type=simple-list`,
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              { ...counts(id(1)), templateId: 'staged-delivery' },
              { ...counts(id(2)), templateId: 'simple-list' },
            ],
          }),
      }),
    );
    const card = part(view, '[data-d~="nomatch"]');
    expect(card.querySelector('p')?.textContent).toBe(
      'Alice leads 1 active project, and it is not of type Simple list. The dashboard shows nothing rather than ten cards of zeros.',
    );
    expect(
      within(card)
        .getAllByRole('button')
        .map((each) => each.textContent.trim() || each.getAttribute('aria-label')),
    ).toEqual([
      'Remove the Lead filter',
      'Remove the Type filter',
      'Clear filters',
      'Without Lead: 1 project',
      'Without Type: 1 project',
    ]);
    await person().click(within(card).getByRole('button', { name: 'Without Type: 1 project' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects?lead=${IDS.alice}`);
    expect(view.container.querySelector('[data-d~="nomatch"]')).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  test('one of one project is one project', async () => {
    const view = await visit(`/w/acme/projects?lead=${IDS.alice}`, only([rowAt(0)]));
    expect(view.container.querySelector('[data-d~="sub"]')?.textContent).toMatch(
      /^1 of 1 active project, led by /,
    );
  });

  test('no internal plan code reaches a reader, in either language', () => {
    const messages = [dashboardEn, dashboardTr, dashboardExportEn, dashboardExportTr].flatMap(
      (catalogue): readonly (string | Readonly<Record<string, string>>)[] =>
        Object.values(catalogue),
    );
    const words = messages.flatMap((message) =>
      typeof message === 'string' ? [message] : Object.values(message),
    );
    expect(words.length).toBeGreaterThan(300);
    expect(words.filter((each) => /\bG\d/.test(each))).toEqual([]);
  });
});

describe('the words stay true under a filter and through the screen', () => {
  test('Late only over an at-risk project: the hero stays, the card takes everything under it, and claims nothing else', async () => {
    const risky = {
      ...rowAt(0),
      health: 'at_risk' as const,
      reason: { code: 'items_overdue' as const, count: 1, date: daysAgo(1), title: null },
    };
    const view = await visit('/w/acme/projects?health=late', only([risky]));
    expect(view.container.querySelector('#w-health')).not.toBeNull();
    expect(view.container.querySelector('#w-att')).toBeNull();
    expect(view.container.querySelector('#w-week')).toBeNull();
    const card = part(view, '[data-d~="dgrid"] [data-d~="nomatch"]');
    expect(card.textContent).toContain('Nothing is hidden by mistake');
    expect(view.container.textContent).not.toContain('Every project here');
    expect(within(card).getByRole('button', { name: 'Show every health' })).toBeTruthy();
    await person().click(within(card).getByRole('button', { name: 'Clear filters' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
  });

  test('a lead with no late project: the sentence names her projects and the health, the Closest counts what each link shows', async () => {
    const view = await visit(`/w/acme/projects?lead=${IDS.bob}&health=late`);
    const card = part(view, '[data-d~="dgrid"] [data-d~="nomatch"]');
    expect(card.querySelector('p')?.textContent).toBe(
      'Bob leads 1 active project, and it is not late. The dashboard shows nothing rather than ten cards of zeros.',
    );
    expect(card.querySelector('[data-d~="near"]')?.textContent).toBe(
      'Closest:Without Lead: 1 projectEvery health: 1 project',
    );
  });

  test('one project under a lead is one project in the Table’s line', async () => {
    const view = await visit(`/w/acme/projects?view=table&lead=${IDS.alice}`, only([rowAt(0)]));
    expect(view.container.querySelector('.work-dash-head [data-d~="sub"]')?.textContent).toMatch(
      /^1 of 1 active project, led by Alice\./,
    );
    expect(view.container.querySelector('[data-d~="tline"]')?.textContent).toContain(
      'Showing 1 of 1 project',
    );
  });

  test('on paper a meeting note is printed whole as text, and an empty one prints no box (r5 PM 4)', async () => {
    const review = await visit('/w/acme/projects?review=1');
    const notes = [
      ...review.container.querySelectorAll<HTMLTextAreaElement>('[data-d~="wr-side"] textarea'),
    ];
    expect(notes.length).toBeGreaterThan(0);
    // Nothing typed: no copy to print, so the stylesheet hides the empty box and its label on paper.
    expect(review.container.querySelector('[data-d~="wr-note-print"]')).toBeNull();
    const first = notes[0];
    if (first === undefined) throw new Error('no note');
    await person().type(first, 'Karar: Cuma’ya kadar tedarikçi.{Enter}İkinci satır daha.');
    const long = 'Karar: Cuma’ya kadar tedarikçi.\nİkinci satır daha.';
    const printed = [...review.container.querySelectorAll('[data-d~="wr-note-print"]')];
    expect(printed).toHaveLength(1);
    expect(printed[0]?.textContent).toBe(long);
    // A screen reader reads the field; the paper copy is not said twice.
    expect(printed[0]?.getAttribute('aria-hidden')).toBe('true');
    // The note is kept on this device: the next test starts without it.
    for (const key of Object.keys(localStorage))
      if (key.endsWith('.notes')) localStorage.removeItem(key);
  });

  test('a meeting note and a discussed mark leave what another tab wrote on other projects meanwhile (#3089)', async () => {
    const review = await visit('/w/acme/projects?review=1');
    const field = review.container.querySelector<HTMLTextAreaElement>(
      '[data-d~="wr-side"] textarea',
    );
    const mark = review.getAllByRole('checkbox', { name: /[Dd]iscussed/ })[0];
    if (field === null || mark === undefined) throw new Error('no meeting');
    await person().type(field, 'a');
    await person().click(mark);
    const [notes, discussed] = ['.notes', '.discussed'].map((end) => {
      const key = Object.keys(localStorage).find((each) => each.endsWith(end));
      if (key === undefined) throw new Error(end);
      return key;
    }) as [string, string];
    const read = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');
    localStorage.setItem(notes, JSON.stringify({ ...(read(notes) as object), other: 'Şube' }));
    localStorage.setItem(discussed, JSON.stringify([...(read(discussed) as string[]), 'other']));
    await person().type(field, 'b');
    await person().click(mark);
    expect(read(notes)).toMatchObject({ other: 'Şube' });
    expect(Object.values(read(notes) as object)).toContain('ab');
    expect(read(discussed)).toEqual(['other']);
    localStorage.removeItem(notes);
    localStorage.removeItem(discussed);
  });

  test('a meeting note and its discussed marks are the writer’s: the next person signed in on this browser finds neither (D-126)', async () => {
    const notesOf = (view: Awaited<ReturnType<typeof visit>>): HTMLTextAreaElement[] => [
      ...view.container.querySelectorAll<HTMLTextAreaElement>('[data-d~="wr-side"] textarea'),
    ];
    const mine = await visit('/w/acme/projects?review=1');
    const first = notesOf(mine)[0];
    if (first === undefined) throw new Error('no note');
    await person().type(first, 'Ayşe is behind');
    expect(notesOf(mine)[0]?.value).toBe('Ayşe is behind');
    mine.unmount();
    // The same person back keeps what they wrote.
    const again = await visit('/w/acme/projects?review=1');
    expect(notesOf(again)[0]?.value).toBe('Ayşe is behind');
    again.unmount();

    const another = await visit(
      '/w/acme/projects?review=1',
      serving({
        me: (): Promise<MeResponse> => {
          const session = aSession();
          return Promise.resolve({
            ...session,
            user: { ...session.user, id: IDS.alice },
            modules: ['chat', 'projects'],
          });
        },
      }),
    );
    expect(notesOf(another)[0]?.value).toBe('');
    another.unmount();
    // Signing out forgets it: back again, the writer finds the note empty too.
    forgetPersonalData(localStorage);
    const afterSignOut = await visit('/w/acme/projects?review=1');
    expect(notesOf(afterSignOut)[0]?.value).toBe('');
  });

  test('the Weekly review’s Export starts with the meeting’s columns and is titled the review; the Overview’s is not', async () => {
    const review = await visit('/w/acme/projects?review=1');
    fireEvent.click(enabledButton(review, 'Export'));
    await settle();
    const dialog = review.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'Meeting note' })).toHaveProperty(
      'checked',
      true,
    );
    fireEvent.click(within(dialog).getByRole('radio', { name: /Markdown/ }));
    await settle();
    expect(within(dialog).getByRole('region', { name: 'Preview' }).textContent).toMatch(
      /^# Weekly review, /,
    );
    review.unmount();

    const overview = await visit('/w/acme/projects');
    fireEvent.click(enabledButton(overview, 'Export'));
    await settle();
    const plain = overview.getByRole('dialog');
    expect(within(plain).getByRole('checkbox', { name: 'Meeting note' })).toHaveProperty(
      'checked',
      false,
    );
    fireEvent.click(within(plain).getByRole('radio', { name: /Markdown/ }));
    await settle();
    expect(within(plain).getByRole('region', { name: 'Preview' }).textContent).toMatch(
      /^# Purlay overview, /,
    );
  });

  test('a Type on the Table waits for the counts that know it: no rows of every project meanwhile', async () => {
    const view = await visit(
      '/w/acme/projects?view=table&type=staged-delivery',
      serving({ projectDashboard: () => new Promise<ProjectDashboard>(() => undefined) }),
    );
    expect(view.queryByRole('table')).toBeNull();
    expect(view.container.querySelector('[data-project-row]')).toBeNull();
    expect(view.container.querySelector('.work-dash-head [data-d~="sub"]')?.textContent).toBe(' ');
  });
});

/** The first enabled button of that name: the head's Export, or the Weekly review's. */
const enabledButton = (view: Awaited<ReturnType<typeof visit>>, name: string): HTMLElement => {
  const found = view
    .getAllByRole('button', { name })
    .find((each) => !(each as HTMLButtonElement).disabled);
  if (found === undefined) throw new Error(`no enabled ${name}`);
  return found;
};

describe('What changed, as recorded (D-375)', () => {
  const WEEK = recordedWeek([
    { cause: 'project_overdue' },
    { projectId: id(2), toHealth: 'at_risk', cause: 'project_window' },
    {
      kind: 'due_moved',
      fromHealth: null,
      toHealth: null,
      cause: null,
      fromDate: '2026-12-14',
      toDate: '2026-11-30',
      actorId: IDS.alice,
      occurredAt: `${daysAgo(1)}T10:30:00.000Z`,
    },
    {
      projectId: id(2),
      fromHealth: 'at_risk',
      toHealth: 'on_track',
      cause: 'stage_closed',
      occurredAt: `${daysAgo(2)}T11:05:00.000Z`,
    },
    {
      projectId: id(2),
      occurredAt: `${daysAgo(3)}T00:05:00.000Z`,
      toHealth: 'at_risk',
      cause: 'item_overdue',
    },
    {
      kind: 'archived',
      fromHealth: null,
      toHealth: null,
      cause: null,
      occurredAt: `${daysAgo(3)}T08:00:00.000Z`,
    },
  ]);

  test('the card says the week’s lines by day, a summary in the colour of what they mean, the first four, and both of a project’s moves', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.resolve(WEEK) }),
    );
    const week = part(view, '#w-week');
    // Five changes: an archive is not one.
    expect(week.textContent).toContain('5 changes');
    const summary = week.querySelector('[data-d~="ch17-sum"]');
    expect(summary?.textContent).toBe('3 got worse, 1 back on track, 1 date moved');
    expect(summary?.querySelector('[data-d~="wo"]')?.textContent).toBe('3');
    const days = [...week.querySelectorAll('[data-d~="ch17-day"]')].map((day) => day.textContent);
    expect(days[0]).toBe('Today');
    expect(days[1]).toMatch(/^Yesterday, /);
    expect(week.querySelectorAll('[data-d~="e17"]')).toHaveLength(4);
    expect(week.textContent).toContain('Due date moved. from Dec 14 → to Nov 30, by Alice.');
    expect(week.textContent).toContain('Back on track.');
  });

  test('a line of a kind this build does not know is passed over: the rest of the week is told, never “could not be read”', async () => {
    const future = { ...WEEK.events[0], id: id(90), kind: 'future_kind' };
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () => Promise.resolve({ ...WEEK, events: [future, ...WEEK.events] }),
      }),
    );
    const week = part(view, '#w-week');
    expect(week.textContent).toContain('5 changes');
    expect(week.textContent).not.toContain('could not be read');
  });

  test('an item moved to another project since is named by the key the server sends, never by this project’s key and its new number (G9.6 E1)', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              {
                fromHealth: 'late',
                toHealth: 'on_track',
                cause: 'due_moved',
                subject: {
                  id: id(52),
                  deleted: false,
                  number: 12,
                  key: 'XYZ-12',
                  title: 'Taşınan',
                },
                fromDate: '2026-11-28',
                toDate: '2026-12-20',
                actorId: IDS.alice,
              },
            ]),
          ),
      }),
    );
    const week = part(view, '#w-week');
    expect(week.textContent).toContain('Due date of XYZ-12 Taşınan moved');
    expect(week.textContent).not.toContain('IZM-12');
  });

  test('an older server’s line, with no key, still names its item from the line’s project (G9.6 E1)', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              {
                fromHealth: 'late',
                toHealth: 'on_track',
                cause: 'due_moved',
                subject: { id: id(53), deleted: false, number: 7, title: 'Eski sunucu' },
                fromDate: '2026-11-28',
                toDate: '2026-12-20',
                actorId: IDS.alice,
              },
            ]),
          ),
      }),
    );
    expect(part(view, '#w-week').textContent).toContain('Due date of IZM-7 Eski sunucu moved');
  });

  test('a health that a moved item date cleared names the item, from and to when the line keeps them, and who moved it', async () => {
    const moved = (given: Partial<ProjectEvent>): Partial<ProjectEvent> => ({
      projectId: id(1),
      fromHealth: 'late',
      toHealth: 'on_track',
      cause: 'due_moved',
      subject: { id: id(50), deleted: false, number: 3, key: 'IZM-3', title: 'Tadilat' },
      actorId: IDS.alice,
      ...given,
    });
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              moved({ fromDate: '2026-11-28', toDate: '2026-12-20' }),
              moved({ projectId: id(2), occurredAt: `${daysAgo(1)}T09:00:00.000Z` }),
            ]),
          ),
      }),
    );
    const week = part(view, '#w-week');
    expect(week.textContent).toContain(
      'Back on track. Due date of IZM-3 Tadilat moved Nov 28 → Dec 20, by Alice',
    );
    // A line written before the server kept the days still says whose date and who.
    expect(week.textContent).toContain('Back on track. Due date of IZM-3 Tadilat moved, by Alice');
    view.unmount();

    // The project's own date names no item; in Turkish the item's date reads as the language says it.
    const turkish = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              moved({ fromDate: '2026-11-28', toDate: '2026-12-20' }),
              moved({ projectId: id(2), subject: null, occurredAt: `${daysAgo(1)}T09:00:00.000Z` }),
            ]),
          ),
      }),
      'tr',
    );
    const hafta = part(turkish, '#w-week');
    expect(hafta.textContent).toMatch(
      /IZM-3 Tadilat işinin son günü değişti 28 Kas → 20 Ara, Alice değiştirdi/,
    );
    expect(hafta.textContent).toContain('Son günü değişti, Alice değiştirdi');
  });

  test('a task’s moved date that changed no health is a line of its own: the item, from and to, and who, in English and Turkish (G1c)', async () => {
    const lines: readonly Partial<ProjectEvent>[] = [
      {
        projectId: id(1),
        kind: 'item_due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        subject: { id: id(50), deleted: false, number: 3, key: 'IZM-3', title: 'Tadilat' },
        fromDate: '2026-11-28',
        toDate: '2026-12-20',
        actorId: IDS.alice,
      },
      {
        projectId: id(2),
        kind: 'item_due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        subject: { id: id(51), deleted: true, number: 1, key: 'IZM-1', title: null },
        fromDate: '2026-12-01',
        toDate: null,
        actorId: IDS.alice,
        occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
      },
    ];
    const view = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.resolve(recordedWeek(lines)) }),
    );
    const week = part(view, '#w-week');
    // “from” and “to” are said to a screen reader only.
    expect(week.textContent).toContain(
      'Item date moved. IZM-3 Tadilat: from Nov 28 → to Dec 20, by Alice.',
    );
    expect(week.textContent).toMatch(
      /Item date moved\. [A-Z]+-1 \(deleted\): from Dec 1 → to none/,
    );
    expect(week.textContent).toContain('2 dates moved');
    view.unmount();

    const turkish = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.resolve(recordedWeek(lines)) }),
      'tr',
    );
    expect(part(turkish, '#w-week').textContent).toMatch(
      /İş tarihi değişti\. IZM-3 Tadilat: eski tarih 28 Kas → yeni tarih 20 Ara, Alice değiştirdi/,
    );
  });

  test('a deleted item’s moved date reads as that item’s, named by its key alone, never as the project’s own, in English and Turkish (r4 F3, r5 F4)', async () => {
    const lines: readonly Partial<ProjectEvent>[] = [
      {
        fromHealth: 'at_risk',
        toHealth: 'on_track',
        cause: 'due_moved',
        subject: { id: id(50), deleted: true, number: 1, key: 'IZM-1', title: null },
        fromDate: '2026-12-01',
        toDate: '2026-12-20',
        actorId: IDS.alice,
      },
      {
        projectId: id(2),
        fromHealth: 'at_risk',
        toHealth: 'on_track',
        cause: 'due_moved',
        subject: { id: id(51), deleted: true, number: null, key: null, title: null },
        fromDate: '2026-12-02',
        toDate: '2026-12-21',
        actorId: IDS.alice,
        occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
      },
    ];
    const view = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.resolve(recordedWeek(lines)) }),
    );
    const week = part(view, '#w-week');
    expect(week.textContent).not.toContain('Its due date moved');
    expect(week.textContent).toContain(
      'Back on track. Due date of IZM-1 (deleted) moved Dec 1 → Dec 20, by Alice',
    );
    expect(week.textContent).toContain(
      'Back on track. Due date of a deleted item moved Dec 2 → Dec 21, by Alice',
    );
    view.unmount();
    const turkish = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.resolve(recordedWeek(lines)) }),
      'tr',
    );
    const hafta = part(turkish, '#w-week');
    expect(hafta.textContent).not.toContain('Son günü değişti');
    expect(hafta.textContent).toMatch(/IZM-1 \(silindi\) işinin son günü değişti 1 Ara → 20 Ara/);
    expect(hafta.textContent).toMatch(/Silinmiş bir işin son günü değişti 2 Ara → 21 Ara/);
  });

  test('Show all opens every line with chips by kind; Escape closes it and gives the focus back', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.resolve(WEEK) }),
    );
    const more = within(part(view, '#w-week')).getByRole('button', { name: 'Show all 5 changes' });
    await person().click(more);
    await settle();
    const sheet = view.container.querySelector<HTMLElement>('[aria-labelledby="changes-title"]');
    if (sheet === null) throw new Error('no sheet');
    expect(sheet.getAttribute('aria-hidden')).toBe('false');
    expect(sheet.querySelectorAll('[data-d~="e17"]')).toHaveLength(5);
    expect(sheet.textContent).toContain('Daily date check, 00:05');
    await person().click(within(sheet).getByRole('button', { name: /^Got worse/ }));
    expect(sheet.querySelectorAll('[data-d~="e17"]')).toHaveLength(3);
    expect(
      within(sheet)
        .getByRole('button', { name: /^Got worse/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await person().keyboard('{Escape}');
    await settle();
    expect(sheet.getAttribute('aria-hidden')).toBe('true');
    expectFocusOn(more);
  });

  test('a week recorded in part says from when, and fills nothing in', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () => Promise.resolve(recordedWeek([{}], `${daysAgo(1)}T08:00:00.000Z`)),
      }),
    );
    const note = part(view, '#w-week').querySelector('[data-d~="rec17"]');
    expect(note?.textContent).toMatch(
      /^Recorded since .+\. Changes before that weren’t recorded, so this week is incomplete\.$/,
    );
    // The day is a time of its own: what a screenshot masks, as it masks every date the dashboard prints.
    const day = note?.querySelector('time');
    expect(day?.getAttribute('dateTime')).toBe(daysAgo(1));
    expect(note?.textContent).toContain(`since ${day?.textContent ?? '?'}.`);
  });

  test('the Lead filter keeps its projects’ lines alone', async () => {
    const view = await visit(
      `/w/acme/projects?lead=${IDS.bob}`,
      serving({ projectEvents: () => Promise.resolve(WEEK) }),
    );
    expect(part(view, '#w-week').textContent).toContain('3 changes');
  });

  test('the week that cannot be read says so, and no other number goes', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({ projectEvents: () => Promise.reject(new Error('down')) }),
    );
    expect(part(view, '#w-week').textContent).toContain('The week’s changes could not be read.');
  });
});

describe('the filter line (spec v1.7 §0 item 9)', () => {
  test('holds no Trend button: the burn-up’s own 4 / 8 / 12 wk control sets the trend', async () => {
    const view = await visit('/w/acme/projects');
    expect(view.queryByRole('button', { name: /^Trend/ })).toBeNull();
    const control = within(part(view, '#w-burn')).getByRole('group', { name: /trend/i });
    const twelve = within(control).getByRole('button', { name: /12/ });
    await person().click(twelve);
    await settle();
    expect(twelve.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the lists behind Finished, Done this month and Due in 7 days', () => {
  const item = (
    n: number,
    projectId: string,
    given: Partial<DashboardItemPage['data'][number]>,
  ): DashboardItemPage['data'][number] => ({
    id: id(100 + n),
    projectId,
    key: `IZM-${String(n)}`,
    title: `Task ${String(n)}`,
    assigneeId: null,
    status: 'To do',
    kind: 'todo',
    dueOn: null,
    completedOn: null,
    ...given,
  });
  const pageOf = (data: DashboardItemPage['data']): DashboardItemPage => ({
    data,
    nextCursor: null,
    people: [],
  });
  const sheetOf = (view: Awaited<ReturnType<typeof visit>>): HTMLElement =>
    part(view, '[data-d~="drill"]');
  const footOf = (view: Awaited<ReturnType<typeof visit>>): string =>
    part(view, '[data-d~="drill-f"]').textContent;

  test('Finished lists the projects the week delivered, then the tasks, newest first; the figure, the list and its count agree', async () => {
    const asked: string[] = [];
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () =>
          Promise.resolve({ ...OVERVIEW, rows: [rowAt(0), doneAt(1, daysAgo(1))] }),
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              {
                projectId: id(2),
                occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
                kind: 'finished',
                fromHealth: 'on_track',
                toHealth: 'done',
                cause: 'items_done',
                toDate: daysAgo(4),
              },
            ]),
          ),
        projectDashboardItems: (_workspace, query) => {
          asked.push(`${query.kind}:${query.zone ?? ''}`);
          return Promise.resolve(
            pageOf([
              item(1, id(1), { completedOn: TODAY }),
              item(2, id(1), { completedOn: daysAgo(1) }),
            ]),
          );
        },
      }),
    );
    const fin = figure(view, /^Finished, last 7 days 2 items and 1 project/);
    expect(fin.textContent).toContain('items, 1 project');
    fireEvent.click(fin);
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^finished:./);
    const sheet = sheetOf(view);
    expect(within(sheet).getByRole('heading', { name: 'Finished, last 7 days' })).toBeTruthy();
    expect(within(sheet).getByText(/^2 items and 1 project, /)).toBeTruthy();
    const delivered = within(sheet).getByRole('button', { name: /Website redesign/ });
    expect(delivered.textContent).toContain('3 days late');
    expect(delivered.textContent).toMatch(/\. 3 items\. Lead /);
    const rows = part(view, '[data-d~="drill-list"]');
    expect(within(rows).getByText('Finished today')).toBeTruthy();
    expect(within(rows).getAllByText(/^Finished \w{3}, /)).toHaveLength(1);
    expect(footOf(view)).toContain('2 items');

    // Under Late the delivered project, done now, leaves the figure and the list alike.
    fireEvent.click(legend(view, /^Late/));
    await settle();
    expect(within(sheet).queryByRole('button', { name: /Website redesign/ })).toBeNull();
    expect(within(sheet).getByText(/^2 items and 0 projects, /)).toBeTruthy();
    expect(figure(view, /^Finished, last 7 days 2 items and 0 projects/)).toBeTruthy();
  });

  test('one item finished beside two projects delivered says two projects', async () => {
    const finish = (projectId: string): Partial<ProjectEvent> => ({
      projectId,
      kind: 'finished',
      fromHealth: 'on_track',
      toHealth: 'done',
      cause: 'items_done',
    });
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () =>
          Promise.resolve({ ...OVERVIEW, rows: [doneAt(0, TODAY), doneAt(1, TODAY)] }),
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [{ ...counts(id(1)), finished: [{ day: TODAY, count: 1 }] }, counts(id(2))],
          }),
        projectEvents: () => Promise.resolve(recordedWeek([finish(id(1)), finish(id(2))])),
      }),
    );
    expect(figure(view, /^Finished, last 7 days 1 item and 2 projects/).textContent).toContain(
      'item, 2 projects',
    );
  });

  test('a project finished and reopened in the week is not delivered: the figure, This week and Done this month all say none', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              {
                projectId: id(2),
                kind: 'reopened',
                fromHealth: 'done',
                toHealth: 'on_track',
                cause: 'item_reopened',
              },
              {
                projectId: id(2),
                occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
                kind: 'finished',
                fromHealth: 'on_track',
                toHealth: 'done',
                cause: 'items_done',
              },
            ]),
          ),
      }),
    );
    expect(figure(view, /^Finished, last 7 days 2 items and 0 projects/)).toBeTruthy();
    expect(part(view, '#w-week').textContent).not.toMatch(/project delivered/);
    expect(legend(view, /this month 0 projects/)).toBeTruthy();
  });

  test('the Weekly review’s summary counts projects delivered by the screen’s rule: one reopened since is not finished, one finished twice once (G1c)', async () => {
    const view = await visit(
      '/w/acme/projects?review=1',
      serving({
        projectEvents: () =>
          Promise.resolve(
            recordedWeek([
              {
                projectId: id(2),
                kind: 'reopened',
                fromHealth: 'done',
                toHealth: 'late',
                cause: 'item_reopened',
              },
              {
                projectId: id(2),
                occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
                kind: 'finished',
                fromHealth: 'late',
                toHealth: 'done',
                cause: 'items_done',
                toDate: daysAgo(3),
              },
            ]),
          ),
      }),
    );
    const summary = part(view, '[data-d="wr-sum"]');
    // Projects, said so beside the items finished (r5 PM 5).
    expect(summary.textContent).toContain('0projects finished');
    expect(summary.textContent).not.toMatch(/late,|\d+ late/);
  });

  test('each figure and Done this month is named by the label it shows first, in English and Turkish (WCAG 2.5.3)', async () => {
    for (const locale of [undefined, 'tr'] as const) {
      const view = await visit('/w/acme/projects', serving(), locale);
      const buttons = [
        ...within(view.getByRole('group', { name: /Work numbers|İş sayıları/ })).getAllByRole(
          'button',
        ),
        part(view, '[data-d~="done-row"] button'),
      ];
      expect(buttons).toHaveLength(4);
      for (const button of buttons) {
        const label =
          button.querySelector('[data-d~="long"]')?.textContent ??
          button.querySelector('[data-d~="lb"], [data-d~="l"]')?.textContent ??
          '';
        expect(label).not.toBe('');
        expect(button.getAttribute('aria-label')?.startsWith(label)).toBe(true);
      }
      view.unmount();
    }
  });

  test('This week’s big figure opens the same list', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({ projectDashboardItems: () => Promise.resolve(pageOf([])) }),
    );
    fireEvent.click(within(part(view, '#w-week')).getByRole('button', { name: /items finished/ }));
    await settle();
    expect(
      within(sheetOf(view)).getByRole('heading', { name: 'Finished, last 7 days' }),
    ).toBeTruthy();
  });

  test('Due in 7 days lists that week’s stage and project dates, then the tasks soonest first', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              {
                ...counts(id(1)),
                due: [{ day: TODAY, count: 1 }],
                stages: [
                  {
                    id: id(50),
                    number: 1,
                    title: 'Kira ve tadilat',
                    dueOn: daysAgo(-2),
                    closedOn: null,
                    tasks: 2,
                    doneTasks: 0,
                    openTasks: 2,
                  },
                ],
              },
              counts(id(2)),
            ],
          }),
        projectDashboardItems: (_workspace, query) =>
          Promise.resolve(
            query.kind === 'due7' ? pageOf([item(3, id(1), { dueOn: TODAY })]) : pageOf([]),
          ),
      }),
    );
    fireEvent.click(figure(view, /^Due in the next 7 days 1 item/));
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByRole('heading', { name: 'Due in the next 7 days' })).toBeTruthy();
    expect(within(sheet).getByText(/^1 item, today to /)).toBeTruthy();
    const stage = within(sheet).getByRole('button', { name: /Kira ve tadilat/ });
    expect(stage.textContent).toContain('Yeni şube açılışı, 2 open');
    expect(within(sheet).getByText('Due today')).toBeTruthy();
    expect(footOf(view)).toContain('1 item');
  });

  test('Done this month lists the projects delivered and the stages closed since the 1st, with the note', async () => {
    const done = {
      ...rowAt(1),
      health: 'done' as const,
      reason: { code: 'all_done' as const },
      dueOn: TODAY,
      openItems: 0,
      doneItems: 3,
      finishedAt: `${TODAY}T08:00:00.000Z`,
    };
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () => Promise.resolve({ ...OVERVIEW, rows: [rowAt(0), done] }),
      }),
    );
    fireEvent.click(legend(view, /^Done this month 1 project/));
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByRole('heading', { name: 'Done this month' })).toBeTruthy();
    expect(within(sheet).getByText(/^1 project delivered and 0 stages closed since /)).toBeTruthy();
    const row = within(sheet).getByRole('button', { name: /Website redesign/ });
    expect(row.textContent).toContain('On time');
    expect(row.textContent).toContain('Finished today, due ');
    expect(within(sheet).getByText('No stage closed yet this month.')).toBeTruthy();
    expect(within(sheet).getByText(/Earlier finishes are in Finished, last 7 days\./)).toBeTruthy();
    expect(view.container.querySelector('[data-d~="drill-f"]')).toBeNull();
  });

  test('under a health filter the overdue list keeps to it, as its tile does', async () => {
    const view = await visit(
      '/w/acme/projects?health=on_track',
      serving({
        projectDashboardItems: () =>
          Promise.resolve(pageOf([item(4, id(1), { dueOn: daysAgo(3) })])),
      }),
    );
    fireEvent.click(figure(view, /^Overdue items 0/));
    await settle();
    expect(within(sheetOf(view)).queryByText('Task 4')).toBeNull();
    expect(footOf(view)).toContain('0 items');
  });
});

/**
 * The widgets that draw from a width and from many dates: the burn-up, the due timeline and agenda, the calendar heat and the
 * plan checks, on a day that is not a Monday (so the calendar has days behind today), in a box that has a size.
 */
describe('the dashboard’s charts, drawn with room and with many dates', () => {
  const NOW = '2026-12-10';
  const ahead = (n: number): string => {
    const at = new Date(`${NOW}T00:00:00.000Z`);
    at.setUTCDate(at.getUTCDate() + n);
    return at.toISOString().slice(0, 10);
  };
  const stage = (
    n: number,
    title: string,
    dueOn: string | null,
    closedOn: string | null = null,
  ): ProjectDashboard['projects'][number]['stages'][number] => ({
    id: id(100 + n),
    number: n,
    title,
    dueOn,
    closedOn,
    tasks: 2,
    doneTasks: closedOn === null ? 0 : 2,
    openTasks: closedOn === null ? 2 : 0,
  });

  const richRows: ProjectOverview['rows'] = [
    {
      ...rowAt(0),
      dueOn: ahead(-2),
      date: ahead(-2),
      reason: { code: 'project_overdue', date: ahead(-2) },
    },
    { ...rowAt(1), dueOn: ahead(13), date: ahead(13) },
  ];

  const richDashboard = (): ProjectDashboard => ({
    ...DASHBOARD,
    today: NOW,
    window: { from: ahead(-84), since: ahead(-6), dueTo: ahead(31) },
    people: [{ id: IDS.alice, username: 'ayse', displayName: 'Ayşe Kaya', avatarUrl: null }],
    projects: [
      {
        ...counts(id(1)),
        // Done work in four of the last weeks, so the burn-up is a line.
        finished: [
          { day: ahead(-3), count: 1 },
          { day: ahead(-10), count: 1 },
          { day: ahead(-17), count: 1 },
        ],
        created: [{ day: ahead(-12), count: 2 }],
        status: { todo: 3, doing: 1, review: 1 },
        overdue: [{ assigneeId: IDS.alice, count: 2 }],
        due: [
          { day: ahead(1), count: 3 },
          { day: ahead(2), count: 9 },
        ],
        noDue: 2,
        stages: [
          stage(1, 'Kira', ahead(-9), ahead(-9)),
          stage(2, 'Tadilat', ahead(-1)),
          stage(3, 'Ruhsat', ahead(1)),
          stage(4, 'Boya', ahead(2)),
          stage(5, 'Mobilya', ahead(3)),
          stage(6, 'Tabela', ahead(4)),
          stage(7, 'Açılış', ahead(5)),
          stage(8, 'Denetim', ahead(0)),
        ],
        lateForStage: {
          count: 3,
          first: {
            id: id(60),
            key: 'IZM-60',
            title: 'Tabela siparişi',
            dueOn: ahead(9),
            stage: 'Boya',
            stageDueOn: ahead(2),
          },
        },
      },
      {
        ...counts(id(2)),
        status: { todo: 2, doing: 0, review: 0 },
        noDue: 4,
        stages: [stage(1, 'Tasarım', ahead(13))],
        due: [{ day: ahead(20), count: 1 }],
      },
    ],
  });

  const api = (more: Partial<Api> = {}): Api =>
    serving({
      projectOverview: () => Promise.resolve({ rows: richRows, noProjectCount: 0, myOpenCount: 0 }),
      projectDashboard: () => Promise.resolve(richDashboard()),
      ...more,
    });

  // happy-dom lays nothing out: a figure that draws from its width is told one.
  let sizeOf: PropertyDescriptor | undefined;
  let heightOf: PropertyDescriptor | undefined;
  let width = 900;
  beforeEach(() => {
    sizeOf = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    heightOf = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    setSystemTime(new Date(`${NOW}T10:00:00.000Z`));
    width = 900;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: Element): number {
        return this.getAttribute('data-d')?.includes('burn-fig') === true ? width : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: Element): number {
        return this.getAttribute('data-d')?.includes('burn-fig') === true ? 300 : 0;
      },
    });
  });
  afterEach(() => {
    setSystemTime();
    if (sizeOf !== undefined) Object.defineProperty(HTMLElement.prototype, 'clientWidth', sizeOf);
    if (heightOf !== undefined)
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', heightOf);
  });

  const burn = (view: Awaited<ReturnType<typeof visit>>): HTMLElement => part(view, '#w-burn');

  test('the burn-up draws its lines and end labels, and the pointer reads a week in its tip', async () => {
    const view = await visit('/w/acme/projects', api());
    const figureEl = part(view, '[data-d~="burn-fig"]');
    expect(figureEl.querySelector('svg [data-d~="done"]')).not.toBeNull();
    expect(figureEl.querySelector('svg [data-d~="scope"]')).not.toBeNull();
    expect(figureEl.querySelector('svg [data-d="proj"]')).not.toBeNull();
    const labels = [...figureEl.querySelectorAll('svg text')].map((each) => each.textContent);
    expect(labels).toContain('12 scope');
    expect(labels).toContain('5 done');
    expect(labels.some((each) => /^~\d+ by /.test(each))).toBe(true);
    // Nothing is under the pointer yet.
    expect(figureEl.querySelector('[data-d="xh"]')).toBeNull();
    // Far right: the week that ends today.
    fireEvent.pointerMove(figureEl, { clientX: 5000 });
    const tip = part(view, '[data-d="burn-tip"]');
    expect(tip.textContent).toContain('Today, ');
    expect(tip.textContent).toContain('5 of 12');
    expect(figureEl.querySelector('[data-d="xh"]')).not.toBeNull();
    // The tip keeps inside the card: it opens to the left of the last week.
    expect(Number.parseFloat(tip.style.left)).toBeLessThan(900);
    // Far left: the first week has nothing before it to change from.
    fireEvent.pointerMove(figureEl, { clientX: 0 });
    expect(tip.textContent).toContain('Week to ');
    expect(tip.textContent).toContain('Scope change—');
    fireEvent.pointerLeave(figureEl);
    expect(tip.textContent).toBe('');
  });

  test('the burn-up is read by keyboard: arrows, Home and End move a week and say it aloud', async () => {
    const view = await visit('/w/acme/projects', api());
    const figureEl = part(view, '[data-d~="burn-fig"]');
    const spoken = part(view, '[data-d="burn-sr"]');
    expect(spoken.textContent).toBe('');
    figureEl.focus();
    fireEvent.keyDown(figureEl, { key: 'ArrowLeft' });
    expect(spoken.textContent).not.toBe('');
    expect(part(view, '[data-d="burn-tip"]').textContent).toContain('Week to ');
    fireEvent.keyDown(figureEl, { key: 'Home' });
    const atStart = spoken.textContent;
    fireEvent.keyDown(figureEl, { key: 'ArrowLeft' });
    // The first week is the end of the line: another step left stays on it.
    expect(spoken.textContent).toBe(atStart);
    fireEvent.keyDown(figureEl, { key: 'End' });
    expect(part(view, '[data-d="burn-tip"]').textContent).toContain('Today, ');
    fireEvent.keyDown(figureEl, { key: 'ArrowRight' });
    expect(part(view, '[data-d="burn-tip"]').textContent).toContain('Today, ');
    // Another key is left to the page.
    expect(fireEvent.keyDown(figureEl, { key: 'a' })).toBe(true);
    // Leaving the figure puts the tip away.
    fireEvent.blur(figureEl);
    expect(part(view, '[data-d="burn-tip"]').textContent).toBe('');
  });

  test('a narrow card keeps one end label and the chart is redrawn when the trend range changes', async () => {
    width = 400;
    const view = await visit('/w/acme/projects', api());
    const figureEl = part(view, '[data-d~="burn-fig"]');
    const labels = [...figureEl.querySelectorAll('svg text[data-d~="end-lbl"]')].map(
      (each) => each.textContent,
    );
    expect(labels).toEqual(['5']);
    await person().click(within(burn(view)).getByRole('button', { name: /^4 wk/ }));
    await settle();
    expect(figureEl.getAttribute('data-d')).toContain('redraw');
    expect(figureEl.querySelectorAll('svg text').length).toBeGreaterThan(0);
  });

  test('every widget’s menu opens the table, copies its own link, says where its numbers come from, and hides it with an Undo', async () => {
    const view = await visit('/w/acme/projects', api());
    const menu = async (widget: string, item: RegExp): Promise<void> => {
      await person().click(within(part(view, widget)).getByRole('button', { name: /: options$/ }));
      await person().click(await view.findByRole('menuitem', { name: item }));
      await settle();
    };
    await menu('#w-burn', /^Copy link to this widget/);
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.href.split('#')[0] ?? ''}#w-burn`,
    );
    expect(await view.findByText('Link to this widget copied')).toBeTruthy();

    expect(within(part(view, '#w-heat')).queryByRole('note')).toBeNull();
    await menu('#w-heat', /^Where these numbers come from/);
    expect(within(part(view, '#w-heat')).getByRole('note').textContent).not.toBe('');
    await menu('#w-heat', /^Where these numbers come from/);
    expect(within(part(view, '#w-heat')).queryByRole('note')).toBeNull();

    await menu('#w-heat', /^Hide from my dashboard/);
    expect(view.container.querySelector('#w-heat')).toBeNull();
    expect(await view.findByText(/is hidden from your dashboard/)).toBeTruthy();
    await person().click(view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(view.container.querySelector('#w-heat')).not.toBeNull();

    await menu('#w-burn', /^Open in the table/);
    expect(headTab(view, 'Table').getAttribute('aria-selected')).toBe('true');
  });

  const drilled = (): { kinds: Record<string, unknown>[]; serve: Partial<Api> } => {
    const kinds: Record<string, unknown>[] = [];
    return {
      kinds,
      serve: {
        projectDashboardItems: (_workspace, query): Promise<DashboardItemPage> => {
          kinds.push({ ...query });
          return Promise.resolve({ data: [], nextCursor: null, people: [] });
        },
      },
    };
  };
  const projectAddress = (projectId: string): string => `/w/acme/projects/p/${projectId}`;

  test('the timeline: a lane, an overdue mark and a date each open their project, the last date’s label runs to its left', async () => {
    const opening = async (
      pick: (due: HTMLElement) => HTMLElement | undefined,
      projectId: string,
    ): Promise<void> => {
      const view = await visit('/w/acme/projects', api());
      const target = pick(part(view, '#w-due'));
      if (target === undefined) throw new Error('nothing to open');
      fireEvent.click(target);
      await settle();
      expect(view.world.history.stack.at(-1)).toBe(projectAddress(projectId));
      view.unmount();
    };
    const marks = (due: HTMLElement): HTMLElement[] => [
      ...due.querySelectorAll<HTMLElement>('[data-d~="tl-ev"]'),
    ];
    await opening(
      (due) => due.querySelector<HTMLElement>('[data-d~="tl-lane"]') ?? undefined,
      id(1),
    );
    await opening(
      (due) =>
        marks(due).find((each) => (each.getAttribute('aria-label') ?? '').includes('days late')),
      id(1),
    );
    // A date at the end of the range has no room to its right: its label runs to its left.
    await opening((due) => {
      const flipped = marks(due).filter(
        (each) => each.getAttribute('data-d')?.includes('flip') === true,
      );
      expect(flipped.map((each) => each.getAttribute('aria-label'))).toEqual([
        'Stage Tasarım, Wed, Dec 23: 2 open. On track.',
        'Project, Wed, Dec 23: 2 open. On track.',
      ]);
      return flipped[0];
    }, id(2));
  });

  test('the agenda says today, opens a date’s project, and shows every date on a press and fewer on another', async () => {
    const view = await visit('/w/acme/projects', api());
    const due = part(view, '#w-due');
    const agenda = due.querySelector<HTMLElement>('[data-d~="agenda"]');
    if (agenda === null) throw new Error('no agenda');
    const heads = [...agenda.querySelectorAll('[data-d~="day"]')].map((each) => each.textContent);
    expect(heads[0]).toBe('Overdue');
    expect(heads).toContain('Today, Thu, Dec 10');
    const all = within(due).getByRole('button', { name: /^Show all \d+ dates$/ });
    expect(all.getAttribute('aria-expanded')).toBe('false');
    expect(agenda.getAttribute('data-d')).not.toContain('all');
    await person().click(all);
    expect(agenda.getAttribute('data-d')).toContain('all');
    const fewer = within(due).getByRole('button', { name: 'Show fewer dates' });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    await person().click(fewer);
    expect(agenda.getAttribute('data-d')).not.toContain('all');
    const first = agenda.querySelector('li button');
    if (first === null) throw new Error('no agenda date');
    fireEvent.click(first);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(projectAddress(id(1)));
  });

  test('the calendar leaves the days behind today empty, opens a day’s list, and passes a key that is not an arrow by', async () => {
    const asked = drilled();
    const view = await visit('/w/acme/projects', api(asked.serve));
    const heat = part(view, '#w-heat');
    // Monday to Wednesday of this week are over: outlined, no button, nothing said of them.
    const past = [...heat.querySelectorAll('[data-d~="past"]')];
    expect(past).toHaveLength(3);
    expect(past.every((each) => each.getAttribute('aria-hidden') === 'true')).toBe(true);
    const days = within(heat).getAllByRole('button', { name: /items? due/ });
    const [today, , soon] = days;
    if (today === undefined || soon === undefined) throw new Error('no days');
    expect(today.getAttribute('aria-label')).toBe('Thu, Dec 10, today: 0 items due');
    expect(soon.getAttribute('aria-label')).toBe('Sat, Dec 12: 9 items due');
    today.focus();
    expect(fireEvent.keyDown(today, { key: 'x' })).toBe(true);
    expectFocusOn(today);
    fireEvent.click(soon);
    await settle();
    expect(asked.kinds.at(-1)).toMatchObject({ kind: 'due', due: ahead(2) });
  });

  test('the two tiles beside the calendar open what they count: the overdue items and the items with no date', async () => {
    const asked = drilled();
    const view = await visit('/w/acme/projects', api(asked.serve));
    const tiles = part(view, '#w-tiles');
    const tile = (name: string): HTMLElement => {
      const found = within(tiles).getByText(name).closest('button');
      if (found === null) throw new Error(`no tile ${name}`);
      return found;
    };
    expect(tile('Overdue now').textContent).toContain('3');
    fireEvent.click(tile('Overdue now'));
    await settle();
    expect(asked.kinds.at(-1)).toMatchObject({ kind: 'overdue' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    fireEvent.click(tile('No due date'));
    await settle();
    expect(asked.kinds.at(-1)).toMatchObject({ kind: 'no_due' });
  });

  test('Plan checks: the undated row opens its list, a check opens its project and says how many more of its kind', async () => {
    const asked = drilled();
    const view = await visit('/w/acme/projects', api(asked.serve));
    const plan = part(view, '#w-plan');
    const rows = within(plan).getAllByRole('button');
    const undated = rows.find((each) => each.textContent.includes('no due date'));
    if (undated === undefined) throw new Error('no undated row');
    expect(undated.textContent).toContain('6');
    fireEvent.click(undated);
    await settle();
    expect(asked.kinds.at(-1)).toMatchObject({ kind: 'no_due' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    const after = within(plan).getByRole('button', { name: /Stage after the project’s due date/ });
    expect(after.textContent).toContain('And ');
    const item = within(plan).getByRole('button', { name: /Item due after its stage/ });
    expect(item.textContent).toContain('IZM-60 Tabela siparişi');
    expect(item.textContent).toContain('And 2 more.');
    fireEvent.click(after);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(projectAddress(id(1)));
  });

  test('a status in the bar and in its rows opens that status’s list', async () => {
    const asked = drilled();
    const view = await visit('/w/acme/projects', api(asked.serve));
    const status = part(view, '#w-status');
    const segment = within(status).getByRole('button', { name: 'To do 5. Show them' });
    fireEvent.click(segment);
    await settle();
    expect(asked.kinds.at(-1)).toMatchObject({ kind: 'status', status: 'todo' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    const rows = status.querySelectorAll<HTMLElement>('[data-d="st-row"]');
    const doing = rows[1];
    if (doing === undefined) throw new Error('no row');
    fireEvent.click(doing);
    await settle();
    expect(asked.kinds.at(-1)).toMatchObject({ kind: 'status', status: 'doing' });
  });

  test('the redraw after a trend change ends by itself', async () => {
    const view = await visit('/w/acme/projects', api());
    const figureEl = part(view, '[data-d~="burn-fig"]');
    await person().click(within(burn(view)).getByRole('button', { name: /^12 wk/ }));
    expect(figureEl.getAttribute('data-d')).toContain('redraw');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(figureEl.getAttribute('data-d')).not.toContain('redraw');
  });
});

describe('the chart tips', () => {
  const waitFor = async (ms: number): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  };
  const segmentOf = (view: Awaited<ReturnType<typeof visit>>): HTMLElement =>
    within(part(view, '#w-status')).getByRole('button', { name: 'To do 5. Show them' });

  test('a mark’s tip comes 60 ms after the pointer reaches it and goes with the pointer, a press or a scroll', async () => {
    const view = await visit();
    const segment = segmentOf(view);
    expect(view.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerOver(segment);
    // Not yet: the pointer may be passing through.
    expect(view.queryByRole('tooltip')).toBeNull();
    await waitFor(120);
    expect(view.getByRole('tooltip').textContent).toBe('To do: 5 of 7 open (71%)');
    fireEvent.pointerLeave(part(view, '.work-dash'));
    expect(view.queryByRole('tooltip')).toBeNull();

    fireEvent.pointerOver(segment);
    await waitFor(120);
    expect(view.getByRole('tooltip')).toBeTruthy();
    fireEvent.pointerDown(segment);
    expect(view.queryByRole('tooltip')).toBeNull();

    fireEvent.pointerOver(segment);
    await waitFor(120);
    expect(view.getByRole('tooltip')).toBeTruthy();
    fireEvent.scroll(window);
    expect(view.queryByRole('tooltip')).toBeNull();
  });

  test('a pointer that moves off a mark before its time shows nothing; a note’s tip is slower, 400 ms', async () => {
    const view = await visit();
    const segment = segmentOf(view);
    fireEvent.pointerOver(segment);
    fireEvent.pointerOver(part(view, '#w-status h2'));
    await waitFor(120);
    expect(view.queryByRole('tooltip')).toBeNull();

    const note = part(view, '[data-d="hnote"]');
    fireEvent.pointerOver(note);
    await waitFor(150);
    expect(view.queryByRole('tooltip')).toBeNull();
    await waitFor(350);
    expect(view.getByRole('tooltip').textContent).toBe(
      dashboardEn['projects.dashboard.hero.noteTip'],
    );
  });

  test('on the keyboard’s focus the tip is at once, and gone when the focus leaves; a click’s focus shows none', async () => {
    const view = await visit();
    const segment = segmentOf(view);
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'matches');
    const real: unknown = descriptor?.value;
    if (typeof real !== 'function') throw new Error('no matches');
    // What the engine answers for `:focus-visible`, every other selector as it always was.
    const answering = (focusVisible: () => boolean): void => {
      Object.defineProperty(Element.prototype, 'matches', {
        configurable: true,
        value(this: Element, selector: string): boolean {
          return selector === ':focus-visible'
            ? focusVisible()
            : (Reflect.apply(real, this, [selector]) as boolean);
        },
      });
    };
    const focusSegment = async (): Promise<void> => {
      await act(async () => {
        segment.focus();
        await Promise.resolve();
      });
    };
    const blurSegment = async (): Promise<void> => {
      await act(async () => {
        segment.blur();
        await Promise.resolve();
      });
    };
    try {
      // A click focuses a button without the keyboard's ring: `:focus-visible` is false then.
      answering(() => false);
      await focusSegment();
      expect(view.queryByRole('tooltip')).toBeNull();
      await blurSegment();
      answering(() => true);
      await focusSegment();
      expect(view.getByRole('tooltip').textContent).toBe('To do: 5 of 7 open (71%)');
      await blurSegment();
      expect(view.queryByRole('tooltip')).toBeNull();
      // An engine that does not know `:focus-visible` shows no tip rather than failing.
      answering(() => {
        throw new SyntaxError('not a selector');
      });
      await focusSegment();
      expect(view.queryByRole('tooltip')).toBeNull();
    } finally {
      if (descriptor !== undefined) Object.defineProperty(Element.prototype, 'matches', descriptor);
    }
  });
});

describe('the health ring and This week, in the shapes the first fixture does not have', () => {
  // The load moment counts the figures up from nothing, once: these tests read the figures as they stand.
  beforeEach(() => {
    markMomentPlayed(IDS.workspace);
  });
  const arcs = (view: Awaited<ReturnType<typeof visit>>): HTMLElement[] => [
    ...part(view, '#w-health').querySelectorAll<HTMLElement>('[data-d~="seg"]'),
  ];
  const centre = (view: Awaited<ReturnType<typeof visit>>): string =>
    part(view, '#w-health [data-d~="mid"]').textContent;

  test('a pointer on an arc or a legend row names that health in the ring’s centre, and leaving gives the total back', async () => {
    const view = await visit();
    expect(centre(view)).toBe('2active');
    const [late, onTrack] = arcs(view);
    if (late === undefined || onTrack === undefined) throw new Error('no arcs');
    fireEvent.pointerEnter(late);
    expect(centre(view)).toBe('1late');
    expect(late.getAttribute('data-d')).toContain('hot');
    expect(legend(view, /^Late 1/).getAttribute('data-d')).toContain('hot');
    fireEvent.pointerLeave(part(view, '#w-health [data-d="ring"]'));
    expect(centre(view)).toBe('2active');
    fireEvent.pointerEnter(legend(view, /^On track 1/));
    expect(centre(view)).toBe('1on track');
    fireEvent.pointerLeave(legend(view, /^On track 1/));
    expect(centre(view)).toBe('2active');
  });

  test('pressing an arc narrows the dashboard to its health, and pressing it again lets it go', async () => {
    const view = await visit();
    const [late] = arcs(view);
    if (late === undefined) throw new Error('no arc');
    fireEvent.click(late);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?health=late');
    expect(legend(view, /^Late 1/).getAttribute('aria-pressed')).toBe('true');
    // The other health is dimmed, not gone.
    expect(arcs(view).map((each) => each.getAttribute('data-d')?.includes('dim'))).toEqual([
      false,
      true,
    ]);
    const [again] = arcs(view);
    if (again === undefined) throw new Error('no arc');
    fireEvent.click(again);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
  });

  test('when the counts change the arcs move from where they were to where they are; one new grows from nothing', async () => {
    const moved: { keyframes: Keyframe[]; options: unknown }[] = [];
    const proto = SVGElement.prototype as unknown as { animate?: unknown };
    const original = Object.getOwnPropertyDescriptor(proto, 'animate');
    Object.defineProperty(proto, 'animate', {
      configurable: true,
      value(this: Element, keyframes: Keyframe[], options: unknown): undefined {
        moved.push({ keyframes, options });
        return undefined;
      },
    });
    try {
      let rows: ProjectOverview['rows'] = [rowAt(0)];
      const view = await visit(
        '/w/acme/projects',
        serving({
          projectOverview: () => Promise.resolve({ rows, noProjectCount: 0, myOpenCount: 0 }),
        }),
      );
      expect(moved).toEqual([]);
      rows = ROWS;
      window.dispatchEvent(new Event('focus'));
      await settle();
      expect(arcs(view)).toHaveLength(2);
      expect(moved.length).toBeGreaterThan(0);
      const first = moved[0]?.keyframes;
      expect(first?.[0]).toHaveProperty('strokeDasharray');
      expect(first?.[1]).toHaveProperty('strokeDashoffset');
      // The new arc starts from a length of nothing.
      expect(
        moved.some((each) => String(each.keyframes[0]?.['strokeDasharray']).startsWith('0 ')),
      ).toBe(true);
    } finally {
      if (original === undefined) delete proto.animate;
      else Object.defineProperty(proto, 'animate', original);
    }
  });

  test('more than six people with overdue work: six, then “Show N more” and “Show fewer”; a known person has a name', async () => {
    const crowd = Array.from({ length: 8 }, (_, index) => id(300 + index));
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            people: crowd.map((personId, index) => ({
              id: personId,
              username: `kisi${String(index)}`,
              displayName: `Kişi ${String(index)}`,
              avatarUrl: null,
            })),
            projects: [
              {
                ...counts(id(1)),
                overdue: crowd.map((assigneeId, index) => ({ assigneeId, count: 8 - index })),
              },
              counts(id(2)),
            ],
          }),
      }),
    );
    const week = part(view, '#w-week');
    const names = (): (string | null)[] =>
      [...week.querySelectorAll('[data-d~="wk-person"] [data-d="nm"]')].map(
        (each) => each.textContent,
      );
    expect(names()).toEqual(['Kişi 0', 'Kişi 1', 'Kişi 2', 'Kişi 3', 'Kişi 4', 'Kişi 5']);
    expect(within(week).getByRole('button', { name: 'Kişi 0: 8 overdue. Show them' })).toBeTruthy();
    const more = within(week).getByRole('button', { name: 'Show 2 more people' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await person().click(more);
    expect(names()).toHaveLength(8);
    const fewer = within(week).getByRole('button', { name: /^Show fewer/ });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    await person().click(fewer);
    expect(names()).toHaveLength(6);
  });

  test('the next dates: each opens its project', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboard: () =>
          Promise.resolve({
            ...DASHBOARD,
            projects: [
              {
                ...counts(id(1)),
                stages: [
                  {
                    id: id(70),
                    number: 1,
                    title: 'Kira ve tadilat',
                    dueOn: daysAhead(3),
                    closedOn: null,
                    tasks: 2,
                    doneTasks: 0,
                    openTasks: 2,
                  },
                ],
              },
              counts(id(2)),
            ],
          }),
      }),
    );
    const next = part(view, '#w-week [data-d="wk-next"]');
    expect(next.textContent).toContain('Kira ve tadilat');
    fireEvent.click(next);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${id(1)}`);
  });
});

describe('the overdue rows of This week', () => {
  test('a person’s row opens the overdue list of that person, and Nobody’s row the list of what has no one', async () => {
    const asked: Record<string, unknown>[] = [];
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboardItems: (_workspace, query) => {
          asked.push({ ...query });
          return Promise.resolve({ data: [], nextCursor: null, people: [] });
        },
      }),
    );
    const week = part(view, '#w-week');
    fireEvent.click(within(week).getByRole('button', { name: /^Nobody: 1 overdue/ }));
    await settle();
    expect(asked.at(-1)).toMatchObject({ kind: 'person', person: 'none' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    const [alice] = [...week.querySelectorAll<HTMLElement>('[data-d~="wk-person"]')];
    if (alice === undefined) throw new Error('no person row');
    fireEvent.click(alice);
    await settle();
    expect(asked.at(-1)).toMatchObject({ kind: 'person', person: IDS.alice });
  });
});

describe('a widget’s head with a line that does not fit beside its title', () => {
  type Watch = () => void;
  const watched = new Set<Watch>();
  let fits = false;
  const realObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  let scroll: PropertyDescriptor | undefined;
  let client: PropertyDescriptor | undefined;

  beforeEach(() => {
    markMomentPlayed(IDS.workspace);
    fits = false;
    class FakeObserver {
      readonly watch: Watch;
      constructor(watch: Watch) {
        this.watch = watch;
      }
      observe(): void {
        watched.add(this.watch);
      }
      disconnect(): void {
        watched.delete(this.watch);
      }
      unobserve(): void {
        watched.delete(this.watch);
      }
    }
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: FakeObserver,
    });
    scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    // A line is wider than the room it has until the test says the card is wide.
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement): number {
        return this.getAttribute('data-d')?.includes('w-sub') === true && !fits ? 200 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement): number {
        return this.getAttribute('data-d')?.includes('w-sub') === true ? 100 : 0;
      },
    });
  });
  afterEach(() => {
    watched.clear();
    if (realObserver === undefined) Reflect.deleteProperty(globalThis, 'ResizeObserver');
    else Object.defineProperty(globalThis, 'ResizeObserver', realObserver);
    if (scroll !== undefined) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scroll);
    if (client !== undefined) Object.defineProperty(HTMLElement.prototype, 'clientWidth', client);
  });

  test('it takes its own line under the title, and goes back beside it once the card is wide enough', async () => {
    const view = await visit();
    const head = part(view, '#w-status [data-d~="w-h"]');
    expect(head.getAttribute('data-d')).toContain('sub-wrap');
    expect(watched.size).toBeGreaterThan(0);
    // The card grows: the head measures again, on its own line, and finds the line fits beside the title.
    fits = true;
    await act(async () => {
      for (const watch of [...watched]) watch();
      await Promise.resolve();
    });
    expect(head.getAttribute('data-d')).not.toContain('sub-wrap');
    // Still wide: measuring again beside the title changes nothing.
    await act(async () => {
      for (const watch of [...watched]) watch();
      await Promise.resolve();
    });
    expect(head.getAttribute('data-d')).not.toContain('sub-wrap');
  });
});

describe('the widgets’ menus say where their numbers come from', () => {
  const SOURCES = {
    week: dashboardEn['projects.dashboard.source.week'],
    att: dashboardEn['projects.dashboard.source.att'],
    health: dashboardEn['projects.dashboard.source.health'],
    burn: dashboardEn['projects.dashboard.source.burn'],
    status: dashboardEn['projects.dashboard.source.status'],
    due: dashboardEn['projects.dashboard.source.due'],
    heat: dashboardEn['projects.dashboard.source.heat'],
    plan: dashboardEn['projects.dashboard.source.plan'],
    blocked: dashboardEn['projects.dashboard.source.blocked'],
    stage: dashboardEn['projects.dashboard.source.stage'],
  } as const;

  test('each widget answers with its own sentence', async () => {
    markMomentPlayed(IDS.workspace);
    const view = await visit();
    let asked = 0;
    for (const [widget, sentence] of Object.entries(SOURCES)) {
      const card = view.container.querySelector<HTMLElement>(`#w-${widget}`);
      // A widget this screen does not draw for these counts has nothing to ask.
      if (card === null) continue;
      asked += 1;
      await person().click(within(card).getByRole('button', { name: /: options$/ }));
      await person().click(
        await view.findByRole('menuitem', { name: /^Where these numbers come from/ }),
      );
      await settle();
      expect(within(card).getByRole('note').textContent).toBe(sentence);
    }
    // The dashboard draws every one of these cards for the first fixture (the Weekly review's own card has its own screen).
    expect(asked).toBe(Object.keys(SOURCES).length);
  });
});

describe('the workspace’s day turning under an open list (D-422)', () => {
  /** The next day after `TODAY`, by the calendar. */
  const tomorrow = ((): string => {
    const at = new Date(`${TODAY}T00:00:00.000Z`);
    at.setUTCDate(at.getUTCDate() + 1);
    return at.toISOString().slice(0, 10);
  })();
  /** The page's own time, run forward: its timers, its `Date`, and what React and the cache queued on them. */
  const run = async (ms: number): Promise<void> => {
    for (let turn = 0; turn < 8; turn++) {
      await act(async () => {
        jest.advanceTimersByTime(turn === 0 ? ms : 0);
        await Promise.resolve();
      });
    }
  };
  afterEach(() => {
    jest.useRealTimers();
  });

  test('the list stays open with its rows, the dashboard under it is not redrawn, and Escape gives focus back to the tile', async () => {
    jest.useFakeTimers({ now: new Date(`${TODAY}T23:59:55.000Z`) });
    const late: DashboardItemPage = {
      data: [
        {
          id: id(10),
          projectId: id(1),
          key: 'IZM-4',
          title: 'Tadilat firması seçimi',
          assigneeId: null,
          status: 'İncelemede',
          kind: 'review',
          dueOn: daysAgo(3),
          completedOn: null,
        },
      ],
      nextCursor: null,
      people: [],
    };
    // The new day's answers are held, so what the page draws while it waits for them is what is checked.
    const days: string[] = [];
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answer = async <T,>(day: string, value: T): Promise<T> => {
      days.push(day);
      if (day === tomorrow) await held;
      return value;
    };
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/projects',
      api: serving({
        projectOverview: (_workspace, day) => answer(day, OVERVIEW),
        projectDashboard: (_workspace, day) => answer(day, DASHBOARD),
        projectDashboardItems: (_workspace, query) => answer(query.today, late),
        projectEvents: (_workspace, day) => answer(day, recordedWeek([])),
      }),
    });
    await run(0);
    const opener = figure(view, /^Overdue items 3/);
    opener.focus();
    fireEvent.click(opener);
    await run(0);
    const sheet = part(view, '[data-d~="drill"]');
    expect(sheet.getAttribute('data-d')).toContain('on');

    await run(10_000);
    // The day did turn: the screen asked for the new one.
    expect(days).toContain(tomorrow);
    expect(sheet.isConnected).toBe(true);
    expect(sheet.getAttribute('data-d')).toContain('on');
    expect(within(sheet).getByText('Tadilat firması seçimi')).toBeTruthy();
    expect(opener.isConnected).toBe(true);
    // The week's lines are the day before's until the new day's come, never a gap where they were.
    expect(within(part(view, '#w-week')).getByText(/^Nothing changed health/)).toBeTruthy();

    release();
    await run(0);
    expect(sheet.getAttribute('data-d')).toContain('on');
    expect(within(sheet).getByText('Tadilat firması seçimi')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await run(0);
    expect(sheet.getAttribute('aria-hidden')).toBe('true');
    expectFocusOn(opener);
  });

  test('the list of every blocked task stays with its rows while the new day’s are read', async () => {
    jest.useFakeTimers({ now: new Date(`${TODAY}T23:59:55.000Z`) });
    const blocker = { count: 1, first: { id: id(51), key: 'IZM-16', title: 'Belediye izni' } };
    const one: ProjectDashboard = {
      ...DASHBOARD,
      projects: [
        {
          ...counts(id(1)),
          blocked: {
            count: 1,
            first: {
              id: id(60),
              key: 'IZM-60',
              title: 'Vitrin camı',
              dueOn: null,
              blocker: blocker.first,
            },
          },
        },
        counts(id(2)),
      ],
    };
    const days: string[] = [];
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/projects',
      api: serving({
        projectDashboard: () => Promise.resolve(one),
        projectDashboardItems: (_workspace, query) => {
          days.push(query.today);
          return query.today === tomorrow
            ? new Promise<DashboardItemPage>(() => undefined)
            : Promise.resolve({
                data: [blockedTask(60, 'Vitrin camı', id(1))],
                nextCursor: null,
                people: [],
                blocked: { [id(60)]: blocker },
              });
        },
      }),
    });
    await run(0);
    const widget = part(view, '#w-blocked');
    fireEvent.click(within(widget).getByRole('button', { name: /Show every blocked task/ }));
    await run(0);
    const list = within(widget).getByRole('list', { name: 'Every blocked task' });

    await run(10_000);
    expect(days).toContain(tomorrow);
    expect(list.isConnected).toBe(true);
    expect(list.textContent).toContain('Vitrin camı');
  });
});
