/**
 * Fikirden ürüne, the road from idea to product (D-450 §8, approved design): what its ratio bar counts and how its table groups
 * the ideas, read off `ideaStage` over each idea's work. Pure, so the rules are tested without a page.
 *
 * - **Groups**: Yayında once per release (the milestone the work went out with), the newest release first, and once for work
 *   that shipped under no milestone; then Yolda (a Yap on its way, the work furthest along first), Bekliyor (no decision yet),
 *   Durdu (Sonra and Hayır) and Birleşti. Within a group, the server's order (the newest first).
 * - **The ratio bar** counts the ideas standing on each of the six steps; a Sonra and a Hayır stand on the decision's step, a
 *   merged idea on none.
 * - **The path**: the day each step was reached where the idea says it (captured, scored, decided, shipped); planned and under
 *   way have no day of their own in what the list reads.
 */
import { dayInZone, type Idea, type IdeaRelease } from '@purlay/types';
import { TRACE_STEPS, decisionOf, traceOf } from './ideas-model';

export type LifecycleGroupId = 'shipped' | 'way' | 'waiting' | 'stopped' | 'merged';

export interface LifecycleGroup {
  readonly id: LifecycleGroupId;
  /** A Yayında group's release, `null` for work that shipped under no milestone and for every other group. */
  readonly release: Pick<IdeaRelease, 'title' | 'finishedAt'> | null;
  readonly ideas: readonly Idea[];
}

type TraceStep = (typeof TRACE_STEPS)[number];

/** When an idea shipped: its release's finish, or, under no milestone, its last work's; `null` while it has not. */
export const shippedAt = (idea: Idea): string | null => {
  if (traceOf(idea).stage !== 'shipped') return null;
  if (idea.release?.finishedAt != null) return idea.release.finishedAt;
  const finishes = idea.works.flatMap((work) =>
    work.finishedAt === null ? [] : [work.finishedAt],
  );
  return finishes.toSorted().at(-1) ?? null;
};

const MS_PER_DAY = 86_400_000;

/** In how many days an idea shipped: calendar days in the workspace's zone, from the day it was captured to its release's. */
export const daysToShip = (idea: Idea, zone: string): number | null => {
  const shipped = shippedAt(idea);
  if (shipped === null) return null;
  const from = Date.parse(dayInZone(zone, idea.createdAt));
  const to = Date.parse(dayInZone(zone, shipped));
  return Math.max(0, Math.round((to - from) / MS_PER_DAY));
};

/** Yolda leads with what is furthest along: under way, then planned, then a Yap with no work yet. */
const WAY_RANK: Readonly<Partial<Record<string, number>>> = { progress: 0, planned: 1, decided: 2 };
/** Bekliyor leads with what is being weighed. */
const WAITING_RANK: Readonly<Partial<Record<string, number>>> = { evaluating: 0, new: 1 };

const ranked = (
  ideas: readonly Idea[],
  rank: Readonly<Partial<Record<string, number>>>,
): readonly Idea[] =>
  ideas.toSorted((a, b) => (rank[traceOf(a).stage] ?? 0) - (rank[traceOf(b).stage] ?? 0));

/** The road's groups, each in the server's order, the empty ones left out. */
export const lifecycleGroupsOf = (ideas: readonly Idea[]): readonly LifecycleGroup[] => {
  const of = (stages: readonly string[]): readonly Idea[] =>
    ideas.filter((idea) => stages.includes(traceOf(idea).stage));
  // Each release once, by the milestone it is; work under no milestone is one group of its own.
  const releases = new Map<
    string,
    { release: LifecycleGroup['release']; ideas: Idea[]; at: string }
  >();
  for (const idea of of(['shipped'])) {
    const key = idea.release?.itemId ?? '';
    const at = shippedAt(idea) ?? '';
    const held = releases.get(key);
    if (held === undefined)
      releases.set(key, {
        release:
          idea.release === null
            ? null
            : { title: idea.release.title, finishedAt: idea.release.finishedAt },
        ideas: [idea],
        at,
      });
    else {
      held.ideas.push(idea);
      if (at > held.at) held.at = at;
    }
  }
  const shipped: LifecycleGroup[] = [...releases.values()]
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map(({ release, ideas: inRelease }) => ({ id: 'shipped', release, ideas: inRelease }));
  const rest: LifecycleGroup[] = [
    { id: 'way', release: null, ideas: ranked(of(['progress', 'planned', 'decided']), WAY_RANK) },
    { id: 'waiting', release: null, ideas: ranked(of(['evaluating', 'new']), WAITING_RANK) },
    { id: 'stopped', release: null, ideas: of(['stopped']) },
    { id: 'merged', release: null, ideas: of(['merged']) },
  ];
  return [...shipped, ...rest].filter((group) => group.ideas.length > 0);
};

/** The rows as they are drawn, top to bottom: what J and K walk with the panel open. */
export const lifecycleOrder = (groups: readonly LifecycleGroup[]): readonly string[] =>
  groups.flatMap((group) => group.ideas.map((idea) => idea.id));

/** How many ideas stand on each of the six steps; merged ones on none. */
export const stageCounts = (ideas: readonly Idea[]): Readonly<Record<TraceStep, number>> => {
  const counts: Record<TraceStep, number> = {
    new: 0,
    evaluating: 0,
    decided: 0,
    planned: 0,
    progress: 0,
    shipped: 0,
  };
  for (const idea of ideas) {
    const trace = traceOf(idea);
    const step = TRACE_STEPS[trace.at];
    if (trace.stage !== 'merged' && step !== undefined) counts[step] += 1;
  }
  return counts;
};

/** The day each step was reached, where what the list reads says it; `null` for a step not reached or of no known day. */
export const pathOf = (idea: Idea): Readonly<Record<TraceStep, string | null>> => {
  const { at } = traceOf(idea);
  const decided = at >= 2 ? (decisionOf(idea)?.decidedAt ?? null) : null;
  const scored = idea.score?.scoredAt ?? null;
  // The score is the latest one: given after the decision, it is no day of the evaluation that led to it.
  const evaluating =
    at >= 1 && scored !== null && (decided === null || scored <= decided) ? scored : null;
  return {
    new: idea.createdAt,
    evaluating,
    decided,
    planned: null,
    progress: null,
    shipped: shippedAt(idea),
  };
};
