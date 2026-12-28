/**
 * The changes shown on a list's rows and not yet answered (D-366), of one item or of many: what `optimistic-change.ts` lays over a
 * row, takes off it again, and waits for before the list is read again.
 */
import type { SnapshotItem } from '@purlay/types';
import { withShown, type ShownFields, type ValuesPatch } from './fields/field-values';

/** The fields of a row a person changes; the rest (its depth, its times) follow from them on the server. */
export const CHANGED_FIELDS = [
  'title',
  'state',
  'statusId',
  'assigneeId',
  'parentId',
  'startsOn',
  'dueOn',
  'estimateMinutes',
  'remainingMinutes',
  'priority',
  'labelRefs',
] as const satisfies readonly (keyof SnapshotItem)[];

/**
 * A field a change shows at once, the rank among them (a reorder, design §6.28): an item's place, which is never "somebody else's
 * change" of its content, so it is not one of `CHANGED_FIELDS`.
 */
export type ChangedField = (typeof CHANGED_FIELDS)[number] | 'rank';

/**
 * What a change shown at once looks like on its row: the fields it sets, and the values of its project's fields it sets, each
 * by its place (D-457), laid over the row one by one (`withShown`).
 */
export type OptimisticFields = Partial<Pick<SnapshotItem, ChangedField>> & {
  readonly values?: ValuesPatch;
};

/** The row as it was before a change, where the change set it: what taking the change off puts back. */
export const undone = (before: SnapshotItem, change: OptimisticFields): ShownFields => {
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
}

/** The changes shown and not yet answered, by item, in the order they were made. */
export interface ChangesInFlight {
  readonly add: (itemId: string, pending: Pending) => void;
  readonly settle: (itemId: string, pending: Pending) => void;
  /** A row with the changes still in flight laid over it. */
  readonly withPending: (base: SnapshotItem, itemId: string) => SnapshotItem;
  readonly none: () => boolean;
}

export const changesInFlight = (): ChangesInFlight => {
  const inFlight = new Map<string, Pending[]>();
  return {
    add: (itemId, pending): void => {
      inFlight.set(itemId, [...(inFlight.get(itemId) ?? []), pending]);
    },
    settle: (itemId, pending): void => {
      const left = (inFlight.get(itemId) ?? []).filter((each) => each !== pending);
      if (left.length === 0) inFlight.delete(itemId);
      else inFlight.set(itemId, left);
    },
    withPending: (base, itemId) =>
      (inFlight.get(itemId) ?? []).reduce<SnapshotItem>(
        (row, pending) => withShown(row, pending.fields),
        base,
      ),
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
