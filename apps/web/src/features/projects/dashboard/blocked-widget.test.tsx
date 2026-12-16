/**
 * Blocked work through the screen: the task due first in each project comes first, the undated after the dated, and the task
 * opens from the card and from the list of every blocked task.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type {
  DashboardItemPage,
  MeResponse,
  ProjectDashboard,
  ProjectOverview,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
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
  `0199155c-${(0x7700 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);
const daysAgo = (n: number): string => {
  const at = new Date(`${TODAY}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() - n);
  return at.toISOString().slice(0, 10);
};

const NAMES = ['Alfa', 'Beta', 'Gama', 'Delta'] as const;

const ROWS: ProjectOverview['rows'] = NAMES.map((name, at) => ({
  projectId: id(at + 1),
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
}));

/** Four projects each holding blocked work: due in 1 day, no date, 4 days ago, and 4 days ago again (a tie). */
const DUES: readonly (string | null)[] = [daysAgo(-1), null, daysAgo(4), daysAgo(4)];

const DASHBOARD: ProjectDashboard = {
  today: TODAY,
  zone: 'UTC',
  window: { from: daysAgo(84), since: daysAgo(7), dueTo: TODAY },
  people: [],
  projects: ROWS.map((row, at) => ({
    projectId: row.projectId,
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
    blocked: {
      count: 1,
      first: {
        id: id(50 + at),
        key: `K-${String(at + 1)}`,
        title: `Engelli ${NAMES[at] ?? ''}`,
        dueOn: DUES[at] ?? null,
        blocker: { id: id(70 + at), key: null, title: 'Bekleyen iş' },
      },
    },
  })),
};

const blockedPage: DashboardItemPage = {
  data: [
    {
      id: id(80),
      projectId: id(1),
      key: 'K-9',
      title: 'Listedeki iş',
      assigneeId: null,
      status: 'To do',
      kind: 'todo',
      dueOn: daysAgo(1),
      completedOn: null,
    },
  ],
  nextCursor: null,
  people: [],
  blocked: { [id(80)]: { count: 1, first: { id: id(81), key: null, title: 'Engel' } } },
};

type Rendered = Awaited<ReturnType<typeof renderApp>>;

const visit = async (rows: ProjectOverview['rows'] = ROWS): Promise<Rendered> => {
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/projects',
    api: aSignedInApi({
      me: (): Promise<MeResponse> =>
        Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
      projectOverview: () =>
        Promise.resolve({ rows: [...rows], noProjectCount: 0, myOpenCount: 0 }),
      projectDashboard: () => Promise.resolve(DASHBOARD),
      projectDashboardItems: () => Promise.resolve(blockedPage),
    }),
  });
  await settle();
  return view;
};

const widgetOf = (view: Awaited<ReturnType<typeof visit>>): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>('#w-blocked');
  if (found === null) throw new Error('no Blocked work');
  return found;
};

describe('Blocked work', () => {
  test('the one due first leads, the undated come last, and a task opens from the card', async () => {
    const view = await visit();
    const widget = widgetOf(view);
    const dueFirst = [...widget.querySelectorAll('ul')].at(-1);
    const keys = [...(dueFirst?.querySelectorAll('button') ?? [])].map(
      (button) => /K-\d/.exec(button.textContent)?.[0],
    );
    // Four days late twice (by project order), then in a day, then no date.
    expect(keys).toEqual(['K-3', 'K-4', 'K-1', 'K-2']);
    await person().click(within(widget).getByRole('button', { name: /Engelli Gama/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${encodeURIComponent(id(3))}?item=${encodeURIComponent(id(52))}`,
    );
  });

  test('a task is followed down its chain to what holds it, when it waits through others (plan G5.4)', async () => {
    // Gama's blocked task waits on its blocker, which waits on another, which waits on a late item of another project.
    const chained = ROWS.map((row, at) =>
      at !== 2
        ? row
        : {
            ...row,
            cause: {
              item: { id: id(52), title: 'Engelli Gama' },
              blocker: {
                id: id(90),
                title: 'Tedarikçi onayı',
                projectId: id(91),
                projectName: 'Satın alma',
                projectArchived: false,
                dueOn: daysAgo(6),
              },
              via: 2,
              daysLate: 6,
            },
          },
    );
    const widget = widgetOf(await visit(chained));
    const gama = within(widget).getByRole('button', { name: /Engelli Gama/ });
    const chain = gama.querySelector('[data-chain]');
    expect(chain?.textContent).toBe(
      'Waiting on Tedarikçi onayı (Satın alma), 6 days late, via 2 more',
    );
    expect(chain?.className ?? '').toContain('text-ink-tertiary');
    // The others wait on their blocker alone: nothing more is said.
    expect(
      within(widget)
        .getByRole('button', { name: /Engelli Alfa/ })
        .querySelector('[data-chain]'),
    ).toBeNull();
  });

  test('a task of the list of every blocked task opens it', async () => {
    const view = await visit();
    const widget = widgetOf(view);
    await person().click(within(widget).getByRole('button', { name: /Show every blocked task/ }));
    await settle();
    const list = within(widget).getByRole('list', { name: 'Every blocked task' });
    await person().click(within(list).getByRole('button', { name: /Listedeki iş/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${encodeURIComponent(id(1))}?item=${encodeURIComponent(id(80))}`,
    );
  });
});
