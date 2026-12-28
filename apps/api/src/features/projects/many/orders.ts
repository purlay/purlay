/**
 * The order of siblings while a request of many changes moves some of them (D-366 design §6.28): each touched set as a list, where
 * an item placed is only placed, and its key is made once every change is judged. So a long run put between two neighbours shares
 * the room between them evenly, where a key made for each in turn would halve what the one before left and pass the length bound
 * after some three hundred.
 *
 * Each list is linked and its items are found by id, so a question or a move costs the same among five siblings and five thousand.
 */
import { rankAfter, rankBetween, rankFits } from '@purlay/types';
import { RankRoomNeeded, inOrder, type Ranked, type SiblingSet } from '../rank';

/** One set of siblings, by its ends. */
interface Order {
  readonly set: SiblingSet;
  first: Sibling | null;
  last: Sibling | null;
}

interface Sibling extends Ranked {
  /** Placed by this request: its key is still to be made. */
  readonly moved: boolean;
  readonly order: Order;
  previous: Sibling | null;
  next: Sibling | null;
}

export interface Orders {
  /** Whether the item is one of the set now. */
  readonly holds: (set: SiblingSet, itemId: string) => boolean;
  /** The sibling right before the item, `null` for the first of its set. */
  readonly before: (set: SiblingSet, itemId: string) => string | null;
  /** Takes the item out of the set it is in and puts it in `to`: right after a sibling, first (`null`), or last (`undefined`). */
  readonly place: (itemId: string, to: SiblingSet, after: string | null | undefined) => void;
  /** The key of every item placed; `RankRoomNeeded` naming each set that has no room for them within the bound. */
  readonly keys: () => ReadonlyMap<string, string>;
}

const nameOf = ({ projectId, parentId }: SiblingSet): string => `${projectId} ${parentId ?? ''}`;

/** The middle of a run takes a key between its ends, and each half the same between its own. */
const shared = (
  run: readonly Ranked[],
  low: string | null,
  high: string,
  give: (id: string, key: string) => void,
): boolean => {
  const at = Math.floor(run.length / 2);
  const middle = run[at];
  if (middle === undefined) return true;
  const key = rankBetween(low, high);
  if (!rankFits(key)) return false;
  give(middle.id, key);
  return shared(run.slice(0, at), low, key, give) && shared(run.slice(at + 1), key, high, give);
};

/** Keys after the last of a set, one step each, as makes one after another take them. */
const lastOnes = (
  run: readonly Ranked[],
  low: string | null,
  give: (id: string, key: string) => void,
): boolean => {
  let last = low;
  for (const { id } of run) {
    last = rankAfter(last);
    if (!rankFits(last)) return false;
    give(id, last);
  }
  return true;
};

/** Gives the moved ones of a set their keys, run by run; whether there was room for all. */
const keyed = ({ first }: Order, give: (id: string, key: string) => void): boolean => {
  let low: string | null = null;
  let run: Sibling[] = [];
  for (let sibling = first; sibling !== null; sibling = sibling.next) {
    if (sibling.moved) {
      run.push(sibling);
      continue;
    }
    if (run.length > 0) {
      // Two neighbours that tie, or a key never given, leave no room between.
      if (sibling.rank === null || (low !== null && low >= sibling.rank)) return false;
      if (!shared(run, low, sibling.rank, give)) return false;
    }
    low = sibling.rank;
    run = [];
  }
  return lastOnes(run, low, give);
};

const leave = ({ order, previous, next }: Sibling): void => {
  if (previous === null) order.first = next;
  else previous.next = next;
  if (next === null) order.last = previous;
  else next.previous = previous;
};

const enter = (sibling: Sibling): void => {
  const { order, previous, next } = sibling;
  if (previous === null) order.first = sibling;
  else previous.next = sibling;
  if (next === null) order.last = sibling;
  else next.previous = sibling;
};

/** The sets as they were read, each of them whole: a set a change orders an item in, or moves one to. */
export const ordersOf = (sets: Iterable<readonly [SiblingSet, readonly Ranked[]]>): Orders => {
  const orders = new Map<string, Order>();
  // An item is among one set of siblings at a time, so its id finds it.
  const siblings = new Map<string, Sibling>();
  for (const [set, rows] of sets) {
    const order: Order = { set, first: null, last: null };
    orders.set(nameOf(set), order);
    for (const { id, rank } of inOrder(rows)) {
      const sibling = { id, rank, moved: false, order, previous: order.last, next: null };
      enter(sibling);
      siblings.set(id, sibling);
    }
  }
  const among = (set: SiblingSet, itemId: string): Sibling | undefined => {
    const sibling = siblings.get(itemId);
    return sibling?.order === orders.get(nameOf(set)) ? sibling : undefined;
  };
  return {
    holds: (set, itemId): boolean => among(set, itemId) !== undefined,
    before: (set, itemId): string | null => among(set, itemId)?.previous?.id ?? null,
    place: (itemId, to, after): void => {
      const order = orders.get(nameOf(to));
      if (order === undefined) throw new Error('an item was placed in a set that was not read');
      const held = siblings.get(itemId);
      if (held !== undefined) leave(held);
      const previous =
        after === undefined ? order.last : after === null ? null : (among(to, after) ?? null);
      const next = previous === null ? order.first : previous.next;
      const sibling = { id: itemId, rank: null, moved: true, order, previous, next };
      enter(sibling);
      siblings.set(itemId, sibling);
    },
    keys: (): ReadonlyMap<string, string> => {
      const keys = new Map<string, string>();
      const full = [...orders.values()].filter(
        (order) =>
          !keyed(order, (id, key) => {
            keys.set(id, key);
          }),
      );
      if (full.length > 0) throw new RankRoomNeeded(...full.map(({ set }) => set));
      return keys;
    },
  };
};
