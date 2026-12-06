import { describe, expect, test } from 'bun:test';
import {
  AT_RISK_WINDOW_DAYS,
  daysBetween,
  isIsoDate,
  isOverdue,
  projectHealth,
  type ProjectFacts,
  type StageFacts,
} from './projects-health';

const TODAY = '2026-11-29';

/** A project's facts; its work is every item unless the test says which of them are tasks. */
const facts = (given: Partial<ProjectFacts> = {}): ProjectFacts => ({
  dueOn: null,
  items: 0,
  openItems: 0,
  openTaskDueDates: [],
  openStages: [],
  firstOpenTask: null,
  lastCompletedAt: null,
  ...given,
  tasks: given.tasks ?? given.items ?? 0,
  openTasks: given.openTasks ?? given.openItems ?? 0,
});

const stage = (given: Partial<StageFacts> & { readonly title: string }): StageFacts => ({
  id: `stage-${given.title}`,
  number: 1,
  dueOn: null,
  createdAt: '2026-11-01T09:00:00.000Z',
  openChildren: 0,
  ...given,
});

describe('late', () => {
  test('an open stage past its date makes the project late, by the days since it', () => {
    const trial = stage({ title: 'Trial', dueOn: '2026-11-21', openChildren: 2 });
    const health = projectHealth(facts({ items: 3, openItems: 3, openStages: [trial] }), TODAY);
    expect(health.health).toBe('late');
    expect(health.reason).toEqual({
      code: 'stage_overdue',
      stage: 'Trial',
      date: '2026-11-21',
      open: 2,
    });
    expect(health.date).toBe('2026-11-21');
    expect(health.daysOver).toBe(8);
  });

  test('the project’s own missed date wins over a stage still in the future', () => {
    const later = stage({ title: 'Handover', dueOn: '2026-12-13' });
    const health = projectHealth(
      facts({ dueOn: '2026-11-25', items: 1, openItems: 1, openStages: [later] }),
      TODAY,
    );
    expect(health.health).toBe('late');
    expect(health.reason).toEqual({ code: 'project_overdue', date: '2026-11-25' });
    expect(health.date).toBe('2026-11-25');
    expect(health.daysOver).toBe(4);
  });

  test('a missed date makes it late even with overdue tasks: late comes before at risk', () => {
    const trial = stage({ title: 'Trial', dueOn: '2026-11-21', openChildren: 2 });
    const health = projectHealth(
      facts({
        items: 3,
        openItems: 3,
        openTaskDueDates: [{ dueOn: '2026-11-20', count: 2 }],
        openStages: [trial],
      }),
      TODAY,
    );
    expect(health.health).toBe('late');
    expect(health.reason).toEqual({
      code: 'stage_overdue',
      stage: 'Trial',
      date: '2026-11-21',
      open: 2,
    });
    expect(health.overdueItems).toBe(2);
  });

  test('with two missed dates the earliest is the row’s date', () => {
    const plan = stage({ title: 'Plan', dueOn: '2026-11-20' });
    const health = projectHealth(
      facts({ dueOn: '2026-11-25', items: 1, openItems: 1, openStages: [plan] }),
      TODAY,
    );
    expect(health.reason).toEqual({
      code: 'stage_overdue',
      stage: 'Plan',
      date: '2026-11-20',
      open: 0,
    });
    expect(health.daysOver).toBe(9);
  });

  test('of two missed stages the earlier names the reason; a stage and the project missing one day name the stage', () => {
    const plan = stage({ title: 'Plan', dueOn: '2026-11-10' });
    const prepare = stage({ title: 'Prepare', dueOn: '2026-11-20' });
    const both = projectHealth(facts({ openStages: [prepare, plan] }), TODAY);
    expect(both.reason).toEqual({
      code: 'stage_overdue',
      stage: 'Plan',
      date: '2026-11-10',
      open: 0,
    });
    const sameDay = projectHealth(facts({ dueOn: '2026-11-20', openStages: [prepare] }), TODAY);
    expect(sameDay.reason).toEqual({
      code: 'stage_overdue',
      stage: 'Prepare',
      date: '2026-11-20',
      open: 0,
    });
  });
});

