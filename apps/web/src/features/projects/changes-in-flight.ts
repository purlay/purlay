/**
 * The changes shown on a list's rows and not yet answered (D-366), of one item or of many: what `optimistic-change.ts` lays over a
 * row, takes off it again, and waits for before the list is read again.
 */
import type { SnapshotItem } from '@purlay/types';
import { isUnconfirmedMutation } from '../../data/errors';
import type { ItemField } from './changed-fields';
import { withShown, type ShownFields, type ValuesPatch } from './fields/field-values';
import type { Definitions } from './project-store';

/**
 * A field a change shows at once, the rank among them (a reorder, design §6.28): an item's place, which is never "somebody else's
 * change" of its content, so it is not one of `ITEM_FIELDS`.
 */
type ChangedField = ItemField | 'rank';

/**
 * What a change shown at once looks like on its row: the fields it sets, and the values of its project's fields it sets, each
 * by its place (D-457), laid over the row one by one (`withShown`).
 */
export type OptimisticFields = Partial<Pick<SnapshotItem, ChangedField>> & {
  readonly values?: ValuesPatch;
};

/** The row as it was before a change, where the change set it: what taking the change off puts back. */
const undone = (before: SnapshotItem, change: OptimisticFields): ShownFields => {
  const { values, ...own } = change;
  return {
    ...Object.fromEntries(Object.keys(own).map((field) => [field, before[field as ChangedField]])),
    ...(values === undefined
      ? {}
      : {
          values: Object.fromEntries(
            Object.keys(values).map((key) => [key, before.values?.[key] ?? null]),
          ),
        }),
  };
};

export interface Pending {
  readonly fields: OptimisticFields;
  /** The row it was laid over, as it was drawn: none where the list does not hold the item. */
  readonly before: SnapshotItem | undefined;
}

/** What a drawn row was made of: a change laid over the row under it, and the definitions both were drawn by. */
interface Laid {
  readonly under: SnapshotItem;
  readonly pending: Pending;
  readonly definitions: Definitions;
}

/**
 * What the rows drawn with a change were made of, and the changes the server refused (#3139). An Undo is planned from the row as
 * it is drawn, before the changes in it are answered: one refused since leaves a value there that the server never held.
 */
const laid = new WeakMap<SnapshotItem, Laid>();
const refused = new WeakSet<Pending>();
/** Those of them whose answer was lost: they may have landed all the same. */
const unknown = new WeakSet<Pending>();
/** What a drawn row gave way to, its item read again (`readInstead`). */
const readSince = new WeakMap<SnapshotItem, Held>();

/** A row as the server held it, and the definitions it was drawn by. */
export interface Held {
  readonly row: SnapshotItem;
  readonly definitions: Definitions;
}

/** What the changes nobody knows the end of are taken for. */
type Unknown = 'refused' | 'landed';

/** A drawn row without the changes in it that were refused since; `null` where none was, and the row is right as it is. */
export const heldUnder = (row: SnapshotItem, unanswered: Unknown = 'refused'): Held | null => {
  const read = readSince.get(row);
  if (read !== undefined) return heldUnder(read.row, unanswered) ?? read;
  const made = laid.get(row);
  if (made === undefined) return null;
  const { under, pending, definitions } = made;
  const below = heldUnder(under, unanswered);
  const isOut = refused.has(pending) && !(unanswered === 'landed' && unknown.has(pending));
  if (isOut) return { row: below?.row ?? under, definitions };
  return below === null ? null : { row: withShown(below.row, pending.fields), definitions };
};

/** The row a change was made from, as the server held it: what somebody else has changed since is told against it. */
export const madeFrom = (drawn: SnapshotItem, unanswered?: Unknown): SnapshotItem =>
  heldUnder(drawn, unanswered)?.row ?? drawn;

/** How a change ended; `unknown`: taken off the row as one refused is, though nobody knows whether it was made. */
type ChangeEnd = 'taken' | 'refused' | 'unknown';

export const endOfFailed = (failure: unknown): ChangeEnd =>
  isUnconfirmedMutation(failure) ? 'unknown' : 'refused';

