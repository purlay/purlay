/**
 * The preview's projects are what the summary says they are: each plan's health, worked out by the one health function from
 * the facts the plan makes, against any day the seed may run on (the plans are days from that day), and the set holds every
 * case the screens must be seen with.
 */
import { describe, expect, test } from 'bun:test';
import {
  PROJECT_NAME_MAX,
  projectHealth,
  workLeft,
  type CrossProjectBlocker,
  type ProjectFacts,
} from '@purlay/types';
import { DEPENDENCY_PLANS } from './dependencies';
import { PROJECT_PLANS, dayFrom, type ProjectPlan } from './projects';

type Task = NonNullable<ProjectPlan['tasks']>[number];

/** A plan's work as `workLeft` reads it: its stages never work, each estimate in minutes. */
const workOf = (tasks: readonly Task[]): ReturnType<typeof workLeft> =>
  workLeft(
    tasks.map((task, index) => ({
      id: String(index),
      parentId: null,
      container: false,
      state: task.done === true ? 'done' : 'open',
      estimateMinutes: task.estimateHours === undefined ? null : task.estimateHours * 60,
      remainingMinutes: null,
      assigneeId: task.assignee ?? null,
    })),
  );

/** The overdue open item of another project, due first, that holds an open item of the plan (`dependencies.ts`). */
const lateBlockerOf = (plan: ProjectPlan, today: string): CrossProjectBlocker | null => {
  const taskOf = (
    project: string,
    title: string,
  ): { plan: ProjectPlan; task: Task } | undefined => {
    const owner = PROJECT_PLANS.find((candidate) => candidate.name === project);
    const task = [
      ...(owner?.tasks ?? []),
      ...(owner?.stages ?? []).flatMap((stage) => [stage, ...stage.tasks]),
    ].find((candidate) => candidate.title === title);
    return owner === undefined || task === undefined ? undefined : { plan: owner, task };
  };
  const late = DEPENDENCY_PLANS.flatMap((link) => {
    if (link.kind !== 'blocks' || link.to.project !== plan.name || link.from.project === plan.name)
      return [];
    const blocker = taskOf(link.from.project, link.from.title);
    const held = taskOf(link.to.project, link.to.title);
    if (blocker === undefined || held === undefined || held.task.done === true) return [];
    if (blocker.task.done === true || blocker.task.due === undefined || blocker.task.due >= 0)
      return [];
    return [
      {
        item: { id: link.to.title, title: link.to.title },
        blocker: {
          id: link.from.title,
          title: link.from.title,
          projectId: blocker.plan.name,
          projectName: blocker.plan.name,
          projectArchived: blocker.plan.archived === true,
          dueOn: dayFrom(today, blocker.task.due),
        },
      },
    ];
  });
  return late.toSorted((a, b) => (a.blocker.dueOn < b.blocker.dueOn ? -1 : 1))[0] ?? null;
};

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
    work: workOf(tasks),
    firstCrossProjectBlocker: lateBlockerOf(plan, today),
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
        work: workOf(stage.tasks),
      })),
  };
};

describe('the preview’s projects', () => {
  test.each(['2026-11-30', '2027-01-01', '2028-02-29'])(
    'each is the health its plan says, on %s',
    (today) => {
      for (const plan of PROJECT_PLANS) {
        const health = projectHealth(factsOf(plan, today), today);
        expect({ name: plan.name, health: health.health, reason: health.reason?.code }).toEqual({
          name: plan.name,
          health: plan.health,
          reason: health.reason?.code,
        });
        if (plan.reason !== undefined) expect(health.reason?.code).toBe(plan.reason);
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
    // Every reason health says why with (plan G5.5): a late item of another project, the time left, and an On-track project
    // with an item waiting on another project's.
    expect(shown.some((plan) => plan.reason === 'blocked_by_late')).toBe(true);
    expect(shown.some((plan) => plan.reason === 'short_of_time')).toBe(true);
    const waiting = DEPENDENCY_PLANS.filter(
      (link) =>
        link.kind === 'blocks' &&
        shown.some((plan) => plan.name === link.to.project && plan.health === 'on_track'),
    );
    expect(waiting.length).toBeGreaterThan(0);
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
