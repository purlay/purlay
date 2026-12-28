/**
 * The wait graph under a request of many changes (`links.ts`): who waits on whom through `blocks` links and through being under
 * another, walked in memory from one read of it, as the items stand once the changes accepted so far moved them.
 */
import { LINK_CYCLE_PATH_MAX, WAIT_GRAPH_VISIT_MAX } from '@purlay/types';
import { waitGraphTooLarge } from '../links';
import type { WaitEdge } from '../wait-cycles';

/** An item would wait on itself: the path of the circle, by id, which its refusal names once the items on it are read. */
export class ClosesCircle extends Error {
  readonly path: readonly string[];
  constructor(path: readonly string[]) {
    super('This change would close a circle of items waiting on each other.');
    this.path = path;
  }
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
): Waits => {
  const blocked = new Map<string, string[]>();
  for (const { from, to } of links) blocked.set(from, [...(blocked.get(from) ?? []), to]);
  // Every item a parent waits on the way to, with the one before it: many items put under one parent are one walk.
  const walked = new Map<string, ReadonlyMap<string, string | null>>();
  let steps = 0;

  const walk = (start: string): ReadonlyMap<string, string | null> => {
    const before = new Map<string, string | null>([[start, null]]);
    let frontier = [start];
    while (frontier.length > 0 && before.size <= WAIT_GRAPH_VISIT_MAX) {
      const next = frontier.flatMap((from) => {
        const parent = parentOf(from);
        return [...(blocked.get(from) ?? []), ...(parent === null ? [] : [parent])].map((to) => ({
          from,
          to,
        }));
      });
      steps += next.length + 1;
      if (steps > STEPS_MAX) throw waitGraphTooLarge();
      frontier = [];
      // In id order, so the path named is the same as a single change's.
      for (const { from, to } of next.toSorted((a, b) => (a.to < b.to ? -1 : 1))) {
        if (before.has(to)) continue;
        before.set(to, from);
        frontier.push(to);
      }
    }
    return before;
  };

  return {
    requireNoCircle: (itemId, parentId): void => {
      const reached = walked.get(parentId) ?? walk(parentId);
      walked.set(parentId, reached);
      if (!reached.has(itemId)) {
        if (reached.size > WAIT_GRAPH_VISIT_MAX) throw waitGraphTooLarge();
        return;
      }
      const path: string[] = [];
      for (let at: string | null = itemId; at !== null; at = reached.get(at) ?? null) path.push(at);
      throw new ClosesCircle(path.reverse().slice(0, LINK_CYCLE_PATH_MAX));
    },
    moved: (itemId): void => {
      for (const [parentId, reached] of walked) if (reached.has(itemId)) walked.delete(parentId);
    },
  };
};
