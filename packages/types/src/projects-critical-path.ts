/**
 * The critical path of a project's `blocks` links, for Timeline (D-397): pure, over the snapshot, so the browser and the
 * server's tests run the same function. Days are workspace days (`YYYY-MM-DD`); what counts as a working day is the caller's
 * (`isWorkday`), so a holiday calendar later changes nobody here.
 *
 * - **Dates.** An item with both dates spans them, with one it is a one-day span on that date, with neither it is skipped:
 *   a link to a skipped item, to an item not given, or of kind `relates`, is no link here.
 * - **The path** is the chain of blockers that ends at the linked item finishing last: from it back, each step is the blocker
 *   that finishes latest. Ties go to the smaller id, so the same snapshot gives the same path in any order.
 * - **Slack** of an item is the working days between its last day and the day before its earliest successor starts; an item
 *   whose successor starts the day it ends, or earlier, has none (0). An item with no successor has no entry.
 * - **A loop** of blockers has no path: one item of it is named, the smallest id the walk reaches.
 */
import type { WorkItemLink } from './projects';

export interface CriticalPathItem {
  readonly id: string;
  readonly startsOn: string | null;
  readonly dueOn: string | null;
}

export type CriticalPathLink = Pick<WorkItemLink, 'kind' | 'sourceId' | 'targetId'>;

export type CriticalPath =
  | { readonly cycle: string }
  | {
      readonly cycle: null;
      /** Blocker first, the item finishing last at the end; empty when nothing dated is linked. */
      readonly path: readonly string[];
      /** The last day of the path, `null` when it is empty. */
      readonly endsOn: string | null;
      /** Working days each linked item can slip before it holds up what it blocks. */
      readonly slack: ReadonlyMap<string, number>;
    };

const DAY_MS = 86_400_000;

const dayNumber = (day: string): number => Math.round(Date.parse(day) / DAY_MS);
const dayName = (number: number): string => new Date(number * DAY_MS).toISOString().slice(0, 10);

interface Dated {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly endsOn: string;
}

/** The dated items, sorted by id: an item's place in this list is its rank, so a tie is broken by the smaller index. */
const datedItems = (items: readonly CriticalPathItem[]): Dated[] => {
  const dated: Dated[] = [];
  for (const item of items) {
    const startsOn = item.startsOn ?? item.dueOn;
    const endsOn = item.dueOn ?? item.startsOn;
    if (startsOn === null || endsOn === null) continue;
    dated.push({ id: item.id, start: dayNumber(startsOn), end: dayNumber(endsOn), endsOn });
  }
  dated.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return dated.filter((item, index) => index === 0 || item.id !== dated[index - 1]?.id);
};

interface Graph {
  readonly blockers: number[][];
  readonly blocked: number[][];
}

const graphOf = (dated: readonly Dated[], links: readonly CriticalPathLink[]): Graph => {
  const index = new Map(dated.map((item, place) => [item.id, place]));
  const blockers: number[][] = dated.map(() => []);
  const blocked: number[][] = dated.map(() => []);
  for (const link of links) {
    if (link.kind !== 'blocks') continue;
    const source = index.get(link.sourceId);
    const target = index.get(link.targetId);
    if (source === undefined || target === undefined) continue;
    blockers[target]?.push(source);
    blocked[source]?.push(target);
  }
  return { blockers, blocked };
};

/** The items Kahn's walk cannot take off the graph: those in a loop and those waiting behind one. */
const leftOver = (graph: Graph, linked: readonly number[]): Set<number> => {
  const waiting = new Map(linked.map((node) => [node, graph.blockers[node]?.length ?? 0]));
  const ready = linked.filter((node) => waiting.get(node) === 0);
  // `ready` grows while it is walked: an array's iterator reads what is pushed.
  for (const node of ready) {
    for (const target of graph.blocked[node] ?? []) {
      const left = (waiting.get(target) ?? 0) - 1;
      waiting.set(target, left);
      if (left === 0) ready.push(target);
    }
  }
  return new Set(linked.filter((node) => (waiting.get(node) ?? 0) > 0));
};

const smallest = (nodes: Iterable<number>): number => {
  let least = Infinity;
  for (const node of nodes) if (node < least) least = node;
  return least;
};

/** An item on a loop: from the smallest left over, back through the smallest blocker left over until one repeats. */
const itemOnLoop = (graph: Graph, left: ReadonlySet<number>): number => {
  const seen = new Set<number>();
  let node = smallest(left);
  while (!seen.has(node)) {
    seen.add(node);
    node = smallest((graph.blockers[node] ?? []).filter((blocker) => left.has(blocker)));
  }
  return node;
};

const slackOf = (
  dated: readonly Dated[],
  graph: Graph,
  linked: readonly number[],
  isWorkday: (day: string) => boolean,
): Map<string, number> => {
  const gaps: { id: string; from: number; to: number }[] = [];
  for (const node of linked) {
    const item = dated[node];
    const targets = graph.blocked[node] ?? [];
    if (item === undefined || targets.length === 0) continue;
    const earliest = Math.min(...targets.map((target) => dated[target]?.start ?? Infinity));
    gaps.push({ id: item.id, from: item.end + 1, to: earliest - 1 });
  }
  const open = gaps.filter((gap) => gap.from <= gap.to);
  if (open.length === 0) return new Map(gaps.map((gap) => [gap.id, 0]));
  // Working days up to each day of the widest span the gaps cover, asked of the calendar once each.
  const first = Math.min(...open.map((gap) => gap.from));
  const last = Math.max(...open.map((gap) => gap.to));
  const upTo = new Int32Array(last - first + 2);
  for (let day = first; day <= last; day += 1)
    upTo[day - first + 1] = (upTo[day - first] ?? 0) + (isWorkday(dayName(day)) ? 1 : 0);
  return new Map(
    gaps.map((gap) => [
      gap.id,
      gap.from > gap.to ? 0 : (upTo[gap.to - first + 1] ?? 0) - (upTo[gap.from - first] ?? 0),
    ]),
  );
};

/** The blocker that finishes latest, the smaller index of those that tie. */
const latestOf = (dated: readonly Dated[], nodes: readonly number[]): number => {
  const endOf = (node: number): number => dated[node]?.end ?? 0;
  let best = nodes[0] ?? 0;
  for (const node of nodes) {
    if (endOf(node) > endOf(best) || (endOf(node) === endOf(best) && node < best)) best = node;
  }
  return best;
};

export const criticalPath = (
  items: readonly CriticalPathItem[],
  links: readonly CriticalPathLink[],
  isWorkday: (day: string) => boolean,
): CriticalPath => {
  const dated = datedItems(items);
  const graph = graphOf(dated, links);
  const linked = dated.flatMap((_, node) =>
    (graph.blockers[node]?.length ?? 0) + (graph.blocked[node]?.length ?? 0) > 0 ? [node] : [],
  );
  const left = leftOver(graph, linked);
  if (left.size > 0) return { cycle: dated[itemOnLoop(graph, left)]?.id ?? '' };
  const slack = slackOf(dated, graph, linked, isWorkday);
  if (linked.length === 0) return { cycle: null, path: [], endsOn: null, slack };
  const path: number[] = [];
  for (let node: number | null = latestOf(dated, linked); node !== null;) {
    path.push(node);
    const blockers: readonly number[] = graph.blockers[node] ?? [];
    node = blockers.length === 0 ? null : latestOf(dated, blockers);
  }
  path.reverse();
  return {
    cycle: null,
    path: path.map((node) => dated[node]?.id ?? ''),
    endsOn: dated[path.at(-1) ?? 0]?.endsOn ?? null,
    slack,
  };
};
