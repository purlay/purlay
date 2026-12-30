/**
 * The list a dashboard number opens, through the screen: whose overdue items, which status, which day, the projects a week
 * delivered, the stages a month closed; how it narrows by project, loads, fails and is retried, and where a row takes the person.
 */
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type {
  DashboardItemPage,
  MeResponse,
  ProjectDashboard,
  ProjectEvent,
  ProjectEventPage,
  ProjectOverview,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { dashboardEn } from '../../../i18n/catalogue/dashboard-en';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { holdDay } from '../../../testing/hold-day';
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
  `0199155c-${(0x7400 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);
const daysAgo = (n: number, from: string = TODAY): string => {
  const at = new Date(`${from}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() - n);
  return at.toISOString().slice(0, 10);
};

type Row = ProjectOverview['rows'][number];

const aRow = (n: number, name: string, given: Partial<Row> = {}): Row => ({
  projectId: id(n),
  name,
  leadId: IDS.alice,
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
  ...given,
});

/** A row of the fixture by its place: the fixture is fixed, so it is there. */
const rowAt = (at: number): Row => {
  const found = ROWS[at];
  if (found === undefined) throw new Error(`no row ${String(at)}`);
  return found;
};

const ROWS: readonly Row[] = [
  aRow(1, 'Yeni şube — İzmir Alsancak', {
    health: 'late',
    reason: { code: 'project_overdue', date: daysAgo(2) },
    dueOn: daysAgo(2),
    date: daysAgo(2),
    daysOver: 2,
    openItems: 5,
    overdueItems: 3,
    totalItems: 9,
    doneItems: 4,
  }),
  aRow(2, 'Website redesign', { leadId: IDS.bob }),
];

const counts = (
  n: number,
  given: Partial<ProjectDashboard['projects'][number]> = {},
): ProjectDashboard['projects'][number] => ({
  projectId: id(n),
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
  ...given,
});

const dashboardOf = (
  projects: ProjectDashboard['projects'],
  today: string = TODAY,
): ProjectDashboard => ({
  today,
  zone: 'UTC',
  window: { from: daysAgo(84, today), since: daysAgo(7, today), dueTo: today },
  people: [],
  projects,
});

const DASHBOARD = dashboardOf([
  counts(1, {
    status: { todo: 3, doing: 1, review: 1 },
    overdue: [
      { assigneeId: IDS.alice, count: 2 },
      { assigneeId: null, count: 1 },
    ],
    due: [{ day: TODAY, count: 2 }],
  }),
  counts(2, { status: { todo: 2, doing: 0, review: 0 } }),
]);

