/**
 * The preview's projects are what the summary says they are: each plan's health, worked out by the one health function from
 * the facts the plan makes, against any day the seed may run on (the plans are days from that day), and the set holds every
 * case the screens must be seen with.
 */
import { describe, expect, test } from 'bun:test';
import { NO_WORK_LEFT, PROJECT_NAME_MAX, projectHealth, type ProjectFacts } from '@purlay/types';
import { PROJECT_PLANS, dayFrom, type ProjectPlan } from './projects';

const factsOf = (plan: ProjectPlan, today: string): ProjectFacts => {
  const at = (offset: number | undefined): string | null =>
    offset === undefined ? null : dayFrom(today, offset);
  const stages = plan.stages ?? [];
  const tasks = [...(plan.tasks ?? []), ...stages.flatMap((stage) => stage.tasks)];
  const open = tasks.filter((task) => task.done !== true);
  const dated = new Map<string, number>();
  for (const task of open) {
    const due = at(task.due);
    if (due !== null) dated.set(due, (dated.get(due) ?? 0) + 1);
  }
  const firstDue = open
    .flatMap((task) => {
      const due = at(task.due);
      return due === null ? [] : [{ title: task.title, dueOn: due }];
    })
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))[0];
  return {
    firstOpenTask: firstDue ?? null,
    lastCompletedAt: null,
    work: NO_WORK_LEFT,
    crossProjectBlockerDueDates: [],
    firstCrossProjectBlocker: null,
    blockedBy: [],
    dueOn: at(plan.due),
    items: tasks.length + stages.length,
    openItems: open.length + stages.filter((stage) => stage.done !== true).length,
    tasks: tasks.length,
    openTasks: open.length,
    openTaskDueDates: [...dated].map(([dueOn, count]) => ({ dueOn, count })),
    openStages: stages
      .filter((stage) => stage.done !== true)
      .map((stage, index) => ({
        id: String(index),
        number: index + 1,
        title: stage.title,
        dueOn: at(stage.due),
        createdAt: `2026-01-01T00:00:0${String(index)}.000Z`,
        openChildren: stage.tasks.filter((task) => task.done !== true).length,
        work: NO_WORK_LEFT,
      })),
  };
};

describe('the preview’s projects', () => {
  test.each(['2026-11-30', '2027-01-01', '2028-02-29'])(
    'each is the health its plan says, on %s',
    (today) => {
      for (const plan of PROJECT_PLANS) {
        expect({
          name: plan.name,
          health: projectHealth(factsOf(plan, today), today).health,
        }).toEqual({
          name: plan.name,
          health: plan.health,
        });
      }
    },
  );

  test('hold every case the screens are seen with', () => {
    const shown = PROJECT_PLANS.filter((plan) => plan.archived !== true);
    for (const health of ['late', 'at_risk', 'on_track', 'done'] as const) {
      expect(shown.filter((plan) => plan.health === health).length).toBeGreaterThan(0);
    }
    expect(PROJECT_PLANS.filter((plan) => plan.archived === true).length).toBeGreaterThan(1);
    expect(shown.some((plan) => plan.name.length === PROJECT_NAME_MAX)).toBe(true);
    expect(shown.some((plan) => /[İ]/u.test(plan.name) && /[ı]/u.test(plan.name))).toBe(true);
    expect(shown.some((plan) => /\p{Extended_Pictographic}/u.test(plan.name))).toBe(true);
    expect(shown.some((plan) => plan.stages === undefined && plan.tasks === undefined)).toBe(true);
    expect(shown.some((plan) => plan.refusedClose !== undefined)).toBe(true);
    expect(shown.some((plan) => plan.due === 0)).toBe(true);
    // One project's words are English, run by an English-speaking lead; every other is Turkish, as the workspace is.
    expect(PROJECT_PLANS.filter((plan) => plan.language === 'en').map((plan) => plan.name)).toEqual(
      ['Spring catalogue'],
    );
  });

  test('a day is counted by the calendar, across a month, a year and a leap day', () => {
    expect(dayFrom('2026-11-30', 1)).toBe('2026-12-01');
    expect(dayFrom('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayFrom('2028-03-01', -1)).toBe('2028-02-29');
  });
});
