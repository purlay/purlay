/**
 * Needs attention, Stage progress and What changed through the screen: the worst projects first with the figure that says why, the
 * rest a press away, the stages of each project and where it stands, and the calm card with the way to the table.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type {
  MeResponse,
  ProjectDashboard,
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
  for (let turn = 0; turn < 12; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
  }
};

const id = (n: number): string =>
  `0199155c-${(0x7800 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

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
  totalItems: 4,
  doneItems: 1,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

const late = (n: number, name: string, daysOver: number): Row =>
  aRow(n, name, {
    health: 'late',
    reason: { code: 'project_overdue', date: daysAgo(daysOver) },
    dueOn: daysAgo(daysOver),
    date: daysAgo(daysOver),
    daysOver,
  });

const ROWS: readonly Row[] = [
  late(1, 'Proje A', 9),
  late(2, 'Proje B', 8),
  late(3, 'Proje C', 7),
  late(4, 'Proje D', 6),
  late(5, 'Proje E', 5),
  late(6, 'Proje F', 4),
  aRow(7, 'Proje G', {
    health: 'at_risk',
    reason: { code: 'stage_due_soon', stage: 'Açılış', days: 3, open: 2 },
    daysOver: -3,
    date: daysAgo(-3),
  }),
  aRow(8, 'Proje H', {
    health: 'at_risk',
    reason: { code: 'project_due_soon', days: 1, open: 2 },
    daysOver: -1,
    date: daysAgo(-1),
  }),
  aRow(9, 'Proje I', { stage: 'Plan', stageDueOn: daysAgo(-5) }),
];
// Proje A is in its second stage, which was due two days ago.
const A_STAGE: Row = { ...late(1, 'Proje A', 9), stage: 'Tadilat', stageDueOn: daysAgo(2) };

const stage = (
  n: number,
  title: string,
  dueOn: string | null,
  closedOn: string | null,
): ProjectDashboard['projects'][number]['stages'][number] => ({
  id: id(200 + n),
  number: n,
  title,
  dueOn,
  closedOn,
  tasks: 2,
  doneTasks: closedOn === null ? 0 : 2,
  openTasks: closedOn === null ? 2 : 0,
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

const DASHBOARD: ProjectDashboard = {
  today: TODAY,
  zone: 'UTC',
  window: { from: daysAgo(84), since: daysAgo(7), dueTo: TODAY },
  people: [],
  projects: ROWS.map((row, at) =>
    row.projectId === id(1)
      ? counts(1, {
          stages: [
            stage(1, 'Hazırlık', null, daysAgo(10)),
            stage(2, 'Tadilat', daysAgo(2), null),
            stage(3, 'Açılış', daysAgo(-9), null),
          ],
          next: {
            id: id(41),
            key: 'A-4',
            title: 'Tabela siparişi',
            assigneeId: null,
            dueOn: daysAgo(-3),
          },
        })
      : row.projectId === id(9)
        ? counts(9, { stages: [stage(1, 'Plan', daysAgo(-5), null)] })
        : counts(at + 1),
  ),
};

const noWeek: ProjectEventPage = {
  recordedSince: '2026-01-01T00:00:00.000Z',
  events: [],
  projects: [],
  people: [],
  nextCursor: null,
};

const serving = (rows: readonly Row[], api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve({ rows: [...rows], noProjectCount: 0, myOpenCount: 0 }),
    projectDashboard: () => Promise.resolve(DASHBOARD),
    projectEvents: () => Promise.resolve(noWeek),
    ...api,
  });

type Rendered = Awaited<ReturnType<typeof renderApp>>;

const visit = async (
  rows: readonly Row[] = [A_STAGE, ...ROWS.slice(1)],
  path = '/w/acme/projects',
  api: Partial<Api> = {},
): Promise<Rendered> => {
  const view = await renderApp(<Outlet />, { path, api: serving(rows, api) });
  await settle();
  return view;
};
type View = Awaited<ReturnType<typeof visit>>;

const part = (view: View, selector: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

describe('Needs attention', () => {
  test('the worst five lead with the figure that says why; the rest are a press away and a press brings them back', async () => {
    // The first draw of a workspace counts its figures up; the second shows them as they are.
    (await visit()).unmount();
    const view = await visit();
    const att = part(view, '#w-att');
    const names = (): string[] =>
      [...att.querySelectorAll('[data-d~="nm-btn"]')].map((each) => each.textContent);
    expect(names()).toHaveLength(5);
    const more = within(att).getByRole('button', { name: 'Show 3 more' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await person().click(more);
    expect(names()).toHaveLength(8);
    const fewer = within(att).getByRole('button', { name: 'Show the worst 5' });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    // At risk: the days left, in the singular for one.
    const figures = [...att.querySelectorAll('[data-d~="fig"]')].map((each) => each.textContent);
    expect(figures).toContain('3days left');
    expect(figures).toContain('1day left');
    expect(figures).toContain('9days late');
    await person().click(fewer);
    expect(names()).toHaveLength(5);
  });

  test('a project’s first task says who and when; the name opens the project; See all goes to the table', async () => {
    const view = await visit();
    const att = part(view, '#w-att');
    const start = within(att).getByRole('button', { name: /A-4 Tabela siparişi/ });
    expect(start.closest('[data-d="att-next"]')?.textContent).toMatch(/, due \w{3} \d+$/);
    await person().click(within(att).getByRole('button', { name: 'Proje A' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(1))}`);
    view.unmount();

    const again = await visit();
    await person().click(
      within(part(again, '#w-att')).getByRole('button', { name: 'See all in the table' }),
    );
    await settle();
    expect(again.world.history.stack.at(-1)).toContain('view=table');
  });

  test('under At risk only the footnote names the late projects the filter hides', async () => {
    const view = await visit(ROWS, '/w/acme/projects?health=at_risk');
    expect(part(view, '#w-att').textContent).toMatch(/Not listed: 6 late/);
    expect(within(part(view, '#w-att')).getByRole('button', { name: 'Proje G' })).toBeTruthy();
    expect(within(part(view, '#w-att')).queryByRole('button', { name: 'Proje A' })).toBeNull();
  });

  test('on a filter that leaves only calm projects, the card says they are in the table and Open the table goes there', async () => {
    const view = await visit(ROWS, '/w/acme/projects?health=on_track');
    const att = part(view, '#w-att');
    expect(
      within(att).getByRole('heading', { name: 'On track projects are in the table' }),
    ).toBeTruthy();
    expect(att.textContent).toContain(dashboardEn['projects.dashboard.att.calmFilteredBody']);
    await person().click(within(att).getByRole('button', { name: 'Open the table' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toContain('view=table');
    expect(view.world.history.stack.at(-1)).toContain('health=on_track');
  });
});

describe('Stage progress', () => {
  test('late and at-risk projects with stages first, where each stands, and Show all brings the on-track ones', async () => {
    const view = await visit();
    const widget = part(view, '#w-stage');
    const rows = (): string[] =>
      [...widget.querySelectorAll('[data-d="sp-row"]')].map(
        (each) => each.querySelector('[data-d="sp-name"]')?.textContent ?? '',
      );
    expect(rows()).toEqual(['Proje A']);
    const first = part(view, '#w-stage [data-d="sp-row"]');
    expect(within(first).getByRole('img', { name: 'Stage 2 of 3: Tadilat' })).toBeTruthy();
    // The current stage was due two days ago: said as past.
    expect(first.querySelector('[data-d="sp-cur"]')?.textContent).toMatch(
      /Tadilat.*Stage 2 of 3.*was due \w{3} \d+/,
    );
    const all = within(widget).getByRole('button', { name: 'Show all 2, with the 1 on track' });
    await person().click(all);
    expect(rows()).toEqual(['Proje A', 'Proje I']);
    const calm = widget.querySelectorAll('[data-d="sp-row"]')[1] as HTMLElement;
    expect(calm.querySelector('[data-d="sp-cur"]')?.textContent).toMatch(
      /Plan.*Stage 1 of 1.*due \w{3} \d+/,
    );
    expect(calm.querySelector('[data-d="sp-cur"]')?.textContent).not.toContain('was due');
    await person().click(
      within(widget).getByRole('button', { name: 'Show only late and at risk' }),
    );
    expect(rows()).toEqual(['Proje A']);
  });

  test('a project’s name opens it, and the projects with no stages are named and open too', async () => {
    const view = await visit();
    const widget = part(view, '#w-stage');
    await person().click(within(widget).getByRole('button', { name: 'Proje A' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(1))}`);
    view.unmount();

    const again = await visit();
    const none = part(again, '[data-d="sp-none"]');
    expect(none.textContent).toContain('Proje B');
    await person().click(within(none).getByRole('button', { name: 'Proje B' }));
    await settle();
    expect(again.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${encodeURIComponent(id(2))}`,
    );
  });
});

describe('What changed', () => {
  test('when the week cannot be read the card says so and no other number goes', async () => {
    const view = await visit(ROWS, '/w/acme/projects?review=1', {
      projectEvents: () => Promise.reject(new Error('down')),
    });
    const card = part(view, '#w-chg');
    expect(within(card).getByText(dashboardEn['projects.dashboard.ev.failed'])).toBeTruthy();
    expect(card.querySelector('[data-d~="chg-list"]')).toBeNull();
  });
});