const emptyWeek = (events: readonly Partial<ProjectEvent>[] = []): ProjectEventPage => ({
  recordedSince: '2026-01-01T00:00:00.000Z',
  events: events.map((given, index) => ({
    id: `0199155c-e${String(900 - index).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
    projectId: id(1),
    occurredAt: `${TODAY}T09:00:00.000Z`,
    kind: 'finished',
    fromHealth: 'on_track',
    toHealth: 'done',
    cause: 'items_done',
    subject: null,
    fromDate: null,
    toDate: null,
    actorId: null,
    ...given,
  })),
  projects: [
    ...ROWS.map((row) => ({
      id: row.projectId,
      name: row.name,
      key: 'IZM',
      leadId: row.leadId,
      templateName: null,
      archived: false,
    })),
    {
      id: id(9),
      name: 'Eski mağaza',
      key: 'ESK',
      leadId: IDS.alice,
      templateName: null,
      archived: true,
    },
  ],
  people: [],
  nextCursor: null,
});

const serving = (api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve({ rows: [...ROWS], noProjectCount: 0, myOpenCount: 0 }),
    projectDashboard: () => Promise.resolve(DASHBOARD),
    projectEvents: () => Promise.resolve(emptyWeek()),
    ...api,
  });

type Rendered = Awaited<ReturnType<typeof renderApp>>;

const visit = async (api: Api = serving(), path = '/w/acme/projects'): Promise<Rendered> => {
  const view = await renderApp(<Outlet />, { path, api });
  await settle();
  return view;
};
type View = Awaited<ReturnType<typeof visit>>;

const part = (view: View, selector: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const sheetOf = (view: View): HTMLElement => part(view, '[data-d~="drill"]');
/** The list is away: the screen left for the project, or the sheet is shut. */
const closed = (view: View): boolean =>
  (view.container.querySelector('[data-d~="drill"]')?.getAttribute('aria-hidden') ?? 'true') ===
  'true';

const task = (
  n: number,
  given: Partial<DashboardItemPage['data'][number]> = {},
): DashboardItemPage['data'][number] => ({
  id: id(100 + n),
  projectId: id(1),
  key: `IZM-${String(n)}`,
  title: `Görev ${String(n)}`,
  assigneeId: null,
  status: 'To do',
  kind: 'todo',
  dueOn: null,
  completedOn: null,
  ...given,
});
const pageOf = (
  data: DashboardItemPage['data'],
  nextCursor: string | null = null,
): DashboardItemPage => ({
  data,
  nextCursor,
  people: [],
});

afterEach(() => {
  setSystemTime();
});

describe('the list a number opens', () => {
  test('a person’s overdue items: her name heads it, a row shows who has it and takes the person to that item', async () => {
    const view = await visit(
      serving({
        projectDashboardItems: () =>
          Promise.resolve(
            pageOf([
              task(4, { assigneeId: IDS.alice, dueOn: daysAgo(3), status: 'İncelemede' }),
              task(5, { dueOn: null }),
            ]),
          ),
      }),
    );
    await person().click(
      within(part(view, '#w-week')).getByRole('button', { name: 'Alice: 2 overdue. Show them' }),
    );
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByRole('heading', { name: 'Alice: overdue items' })).toBeTruthy();
    expect(within(sheet).getByText('Across every project, longest first')).toBeTruthy();
    const row = within(sheet).getByRole('button', { name: /IZM-4/ });
    expect(row.textContent).toContain('3 days late');
    expect(row.textContent).toContain('İncelemede');
    // The undated one says so; the one with an owner draws her face.
    expect(within(sheet).getByRole('button', { name: /IZM-5/ }).textContent).toContain(
      dashboardEn['projects.dashboard.heat.noDate'],
    );
    expect(row.querySelector('[data-d="av"] [data-initials]')).not.toBeNull();
    await person().click(row);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${encodeURIComponent(id(1))}?item=${encodeURIComponent(id(104))}`,
    );
    expect(closed(view)).toBe(true);
  });

  test('a status’s list is counted by project, and a project chip narrows it and All brings the rest back', async () => {
    const view = await visit(
      serving({
        projectDashboardItems: () =>
          Promise.resolve(
            pageOf([
              task(1, { dueOn: daysAgo(-3) }),
              task(2, { projectId: id(2), key: 'WEB-2', title: 'Wireframes' }),
            ]),
          ),
      }),
    );
    await person().click(part(view, '#w-status [data-d="st-row"]'));
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByRole('heading', { name: 'To do: open items' })).toBeTruthy();
    expect(within(sheet).getByText('5 items across 2 projects')).toBeTruthy();
    const chips = within(sheet).getByRole('group', { name: 'Filter by project' });
    expect(within(chips).getByRole('button', { name: /^All/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await person().click(within(chips).getByRole('button', { name: /Website redesign/ }));
    expect(within(sheet).queryByText('Görev 1')).toBeNull();
    expect(within(sheet).getByText('Wireframes')).toBeTruthy();
    expect(
      within(chips)
        .getByRole('button', { name: /Website redesign/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await person().click(within(chips).getByRole('button', { name: /^All/ }));
    expect(within(sheet).getByText('Görev 1')).toBeTruthy();
    expect(within(sheet).getByText('Wireframes')).toBeTruthy();
  });

  test('a day of the calendar lists what is due then, in one project’s words', async () => {
    const view = await visit(
      serving({
        projectDashboardItems: () => Promise.resolve(pageOf([task(1, { dueOn: TODAY })])),
      }),
    );
    await person().click(
      within(part(view, '#w-heat')).getByRole('button', { name: /today: 2 items due$/ }),
    );
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByRole('heading', { name: /^Due \w{3}, / })).toBeTruthy();
    expect(within(sheet).getByText('2 items in 1 project')).toBeTruthy();
    expect(within(sheet).getByText('Görev 1')).toBeTruthy();
  });

  test('the dates of the next 7 days are rows that open their project, and a task not due today says its weekday', async () => {
    const view = await visit(
      serving({
        projectDashboard: () =>
          Promise.resolve(
            dashboardOf([
              counts(1, {
                due: [{ day: daysAgo(-2), count: 1 }],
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
              }),
              counts(2),
            ]),
          ),
        projectDashboardItems: () => Promise.resolve(pageOf([task(1, { dueOn: daysAgo(-2) })])),
      }),
    );
    await person().click(
      within(view.getByRole('group', { name: /Work numbers|İş sayıları/ })).getByRole('button', {
        name: /^Due in the next 7 days/,
      }),
    );
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByText(/^Due \w{3}, \w{3} \d+$/)).toBeTruthy();
    await person().click(within(sheet).getByRole('button', { name: /Kira ve tadilat/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(1))}`);
    expect(closed(view)).toBe(true);
  });

  test('the projects a week delivered: one the overview still holds opens, an archived one is told and cannot', async () => {
    const finish = (projectId: string): Partial<ProjectEvent> => ({
      projectId,
      kind: 'finished',
      fromHealth: 'on_track',
      toHealth: 'done',
      cause: 'items_done',
      occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
    });
    const view = await visit(
      serving({
        projectOverview: () =>
          Promise.resolve({
            rows: [
              rowAt(0),
              aRow(2, 'Website redesign', {
                health: 'done',
                reason: { code: 'all_done' },
                openItems: 0,
                doneItems: 3,
                finishedAt: `${daysAgo(1)}T09:00:00.000Z`,
              }),
            ],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
        projectEvents: () => Promise.resolve(emptyWeek([finish(id(2)), finish(id(9))])),
        projectDashboardItems: () => Promise.resolve(pageOf([])),
      }),
    );
    await person().click(
      within(view.getByRole('group', { name: /Work numbers|İş sayıları/ })).getByRole('button', {
        name: /^Finished, last 7 days/,
      }),
    );
    await settle();
    const sheet = sheetOf(view);
    const archived = within(sheet).getByText('Eski mağaza').closest('[data-d~="dproj"]');
    expect(archived?.tagName).toBe('DIV');
    await person().click(within(sheet).getByRole('button', { name: /Website redesign/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(2))}`);
    expect(closed(view)).toBe(true);
  });

  test('Done this month: a project finished on the 1st says so in the note, a stage closed opens its project, and an empty month says none yet', async () => {
    const first = '2026-12-01';
    setSystemTime(new Date(`${first}T12:00:00.000Z`));
    const closed = {
      id: id(50),
      number: 1,
      title: 'Kira ve tadilat',
      dueOn: null,
      closedOn: first,
      tasks: 2,
      doneTasks: 2,
      openTasks: 0,
    };
    const view = await visit(
      serving({
        projectDashboard: () =>
          Promise.resolve(dashboardOf([counts(1, { stages: [closed] }), counts(2)], first)),
      }),
    );
    await person().click(
      within(part(view, '#w-health')).getByRole('button', { name: /^Done this month/ }),
    );
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByText(dashboardEn['projects.dashboard.drill.noneYet'])).toBeTruthy();
    expect(within(sheet).getByText(/starts on the 1st, so on .* it holds only today/)).toBeTruthy();
    const stage = within(sheet).getByRole('button', { name: /Kira ve tadilat/ });
    expect(stage.textContent).toContain('Today');
    await person().click(stage);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(1))}`);
  });

  test('a list that cannot load says so and Retry asks again', async () => {
    let asked = 0;
    const view = await visit(
      serving({
        projectDashboardItems: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(new Error('down'))
            : Promise.resolve(pageOf([task(7, { dueOn: daysAgo(1) })]));
        },
      }),
    );
    await person().click(
      within(view.getByRole('group', { name: /Work numbers|İş sayıları/ })).getByRole('button', {
        name: /^Overdue items/,
      }),
    );
    await settle();
    const sheet = sheetOf(view);
    expect(within(sheet).getByText(/The list could not be loaded\./)).toBeTruthy();
    await person().click(within(sheet).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBe(2);
    expect(within(sheet).getByText('Görev 7')).toBeTruthy();
    expect(within(sheet).queryByText(/could not be loaded/)).toBeNull();
  });

  test('a long list is drawn as it is scrolled, said so, and reads the next page by itself as the end comes near', async () => {
    const afters: (string | undefined)[] = [];
    const many = Array.from({ length: 50 }, (_, index) => task(index + 1, { dueOn: daysAgo(1) }));
    const view = await visit(
      serving({
        projectDashboardItems: (_workspace, query) => {
          afters.push(query.after);
          return Promise.resolve(
            query.after === undefined
              ? pageOf(many, `-_${id(150)}`)
              : pageOf([task(51, { dueOn: daysAgo(1) })]),
          );
        },
      }),
    );
    await person().click(
      within(view.getByRole('group', { name: /Work numbers|İş sayıları/ })).getByRole('button', {
        name: /^Overdue items/,
      }),
    );
    await settle();
    const sheet = sheetOf(view);
    const list = within(sheet).getByRole('group', { name: 'Overdue items' });
    expect(within(list).getByText('Görev 1')).toBeTruthy();
    expect(within(list).queryByText('Görev 40')).toBeNull();
    // Scrolled down, the window moves with it: the rows near the end are drawn, the first ones are not.
    list.scrollTop = 56 * 48;
    fireEvent.scroll(list);
    await settle();
    expect(within(list).getByText('Görev 46')).toBeTruthy();
    expect(within(list).queryByText('Görev 1')).toBeNull();
    // Near the end the next page is read without a press.
    expect(afters).toEqual([undefined, `-_${id(150)}`]);
    expect(within(list).getByText('Görev 51')).toBeTruthy();
  });
});
