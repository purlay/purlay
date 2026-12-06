/**
 * The recorded week as the dashboard reads it (dashboard v1.7 §1.1, D-375): each line grouped by what it says, kept under the
 * Lead and Type filters, put on the reader's day, a late finish counted by the one rule, and a week that began before the log
 * said to be recorded in part.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectEvent, ProjectEventPage, ProjectEventPageReceived } from '@purlay/types';
import type { DashboardProject, OverviewRow } from '@purlay/types';
import {
  WEEK_PAGES_MAX,
  changeCounts,
  changesOf,
  deliveredOf,
  recordedFrom,
  wholeWeek,
} from './changes';
import type { DashRow } from './model';

const PROJECT = '0199155c-a001-7b7f-8c11-2a4d3f9e1b70';
const OTHER = '0199155c-a002-7b7f-8c11-2a4d3f9e1b70';
const LEAD = '0199155c-a003-7b7f-8c11-2a4d3f9e1b70';
const dayOf = (instant: string): string => instant.slice(0, 10);

const line = (n: number, given: Partial<ProjectEvent>): ProjectEvent => ({
  id: `0199155c-b${String(n).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
  projectId: PROJECT,
  occurredAt: '2026-12-01T09:00:00.000Z',
  kind: 'health_changed',
  fromHealth: 'on_track',
  toHealth: 'late',
  cause: 'project_overdue',
  subject: null,
  fromDate: null,
  toDate: null,
  actorId: null,
  ...given,
});

const page = (events: readonly ProjectEvent[]): ProjectEventPage => ({
  recordedSince: '2026-11-01T00:00:00.000Z',
  events: [...events],
  projects: [
    {
      id: PROJECT,
      name: 'Kurulum',
      key: 'KUR',
      leadId: LEAD,
      templateName: 'Product',
      archived: false,
    },
    { id: OTHER, name: 'Eski', key: 'ESK', leadId: null, templateName: null, archived: true },
  ],
  people: [],
  nextCursor: null,
});

const ALL = { lead: null, type: null } as const;

describe('the recorded week', () => {
  test('each line is told by what it says: worse, back on track, finished, a date moved; an archive is not a change of the week', () => {
    const changes = changesOf(
      page([
        line(6, { kind: 'archived', fromHealth: null, toHealth: null, cause: null }),
        line(5, {
          kind: 'due_moved',
          fromHealth: null,
          toHealth: null,
          cause: null,
          fromDate: '2026-12-14',
          toDate: '2026-11-30',
        }),
        line(4, {
          kind: 'finished',
          fromHealth: 'late',
          toHealth: 'done',
          cause: 'items_done',
          toDate: '2026-11-26',
        }),
        line(3, { fromHealth: 'late', toHealth: 'on_track', cause: 'stage_closed' }),
        line(2, { fromHealth: 'at_risk', toHealth: 'late' }),
        line(1, {
          kind: 'reopened',
          fromHealth: 'done',
          toHealth: 'at_risk',
          cause: 'item_reopened',
        }),
      ]),
      ALL,
      () => null,
      dayOf,
    );
    expect(changes.map((change) => change.group)).toEqual([
      'date',
      'fin',
      'better',
      'worse',
      'worse',
    ]);
    expect(changeCounts(changes)).toEqual({ worse: 2, better: 1, fin: 1, date: 1 });
  });

  test('a finish after its due date counts its days late on the reader’s day; one on time has none', () => {
    const [late, onTime] = changesOf(
      page([
        line(2, {
          kind: 'finished',
          toHealth: 'done',
          occurredAt: '2026-11-30T22:30:00.000Z',
          toDate: '2026-11-26',
        }),
        line(1, { kind: 'finished', toHealth: 'done', toDate: '2026-12-04' }),
      ]),
      ALL,
      () => null,
      // The reader is three hours ahead: 22:30 on Nov 30 is Dec 1 for them.
      (instant) => (instant.startsWith('2026-11-30T22') ? '2026-12-01' : instant.slice(0, 10)),
    );
    expect(late?.day).toBe('2026-12-01');
    expect(late?.lateDays).toBe(5);
    expect(onTime?.lateDays).toBeNull();
  });

  test('the Lead and Type filters keep a project’s lines, an archived one’s by what its line says of it', () => {
    const events = [line(2, { projectId: OTHER }), line(1, {})];
    const typeOf = (projectId: string): string | null => (projectId === PROJECT ? 'staged' : null);
    expect(changesOf(page(events), { lead: LEAD, type: null }, typeOf, dayOf)).toHaveLength(1);
    expect(changesOf(page(events), { lead: null, type: 'staged' }, typeOf, dayOf)).toHaveLength(1);
    expect(changesOf(page(events), { lead: null, type: 'Product' }, typeOf, dayOf)).toHaveLength(0);
    expect(
      changesOf(page(events), ALL, typeOf, dayOf).map((change) => change.project.archived),
    ).toEqual([true, false]);
  });

  test('a week that began before the log is recorded from the log’s first day; one inside it is whole', () => {
    expect(
      recordedFrom({ ...page([]), recordedSince: '2026-11-30T08:00:00.000Z' }, '2026-11-25', dayOf),
    ).toBe('2026-11-30');
    expect(recordedFrom(page([]), '2026-11-25', dayOf)).toBeNull();
  });
});

describe('the projects delivered in the week', () => {
  const finish = (n: number, given: Partial<ProjectEvent>): ProjectEvent =>
    line(n, {
      kind: 'finished',
      fromHealth: 'on_track',
      toHealth: 'done',
      cause: 'items_done',
      ...given,
    });
  const known = (health: OverviewRow['health']): readonly DashRow[] => [
    {
      row: {
        projectId: PROJECT,
        name: 'Kurulum',
        leadId: LEAD,
        health,
        reason: null,
        stage: null,
        stageDueOn: null,
        dueOn: '2026-11-26',
        date: null,
        daysOver: null,
        openItems: 0,
        overdueItems: 0,
        totalItems: 14,
        doneItems: 14,
        containerItems: 0,
        finishedAt: '2026-11-30T08:00:00.000Z',
      },
      counts: {
        projectId: PROJECT,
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
      } satisfies DashboardProject,
    },
  ];
  const week = changesOf(
    page([
      finish(3, { occurredAt: '2026-11-30T08:00:00.000Z', toDate: '2026-11-26' }),
      line(2, { kind: 'reopened', fromHealth: 'done', toHealth: 'on_track', cause: null }),
      finish(1, { occurredAt: '2026-11-28T08:00:00.000Z', toDate: '2026-11-26' }),
      finish(0, { projectId: OTHER, occurredAt: '2026-11-27T08:00:00.000Z', toDate: null }),
    ]),
    ALL,
    () => null,
    dayOf,
  );

  test('one row a project, its newest finish, on time or days late; an archived one without its item count', () => {
    expect(deliveredOf(week, known('done'), null)).toEqual([
      {
        projectId: PROJECT,
        name: 'Kurulum',
        day: '2026-11-30',
        dueOn: '2026-11-26',
        lateDays: 4,
        items: 14,
        leadId: LEAD,
      },
      {
        projectId: OTHER,
        name: 'Eski',
        day: '2026-11-27',
        dueOn: null,
        lateDays: null,
        items: null,
        leadId: null,
      },
    ]);
  });

  test('the health filter keeps a project whose health now is the one filtered, so the count and the list agree', () => {
    expect(deliveredOf(week, known('done'), 'done').map((each) => each.projectId)).toEqual([
      PROJECT,
    ]);
    expect(deliveredOf(week, known('done'), 'at_risk')).toEqual([]);
  });

  test('a project reopened since its finish is not delivered, as Done this month says: the one rule is "done now"', () => {
    const reopened = changesOf(
      page([
        line(2, {
          kind: 'reopened',
          occurredAt: '2026-12-01T10:00:00.000Z',
          fromHealth: 'done',
          toHealth: 'on_track',
          cause: null,
        }),
        finish(1, { occurredAt: '2026-12-01T09:00:00.000Z', toDate: '2026-11-26' }),
      ]),
      ALL,
      () => null,
      dayOf,
    );
    expect(deliveredOf(reopened, known('on_track'), null)).toEqual([]);
    expect(deliveredOf(reopened, known('at_risk'), 'at_risk')).toEqual([]);
    expect(deliveredOf(week, known('at_risk'), null).map((each) => each.projectId)).toEqual([
      OTHER,
    ]);
  });

  test('an archived project, whose health the overview no longer holds, is delivered only if no reopen came after its finish', () => {
    const archived = changesOf(
      page([
        line(2, {
          projectId: OTHER,
          kind: 'reopened',
          occurredAt: '2026-12-01T10:00:00.000Z',
          fromHealth: 'done',
          toHealth: 'on_track',
          cause: null,
        }),
        finish(1, { projectId: OTHER, occurredAt: '2026-12-01T09:00:00.000Z', toDate: null }),
      ]),
      ALL,
      () => null,
      dayOf,
    );
    expect(deliveredOf(archived, [], null)).toEqual([]);
  });
});

describe('the whole week', () => {
  test('follows the cursor until the last page, joining the lines in order and naming each project and person once', async () => {
    const asked: (string | undefined)[] = [];
    const first = { ...page([line(3, {}), line(2, {})]), nextCursor: line(2, {}).id };
    const second = {
      ...page([line(1, { kind: 'item_due_moved', cause: null })]),
      nextCursor: null,
    };
    const whole = await wholeWeek((before) => {
      asked.push(before);
      return Promise.resolve(before === undefined ? first : second);
    });
    expect(asked).toEqual([undefined, line(2, {}).id]);
    expect(whole.events.map((event) => event.id)).toEqual([3, 2, 1].map((n) => line(n, {}).id));
    expect(whole.projects.map((project) => project.id)).toEqual([PROJECT, OTHER]);
    expect(whole.nextCursor).toBeNull();
    expect(whole.recordedSince).toBe(first.recordedSince);
  });

  test('a week of one page is asked once', async () => {
    let asked = 0;
    const one = page([line(1, {})]);
    expect(
      await wholeWeek(() => {
        asked += 1;
        return Promise.resolve(one);
      }),
    ).toEqual(one);
    expect(asked).toBe(1);
  });

  test('a line of a kind this client does not know is passed over, and the rest of the week is read', async () => {
    const future = { ...line(2, {}), kind: 'future_kind' };
    const whole = await wholeWeek(() =>
      Promise.resolve({ ...page([line(3, {})]), events: [line(3, {}), future, line(1, {})] }),
    );
    expect(whole.events.map((event) => event.id)).toEqual([line(3, {}).id, line(1, {}).id]);
  });

  test('a page of lines it does not know does not end the walk: the older pages are still read', async () => {
    const unknown = { ...page([]), events: [{ ...line(2, {}), kind: 'future_kind' }] };
    const pages = new Map<string | undefined, ProjectEventPageReceived>([
      [undefined, { ...unknown, nextCursor: line(2, {}).id }],
      [line(2, {}).id, page([line(1, {})])],
    ]);
    const whole = await wholeWeek((before) => Promise.resolve(pages.get(before) ?? page([])));
    expect(whole.events.map((event) => event.id)).toEqual([line(1, {}).id]);
  });

  test('a cursor that comes back is refused, never walked for ever', async () => {
    const looping = { ...page([line(1, {})]), nextCursor: line(1, {}).id };
    let asked = 0;
    const walk = wholeWeek(() => {
      asked += 1;
      return Promise.resolve(looping);
    });
    expect(
      await walk.then(
        () => 'read',
        () => 'refused',
      ),
    ).toBe('refused');
    expect(asked).toBe(2);
  });

  test('a week past the most pages a week can hold is refused, not cut short in silence', async () => {
    let asked = 0;
    const walk = wholeWeek(() => {
      asked += 1;
      return Promise.resolve({ ...page([line(asked, {})]), nextCursor: line(asked, {}).id });
    });
    expect(
      await walk.then(
        () => 'read',
        () => 'refused',
      ),
    ).toBe('refused');
    expect(asked).toBe(WEEK_PAGES_MAX);
  });
});
