/**
 * What a change writes in a project's recorded week (D-375), as pure rules: the health line and its cause, the moved-date lines,
 * the day an instant falls on in a zone, and a project's health judged on a day.
 */
import { describe, expect, test } from 'bun:test';
import { NO_WORK_LEFT, type HealthReason, type ProjectFacts } from '@purlay/types';
import { dateLines, healthLine, judge, type EventLine, type Judged } from './health-lines';

const ITEM = '0199155c-a001-7b7f-8c11-2a4d3f9e1b70';
const STAGE = '0199155c-a002-7b7f-8c11-2a4d3f9e1b70';

const judged = (given: Partial<Judged>): Judged => ({
  health: 'on_track',
  reason: null,
  stageId: null,
  dueOn: null,
  ...given,
});

const itemDone = {
  kind: 'item',
  itemId: ITEM,
  number: 1,
  container: false,
  from: 'open',
  to: 'done',
} as const;

const facts = (given: Partial<ProjectFacts>): ProjectFacts => ({
  dueOn: null,
  items: 1,
  openItems: 1,
  tasks: 1,
  openTasks: 1,
  openTaskDueDates: [],
  openStages: [],
  firstOpenTask: null,
  lastCompletedAt: null,
  work: NO_WORK_LEFT,
  firstCrossProjectBlocker: null,
  blockedBy: [],
  ...given,
});

describe('a change of health', () => {
  test('a health that stayed, or moved between no work yet and on track, writes nothing', () => {
    expect(healthLine('late', judged({ health: 'late' }), itemDone)).toBeNull();
    expect(healthLine('empty', judged({ health: 'on_track' }), itemDone)).toBeNull();
    expect(healthLine('on_track', judged({ health: 'empty' }), itemDone)).toBeNull();
  });

  test('a worse health names the rule behind it and the stage it names', () => {
    expect(
      healthLine(
        'on_track',
        judged({
          health: 'at_risk',
          reason: { code: 'stage_due_soon', stage: 'Kurulum', days: 3, open: 2 },
          stageId: STAGE,
        }),
        { kind: 'date_check' },
      ),
    ).toEqual<EventLine>({
      kind: 'health_changed',
      fromHealth: 'on_track',
      toHealth: 'at_risk',
      cause: 'stage_window',
      causeRef: STAGE,
      fromDate: null,
      toDate: null,
    });
  });

  test('every rule behind a worse health has its cause, and one the week does not judge by has none', () => {
    const causes: readonly (readonly [HealthReason, EventLine['cause']])[] = [
      [{ code: 'stage_overdue', stage: 'Kurulum', date: '2026-11-01', open: 1 }, 'stage_overdue'],
      [{ code: 'project_overdue', date: '2026-11-01' }, 'project_overdue'],
      [{ code: 'items_overdue', count: 1, date: '2026-11-01', title: null }, 'item_overdue'],
      [{ code: 'stage_due_soon', stage: 'Kurulum', days: 3, open: 1 }, 'stage_window'],
      [{ code: 'project_due_soon', days: 3, open: 1 }, 'project_window'],
      [{ code: 'all_done' }, null],
    ];
    for (const [reason, cause] of causes)
      expect(
        healthLine('on_track', judged({ health: 'late', reason }), { kind: 'date_check' }),
      ).toMatchObject({ kind: 'health_changed', cause });
  });

  test('a better health names what cleared it: a stage closed, an item finished, a date moved', () => {
    expect(
      healthLine('late', judged({}), { ...itemDone, itemId: STAGE, container: true })?.cause,
    ).toBe('stage_closed');
    expect(healthLine('at_risk', judged({}), itemDone)).toMatchObject({
      cause: 'items_done',
      causeRef: ITEM,
    });
    expect(
      healthLine('late', judged({}), { kind: 'project_due', from: '2026-11-01', to: '2026-12-20' })
        ?.cause,
    ).toBe('due_moved');
  });

  test('a better health a moved date cleared names whose date it was; the two days are on the date’s own line, never twice', () => {
    const moved = {
      ...itemDone,
      from: 'open',
      to: 'open',
      due: { from: '2026-11-01', to: null },
    } as const;
    expect(healthLine('at_risk', judged({}), moved)).toEqual<EventLine>({
      kind: 'health_changed',
      fromHealth: 'at_risk',
      toHealth: 'on_track',
      cause: 'due_moved',
      causeRef: ITEM,
      fromDate: null,
      toDate: null,
    });
    expect(
      healthLine('late', judged({}), { ...moved, itemId: STAGE, container: true }),
    ).toMatchObject({ cause: 'due_moved', causeRef: STAGE, fromDate: null, toDate: null });
    expect(
      healthLine('late', judged({}), { kind: 'project_due', from: '2026-11-01', to: '2026-12-20' }),
    ).toMatchObject({ cause: 'due_moved', fromDate: null, toDate: null });
    // A worse health is said by its rule: the moved task's days are not the overdue item's.
    expect(
      healthLine(
        'on_track',
        judged({
          health: 'late',
          reason: { code: 'items_overdue', count: 1, date: '2026-11-01', title: null },
        }),
        { ...moved, due: { from: '2026-12-01', to: '2026-11-01' } },
      ),
    ).toMatchObject({ cause: 'item_overdue', fromDate: null, toDate: null });
  });

  test('a finish keeps the date it was due by; a reopen is said by what reopened it', () => {
    expect(
      healthLine('late', judged({ health: 'done', dueOn: '2026-11-26' }), itemDone),
    ).toMatchObject({
      kind: 'finished',
      toDate: '2026-11-26',
    });
    expect(
      healthLine(
        'done',
        judged({ health: 'late', reason: { code: 'project_overdue', date: '2026-11-26' } }),
        { ...itemDone, from: 'done', to: 'open' },
      ),
    ).toMatchObject({ kind: 'reopened', cause: 'item_reopened', causeRef: ITEM });
  });
});

