/**
 * The Weekly review through the screen: the week's summary in the counts the recorded lines give, each late and at-risk project
 * with where to start, its meeting note and Discussed, the progress of the meeting, Copy summary, and the review with nothing
 * to decide.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type {
  MeResponse,
  ProjectDashboard,
  ProjectEvent,
  ProjectEventPage,
  ProjectOverview,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { dashboardEn } from '../../../i18n/catalogue/dashboard-en';
import { dashboardExportEn } from '../../../i18n/catalogue/dashboard-export-en';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { holdDay } from '../../../testing/hold-day';
import { IDS, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 12; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
  }
};

const id = (n: number): string =>
  `0199155c-${(0x7500 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);
const daysAgo = (n: number): string => {
  const at = new Date(`${TODAY}T00:00:00.000Z`);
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

const LATE = aRow(1, 'Yeni şube açılışı', {
  health: 'late',
  reason: { code: 'project_overdue', date: daysAgo(2) },
  dueOn: daysAgo(2),
  date: daysAgo(2),
  daysOver: 2,
  openItems: 5,
  overdueItems: 3,
  totalItems: 9,
  doneItems: 4,
});
const AT_RISK = aRow(2, 'Menü yenileme', {
  health: 'at_risk',
  reason: { code: 'project_due_soon', days: 0, open: 2 },
  dueOn: TODAY,
  date: TODAY,
  daysOver: 0,
});
const CALM = aRow(3, 'Website redesign', { leadId: IDS.bob });
const DELIVERED = aRow(4, 'Eski depo', {
  health: 'done',
  reason: { code: 'all_done' },
  openItems: 0,
  doneItems: 3,
  dueOn: daysAgo(5),
  finishedAt: `${daysAgo(1)}T09:00:00.000Z`,
});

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

const dashboardOf = (projects: ProjectDashboard['projects']): ProjectDashboard => ({
  today: TODAY,
  zone: 'UTC',
  window: { from: daysAgo(84), since: daysAgo(7), dueTo: TODAY },
  people: [],
  projects,
});

const DASHBOARD = dashboardOf([
  counts(1, {
    next: {
      id: id(41),
      key: 'IZM-4',
      title: 'Tabela siparişi',
      assigneeId: IDS.alice,
      dueOn: daysAgo(1),
    },
  }),
  counts(2, {
    next: { id: id(42), key: 'MNU-1', title: 'Fiyat listesi', assigneeId: null, dueOn: null },
  }),
  counts(3),
  counts(4),
]);

const line = (given: Partial<ProjectEvent>): Partial<ProjectEvent> => ({
  occurredAt: `${TODAY}T09:00:00.000Z`,
  ...given,
});

const WEEK: ProjectEventPage = {
  recordedSince: '2026-01-01T00:00:00.000Z',
  events: (
    [
      line({ projectId: id(1), toHealth: 'late', cause: 'project_overdue' }),
      line({ projectId: id(2), toHealth: 'at_risk', cause: 'project_window' }),
      line({
        projectId: id(3),
        fromHealth: 'at_risk',
        toHealth: 'on_track',
        cause: 'stage_closed',
      }),
      line({
        projectId: id(4),
        kind: 'finished',
        fromHealth: 'on_track',
        toHealth: 'done',
        cause: 'items_done',
        occurredAt: `${daysAgo(1)}T09:00:00.000Z`,
        toDate: daysAgo(5),
      }),
      line({
        projectId: id(1),
        kind: 'item_due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        fromDate: daysAgo(3),
        toDate: daysAgo(-3),
        subject: { id: id(41), deleted: false, number: 4, key: 'IZM-4', title: 'Tabela siparişi' },
        actorId: IDS.alice,
      }),
    ] as const
  ).map((given, index) => ({
    id: `0199155c-e${String(900 - index).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
    projectId: id(1),
    occurredAt: `${TODAY}T09:00:00.000Z`,
    kind: 'health_changed',
    fromHealth: 'on_track',
    toHealth: 'late',
    cause: null,
    subject: null,
    fromDate: null,
    toDate: null,
    actorId: null,
    ...given,
  })),
  projects: [LATE, AT_RISK, CALM, DELIVERED].map((row) => ({
    id: row.projectId,
    name: row.name,
    key: 'IZM',
    leadId: row.leadId,
    templateName: null,
    archived: false,
  })),
  people: [],
  nextCursor: null,
};

const serving = (rows: readonly Row[], api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve({ rows: [...rows], noProjectCount: 0, myOpenCount: 0 }),
    projectDashboard: () => Promise.resolve(DASHBOARD),
    projectEvents: () => Promise.resolve(WEEK),
    ...api,
  });

type Rendered = Awaited<ReturnType<typeof renderApp>>;

const review = async (
  rows: readonly Row[],
  path = '/w/acme/projects?review=1',
  api: Partial<Api> = {},
): Promise<Rendered> => {
  const view = await renderApp(<Outlet />, { path, api: serving(rows, api) });
  await settle();
  return view;
};
type View = Awaited<ReturnType<typeof review>>;

const part = (view: View, selector: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

const forgetReviewMarks = (): void => {
  for (const key of Object.keys(localStorage))
    if (key.startsWith('purlay.projects.review.')) localStorage.removeItem(key);
};
afterEach(forgetReviewMarks);

describe('the Weekly review', () => {
  test('the summary counts the week as recorded: what got late or at risk, what finished and how many late, the dates moved', async () => {
    const view = await review([LATE, AT_RISK, CALM, DELIVERED]);
    const summary = part(view, '[data-d="wr-sum"]');
    const said = summary.textContent;
    expect(said).toMatch(/1\s*became late/);
    expect(said).toMatch(/1\s*became at risk/);
    expect(said).toMatch(/1\s*back on track/);
    // Eski depo was finished after its date: one project finished, one of them late.
    expect(said).toMatch(/1\s*projects finished, 1 late/);
    // One moved date is said in the singular.
    expect(said).toMatch(/1\s*date moved/);
    expect(said).not.toMatch(/dates moved/);
    expect(said).toMatch(/3\s*items overdue/);
  });

  test('a project shows where to start, who has it and what is due, and the first task opens', async () => {
    const view = await review([LATE, AT_RISK, CALM, DELIVERED]);
    const list = within(part(view, '[data-d~="wr-list"]'));
    const start = list.getByRole('button', { name: /IZM-4 Tabela siparişi/ });
    // The one who has it by first name, and the day it has been overdue since.
    expect(start.closest('[data-d="att-next"]')?.textContent).toMatch(/, Alice, overdue since /);
    // An undated one with nobody says only that.
    expect(
      list.getByRole('button', { name: /MNU-1 Fiyat listesi/ }).closest('[data-d="att-next"]')
        ?.textContent,
    ).toMatch(/no date$/);
    await person().click(start);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${encodeURIComponent(id(1))}?item=${encodeURIComponent(id(41))}`,
    );
  });

  test('a project’s name opens the project', async () => {
    const view = await review([LATE, AT_RISK, CALM, DELIVERED]);
    await person().click(
      within(part(view, '[data-d~="wr-list"]')).getByRole('button', { name: 'Menü yenileme' }),
    );
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(2))}`);
  });

  test('Discussed marks a project and the meeting’s progress follows; pressed again it is unmarked', async () => {
    const view = await review([LATE, AT_RISK, CALM, DELIVERED]);
    const bar = part(view, '[data-d="wr-bar"]');
    expect(bar.textContent).toContain('0 of 2 discussed');
    const [first] = within(part(view, '[data-d~="wr-list"]')).getAllByRole('checkbox', {
      name: 'Discussed',
    });
    if (first === undefined) throw new Error('no Discussed');
    await person().click(first);
    expect(first.getAttribute('aria-checked')).toBe('true');
    expect(bar.textContent).toContain('1 of 2 discussed');
    expect(first.closest('li')?.getAttribute('data-d')).toContain('discussed');
    // It is kept on this device for this person.
    expect(
      Object.keys(localStorage).some(
        (key) => key.endsWith('.discussed') && (localStorage.getItem(key) ?? '').includes(id(1)),
      ),
    ).toBe(true);
    await person().click(first);
    expect(first.getAttribute('aria-checked')).toBe('false');
    expect(bar.textContent).toContain('0 of 2 discussed');
  });

  test('Copy summary puts the week on the clipboard and says it was copied', async () => {
    const user = person();
    const view = await review([LATE, AT_RISK, CALM, DELIVERED]);
    await user.click(
      within(part(view, '[data-d="wr-bar"]')).getByRole('button', { name: 'Copy summary' }),
    );
    await settle();
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain('Yeni şube açılışı');
    expect(copied).toContain('Menü yenileme');
    expect(view.getByText(dashboardExportEn['projects.dashboard.xd.copied'])).toBeTruthy();
  });

  test('with nothing late or at risk the review says so, and says which words fit under a filter', async () => {
    const all = await review([CALM, DELIVERED]);
    expect(
      all.getByRole('heading', { name: dashboardEn['projects.dashboard.review.emptyTitle'] }),
    ).toBeTruthy();
    expect(all.getByText(dashboardEn['projects.dashboard.review.emptyBodyAll'])).toBeTruthy();
    expect(part(all, '[data-d="wr-bar"]').textContent).toContain('0 of 0 discussed');
    all.unmount();

    const filtered = await review([CALM, DELIVERED], '/w/acme/projects?review=1&health=on_track');
    expect(filtered.getByText(dashboardEn['projects.dashboard.review.emptyBody'])).toBeTruthy();
    expect(filtered.queryByText(dashboardEn['projects.dashboard.review.emptyBodyAll'])).toBeNull();
  });
});
