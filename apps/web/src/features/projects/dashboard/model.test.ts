import { describe, expect, test } from 'bun:test';
import type { DashboardProject, OverviewRow, ProjectDashboard } from '@purlay/types';
import {
  burnUp,
  busiestDay,
  drillByProject,
  healthRing,
  currentStageOf,
  dueEvents,
  finishedSince,
  groupOf,
  healthMoves,
  heatBins,
  heatCells,
  heatLevel,
  headCounts,
  horizonOf,
  attentionFigure,
  dueWithin,
  deliveredThisMonth,
  joinRows,
  kpis,
  narrowed,
  overdueByPerson,
  planChecks,
  scoped,
  stageSegments,
  stagesClosedSince,
  statusTotals,
  undatedByProject,
  type DashboardFilters,
  type DashRow,
} from './model';

/** Tuesday, as the design's own example. */
const TODAY = '2026-12-01';
const SINCE = '2026-11-24';
const dayOf = (instant: string): string => instant.slice(0, 10);
const ALL: DashboardFilters = { lead: null, type: null, health: null };

const row = (given: Partial<OverviewRow> & { readonly projectId: string }): OverviewRow => ({
  name: given.projectId,
  leadId: null,
  health: 'on_track',
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 0,
  overdueItems: 0,
  totalItems: 1,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

const counts = (
  given: Partial<DashboardProject> & { readonly projectId: string },
): DashboardProject => ({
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

const stage = (
  title: string,
  dueOn: string | null,
  closedOn: string | null = null,
  openTasks = 0,
): DashboardProject['stages'][number] => ({
  id: `stage-${title}`,
  number: 1,
  title,
  dueOn,
  closedOn,
  tasks: openTasks,
  doneTasks: 0,
  openTasks,
});

const ROWS: readonly OverviewRow[] = [
  row({
    projectId: 'izm',
    name: 'İzmir',
    leadId: 'ayse',
    health: 'late',
    reason: { code: 'stage_overdue', stage: 'Kira', date: '2026-11-21', open: 9 },
    stage: 'Kira',
    stageDueOn: '2026-11-21',
    dueOn: '2026-12-19',
    date: '2026-11-21',
    daysOver: 10,
    openItems: 6,
    overdueItems: 3,
    totalItems: 10,
    doneItems: 4,
  }),
  row({
    projectId: 'anf',
    name: 'Anadolu',
    leadId: 'can',
    health: 'late',
    reason: { code: 'project_overdue', date: '2026-11-30' },
    dueOn: '2026-11-30',
    date: '2026-11-30',
    daysOver: 1,
    openItems: 3,
    overdueItems: 1,
    totalItems: 8,
    doneItems: 5,
  }),
  row({
    projectId: 'ofs',
    name: 'Ofis',
    leadId: 'ayse',
    health: 'at_risk',
    reason: { code: 'stage_due_soon', stage: 'Taşınma', days: 3, open: 2 },
    stage: 'Taşınma',
    stageDueOn: '2026-12-04',
    dueOn: '2027-01-20',
    openItems: 2,
    totalItems: 5,
    doneItems: 3,
  }),
  row({ projectId: 'sum', name: 'Summit', totalItems: 0, containerItems: 0 }),
  row({
    projectId: 'kim',
    name: 'Kimlik',
    health: 'done',
    reason: { code: 'all_done' },
    totalItems: 6,
    doneItems: 6,
    finishedAt: '2026-11-28T10:00:00.000Z',
  }),
];

const DASHBOARD: ProjectDashboard = {
  today: TODAY,
  zone: 'Europe/Istanbul',
  window: { from: '2026-09-08', since: SINCE, dueTo: '2027-01-10' },
  people: [],
  projects: [
    counts({
      projectId: 'izm',
      templateName: 'Branch',
      finished: [
        { day: '2026-11-10', count: 1 },
        { day: '2026-11-24', count: 1 },
        { day: '2026-11-30', count: 1 },
      ],
      created: [{ day: '2026-11-25', count: 2 }],
      due: [
        { day: '2026-12-01', count: 2 },
        { day: '2026-12-04', count: 3 },
      ],
      noDue: 2,
      status: { todo: 3, doing: 2, review: 1 },
      overdue: [
        { assigneeId: 'mert', count: 2 },
        { assigneeId: null, count: 1 },
      ],
      stages: [
        stage('Yer', '2026-10-31', '2026-10-30'),
        stage('Kira', '2026-11-21', null, 5),
        stage('Açılış', '2026-12-25'),
      ],
      lateForStage: {
        count: 2,
        first: {
          id: 'x',
          key: 'IZM-9',
          title: 'Tabela',
          dueOn: '2026-12-08',
          stage: 'Kira',
          stageDueOn: '2026-11-21',
        },
      },
    }),
    counts({
      projectId: 'anf',
      finished: [{ day: '2026-11-27', count: 2 }],
      status: { todo: 2, doing: 1, review: 0 },
      overdue: [{ assigneeId: 'can', count: 1 }],
      due: [{ day: '2026-12-04', count: 1 }],
    }),
    counts({
      projectId: 'ofs',
      templateName: 'Office',
      status: { todo: 1, doing: 1, review: 0 },
      stages: [stage('Taşınma', '2026-12-04', null, 2)],
      due: [{ day: '2026-12-12', count: 9 }],
      noDue: 4,
    }),
    counts({ projectId: 'kim', finished: [{ day: '2026-11-28', count: 2 }] }),
  ],
};

const JOINED = joinRows(ROWS, DASHBOARD);

describe('filters', () => {
  test('lead and type narrow the projects; health narrows them again, no work yet apart from On track', () => {
    expect(scoped(JOINED, { ...ALL, lead: 'ayse' }).map(({ row }) => row.projectId)).toEqual([
      'izm',
      'ofs',
    ]);
    expect(scoped(JOINED, { ...ALL, type: 'Office' }).map(({ row }) => row.projectId)).toEqual([
      'ofs',
    ]);
    expect(narrowed(JOINED, { ...ALL, health: 'on_track' })).toEqual([]);
    expect(narrowed(JOINED, { ...ALL, health: 'empty' }).map(({ row }) => row.projectId)).toEqual([
      'sum',
    ]);
    expect(groupOf(ROWS[3] ?? ROWS[0]!)).toBe('empty');
  });

  test('one template is one Type, whatever language its projects were made in', () => {
    const both = joinRows(
      [row({ projectId: 'en' }), row({ projectId: 'tr' }), row({ projectId: 'own' })],
      {
        ...DASHBOARD,
        projects: [
          counts({
            projectId: 'en',
            templateName: 'Staged delivery',
            templateId: 'staged-delivery',
          }),
          counts({
            projectId: 'tr',
            templateName: 'Aşamalı teslim',
            templateId: 'staged-delivery',
          }),
          counts({ projectId: 'own', templateName: 'Branch' }),
        ],
      },
    );
    expect(
      scoped(both, { ...ALL, type: 'staged-delivery' }).map(({ row }) => row.projectId),
    ).toEqual(['en', 'tr']);
    expect(scoped(both, { ...ALL, type: 'Branch' }).map(({ row }) => row.projectId)).toEqual([
      'own',
    ]);
  });

  test('a project the dashboard has not read yet counts nothing, never fails', () => {
    expect(joinRows(ROWS, undefined)[0]?.counts.status).toEqual({ todo: 0, doing: 0, review: 0 });
  });
});

describe('the numbers agree', () => {
  test('the KPI strip: active, each health, done this month with the last one, overdue', () => {
    const numbers = kpis(JOINED, TODAY, dayOf);
    expect(numbers.active).toBe(4);
    expect(numbers.health).toEqual({ late: 2, at_risk: 1, on_track: 0, empty: 1, done: 1 });
    // Nov 28 is not December.
    expect(numbers.doneThisMonth).toBe(0);
    expect(kpis(JOINED, '2026-11-30', dayOf).lastDone).toEqual({
      name: 'Kimlik',
      day: '2026-11-28',
    });
    expect(numbers.overdue).toBe(4);
  });

  test('the health ring adds up to its centre, the Active tile, no work yet among its parts', () => {
    const ring = healthRing(JOINED);
    expect(ring.active).toBe(kpis(JOINED, TODAY, dayOf).active);
    expect(ring.parts.map((part) => [part.health, part.count])).toEqual([
      ['late', 2],
      ['at_risk', 1],
      ['on_track', 0],
      ['empty', 1],
    ]);
    expect(ring.parts.reduce((total, part) => total + part.count, 0)).toBe(ring.active);
    expect(ring.parts.reduce((total, part) => total + part.share, 0)).toBeCloseTo(1);
    // Done is beside the ring, never one of its parts.
    expect(ring.done).toBe(1);
    expect(healthRing([]).parts.every((part) => part.share === 0)).toBe(true);
  });

  test('the people rows add up to the Overdue tile, most first, nobody among them', () => {
    const people = overdueByPerson(JOINED, (id) => id ?? 'Nobody', new Intl.Collator('tr'));
    expect(people).toEqual([
      { assigneeId: 'mert', count: 2 },
      { assigneeId: 'can', count: 1 },
      { assigneeId: null, count: 1 },
    ]);
    expect(people.reduce((total, each) => total + each.count, 0)).toBe(
      kpis(JOINED, TODAY, dayOf).overdue,
    );
  });

  test('the status counts add up to the open work', () => {
    const totals = statusTotals(JOINED);
    expect(totals).toEqual({ todo: 6, doing: 4, review: 1 });
    expect(totals.todo + totals.doing + totals.review).toBe(
      ROWS.reduce((total, each) => total + each.openItems, 0),
    );
  });

  test('the burn-up ends at the rows’ done and total, and its last week is this week’s finished', () => {
    const burn = burnUp(JOINED, TODAY, 4);
    expect(burn.points.map((point) => point.day)).toEqual([
      '2026-11-10',
      '2026-11-17',
      '2026-11-24',
      '2026-12-01',
    ]);
    const last = burn.points.at(-1);
    expect(last).toMatchObject({ done: 18, scope: 29 });
    // Finished from Nov 24 on: 1 + 1 + 2 + 2 = 6.
    expect(finishedSince(JOINED, SINCE)).toBe(6);
    expect(last?.finished).toBe(6);
    // At the start of Nov 24: 18 less those 6; scope 29 less the 2 made on Nov 25.
    expect(burn.points[2]).toMatchObject({ done: 12, scope: 27, finished: 0 });
    // At the start of Nov 10: the one finished that day is not yet done.
    expect(burn.points[0]).toMatchObject({ done: 11, finished: null });
    expect(burn.points[1]?.finished).toBe(1);
    // The pace is the median of the last six weeks whatever the range drawn: 0, 0, 0, 1, 0, 6 finished.
    expect(burn.pace).toBe(0);
    expect(burn.horizon).toBe('2026-12-31');
    // Six of the seven finished in one week: a burst, not a pace, so nothing is projected, and the sentence names the week.
    expect(burn.projected).toBeNull();
    expect(burn.burst).toEqual({ week: '2026-11-24', share: 6 / 7 });
  });

  test('the pace does not change with the range drawn, and is projected when no week dominates', () => {
    const steady = joinRows(
      [row({ projectId: 'p', totalItems: 100, doneItems: 40, openItems: 60 })],
      {
        ...DASHBOARD,
        projects: [
          counts({
            projectId: 'p',
            finished: [
              { day: '2026-10-01', count: 30 },
              { day: '2026-11-05', count: 3 },
              { day: '2026-11-12', count: 2 },
              { day: '2026-11-19', count: 3 },
              { day: '2026-11-26', count: 2 },
            ],
          }),
        ],
      },
    );
    const paces = ([4, 8, 12] as const).map((weeks) => burnUp(steady, TODAY, weeks));
    // Six weeks: 0, 0, 3, 2, 3, 2 finished; their median is 2 (spec v1.6: the median, never moved by one big week).
    expect(paces.map((burn) => burn.pace)).toEqual([2, 2, 2]);
    expect(paces.map((burn) => burn.projected)).toEqual([
      Math.round(40 + (2 * 30) / 7),
      Math.round(40 + (2 * 30) / 7),
      Math.round(40 + (2 * 30) / 7),
    ]);
    expect(paces.map((burn) => burn.burst)).toEqual([null, null, null]);
  });

  test('the horizon is the quarter’s end, or the next when this one ends within a week', () => {
    expect(horizonOf('2026-12-01')).toBe('2026-12-31');
    expect(horizonOf('2026-12-28')).toBe('2027-03-31');
    expect(horizonOf('2026-04-02')).toBe('2026-06-30');
  });
});

describe('a drill list by project', () => {
  test('every kind counts each project from the answer, never from the rows a list has read', () => {
    expect(drillByProject(JOINED, { kind: 'status', status: 'todo' })).toEqual([
      ['izm', 3],
      ['anf', 2],
      ['ofs', 1],
    ]);
    expect(drillByProject(JOINED, { kind: 'overdue' })).toEqual([
      ['izm', 3],
      ['anf', 1],
    ]);
    expect(drillByProject(JOINED, { kind: 'person', person: null })).toEqual([['izm', 1]]);
    expect(drillByProject(JOINED, { kind: 'no_due' })).toEqual([
      ['ofs', 4],
      ['izm', 2],
    ]);
    expect(drillByProject(JOINED, { kind: 'due', due: '2026-12-04' })).toEqual([
      ['izm', 3],
      ['anf', 1],
    ]);
  });

  test('Finished and Due in 7 days count what the hero counts, project by project', () => {
    const finished = drillByProject(JOINED, { kind: 'finished', since: SINCE });
    // İzmir's Nov 10 is before the week; Nov 24 is its first day.
    expect(finished).toEqual([
      ['izm', 2],
      ['anf', 2],
      ['kim', 2],
    ]);
    expect(finished.reduce((total, [, count]) => total + count, 0)).toBe(
      finishedSince(JOINED, SINCE),
    );
    const due = drillByProject(JOINED, { kind: 'due7', today: TODAY });
    // Ofis's Dec 12 is past the seventh day, Dec 7.
    expect(due).toEqual([
      ['izm', 5],
      ['anf', 1],
    ]);
    expect(due.reduce((total, [, count]) => total + count, 0)).toBe(dueWithin(JOINED, TODAY, 7));
    expect(drillByProject(JOINED, { kind: 'month' })).toEqual([]);
  });
});

describe('done this month', () => {
  test('the projects finished since the 1st on the viewer’s day, newest first, late by the one rule; the legend counts the list', () => {
    const late = joinRows(
      [
        ...ROWS,
        row({
          projectId: 'bro',
          name: 'Broşür',
          leadId: 'elif',
          health: 'done',
          reason: { code: 'all_done' },
          dueOn: '2026-11-26',
          totalItems: 14,
          doneItems: 14,
          finishedAt: '2026-11-30T08:00:00.000Z',
        }),
      ],
      DASHBOARD,
    );
    expect(deliveredThisMonth(late, '2026-11-30', dayOf)).toEqual([
      {
        projectId: 'bro',
        name: 'Broşür',
        day: '2026-11-30',
        dueOn: '2026-11-26',
        lateDays: 4,
        items: 14,
        leadId: 'elif',
      },
      {
        projectId: 'kim',
        name: 'Kimlik',
        day: '2026-11-28',
        dueOn: null,
        lateDays: null,
        items: 6,
        leadId: null,
      },
    ]);
    expect(kpis(late, '2026-11-30', dayOf).doneThisMonth).toBe(2);
    expect(deliveredThisMonth(late, TODAY, dayOf)).toEqual([]);
  });
});

describe('the due calendar', () => {
  test('six weeks from Monday, past days empty, today and weekends marked, counts by day', () => {
    const cells = heatCells(JOINED, TODAY);
    expect(cells).toHaveLength(42);
    expect(cells[0]).toMatchObject({ day: '2026-11-30', past: true, count: 0 });
    // The window's busiest day holds 9, so the bins are 1, 2, 3, 5 (a log scale of its own maximum).
    expect(cells[1]).toMatchObject({ day: '2026-12-01', today: true, count: 2, level: 2 });
    expect(cells[4]).toMatchObject({ day: '2026-12-04', count: 4, level: 4 });
    expect(cells[5]?.weekend).toBe(true);
    expect(cells.at(-1)?.day).toBe('2027-01-10');
    expect(busiestDay(cells)?.day).toBe('2026-12-12');
  });

  test('bins scale to the window’s own busiest day, so a quiet window and a bulk week both use every shade', () => {
    expect(heatBins([0, 1, 3, 5])).toEqual([1, 2, 3, 4]);
    expect(heatBins([0, 9])).toEqual([1, 2, 3, 5]);
    // The design's one bulk week: only the days near its peak reach the darkest step.
    const bulk = [
      1, 1, 2, 1, 2, 26, 48, 53, 53, 57, 59, 57, 30, 8, 2, 0, 1, 0, 3, 1, 0, 2, 0, 1, 4, 0, 0, 1, 2,
      0, 0, 0, 1, 0, 0, 2, 1, 0, 0, 1, 0,
    ];
    const bins = heatBins(bulk);
    expect(bins).toEqual([2, 5, 11, 26]);
    expect(bulk.filter((count) => heatLevel(count, bins) === 5)).toHaveLength(7);
    expect([0, 1, 2, 3, 5, 6, 11, 12, 26, 27].map((count) => heatLevel(count, bins))).toEqual([
      0, 1, 1, 2, 2, 3, 3, 4, 4, 5,
    ]);
    // Bins always rise, even when the scale would repeat a step.
    expect(heatBins([7])).toEqual([1, 2, 3, 4]);
  });
});

describe('dates and changes', () => {
  test('due events: the overdue first, then by day, within the range; a done project has none', () => {
    const events = dueEvents(JOINED, TODAY, 14);
    expect(events.map((event) => [event.projectId, event.kind, event.day, event.overdue])).toEqual([
      ['izm', 'stage', '2026-11-21', true],
      ['anf', 'project', '2026-11-30', true],
      ['ofs', 'stage', '2026-12-04', false],
    ]);
    expect(dueEvents(JOINED, TODAY, 30).some((event) => event.label === 'Açılış')).toBe(true);
  });

  test('moves the dates show: became late within the week, finished within the week', () => {
    // Ofis's stage, due in 3 days, came within the 7-day window on Nov 27 (spec v1.6: at-risk moves the dates explain).
    expect(healthMoves(JOINED, TODAY, SINCE, dayOf)).toEqual([
      { projectId: 'anf', kind: 'late', day: '2026-12-01' },
      { projectId: 'kim', kind: 'done', day: '2026-11-28' },
      { projectId: 'ofs', kind: 'at_risk', day: '2026-11-27' },
    ]);
    // An item overdue since Nov 26 put its project at risk the day after; one overdue since long before is not a move.
    const overdue = (projectId: string, date: string): OverviewRow =>
      row({
        projectId,
        health: 'at_risk',
        reason: { code: 'items_overdue', count: 2, date, title: 'Sync' },
        overdueItems: 2,
      });
    expect(
      healthMoves(
        joinRows([overdue('mob', '2026-11-26'), overdue('old', '2026-10-01')], undefined),
        TODAY,
        SINCE,
        dayOf,
      ),
    ).toEqual([{ projectId: 'mob', kind: 'at_risk', day: '2026-11-27' }]);
  });

  test('a move is never dated before the project had work: a project made this week is at risk or late from its first task', () => {
    // Made on Nov 30 with two tasks, one due Nov 27: it could not be at risk on Nov 28, before it held the item.
    const made = (projectId: string, given: Partial<OverviewRow>): DashRow => ({
      row: row({ projectId, totalItems: 2, ...given }),
      counts: counts({ projectId, created: [{ day: '2026-11-30', count: 2 }] }),
    });
    expect(
      healthMoves(
        [
          made('new', {
            health: 'at_risk',
            reason: { code: 'items_overdue', count: 1, date: '2026-11-27', title: 'Kurulum' },
          }),
          made('lte', {
            health: 'late',
            reason: { code: 'project_overdue', date: '2026-11-25' },
            date: '2026-11-25',
          }),
        ],
        TODAY,
        SINCE,
        dayOf,
      ),
    ).toEqual([
      { projectId: 'new', kind: 'at_risk', day: '2026-11-30' },
      { projectId: 'lte', kind: 'late', day: '2026-11-30' },
    ]);
    // Work older than the history the counts hold (fewer made in the window than it has): its date stands as it was.
    expect(
      healthMoves(
        [
          {
            row: row({
              projectId: 'old',
              totalItems: 5,
              health: 'at_risk',
              reason: { code: 'items_overdue', count: 1, date: '2026-11-27', title: 'Kurulum' },
            }),
            counts: counts({ projectId: 'old', created: [{ day: '2026-11-30', count: 2 }] }),
          },
        ],
        TODAY,
        SINCE,
        dayOf,
      ),
    ).toEqual([{ projectId: 'old', kind: 'at_risk', day: '2026-11-28' }]);
  });

  test('stages closed since the week began', () => {
    expect(stagesClosedSince(JOINED, '2026-10-01')).toEqual([
      { projectId: 'izm', title: 'Yer', day: '2026-10-30' },
    ]);
    expect(stagesClosedSince(JOINED, SINCE)).toEqual([]);
  });
});

describe('plan checks and stages', () => {
  test('a stage after its project, a task after its stage, undated work by project', () => {
    expect(planChecks(JOINED)).toEqual([
      {
        projectId: 'izm',
        kind: 'stage_after_project',
        what: 'Açılış',
        whatDue: '2026-12-25',
        limit: '2026-12-19',
        more: 0,
      },
      {
        projectId: 'izm',
        kind: 'item_after_stage',
        what: 'IZM-9 Tabela',
        whatDue: '2026-12-08',
        limit: '2026-11-21',
        stage: 'Kira',
        more: 1,
      },
    ]);
    expect(undatedByProject(JOINED).map((each) => [each.projectId, each.count])).toEqual([
      ['ofs', 4],
      ['izm', 2],
    ]);
  });

  test('the current stage is the one the overview names; the rest are closed or to come', () => {
    const izm = JOINED[0];
    if (izm === undefined) throw new Error('no row');
    expect(currentStageOf(izm)).toMatchObject({ index: 1, of: 3 });
    expect(stageSegments(izm)).toEqual(['closed', 'current', 'to_come']);
  });
});

describe('the v1.6 overview', () => {
  const ring = (late: number, risk: number, on: number, empty: number): readonly DashRow[] =>
    joinRows(
      [
        ...Array.from({ length: late }, (_, index) =>
          row({ projectId: `l${String(index)}`, health: 'late', daysOver: 2 }),
        ),
        ...Array.from({ length: risk }, (_, index) =>
          row({ projectId: `r${String(index)}`, health: 'at_risk' }),
        ),
        ...Array.from({ length: on }, (_, index) => row({ projectId: `o${String(index)}` })),
        ...Array.from({ length: empty }, (_, index) =>
          row({ projectId: `e${String(index)}`, totalItems: 0 }),
        ),
      ],
      undefined,
    );

  test('the legend’s shares are whole percents that always add up to 100 (largest remainder)', () => {
    expect(healthRing(ring(3, 4, 9, 2)).parts.map((part) => part.percent)).toEqual([
      17, 22, 50, 11,
    ]);
    expect(healthRing(ring(1, 1, 1, 0)).parts.map((part) => part.percent)).toEqual([34, 33, 33, 0]);
    expect(healthRing([]).parts.map((part) => part.percent)).toEqual([0, 0, 0, 0]);
  });

  test('Needs attention’s number is always days: late, overdue since the oldest item, left; zero is today', () => {
    const [izm, anf, ofs] = ROWS;
    if (izm === undefined || anf === undefined || ofs === undefined) throw new Error('rows');
    expect(attentionFigure(izm, TODAY)).toEqual({ n: 10, unit: 'late' });
    expect(attentionFigure(anf, TODAY)).toEqual({ n: 1, unit: 'late' });
    expect(attentionFigure(ofs, TODAY)).toEqual({ n: 3, unit: 'left' });
    expect(
      attentionFigure(
        row({
          projectId: 'env',
          health: 'at_risk',
          reason: { code: 'items_overdue', count: 3, date: '2026-11-26', title: 'Depo B' },
        }),
        TODAY,
      ),
    ).toEqual({ n: 5, unit: 'overdue' });
    expect(
      attentionFigure(
        row({
          projectId: 'soon',
          health: 'at_risk',
          reason: { code: 'project_due_soon', days: 0, open: 4 },
        }),
        TODAY,
      ),
    ).toEqual({ n: 0, unit: 'today' });
    expect(attentionFigure(row({ projectId: 'calm' }), TODAY)).toBeNull();
  });

  test('due in the next seven days counts today and the six after it', () => {
    expect(dueWithin(JOINED, TODAY, 7)).toBe(6);
    expect(dueWithin(JOINED, TODAY, 14)).toBe(15);
  });

  test('the head counts what the filters show out of every active project', () => {
    expect(headCounts(JOINED, ALL)).toEqual({ shown: 4, all: 4 });
    expect(headCounts(JOINED, { ...ALL, lead: 'ayse', health: 'late' })).toEqual({
      shown: 1,
      all: 4,
    });
    expect(headCounts(JOINED, { ...ALL, health: 'done' })).toEqual({ shown: 1, all: 4 });
  });
});