describe('a moved date', () => {
  test('a project’s, a stage’s or a task’s due date moved is a line of its own; the same date again is none', () => {
    expect(dateLines({ kind: 'project_due', from: '2026-12-14', to: '2026-11-30' })).toEqual([
      {
        kind: 'due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        causeRef: null,
        fromDate: '2026-12-14',
        toDate: '2026-11-30',
      },
    ]);
    expect(dateLines({ kind: 'project_due', from: '2026-12-14', to: '2026-12-14' })).toEqual([]);
    expect(
      dateLines({
        ...itemDone,
        container: true,
        itemId: STAGE,
        due: { from: '2026-11-20', to: '2026-12-01' },
      }),
    ).toMatchObject([
      { kind: 'stage_due_moved', causeRef: STAGE, fromDate: '2026-11-20', toDate: '2026-12-01' },
    ]);
    expect(dateLines({ ...itemDone, due: { from: '2026-11-20', to: '2026-12-01' } })).toEqual([
      {
        kind: 'item_due_moved',
        fromHealth: null,
        toHealth: null,
        cause: null,
        causeRef: ITEM,
        fromDate: '2026-11-20',
        toDate: '2026-12-01',
      },
    ]);
    expect(dateLines({ ...itemDone, due: { from: null, to: null } })).toEqual([]);
  });

  test('a first date is set, not moved: no line, for a project, a stage or a task (r5 PM 1)', () => {
    expect(dateLines({ kind: 'project_due', from: null, to: '2026-12-10' })).toEqual([]);
    expect(
      dateLines({
        ...itemDone,
        container: true,
        itemId: STAGE,
        due: { from: null, to: '2026-12-10' },
      }),
    ).toEqual([]);
    expect(dateLines({ ...itemDone, due: { from: null, to: '2026-12-10' } })).toEqual([]);
  });

  test('a date cleared is still a move, to none', () => {
    expect(dateLines({ kind: 'project_due', from: '2026-12-10', to: null })).toMatchObject([
      { kind: 'due_moved', fromDate: '2026-12-10', toDate: null },
    ]);
    expect(dateLines({ ...itemDone, due: { from: '2026-12-10', to: null } })).toMatchObject([
      { kind: 'item_due_moved', causeRef: ITEM, fromDate: '2026-12-10', toDate: null },
    ]);
  });
});

describe('the day', () => {
  test('a project is judged on the day given: no work yet is told apart, a missed stage names its id', () => {
    expect(
      judge(facts({ items: 0, openItems: 0, tasks: 0, openTasks: 0 }), '2026-09-09').health,
    ).toBe('empty');
    const stage = {
      id: STAGE,
      number: 1,
      title: 'Kurulum',
      dueOn: '2026-09-08',
      createdAt: '2026-09-01T00:00:00.000Z',
      openChildren: 1,
      work: NO_WORK_LEFT,
    };
    expect(judge(facts({ openStages: [stage] }), '2026-09-09')).toMatchObject({
      health: 'late',
      stageId: STAGE,
    });
    expect(judge(facts({ openStages: [stage] }), '2026-09-08')).toMatchObject({
      health: 'at_risk',
      stageId: STAGE,
    });
  });
});
