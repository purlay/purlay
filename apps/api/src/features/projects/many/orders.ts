/**
 * The order of siblings while a request of many changes moves some of them (D-366 design §6.28): each touched set as a list, where
 * an item placed is only placed, and its key is made once every change is judged. So a long run put between two neighbours shares
 * the room between them evenly, where a key made for each in turn would halve what the one before left and pass the length bound
 * after some three hundred.
 */
import { rankAfter, rankBetween, rankFits } from '@purlay/types';
import { RankRoomNeeded, inOrder, type Ranked, type SiblingSet } from '../rank';

interface Sibling extends Ranked {
  /** Placed by this request: its key is still to be made. */
  readonly moved?: true;
}

export interface Orders {
  /** Whether the item is one of the set now. */
  readonly holds: (set: SiblingSet, itemId: string) => boolean;
  /** The sibling right before the item, `null` for the first of its set. */
  readonly before: (set: SiblingSet, itemId: string) => string | null;
  /** Takes the item out of the set it was in and puts it in `to`: right after a sibling, first (`null`), or last (`undefined`). */
  readonly place: (
    itemId: string,
    from: SiblingSet,
    to: SiblingSet,
    after: string | null | undefined,
  ) => void;
  /** The key of every item placed; `RankRoomNeeded` naming each set that has no room for them within the bound. */
  readonly keys: () => ReadonlyMap<string, string>;
}

const nameOf = ({ projectId, parentId }: SiblingSet): string => `${projectId} ${parentId ?? ''}`;

/** The middle of a run takes a key between its ends, and each half the same between its own. */
const shared = (
  run: readonly Sibling[],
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
  run: readonly Sibling[],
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
const keyed = (set: readonly Sibling[], give: (id: string, key: string) => void): boolean => {
  let low: string | null = null;
  let run: Sibling[] = [];
  for (const sibling of set) {
    if (sibling.moved === true) {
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

/** The sets as they were read, each of them whole: a set a change orders an item in, or moves one to. */
export const ordersOf = (sets: Iterable<readonly [SiblingSet, readonly Ranked[]]>): Orders => {
  const all = new Map<string, { readonly set: SiblingSet; order: readonly Sibling[] }>();
  for (const [set, rows] of sets) all.set(nameOf(set), { set, order: inOrder(rows) });
  const orderOf = (set: SiblingSet): readonly Sibling[] => all.get(nameOf(set))?.order ?? [];
  return {
    holds: (set, itemId): boolean => orderOf(set).some(({ id }) => id === itemId),
    before: (set, itemId): string | null => {
      const order = orderOf(set);
      return order[order.findIndex(({ id }) => id === itemId) - 1]?.id ?? null;
    },
    place: (itemId, from, to, after): void => {
      const left = all.get(nameOf(from));
      if (left !== undefined) left.order = left.order.filter(({ id }) => id !== itemId);
      const entered = all.get(nameOf(to));
      if (entered === undefined) throw new Error('an item was placed in a set that was not read');
      const at =
        after === undefined
          ? entered.order.length
          : entered.order.findIndex(({ id }) => id === after) + 1;
      entered.order = entered.order.toSpliced(at, 0, { id: itemId, rank: null, moved: true });
    },
    keys: (): ReadonlyMap<string, string> => {
      const keys = new Map<string, string>();
      const full = [...all.values()].filter(
        ({ order }) =>
          !keyed(order, (id, key) => {
            keys.set(id, key);
          }),
      );
      if (full.length > 0) throw new RankRoomNeeded(...full.map(({ set }) => set));
      return keys;
    },
  };
};
