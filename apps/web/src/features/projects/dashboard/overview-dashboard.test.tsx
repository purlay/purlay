/**
 * The Overview as a dashboard, through the screen (G0b): it opens first; each widget draws the answer it reads, in both
 * languages; a health tile narrows every widget and is kept in the address; the widgets whose data arrives later say so; a
 * number opens the list it counts; and the Table is one switch away and remembered.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type {
  DashboardItemPage,
  MeResponse,
  ProjectDashboard,
  ProjectOverview,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';

installDom();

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
const VIEW_KEY = 'purlay.projects.overview.view';

const serving = (api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve(OVERVIEW),
    projectDashboard: () => Promise.resolve(DASHBOARD),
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

const kpi = (view: Awaited<ReturnType<typeof visit>>, name: RegExp): HTMLElement =>
  within(view.getByRole('group', { name: /Portfolio numbers|Portföy sayıları/ })).getByRole(
    'button',
    { name },
  );

describe('the dashboard', () => {
  test('opens first, its numbers drawn from the answers: active, each health, overdue, the people, the status', async () => {
    const view = await visit();
    expect(headTab(view, 'Dashboard').getAttribute('aria-selected')).toBe('true');
    expect(kpi(view, /^Active projects 2/).getAttribute('aria-pressed')).toBe('true');
    expect(kpi(view, /^Late 1/)).toBeTruthy();
    expect(kpi(view, /^Overdue items 3/)).toBeTruthy();
    // The people rows add up to the Overdue tile, nobody among them.
    const week = part(view, '#w-week');
    expect(within(week).getByRole('button', { name: /Nobody: 1 overdue/ })).toBeTruthy();
    expect(within(week).getByText('2')).toBeTruthy();
    const status = part(view, '#w-status');
    expect(within(status).getByText('7 open')).toBeTruthy();
  });

  test('has no accessibility violations, the drill list open too', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectDashboardItems: () => Promise.resolve({ data: [], nextCursor: null, people: [] }),
      }),
    );
    await expectNoAxeViolations(view.getByRole('main'));
    fireEvent.click(within(part(view, '#w-heat')).getByRole('button', { name: /No due date/ }));
    await settle();
    await expectNoAxeViolations(view.getByRole('main'));
  });

  test('the widgets whose data arrives later say so, with their milestone, and draw no numbers', async () => {
    const view = await visit();
    for (const [widget, milestone] of [
      ['#w-blk', 'G2'],
      ['#w-load', 'G3'],
    ] as const) {
      const section = part(view, widget);
      expect(within(section).getByText('Not tracked yet')).toBeTruthy();
      expect(within(section).getByText(milestone)).toBeTruthy();
    }
    expect(kpi(view, /Blocked items: not tracked yet/).textContent).toContain('—');
  });

  test('a health tile narrows the dashboard and is kept in the address, as the table’s filter is', async () => {
    const view = await visit();
    fireEvent.click(kpi(view, /^Late 1/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?health=late');
    const status = part(view, '#w-status');
    expect(within(status).getByText('5 open')).toBeTruthy();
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
    const heat = part(view, '#w-heat');
    fireEvent.click(within(heat).getByRole('button', { name: /Overdue now/ }));
    await settle();
    expect(asked).toEqual(['overdue']);
    const sheet = part(view, '[data-d~="drill"]');
    expect(within(sheet).getByRole('heading', { name: 'Overdue items' })).toBeTruthy();
    expect(within(sheet).getByText('Tadilat firması seçimi')).toBeTruthy();
    expect(within(sheet).getByText('3 days late')).toBeTruthy();
    // Esc closes it, even with the close button's tip showing, and focus goes back to the tile that opened it.
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(sheet.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement?.textContent).toContain('Overdue now');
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
    expect(kpi(view, /^Etkin projeler 2/)).toBeTruthy();
    expect(view.getByRole('heading', { name: 'Dikkat isteyenler' })).toBeTruthy();
    expect(view.getByRole('heading', { name: 'Duruma göre açık işler' })).toBeTruthy();
  });

  test('when its counts cannot load, the health is still there, a Retry is offered, and no zero is drawn as a fact', async () => {
    const view = await visit(
      '/w/acme/projects',
      serving({ projectDashboard: () => Promise.reject(new Error('down')) }),
    );
    await settle();
    expect(view.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(kpi(view, /^Late 1/).textContent).toContain('1');
    expect(kpi(view, /^Active projects 2/).textContent).toContain('2');
    // The widgets that need the counts are not drawn: no "0 items finished", no "Nobody has an overdue item".
    expect(view.container.querySelector('#w-week')).toBeNull();
    expect(view.container.querySelector('#w-att')).toBeNull();
    expect(view.queryByText(/Nobody has an overdue item/)).toBeNull();
  });

  test('with a Type chosen and the counts failed, the strip still counts the projects, never zeros', async () => {
    const view = await visit(
      '/w/acme/projects?type=staged-delivery',
      serving({ projectDashboard: () => Promise.reject(new Error('down')) }),
    );
    await settle();
    expect(kpi(view, /^Active projects 2/).textContent).toContain('2');
    expect(kpi(view, /^Late 1/).textContent).toContain('1');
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
    expect(
      view.getAllByRole('status').some((each) => each.textContent.includes('could not be loaded')),
    ).toBe(true);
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
      within(health).getByRole('img', { name: /1 Late, 0 At risk, 1 On track, 1 No work yet/ }),
    ).toBeTruthy();
    expect(within(health).getByRole('button', { name: 'No work yet' })).toBeTruthy();
    expect(kpi(view, /^Active projects 3/).textContent).toContain('1 with no work yet');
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
    const view = await visit();
    fireEvent.click(kpi(view, /^Overdue items 3/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table&overdue=1');
    expect(localStorage.getItem(VIEW_KEY)).toBeNull();
    const filter = view.getByRole('button', { name: /^With overdue items/ });
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    // Only the late project has overdue items.
    expect(view.getByRole('table').textContent).toContain('Yeni şube açılışı');
    expect(view.getByRole('table').textContent).not.toContain('Website redesign');
  });

  test('under a health filter the Overdue tile counts what the filter shows, as the widgets do', async () => {
    const view = await visit('/w/acme/projects?health=on_track');
    expect(kpi(view, /^Overdue items 0/)).toBeTruthy();
    expect(within(part(view, '#w-week')).getByText('0 items')).toBeTruthy();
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
    expect(kpi(view, /^Active projects 2/).textContent).toContain('2');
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
});