describe('at risk', () => {
  test('open tasks past their dates make it at risk, dated by the current stage', () => {
    const prepare = stage({ title: 'Prepare', dueOn: '2026-12-20', openChildren: 3 });
    const health = projectHealth(
      facts({
        items: 4,
        openItems: 4,
        openTaskDueDates: [{ dueOn: '2026-11-20', count: 3 }],
        openStages: [prepare],
        firstOpenTask: { title: 'Depo B sayım listesi', dueOn: '2026-11-20' },
      }),
      TODAY,
    );
    expect(health.health).toBe('at_risk');
    // The words name the item due first of those missed, and how many more there are.
    expect(health.reason).toEqual({
      code: 'items_overdue',
      count: 3,
      title: 'Depo B sayım listesi',
      date: '2026-11-20',
    });
    expect(health.date).toBe('2026-12-20');
    expect(health.daysOver).toBe(-21);
    expect(health.overdueItems).toBe(3);
  });

  test('a childless open stage inside the window is at risk, with nothing open in it', () => {
    const soon = stage({ title: 'Trial', dueOn: '2026-12-02' });
    const health = projectHealth(facts({ items: 1, openItems: 1, openStages: [soon] }), TODAY);
    expect(health.health).toBe('at_risk');
    expect(health.reason).toEqual({ code: 'stage_due_soon', stage: 'Trial', days: 3, open: 0 });
  });

  test('the window holds today and the seventh day, not the eighth', () => {
    const due = (dueOn: string): string =>
      projectHealth(
        facts({ items: 1, openItems: 1, openStages: [stage({ title: 'S', dueOn })] }),
        TODAY,
      ).health;
    expect(AT_RISK_WINDOW_DAYS).toBe(7);
    expect(due('2026-12-06')).toBe('at_risk');
    expect(due('2026-12-07')).toBe('on_track');
    const today = projectHealth(
      facts({ items: 1, openItems: 1, openStages: [stage({ title: 'S', dueOn: TODAY })] }),
      TODAY,
    );
    expect(today.health).toBe('at_risk');
    expect(today.reason).toEqual({ code: 'stage_due_soon', stage: 'S', days: 0, open: 0 });
  });

  test('with no dated open stage, the project’s own date inside the window counts its open items', () => {
    const health = projectHealth(facts({ dueOn: '2026-12-03', items: 5, openItems: 5 }), TODAY);
    expect(health.health).toBe('at_risk');
    expect(health.reason).toEqual({ code: 'project_due_soon', days: 4, open: 5 });
    expect(health.date).toBe('2026-12-03');
    expect(health.daysOver).toBe(-4);
  });

  test('the project’s own date of today is not missed yet: at risk with what is open, not late', () => {
    const health = projectHealth(facts({ dueOn: TODAY, items: 2, openItems: 2 }), TODAY);
    expect(health.health).toBe('at_risk');
    expect(health.reason).toEqual({ code: 'project_due_soon', days: 0, open: 2 });
    expect(health.daysOver).toBe(0);
  });

  test('the project’s date inside the window with nothing open is on track', () => {
    expect(projectHealth(facts({ dueOn: '2026-12-03' }), TODAY).health).toBe('on_track');
  });

  test('overdue tasks are named before a stage in the window', () => {
    const health = projectHealth(
      facts({
        items: 2,
        openItems: 2,
        openTaskDueDates: [{ dueOn: '2026-11-28', count: 1 }],
        openStages: [stage({ title: 'Trial', dueOn: '2026-12-01', openChildren: 1 })],
        firstOpenTask: { title: 'Kurulum', dueOn: '2026-11-28' },
      }),
      TODAY,
    );
    expect(health.reason).toEqual({
      code: 'items_overdue',
      count: 1,
      title: 'Kurulum',
      date: '2026-11-28',
    });
  });

  test('overdue items with no first item known are still at risk, dated by the counts, their title not known', () => {
    const health = projectHealth(
      facts({
        items: 2,
        openItems: 2,
        openTaskDueDates: [
          { dueOn: '2026-12-05', count: 1 },
          { dueOn: '2026-11-21', count: 2 },
        ],
      }),
      TODAY,
    );
    expect(health.reason).toEqual({
      code: 'items_overdue',
      count: 2,
      title: null,
      date: '2026-11-21',
    });
  });
});

describe('done and on track', () => {
  test('every item done is done, even past the project’s date, finished when its last item was', () => {
    const health = projectHealth(
      facts({
        dueOn: '2026-11-01',
        items: 4,
        openItems: 0,
        lastCompletedAt: '2026-11-24T16:05:00.000Z',
      }),
      TODAY,
    );
    expect(health.health).toBe('done');
    expect(health.reason).toEqual({ code: 'all_done' });
    expect(health.daysOver).toBeNull();
    expect(health.finishedAt).toBe('2026-11-24T16:05:00.000Z');
  });

  test('a project with an open item is not finished, whenever its other items were', () => {
    const health = projectHealth(
      facts({ items: 4, openItems: 1, lastCompletedAt: '2026-11-24T16:05:00.000Z' }),
      TODAY,
    );
    expect(health.finishedAt).toBeNull();
  });

  test('a project with nothing in it and no dates is on track, with no date', () => {
    const health = projectHealth(facts(), TODAY);
    expect(health).toEqual({
      health: 'on_track',
      reason: null,
      currentStage: null,
      date: null,
      daysOver: null,
      openItems: 0,
      overdueItems: 0,
      finishedAt: null,
    });
  });

  test('an empty project past its own date is late: the order wins over done', () => {
    const health = projectHealth(facts({ dueOn: '2026-11-28' }), TODAY);
    expect(health.health).toBe('late');
    expect(health.reason).toEqual({ code: 'project_overdue', date: '2026-11-28' });
  });

  test('on track is dated by the current stage, as days left', () => {
    const health = projectHealth(
      facts({
        items: 1,
        openItems: 1,
        openStages: [stage({ title: 'Plan', dueOn: '2026-12-13' })],
      }),
      TODAY,
    );
    expect(health.health).toBe('on_track');
    expect(health.date).toBe('2026-12-13');
    expect(health.daysOver).toBe(-14);
  });

  test('tasks due today or later, or done, are not overdue', () => {
    const health = projectHealth(
      facts({
        items: 2,
        openItems: 2,
        openTaskDueDates: [
          { dueOn: TODAY, count: 1 },
          { dueOn: '2027-01-01', count: 1 },
        ],
      }),
      TODAY,
    );
    expect(health.health).toBe('on_track');
    expect(health.overdueItems).toBe(0);
  });
});

