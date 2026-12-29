/**
 * A change of many items of a list shown at once and sent together (D-511): the rows change before the request leaves, in one step;
 * what the server took stays, what it refused goes back as it was. It takes its place in each item's turn, so a person's own edit
 * of one of them goes before it or after it, never against it.
 *
 * - **Somebody else's write is never overwritten.** Each item is sent against the row the person's change is measured from. Refused
 *   as changed since (`WORK_ITEM_CHANGED`), the items are read once and each goes as a change of one does (`courseOf`): sent again
 *   against the row as it is where nobody else's value is in its way, left as they put it where one is.
 * - **`unchanged` is not this run's doing**, unless its request was sent twice: an Undo of it would take back what somebody else did.
 * - **The answer has an item's time and nothing else of it**: what the server worked out (a rank, a depth, when it was finished) is
 *   read again once, when nothing is in flight.
 * - **What is finished goes from the deepest up, and what is reopened from the top down**: an item is not done over open ones, nor
 *   open under one that is done, and past one request the server sees only the part it is given.
 */

import {
  WORK_ITEM_CHANGES_BODY_MAX_BYTES,
  type SnapshotItem,
  type WorkItemSet,
  type WorkItemState,
} from '@purlay/types';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { isApiError } from '../../data/errors';
import {
  undone,
  type ChangesInFlight,
  type OptimisticFields,
  type OwedRead,
  type Pending,
} from './changes-in-flight';
import { conflictOf, courseOf } from './conflict';
import { withShown } from './fields/field-values';
import type { ItemTurns, UnguardedRequest } from './item-turns';
import { jsonBytes, sendMany } from './many-items';
import type { HeldRows } from './project-store';

/** What one item is to become. */
export interface ManyChange {
  /** The row the person's change is measured from, whose `updatedAt` guards it. */
  readonly from: SnapshotItem;
  readonly shown: OptimisticFields;
  readonly request: WorkItemSet;
}

/** What became of it. */
export type ManyChangeEnd =
  /** This run changed it; `updatedAt` is the item's own since, which guards its Undo. */
  | { readonly kind: 'changed'; readonly updatedAt: string }
  /** It was so already, or became so by somebody else's write. */
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'refused'; readonly failure: unknown }
  /** The run stopped at it or before it: `asked` where no answer came, so it may have been changed. */
  | { readonly kind: 'left'; readonly failure: unknown; readonly asked: boolean };

/** Each item once; what became of each, by its id. */
export type ChangeMany = (
  changes: readonly ManyChange[],
  options: {
    /** Whether the person who asked is still on the page (`whilePersonHere`). */
    readonly here: () => boolean;
    readonly onProgress?: (done: number) => void;
  },
) => Promise<ReadonlyMap<string, ManyChangeEnd>>;
type Options = Parameters<ChangeMany>[1];
type Ends = ReadonlyMap<string, ManyChangeEnd>;

/** The room a body has left for its items, past what is written around them. */
const ITEMS_BYTES_MAX = WORK_ITEM_CHANGES_BODY_MAX_BYTES - 1_000;

interface Showing extends ManyChange {
  /** The row as the list had it before the change was shown; none where the list does not hold the item. */
  readonly before: SnapshotItem | undefined;
  readonly pending: Pending;
}

const isStale = (end: ManyChangeEnd | undefined): boolean =>
  end?.kind === 'refused' && isApiError(end.failure) && end.failure.code === 'WORK_ITEM_CHANGED';

/** One item's change on its way to the server. */
export interface ChangeToSend {
  readonly itemId: string;
  readonly depth: number;
  /** What it finishes or reopens the item to; none for a change of anything else. */
  readonly state: WorkItemState | undefined;
  /** The time that guards it; none where the last write is to win, as for an item of no project. */
  readonly expectedUpdatedAt: string | undefined;
  readonly set: WorkItemSet;
}

/** The changes in the order they are asked for: as given, but for a finish or a reopen. */
const inSendingOrder = (changes: readonly ChangeToSend[]): readonly ChangeToSend[] => {
  const state = changes[0]?.state;
  if (state === undefined) return changes;
  const down = state === 'open' ? 1 : -1;
  return changes.toSorted((one, two) => (one.depth - two.depth) * down);
};

/** Sends the changes, as many in a request as it takes, and says what became of each item. The one way many are sent. */
export const sendChanges = async (
  api: Pick<ProjectsApi, 'changeWorkItems'>,
  workspaceId: string,
  changes: readonly ChangeToSend[],
  options: Options,
): Promise<Ends> => {
  const asked = inSendingOrder(changes).map(({ itemId, expectedUpdatedAt, set }) => ({
    itemId,
    ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }),
    set,
  }));
  const ends = await sendMany(asked, {
    ...options,
    send: (part) => api.changeWorkItems(workspaceId, { changes: [...part] }),
    room: { bytesOf: jsonBytes, max: ITEMS_BYTES_MAX },
  });
  const endOf = (end: (typeof ends)[number] | undefined): ManyChangeEnd => {
    if (end === undefined) return { kind: 'left', failure: null, asked: false };
    if (end.kind !== 'done') return end;
    const { outcome, updatedAt } = end.answer;
    if (outcome === 'unchanged' && !end.again) return { kind: 'unchanged' };
    return { kind: 'changed', updatedAt };
  };
  return new Map(asked.map(({ itemId }, at) => [itemId, endOf(ends[at])]));
};

