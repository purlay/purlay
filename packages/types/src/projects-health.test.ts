import { describe, expect, test } from 'bun:test';
import {
  AT_RISK_WINDOW_DAYS,
  daysBetween,
  isIsoDate,
  isOverdue,
  projectHealth,
  workingDays,
  workLeft,
  WORKDAY_MINUTES,
  NO_WORK_LEFT,
  type BlockedChain,
  type BlockerStep,
  type ProjectFacts,
  type StageFacts,
  type WorkLeft,
  type WorkNode,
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
  work: NO_WORK_LEFT,
  crossProjectBlockerDueDates: [],
  firstCrossProjectBlocker: null,
  blockedBy: [],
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
  work: NO_WORK_LEFT,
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
      cause: null,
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

/** A step of a blocker chain: an item of another project unless the test names one. */
const step = (given: Partial<BlockerStep> & { readonly title: string }): BlockerStep => ({
  id: `item-${given.title}`,
  projectId: 'other',
  projectName: 'Security review',
  projectArchived: false,
  dueOn: null,
  ...given,
});

const chain = (
  item: { readonly title: string; readonly dueOn?: string | null },
  ...steps: BlockerStep[]
): BlockedChain => ({
  item: { id: `item-${item.title}`, title: item.title, dueOn: item.dueOn ?? null },
  steps,
});

/** An open project with open work, dated far ahead so no date rule fires. */
const open = (given: Partial<ProjectFacts> = {}): ProjectFacts =>
  facts({ dueOn: '2027-06-01', items: 2, openItems: 2, ...given });

describe('blocked by a late item of another project (design §6.15)', () => {
  const credentials = step({ title: 'API credentials', dueOn: '2026-11-24' });

  test('an open item blocked by an overdue item of another project makes it at risk, naming both, the project and the days', () => {
    const health = projectHealth(
      open({
        crossProjectBlockerDueDates: [{ dueOn: '2026-11-24', count: 1 }],
        firstCrossProjectBlocker: {
          item: { id: 'item-Data import', title: 'Data import' },
          blocker: credentials,
        },
      }),
      TODAY,
    );
    expect(health.health).toBe('at_risk');
    expect(health.reason).toEqual({
      code: 'blocked_by_late',
      item: 'Data import',
      blocker: 'API credentials',
      project: 'Security review',
      archived: false,
      days: 5,
    });
  });

  test('an overdue blocker in the same project is not this rule: it is an overdue item, and items_overdue fires first, with the chain as its cause', () => {
    const same = step({
      title: 'Survey',
      projectId: 'mine',
      projectName: 'Mine',
      dueOn: '2026-11-20',
    });
    const health = projectHealth(
      open({
        openTaskDueDates: [{ dueOn: '2026-11-20', count: 1 }],
        firstOpenTask: { title: 'Survey', dueOn: '2026-11-20' },
        blockedBy: [chain({ title: 'Install' }, same)],
      }),
      TODAY,
    );
    expect(health.reason?.code).toBe('items_overdue');
    expect(health.cause).toEqual({
      item: { id: 'item-Install', title: 'Install' },
      blocker: same,
      via: 0,
      daysLate: 9,
    });
  });

  test('a blocker in no project, and one in an archived project, count and are named so', () => {
    const loose = step({
      title: 'Insurance',
      projectId: null,
      projectName: null,
      dueOn: '2026-11-28',
    });
    expect(
      projectHealth(
        open({
          crossProjectBlockerDueDates: [{ dueOn: '2026-11-28', count: 1 }],
          firstCrossProjectBlocker: { item: { id: 'a', title: 'Fit-out' }, blocker: loose },
        }),
        TODAY,
      ).reason,
    ).toEqual({
      code: 'blocked_by_late',
      item: 'Fit-out',
      blocker: 'Insurance',
      project: null,
      archived: false,
      days: 1,
    });
    const shelved = step({
      title: 'Permit',
      projectName: 'Iğdır',
      projectArchived: true,
      dueOn: '2026-11-27',
    });
    expect(
      projectHealth(
        open({
          crossProjectBlockerDueDates: [{ dueOn: '2026-11-27', count: 2 }],
          firstCrossProjectBlocker: { item: { id: 'a', title: 'Fit-out' }, blocker: shelved },
        }),
        TODAY,
      ).reason,
    ).toMatchObject({ code: 'blocked_by_late', project: 'Iğdır', archived: true, days: 2 });
  });

  test('a cross-project blocker due today or later is not late', () => {
    const health = projectHealth(
      open({
        crossProjectBlockerDueDates: [{ dueOn: TODAY, count: 3 }],
        firstCrossProjectBlocker: {
          item: { id: 'a', title: 'Fit-out' },
          blocker: step({ title: 'Permit', dueOn: TODAY }),
        },
      }),
      TODAY,
    );
    expect(health.health).toBe('on_track');
  });

  test('thirty blocked items, the overdue cross-project one past the twenty chains read, still read blocked_by_late: the rule reads the complete count', () => {
    const chains = Array.from({ length: 20 }, (_, n) =>
      chain(
        { title: `Item ${String(n)}` },
        step({ title: `Later ${String(n)}`, dueOn: '2027-01-01' }),
      ),
    );
    const health = projectHealth(
      open({
        crossProjectBlockerDueDates: [
          { dueOn: '2026-11-20', count: 1 },
          { dueOn: '2027-01-01', count: 29 },
        ],
        firstCrossProjectBlocker: {
          item: { id: 'item-29', title: 'Item 29' },
          blocker: step({ title: 'Customs', dueOn: '2026-11-20' }),
        },
        blockedBy: chains,
      }),
      TODAY,
    );
    expect(health.reason).toMatchObject({ code: 'blocked_by_late', blocker: 'Customs', days: 9 });
  });

  test('a missed date still makes it late, and an overdue task of its own still comes first', () => {
    const blocked = {
      crossProjectBlockerDueDates: [{ dueOn: '2026-11-24', count: 1 }],
      firstCrossProjectBlocker: { item: { id: 'a', title: 'Data import' }, blocker: credentials },
    };
    expect(projectHealth(open({ ...blocked, dueOn: '2026-11-28' }), TODAY).health).toBe('late');
    expect(
      projectHealth(
        open({ ...blocked, openTaskDueDates: [{ dueOn: '2026-11-28', count: 1 }] }),
        TODAY,
      ).reason?.code,
    ).toBe('items_overdue');
  });
});

describe('short of time (design §6.15)', () => {
  const work = (remainingMinutes: number, people = 1, unestimatedOpen = 0): WorkLeft => ({
    remainingMinutes,
    estimatedOpen: 3,
    unestimatedOpen,
    peopleWithWork: people,
  });

  test('62 h for one person with five working days left in the current stage is short of time, the hours said', () => {
    // Sunday the 29th to Friday the 4th: Monday to Friday, five days.
    const beta = stage({
      title: 'Beta',
      dueOn: '2026-12-04',
      openChildren: 4,
      work: work(62 * 60, 1, 4),
    });
    const health = projectHealth(open({ openStages: [beta] }), TODAY);
    expect(health.health).toBe('at_risk');
    expect(health.reason).toEqual({
      code: 'short_of_time',
      scope: 'stage',
      stage: 'Beta',
      needMinutes: 62 * 60,
      haveMinutes: 5 * WORKDAY_MINUTES,
      unestimated: 4,
    });
    expect(health.date).toBe('2026-12-04');
  });

  test('two people have twice the time: 62 h in five days for two is enough', () => {
    const beta = stage({ title: 'Beta', dueOn: '2026-12-04', work: work(62 * 60, 2) });
    expect(projectHealth(open({ openStages: [beta] }), TODAY).reason?.code).toBe('stage_due_soon');
  });

  test('with no dated stage the project is the scope, by its own date', () => {
    const health = projectHealth(open({ dueOn: '2026-12-18', work: work(200 * 60) }), TODAY);
    expect(health.reason).toEqual({
      code: 'short_of_time',
      scope: 'project',
      stage: null,
      needMinutes: 200 * 60,
      haveMinutes: 15 * WORKDAY_MINUTES,
      unestimated: 0,
    });
  });

  test('a guess never convicts: however short, it is at risk, never late', () => {
    const health = projectHealth(open({ dueOn: '2026-11-30', work: work(999 * 60) }), TODAY);
    expect(health.health).toBe('at_risk');
    expect(health.reason?.code).toBe('short_of_time');
  });

  test('with no estimate in scope the rule does not apply: unestimated work is never counted as none', () => {
    const health = projectHealth(
      open({
        dueOn: '2026-12-04',
        work: { remainingMinutes: 0, estimatedOpen: 0, unestimatedOpen: 9, peopleWithWork: 1 },
      }),
      TODAY,
    );
    expect(health.reason?.code).toBe('project_due_soon');
  });

  test('comes after a late blocker, and before a date due soon', () => {
    const beta = stage({ title: 'Beta', dueOn: '2026-12-04', work: work(62 * 60) });
    expect(
      projectHealth(
        open({
          openStages: [beta],
          crossProjectBlockerDueDates: [{ dueOn: '2026-11-24', count: 1 }],
          firstCrossProjectBlocker: {
            item: { id: 'a', title: 'Data import' },
            blocker: step({ title: 'API credentials', dueOn: '2026-11-24' }),
          },
        }),
        TODAY,
      ).reason?.code,
    ).toBe('blocked_by_late');
    expect(projectHealth(open({ openStages: [beta] }), TODAY).reason?.code).toBe('short_of_time');
  });
});

describe('working days', () => {
  test('Monday to Friday from today to the date, both counted; none before today', () => {
    expect(workingDays('2026-11-29', '2026-12-04')).toBe(5);
    expect(workingDays('2026-11-30', '2026-11-30')).toBe(1);
    expect(workingDays('2026-12-05', '2026-12-06')).toBe(0);
    expect(workingDays('2026-11-30', '2026-12-13')).toBe(10);
    expect(workingDays('2026-12-04', '2026-12-03')).toBe(0);
    expect(workingDays('2026-12-28', '2027-01-08')).toBe(10);
  });
});

describe('the work left (design §6.14’s rule)', () => {
  const node = (given: Partial<WorkNode> & { readonly id: string }): WorkNode => ({
    parentId: null,
    container: false,
    state: 'open',
    estimateMinutes: null,
    remainingMinutes: null,
    assigneeId: null,
    ...given,
  });

  test('a parent’s own estimate is never added to its leaves’: a 40 h task over 38 h of sub-tasks has 38 h left', () => {
    expect(
      workLeft([
        node({ id: 'task', estimateMinutes: 40 * 60 }),
        node({ id: 'a', parentId: 'task', estimateMinutes: 20 * 60 }),
        node({ id: 'b', parentId: 'task', estimateMinutes: 18 * 60 }),
      ]),
    ).toEqual({
      remainingMinutes: 38 * 60,
      estimatedOpen: 2,
      unestimatedOpen: 0,
      peopleWithWork: 1,
    });
  });

  test('a parent whose sub-tasks have no estimate counts its own, and covers them', () => {
    expect(
      workLeft([
        node({ id: 'task', estimateMinutes: 10 * 60 }),
        node({ id: 'a', parentId: 'task' }),
        node({ id: 'b', parentId: 'task' }),
      ]),
    ).toEqual({
      remainingMinutes: 10 * 60,
      estimatedOpen: 1,
      unestimatedOpen: 0,
      peopleWithWork: 1,
    });
  });

  test('unestimated leaves are counted as unestimated, never as zero work; a set remaining wins over the estimate', () => {
    expect(
      workLeft([
        node({ id: 'task' }),
        node({ id: 'a', parentId: 'task', estimateMinutes: 600, remainingMinutes: 90 }),
        node({ id: 'b', parentId: 'task' }),
        node({ id: 'c' }),
      ]),
    ).toEqual({ remainingMinutes: 90, estimatedOpen: 1, unestimatedOpen: 2, peopleWithWork: 1 });
  });

  test('done work leaves nothing, a stage’s own estimate is never work, and people are the distinct assignees with time left', () => {
    expect(
      workLeft([
        node({ id: 'stage', container: true, estimateMinutes: 99 * 60 }),
        node({ id: 'a', parentId: 'stage', estimateMinutes: 60, assigneeId: 'ada' }),
        node({ id: 'b', parentId: 'stage', estimateMinutes: 60, assigneeId: 'bo' }),
        node({ id: 'c', parentId: 'stage', estimateMinutes: 60, assigneeId: 'bo' }),
        node({
          id: 'd',
          parentId: 'stage',
          estimateMinutes: 600,
          state: 'done',
          assigneeId: 'cy',
        }),
        node({ id: 'e', parentId: 'stage', remainingMinutes: 0, assigneeId: 'dee' }),
      ]),
    ).toEqual({ remainingMinutes: 180, estimatedOpen: 4, unestimatedOpen: 0, peopleWithWork: 2 });
  });

  test('a done sub-task with an estimate makes its parent bottom-up: the parent’s own guess no longer counts', () => {
    expect(
      workLeft([
        node({ id: 'task', estimateMinutes: 600 }),
        node({ id: 'a', parentId: 'task', estimateMinutes: 60, state: 'done' }),
        node({ id: 'b', parentId: 'task', estimateMinutes: 120 }),
      ]).remainingMinutes,
    ).toBe(120);
  });

  test('nobody assigned is still one person’s time', () => {
    expect(workLeft([node({ id: 'a', estimateMinutes: 60 })]).peopleWithWork).toBe(1);
    expect(workLeft([]).peopleWithWork).toBe(1);
  });
});

describe('the cause: what an item waits on (design §6.15)', () => {
  test('the chain whose last step is the most days late, with how many steps before it', () => {
    const signOff = step({
      title: 'Supplier sign-off',
      projectName: 'Customer B',
      dueOn: '2026-11-24',
    });
    const health = projectHealth(
      open({
        blockedBy: [
          chain({ title: 'Paint' }, step({ title: 'Walls', dueOn: '2026-11-27' })),
          chain(
            { title: 'Install' },
            step({ title: 'Delivery', dueOn: '2026-12-10' }),
            step({ title: 'Order', dueOn: '2026-11-26' }),
            signOff,
          ),
        ],
      }),
      TODAY,
    );
    expect(health.cause).toEqual({
      item: { id: 'item-Install', title: 'Install' },
      blocker: signOff,
      via: 2,
      daysLate: 5,
    });
  });

  test('on an On-track row too, a blocker not yet late: its days are negative, and an undated one has none', () => {
    const health = projectHealth(
      open({
        blockedBy: [
          chain({ title: 'Content' }, step({ title: 'Brand photography', dueOn: '2026-12-09' })),
        ],
      }),
      TODAY,
    );
    expect(health.health).toBe('on_track');
    expect(health.cause).toMatchObject({ via: 0, daysLate: -10 });
    expect(
      projectHealth(
        open({ blockedBy: [chain({ title: 'Content' }, step({ title: 'Brief' }))] }),
        TODAY,
      ).cause?.daysLate,
    ).toBeNull();
  });

  test('ties: the dated before the undated, then the blocked item due first, then by id', () => {
    const late = step({ title: 'Same', dueOn: '2026-11-20' });
    const pick = projectHealth(
      open({
        blockedBy: [
          chain({ title: 'Undated' }, step({ title: 'Nothing' })),
          chain({ title: 'B later', dueOn: '2026-12-20' }, late),
          chain({ title: 'C sooner', dueOn: '2026-12-10' }, late),
          chain({ title: 'A sooner', dueOn: '2026-12-10' }, late),
        ],
      }),
      TODAY,
    ).cause;
    expect(pick?.item.title).toBe('A sooner');
  });

  test('none when nothing is blocked', () => {
    expect(projectHealth(open(), TODAY).cause).toBeNull();
  });
});
