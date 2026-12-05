/**
 * The preview's dependencies are what the summary says (plan G2.9): every end an open item of a seeded project, named once; the
 * seeded wait graph — the blocking links and every task to its stage — with no cycle, so every link is one the route makes; and
 * the cases the G2 screens are seen with.
 */
import { describe, expect, test } from 'bun:test';
import { DEPENDENCY_PLANS, LEADLESS_PROJECT, type PlannedEnd } from './dependencies';
import { DEPARTING } from './people';
import { PROJECT_PLANS } from './projects';

const keyOf = (end: PlannedEnd): string => `${end.project}\n${end.title}`;

/** Every seeded item by its key, with whether it is done and the stage it is under, if any. */
const ITEMS = new Map(
  PROJECT_PLANS.flatMap((plan) => [
    ...(plan.tasks ?? []).map((task) => ({ plan, task, stage: undefined })),
    ...(plan.stages ?? []).flatMap((stage) => [
      { plan, task: stage, stage: undefined },
      ...stage.tasks.map((task) => ({ plan, task, stage: stage.title })),
    ]),
  ]).map(({ plan, task, stage }) => [
    keyOf({ project: plan.name, title: task.title }),
    {
      done: task.done === true,
      parent: stage === undefined ? undefined : keyOf({ project: plan.name, title: stage }),
    },
  ]),
);

const ends = DEPENDENCY_PLANS.flatMap((plan) => [plan.from, plan.to]);
const blocking = DEPENDENCY_PLANS.filter((plan) => plan.kind === 'blocks');

describe('the preview’s dependencies (plan G2.9)', () => {
  test('every end is an open item of a seeded project, named by a title that project holds once', () => {
    for (const end of ends) {
      const plan = PROJECT_PLANS.find((candidate) => candidate.name === end.project);
      const titles = [
        ...(plan?.tasks ?? []),
        ...(plan?.stages ?? []).flatMap((stage) => [stage, ...stage.tasks]),
      ].filter((task) => task.title === end.title);
      expect({ end, held: titles.length, done: ITEMS.get(keyOf(end))?.done }).toEqual({
        end,
        held: 1,
        done: false,
      });
    }
  });

  test('the seeded wait graph has no cycle, and no blocking link joins an item to its own stage', () => {
    const next = new Map<string, string[]>();
    for (const [key, item] of ITEMS) next.set(key, item.parent === undefined ? [] : [item.parent]);
    for (const plan of blocking) next.get(keyOf(plan.from))?.push(keyOf(plan.to));
    const reaches = (start: string, goal: string): boolean => {
      const seen = new Set<string>();
      const frontier = [...(next.get(start) ?? [])];
      for (let at = frontier.pop(); at !== undefined; at = frontier.pop()) {
        if (at === goal) return true;
        if (seen.has(at)) continue;
        seen.add(at);
        frontier.push(...(next.get(at) ?? []));
      }
      return false;
    };
    for (const key of ITEMS.keys())
      expect({ key, cycle: reaches(key, key) }).toEqual({ key, cycle: false });
    for (const plan of blocking) {
      expect(ITEMS.get(keyOf(plan.to))?.parent).not.toBe(keyOf(plan.from));
      expect(ITEMS.get(keyOf(plan.from))?.parent).not.toBe(keyOf(plan.to));
    }
    expect(
      new Set(
        DEPENDENCY_PLANS.map((plan) => [keyOf(plan.from), keyOf(plan.to)].toSorted().join('\n')),
      ).size,
    ).toBe(DEPENDENCY_PLANS.length);
  });

  test('hold the cases the screens are seen with: across projects, a chain of three, an overdue blocker, an archived one, a lead who leaves, a related pair', () => {
    expect(blocking.some((plan) => plan.from.project !== plan.to.project)).toBe(true);
    expect(
      blocking.some((first) => blocking.some((second) => keyOf(first.to) === keyOf(second.from))),
    ).toBe(true);
    const planOf = (end: PlannedEnd): (typeof PROJECT_PLANS)[number] | undefined =>
      PROJECT_PLANS.find((plan) => plan.name === end.project);
    const dueOf = (end: PlannedEnd): number | undefined =>
      [
        ...(planOf(end)?.tasks ?? []),
        ...(planOf(end)?.stages ?? []).flatMap((stage) => stage.tasks),
      ].find((task) => task.title === end.title)?.due;
    expect(
      blocking.some((plan) => plan.from.project !== plan.to.project && (dueOf(plan.from) ?? 0) < 0),
    ).toBe(true);
    expect(blocking.some((plan) => planOf(plan.from)?.archived === true)).toBe(true);
    expect(planOf({ project: LEADLESS_PROJECT, title: '' })?.lead).toBe(DEPARTING);
    expect(blocking.some((plan) => plan.to.project === LEADLESS_PROJECT)).toBe(true);
    expect(DEPENDENCY_PLANS.some((plan) => plan.kind === 'relates')).toBe(true);
  });
});