/** The changes shown and not yet answered, by item, in the order they were made. */
export interface ChangesInFlight {
  /** Begins a change; the row with it laid over, to be drawn: none where the list does not hold the item. */
  readonly add: (itemId: string, pending: Pending) => SnapshotItem | undefined;
  readonly settle: (itemId: string, pending: Pending, end: ChangeEnd) => void;
  /** A drawn row with a change just settled, and all still in flight, taken off it: what they are laid over anew. */
  readonly without: (row: SnapshotItem, itemId: string, settled: Pending) => SnapshotItem;
  /**
   * The item read again after `pending`, made over a refused change, was met by somebody else's write: what the read says is what
   * the server held, under the changes that go before it when it is sent again. Lost on the way, the one taken for refused may
   * have landed.
   */
  readonly readInstead: (itemId: string, pending: Pending, read: SnapshotItem) => void;
  /** A row with the changes still in flight laid over it. */
  readonly withPending: (base: SnapshotItem, itemId: string) => SnapshotItem;
  readonly none: () => boolean;
}

export const changesInFlight = (definitions: () => Definitions): ChangesInFlight => {
  const inFlight = new Map<string, Pending[]>();
  const lay = (under: SnapshotItem, pending: Pending): SnapshotItem => {
    const row = withShown(under, pending.fields);
    laid.set(row, { under, pending, definitions: definitions() });
    return row;
  };
  return {
    add: (itemId, pending): SnapshotItem | undefined => {
      inFlight.set(itemId, [...(inFlight.get(itemId) ?? []), pending]);
      return pending.before === undefined ? undefined : lay(pending.before, pending);
    },
    settle: (itemId, pending, end): void => {
      if (end !== 'taken') refused.add(pending);
      if (end === 'unknown') unknown.add(pending);
      const left = (inFlight.get(itemId) ?? []).filter((each) => each !== pending);
      if (left.length === 0) inFlight.delete(itemId);
      else inFlight.set(itemId, left);
    },
    // The newest first, each down to what it was laid over.
    without: (row, itemId, settled) =>
      [settled, ...(inFlight.get(itemId) ?? [])].reduceRight(
        (drawn, { before, fields }) =>
          before === undefined ? drawn : withShown(drawn, undone(madeFrom(before), fields)),
        row,
      ),
    readInstead: (itemId, pending, read): void => {
      const { before } = pending;
      const held = before === undefined ? null : heldUnder(before);
      if (before === undefined || held === null) return;
      const others = (inFlight.get(itemId) ?? []).filter((each) => each !== pending);
      readSince.set(before, { row: others.reduce(lay, read), definitions: held.definitions });
    },
    withPending: (base, itemId) => (inFlight.get(itemId) ?? []).reduce(lay, base),
    none: () => inFlight.size === 0,
  };
};

/**
 * The list read again after a change whose answer does not say what the rows are now (one of many, D-511). A read answered under a
 * change in flight would draw its row as it was, and a change lets a read under way go: so the read waits until nothing is in
 * flight, and one let go is made again then.
 */
export interface OwedRead {
  /** The rows are to be read again: now, or once what is in flight is answered. */
  readonly owe: () => void;
  /** A change begins, which lets the read under way go. */
  readonly letGo: () => void;
  /** A change ended: the read owed is made if it was the last in flight. */
  readonly settled: () => void;
}

export const owedRead = (read: () => Promise<unknown>, quiet: () => boolean): OwedRead => {
  let isOwed = false;
  let underWay: Promise<unknown> | null = null;
  const settled = (): void => {
    if (!isOwed || !quiet()) return;
    isOwed = false;
    const made = read();
    underWay = made;
    const over = (): void => {
      if (underWay === made) underWay = null;
    };
    void made.then(over, over);
  };
  return {
    owe: (): void => {
      isOwed = true;
      settled();
    },
    letGo: (): void => {
      if (underWay === null) return;
      underWay = null;
      isOwed = true;
    },
    settled,
  };
};
