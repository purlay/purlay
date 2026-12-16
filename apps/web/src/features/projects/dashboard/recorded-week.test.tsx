/**
 * The week's recorded lines through the screen (the Weekly review lists every one): what caused each, in words, named by the item
 * or stage it was about; a moved date's two days and who moved it; an archived project's line; and a line that opens its project.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type {
  MeResponse,
  ProjectDashboard,
  ProjectEvent,
  ProjectEventPage,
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
  `0199155c-${(0x7600 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);
const daysAgo = (n: number): string => {
  const at = new Date(`${TODAY}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() - n);
  return at.toISOString().slice(0, 10);
};

const ROW: ProjectOverview['rows'][number] = {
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
};

const DASHBOARD: ProjectDashboard = {
  today: TODAY,
  zone: 'UTC',
  window: { from: daysAgo(84), since: daysAgo(7), dueTo: TODAY },
  people: [],
  projects: [
    {
      projectId: id(1),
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
    },
  ],
};

const subject = (
  key: string | null,
  title: string,
  number: number | null = 1,
): NonNullable<ProjectEvent['subject']> => ({
  id: id(60),
  deleted: false,
  number,
  ...(key === null ? {} : { key }),
  title,
});

/** The week's lines, newest first, one project each unless told; the archived project is id(5). */
const weekOf = (lines: readonly Partial<ProjectEvent>[]): ProjectEventPage => ({
  recordedSince: '2026-01-01T00:00:00.000Z',
  events: lines.map((given, index) => ({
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
  projects: [
    {
      id: id(1),
      name: ROW.name,
      key: 'IZM',
      leadId: IDS.alice,
      templateName: null,
      archived: false,
    },
    {
      id: id(5),
      name: 'Eski şube',
      key: 'ESK',
      leadId: IDS.alice,
      templateName: null,
      archived: true,
    },
  ],
  people: [],
  nextCursor: null,
});

type Rendered = Awaited<ReturnType<typeof renderApp>>;

const review = async (lines: readonly Partial<ProjectEvent>[]): Promise<Rendered> => {
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/projects?review=1',
    api: aSignedInApi({
      me: (): Promise<MeResponse> =>
        Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
      projectOverview: () => Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: 0 }),
      projectDashboard: () => Promise.resolve(DASHBOARD),
      projectEvents: () => Promise.resolve(weekOf(lines)),
    }),
  });
  await settle();
  return view;
};

const listOf = (view: Rendered): HTMLElement => {
  const list = view.container.querySelector<HTMLElement>('[data-d~="chg-list"]');
  if (list === null) throw new Error('no change list');
  return list;
};

/** The lines of the review's Changes card, each the words of its second row. */
const wordsOf = (view: Awaited<ReturnType<typeof review>>): string[] => {
  const list = view.container.querySelector<HTMLElement>('[data-d~="chg-list"]');
  if (list === null) throw new Error('no change list');
  return [...list.querySelectorAll('[data-d~="wk-ch"]')].map(
    (each) => each.querySelector('[data-d="t2"]')?.textContent ?? '',
  );
};

describe('the lines of the recorded week', () => {
  test('each cause is said in words, naming the stage or item it was about', async () => {
    const view = await review([
      { cause: 'stage_overdue', subject: subject('IZM-2', 'Kira', 2) },
      { cause: 'stage_window', subject: subject('IZM-2', 'Kira', 2) },
      { toHealth: 'at_risk', cause: 'item_reopened', subject: subject('IZM-7', 'Menü') },
      {
        fromHealth: 'late',
        toHealth: 'on_track',
        cause: 'items_done',
        subject: subject('IZM-8', 'Rapor'),
      },
      { cause: 'item_overdue', subject: subject(null, 'Taslak', null) },
      { cause: 'item_overdue' },
      { fromHealth: 'late', toHealth: 'empty', cause: 'no_items' },
    ]);
    const lines = wordsOf(view);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain('Stage Kira passed its date');
    expect(lines[1]).toContain('Stage Kira came within 7 days');
    expect(lines[2]).toContain('IZM-7 Menü was reopened');
    expect(lines[3]).toContain('IZM-8 Rapor was finished');
    // An item with no key and no number is named by its title alone, never by a made-up key.
    expect(lines[4]).toContain('Taslak passed its date');
    expect(lines[4]).not.toMatch(/IZM-\d+ Taslak/);
    expect(lines[5]).toContain('An item passed its date');
    expect(lines[6]).toContain('No work is left in it');
  });

  test('a stage cause with no stage named is said without it, and a date that moved with no one named says by no one', async () => {
    const view = await review([
      { toHealth: 'at_risk', cause: 'stage_window' },
      { fromHealth: 'late', toHealth: 'on_track', cause: 'due_moved' },
      { fromHealth: 'late', toHealth: 'on_track', cause: 'stage_closed' },
      { fromHealth: 'late', toHealth: 'on_track', cause: 'items_done' },
      { toHealth: 'at_risk', cause: 'item_reopened' },
    ]);
    const lines = wordsOf(view);
    expect(lines[0]).toMatch(/^Became at risk\.$/);
    expect(lines[1]).toMatch(/^Back on track\. Its due date moved$/);
    expect(lines[1]).not.toContain(', by');
    expect(lines[2]).toMatch(/^Back on track\.$/);
    expect(lines[3]).toMatch(/^Back on track\.$/);
    expect(lines[4]).toMatch(/^Became at risk\.$/);
  });

  test('a moved date says its two days and who moved it, or "none" for a day it did not have, and the daily check moves no one', async () => {
    const view = await review([
      {
        kind: 'due_moved',
        fromHealth: null,
        toHealth: null,
        fromDate: null,
        toDate: daysAgo(-4),
        actorId: IDS.alice,
      },
      {
        kind: 'due_moved',
        fromHealth: null,
        toHealth: null,
        fromDate: daysAgo(3),
        toDate: null,
      },
    ]);
    const [withActor, withoutActor] = wordsOf(view);
    expect(withActor).toMatch(/^Due date moved\. from none → to \w{3} \d+, by Alice\.$/);
    expect(withoutActor).toMatch(/^Due date moved\. from \w{3} \d+ → to none\.$/);
  });

  test('a line of an archived project says so, and a line opens the project it is about', async () => {
    const view = await review([
      { projectId: id(5), toHealth: 'late', cause: 'project_overdue' },
      { projectId: id(1), toHealth: 'at_risk', cause: 'project_window' },
    ]);
    const list = within(listOf(view));
    const archived = list.getByRole('button', { name: /Eski şube/ });
    expect(archived.textContent).toContain('archived');
    expect(list.getByRole('button', { name: /Yeni şube açılışı/ }).textContent).not.toContain(
      'archived',
    );
    await person().click(list.getByRole('button', { name: /Yeni şube açılışı/ }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${encodeURIComponent(id(1))}`);
  });
});