describe('the current stage', () => {
  const early = stage({ title: 'Early', createdAt: '2026-11-02T09:00:00.000Z' });
  const late = stage({ title: 'Late', createdAt: '2026-11-03T09:00:00.000Z' });

  test('is the open stage due first', () => {
    const second = stage({ title: 'Second', dueOn: '2026-12-20' });
    const first = stage({ title: 'First', dueOn: '2026-12-10' });
    const health = projectHealth(facts({ openStages: [second, early, first] }), TODAY);
    expect(health.currentStage?.title).toBe('First');
  });

  test('stages made in one moment, as a template makes its own, are told apart by the order they were numbered in', () => {
    const made = '2026-11-01T09:00:00.000Z';
    const plan = stage({ title: 'Plan', number: 1, createdAt: made });
    const prepare = stage({ title: 'Prepare', number: 2, createdAt: made });
    const trial = stage({ title: 'Trial', number: 3, createdAt: made });
    for (const order of [
      [trial, prepare, plan],
      [prepare, plan, trial],
    ]) {
      expect(projectHealth(facts({ openStages: order }), TODAY).currentStage?.title).toBe('Plan');
    }
  });

  test('two due the same day are told apart by which was made first', () => {
    const a = stage({ title: 'A', dueOn: '2026-12-10', createdAt: '2026-11-05T09:00:00.000Z' });
    const b = stage({ title: 'B', dueOn: '2026-12-10', createdAt: '2026-11-04T09:00:00.000Z' });
    expect(projectHealth(facts({ openStages: [a, b] }), TODAY).currentStage?.title).toBe('B');
  });

  test('with no dated open stage it is the one made first', () => {
    expect(projectHealth(facts({ openStages: [late, early] }), TODAY).currentStage?.title).toBe(
      'Early',
    );
  });

  test('with no open stage there is none', () => {
    expect(projectHealth(facts({ items: 2, openItems: 1 }), TODAY).currentStage).toBeNull();
  });
});

describe('dates', () => {
  test('days are counted across a month end, a year end and a leap day', () => {
    expect(daysBetween('2026-11-30', '2026-12-01')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2028-02-29', '2028-02-28')).toBe(-1);
  });

  test('a date is four, two and two digits naming a real calendar day', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(isIsoDate('2026-1-1')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(isIsoDate('yesterday')).toBe(false);
  });

  test('an item is overdue when it is open and its date is before today', () => {
    expect(isOverdue({ state: 'open', dueOn: '2026-11-28' }, TODAY)).toBe(true);
    expect(isOverdue({ state: 'open', dueOn: TODAY }, TODAY)).toBe(false);
    expect(isOverdue({ state: 'done', dueOn: '2025-11-29' }, TODAY)).toBe(false);
    expect(isOverdue({ state: 'open', dueOn: null }, TODAY)).toBe(false);
  });
});

describe('what counts as work (one definition: tasks and sub-tasks, never a container)', () => {
  test('the open work said and counted is the open tasks, not the stages that hold them', () => {
    const health = projectHealth(
      facts({
        dueOn: '2026-12-03',
        items: 10,
        openItems: 6,
        tasks: 7,
        openTasks: 4,
        openStages: [stage({ title: 'Salon' }), stage({ title: 'Teslim' })],
      }),
      TODAY,
    );
    expect(health.openItems).toBe(4);
    expect(health.reason).toEqual({ code: 'project_due_soon', days: 4, open: 4 });
  });

  test('a project of stages with no task yet counts no work, and is not done', () => {
    const stages = ['Planlama', 'Hazırlık', 'Deneme', 'Onay', 'Teslim'].map((title) =>
      stage({ title }),
    );
    const health = projectHealth(
      facts({ items: 5, openItems: 5, tasks: 0, openTasks: 0, openStages: stages }),
      TODAY,
    );
    expect(health.health).toBe('on_track');
    expect(health.openItems).toBe(0);
  });

  test('every task done while a stage is open is not done: the gate is not passed', () => {
    const health = projectHealth(
      facts({
        items: 4,
        openItems: 1,
        tasks: 3,
        openTasks: 0,
        openStages: [stage({ title: 'Onay' })],
      }),
      TODAY,
    );
    expect(health.health).not.toBe('done');
    expect(health.openItems).toBe(0);
  });
});