export const manyChanges = ({
  workspaceId,
  api,
  shape,
  readAll,
  rows: { rowOf, patch, stopReading },
  flight: { add, settle, withPending },
  turns: { inTurn, expectedAt, wrote },
  owed,
  onMoveBack,
}: {
  readonly workspaceId: string;
  readonly api: Pick<ProjectsApi, 'changeWorkItems'>;
  /** A change as this list's server takes it. */
  readonly shape: (change: UnguardedRequest) => UnguardedRequest;
  /** Every row of the list as the server has it now. */
  readonly readAll: () => Promise<readonly SnapshotItem[]>;
  readonly rows: HeldRows;
  readonly flight: ChangesInFlight;
  readonly turns: Pick<ItemTurns, 'inTurn' | 'expectedAt' | 'wrote'>;
  readonly owed: OwedRead;
  readonly onMoveBack: (itemId: string) => void;
}): ChangeMany => {
  const send = async (changes: readonly ManyChange[], options: Options): Promise<Ends> => {
    // Read once the items' turns have come: a write of the person's own that was before this one has moved the time on.
    const asked = changes.map(({ from, shown, request }) => ({
      itemId: from.id,
      depth: from.depth,
      state: shown.state,
      expectedUpdatedAt: expectedAt(from.id, from.updatedAt),
      set: shape(request),
    }));
    const ends = await sendChanges(api, workspaceId, asked, options);
    for (const { itemId, expectedUpdatedAt } of asked) {
      const end = ends.get(itemId);
      if (end?.kind === 'changed') wrote(itemId, expectedUpdatedAt, end.updatedAt);
    }
    return ends;
  };

  /** Those refused as changed since that nobody else's value is in the way of, sent again against the rows as they are. */
  const sendStaleAgain = async (
    changes: readonly ManyChange[],
    first: Ends,
    { here }: Options,
  ): Promise<Ends> => {
    const stale = changes.filter(({ from }) => isStale(first.get(from.id)));
    if (stale.length === 0 || !here()) return first;
    // Not read, they stay refused as changed since, which they were.
    const rows = await readAll().catch(() => []);
    const now = new Map(rows.map((row) => [row.id, row] as const));
    const held: [string, ManyChangeEnd][] = [];
    const again: ManyChange[] = [];
    for (const change of stale) {
      const { from, shown, request } = change;
      const current = now.get(from.id);
      if (current === undefined) continue;
      const course = courseOf(current, shown, conflictOf(from, current, request, shown).both);
      if (course === 'held') held.push([from.id, { kind: 'unchanged' }]);
      else if (course === 'resend') again.push({ ...change, from: current });
    }
    const resent: Ends = again.length === 0 ? new Map() : await send(again, { here });
    return new Map([...first, ...held, ...resent]);
  };

  /** The rows as they are to be drawn once it is known what became of each. */
  const settled = (showing: readonly Showing[], ends: Ends): readonly SnapshotItem[] => {
    for (const { from, pending } of showing) settle(from.id, pending);
    return showing.flatMap(({ from, shown, before }) => {
      const now = rowOf(from.id);
      const end = ends.get(from.id);
      if (now === undefined || before === undefined || end === undefined) return [];
      if (end.kind === 'changed')
        return [withPending({ ...withShown(now, shown), updatedAt: end.updatedAt }, from.id)];
      if (end.kind === 'unchanged') return [withPending(withShown(now, shown), from.id)];
      return [withPending(withShown(now, undone(before, shown)), from.id)];
    });
  };

  return (changes, options) => {
    const showing = changes.map((change): Showing => ({
      ...change,
      before: rowOf(change.from.id),
      pending: { fields: change.shown },
    }));
    for (const { from, pending } of showing) add(from.id, pending);
    owed.letGo();
    stopReading();
    patch(
      ...showing.flatMap(({ before, shown }) =>
        before === undefined ? [] : [withShown(before, shown)],
      ),
    );
    return inTurn(
      changes.map(({ from }) => from.id),
      async () => {
        const first = await send(changes, options);
        const ends = await sendStaleAgain(changes, first, options);
        patch(...settled(showing, ends));
        // The person has gone, and what was held of them with them: nothing is read for the next one.
        if (!options.here()) return ends;
        for (const { from } of showing) {
          const kind = ends.get(from.id)?.kind;
          if (kind === 'refused' || kind === 'left') onMoveBack(from.id);
        }
        owed.owe();
        return ends;
      },
    );
  };
};
