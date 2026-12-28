/**
 * The wait graph under a request of many changes (`links.ts`): who waits on whom through `blocks` links and through being under
 * another, walked in memory from one read of it, as the items stand once the changes accepted so far moved them.
 */
import { LINK_CYCLE_PATH_MAX, WAIT_GRAPH_VISIT_MAX } from '@purlay/types';
import { waitGraphTooLarge } from '../links';
import type { WaitEdge } from '../wait-cycles';
import type { WaitsOn } from './turns';
import { grouped } from './world';

/** An item would wait on itself: the path of the circle, by id, which its refusal names once the items on it are read. */
export class ClosesCircle extends Error {
  readonly path: readonly string[];
  /** The items under another that the circle goes through and the request may move: it stands while none of them has. */
  readonly waitsOn: WaitsOn;
  constructor(path: readonly string[], waitsOn: WaitsOn) {
    super('This change would close a circle of items waiting on each other.');
    this.path = path;
    this.waitsOn = waitsOn;
  }
}

/** How a walk came to an item. */
interface Reached {
  /** The path to it from where the walk began, as far as a refusal names it. */
  readonly named: readonly string[];
  /** The last step up to a parent on the way that the request may undo, `null` for none. */
  readonly step: Step | null;
}

interface Step {
  readonly from: string;
  readonly parent: string;
  readonly before: Step | null;
}

export interface Waits {
  /** Refuses an item under a parent that already waits on it: `ClosesCircle`, or `WAIT_GRAPH_TOO_LARGE`. */
  readonly requireNoCircle: (itemId: string, parentId: string) => void;
  /** Forgets what was walked through an item that is under another now. */
  readonly moved: (itemId: string) => void;
}

/** The most steps the walks of one request take together: some fifty of the longest a single change may take. */
const STEPS_MAX = 1_000_000;

export const waitsOf = (
  links: readonly WaitEdge[],
  parentOf: (itemId: string) => string | null,
  /** The items the request may put under another. */
  moving: ReadonlySet<string>,
): Waits => {
  const blocked = grouped(links, ({ from }) => from);
  // Every item a parent waits on, with the way to it: many items put under one parent are one walk.
  const walked = new Map<string, ReadonlyMap<string, Reached>>();
  let steps = 0;

  const walk = (start: string): ReadonlyMap<string, Reached> => {
    const reached = new Map<string, Reached>([[start, { named: [start], step: null }]]);
    let frontier: readonly string[] = [start];
    while (frontier.length > 0 && reached.size <= WAIT_GRAPH_VISIT_MAX) {
      const next: WaitEdge[] = [];
      for (const from of frontier) {
        for (const { to } of blocked.get(from) ?? []) next.push({ from, to });
        const parent = parentOf(from);
        if (parent !== null) next.push({ from, to: parent });
      }
      steps += next.length + 1;
      if (steps > STEPS_MAX) throw waitGraphTooLarge();
      const entered: string[] = [];
      // In id order, so the path named is the same as a single change's.
      for (const { from, to } of next.sort((a, b) => (a.to < b.to ? -1 : 1))) {
        const way = reached.get(from);
        if (way === undefined || reached.has(to)) continue;
        reached.set(to, {
          named: way.named.length < LINK_CYCLE_PATH_MAX ? [...way.named, to] : way.named,
          step:
            moving.has(from) && parentOf(from) === to
              ? { from, parent: to, before: way.step }
              : way.step,
        });
        entered.push(to);
      }
      frontier = entered;
    }
    return reached;
  };

  /** Stands while every step up to a parent on the way does. */
  const whileTheWayStands =
    (last: Step | null): WaitsOn =>
    () => {
      const keys: string[] = [];
      for (let step = last; step !== null; step = step.before) {
        if (parentOf(step.from) !== step.parent) return null;
        keys.push(step.from);
      }
      return keys;
    };

  return {
    requireNoCircle: (itemId, parentId): void => {
      const reached = walked.get(parentId) ?? walk(parentId);
      walked.set(parentId, reached);
      const way = reached.get(itemId);
      if (way !== undefined) throw new ClosesCircle(way.named, whileTheWayStands(way.step));
      if (reached.size > WAIT_GRAPH_VISIT_MAX) throw waitGraphTooLarge();
    },
    moved: (itemId): void => {
      for (const [parentId, reached] of walked) if (reached.has(itemId)) walked.delete(parentId);
    },
  };
};
