/**
 * A change to an item of a project shown at once (D-366, design §6.25): the row in the project's snapshot changes before the
 * request leaves, the server's answer settles it, and a refusal puts it back. Loaded with a project's screen, not with the
 * module's entry: only a project's views and its item panel change items this way.
 */
import { useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ChangedWorkItem, SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { isApiError, isUnconfirmedMutation } from '../../data/errors';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { savingItems } from '../../data/project-cache';
import { useReducedMotion } from '../../ui/reduced-motion';
import { useWorkspace } from '../shell/workspace';
import {
  answeredRowOf,
  type AnsweredItem,
  heldRows,
  patchSnapshot,
  projectSnapshotKey,
  removeFromSnapshot,
} from './project-store';
import {
  changesInFlight,
  endOfFailed,
  owedRead,
  type OptimisticFields,
  type Pending,
} from './changes-in-flight';
import { ITEM_FIELDS, type ItemField } from './changed-fields';
import { holdsAll, measuredFrom } from './conflict';
import { valueField, valuesChanged, withShown, type ValueField } from './fields/field-values';
import { itemTurns, type ItemTurns, type UnguardedRequest } from './item-turns';
import { manyChanges, type ChangeMany } from './many-changes';
import { useProjectsApi } from './projects-api';
import { sameValue } from './same-value';

/**
 * What an answer changed that the change did not set, against the row the change expected (`expected`, the row before it with
 * the change laid over): somebody else's write that landed between, each value by its field.
 */
const elsewhere = (
  answered: SnapshotItem,
  expected: SnapshotItem,
  change: OptimisticFields,
): readonly (ItemField | ValueField)[] => {
  const set = new Set(Object.keys(change.values ?? {}).map(valueField));
  return [
    ...ITEM_FIELDS.filter(
      (field) => !(field in change) && !sameValue(answered[field], expected[field]),
    ),
    ...valuesChanged(answered, expected).filter((field) => !set.has(field)),
  ];
};

/**
 * How a change ended: settled by the server's answer, which its row now is, naming any field the person did not touch that the
 * answer changed (somebody else's write landed between) and who wrote it (`changedBy`, from the answer's `previousUpdatedBy`;
 * `null` when nothing changed elsewhere or nobody is known); or refused, its row put back as it was before the change.
 */
export type ChangeOutcome =
  | {
      readonly kind: 'settled';
      readonly item: ChangedWorkItem;
      readonly changedElsewhere: readonly (ItemField | ValueField)[];
      readonly changedBy: string | null;
      /** The item, read again before it was sent, held it already: nothing was sent now. */
      readonly found?: true;
    }
  | { readonly kind: 'refused'; readonly failure: unknown; readonly restored: SnapshotItem }
  /**
   * A guarded change the server refused as stale (`WORK_ITEM_CHANGED`: somebody wrote since the person's view, and nothing
   * was written): the item read again, `current`, which its row now shows, and `shown`, the row the change is
   * measured from (`measuredFrom`).
   */
  | { readonly kind: 'conflict'; readonly shown: SnapshotItem; readonly current: SnapshotItem };

/**
 * What a change is sent against: `none`, the last write wins (a reorder, which is the item's place, not its words); `now`, the
 * row as the snapshot has it as the change leaves (a change made in one gesture: a click, a drop); or the row the person
 * `seen` when they began (an editor or a menu opened, #1980), so a write that landed while they were typing or choosing is
 * refused instead of overwritten.
 */
export type ChangeGuard = 'none' | 'now' | { readonly seen: SnapshotItem };

export interface OptimisticChanges {
  /**
   * Shows `optimistic` on the item's row now, sends `request` after any change to the item still in flight, and settles.
   * `guard` sends it with the `updatedAt` the person saw, so a write they did not see refuses it instead of being
   * overwritten (a `conflict` outcome, whose `shown` is the row they saw). `reread` (Try again, spec §7.8) reads the item
   * first and settles the change as saved where the item already holds it: the first send's answer may have been lost.
   */
  readonly change: (
    itemId: string,
    optimistic: OptimisticFields,
    request: UpdateWorkItemRequest,
    guard?: ChangeGuard,
    options?: { readonly reread?: boolean },
  ) => Promise<ChangeOutcome>;
  /** Many changes shown at once and sent together (`many-changes.ts`), each in its item's turn among the changes above. */
  readonly changeMany: ChangeMany;
  /**
   * A guarded write of the item that nothing is shown of before its answer (the description's save, #1992), in its turn among
   * the changes above and the person's own as they are: it is sent against `seen` carried on by their earlier writes, which
   * `sending` is told, and its answer is carried on for their later ones. A failure is the caller's, as it came.
   */
  readonly write: (
    itemId: string,
    seen: string,
    request: UnguardedRequest,
    sending?: (expectedUpdatedAt: string) => void,
  ) => Promise<ChangedWorkItem>;
}

/** How a list's server takes a change, and how the list draws its answer. */
interface ListServer {
  readonly api: Pick<ProjectsApi, 'updateWorkItem'>;
  readonly workspaceId: string;
  readonly shape: (change: UnguardedRequest) => UnguardedRequest;
  readonly draw: (item: ChangedWorkItem) => ChangedWorkItem;
}

/** The items' turns over a list's server. */
const listTurns = ({ api, workspaceId, shape, draw }: ListServer): ItemTurns => {
  const turns = itemTurns((itemId, request) => api.updateWorkItem(workspaceId, itemId, request));
  return {
    ...turns,
    send: async (itemId, request, against) =>
      draw(await turns.send(itemId, shape(request), against)),
  };
};

/**
 * Every change of an item, one or many, is a save of the items: no read of them lands over it (D-514). The save ends beside
 * its answer, which is heard no later for it, so the row is drawn with what is said under it.
 */
const asSaves =
  (client: QueryClient, workspaceId: string, projectId: string) =>
  <Args extends unknown[], Answer>(
    ask: (...args: Args) => Promise<Answer>,
  ): ((...args: Args) => Promise<Answer>) =>
  (...args) => {
    const saved = savingItems(client, workspaceId, projectId);
    const answer = ask(...args);
    void answer.then(saved, saved);
    return answer;
  };

/** How a list's server takes its items' changes and answers them: a project's, or that of the items in none (`no-project.ts`). */
export interface ItemsServer {
  /** A change as this list's server takes it, before its guard is put on. */
  readonly shape?: (change: UnguardedRequest) => UnguardedRequest;
  /** An answer as this list draws it. */
  readonly draw?: (item: ChangedWorkItem) => ChangedWorkItem;
  /** The item as the server has it now, with the labels it wears: read after a guarded change was refused as stale. */
  readonly read: (itemId: string) => Promise<AnsweredItem>;
  /** Every row of the list as the server has it now: read after some of many were refused as stale. */
  readonly readAll: (signal?: AbortSignal) => Promise<readonly SnapshotItem[]>;
}

/**
 * The one way an item's change is shown at once (D-366, design §6.25): the row in the project's snapshot changes before the
 * request leaves, so it moves in the frame of the click; the server's answer replaces it, being the authority; a refusal or a
 * failure of the network puts it back as it was before this change (`onMoveBack` plays the move back, which reduced motion
 * makes instant) and says why through the outcome. A second change to one item is sent once the first is answered, and shows
 * all along: each answer is laid under the changes still in flight. A failure that leaves it unknown whether the change was
 * made (the network's) reads the snapshot again. Creates and deletes are not shown before their answer: an id is the server's.
 */
export const optimisticChanges = ({
  client,
  workspaceId,
  projectId,
  api,
  shape = (change: UnguardedRequest): UnguardedRequest => change,
  draw = (item: ChangedWorkItem): ChangedWorkItem => item,
  read,
  readAll,
  onMoveBack,
}: ItemsServer & {
  readonly client: QueryClient;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly api: Pick<ProjectsApi, 'updateWorkItem' | 'changeWorkItems'>;
  readonly onMoveBack: (itemId: string) => void;
}): OptimisticChanges => {
  const turns = listTurns({ api, workspaceId, shape, draw });
  const { inTurn, expectedAt, send } = turns;
  const rows = heldRows(client, workspaceId, projectId);
  const { rowOf, patch } = rows;
  const flight = changesInFlight(rows.definitions);
  const { add, settle, without, readInstead, withPending } = flight;
  const answeredRow = (
    item: AnsweredItem,
    before?: SnapshotItem,
  ): ReturnType<typeof answeredRowOf> =>
    answeredRowOf(client, workspaceId, projectId, item, before);
  /** Reads the snapshot again: an answer wore a label made since it was read, which its `labels` do not hold yet. */
  const relearn = (): void => {
    void rows.readAgain();
  };
  const owed = owedRead(rows.readAgain, flight.none);

  const change: OptimisticChanges['change'] = (
    itemId,
    optimistic,
    request,
    guard = 'none',
    options,
  ) => {
    const before = rowOf(itemId);
    // The row the person's change is measured against: what they saw, which a conflict names as the row they changed.
    const seenRow = typeof guard === 'object' ? guard.seen : guard === 'now' ? before : undefined;
    const seen = seenRow?.updatedAt;
    const pending: Pending = { fields: optimistic, before };
    const drawn = add(itemId, pending);
    // A read of the snapshot already in flight would overwrite the change with what was there before it: it is let go.
    owed.letGo();
    rows.stopReading();
    if (drawn !== undefined) patch(drawn);
    const run = async (): Promise<ChangeOutcome> => {
      const against = seen === undefined ? undefined : expectedAt(itemId, seen);
      try {
        if (options?.reread === true) {
          // Try again (spec §7.8): a first send whose answer was lost may have been taken. An item that already holds what this
          // change shows is saved as it is, never sent twice nor refused as somebody else's write.
          const stored = await read(itemId);
          const fresh = answeredRow(stored, before);
          if (
            fresh.row !== null &&
            stored.projectId === projectId &&
            holdsAll(fresh.row, optimistic)
          ) {
            settle(itemId, pending, 'taken');
            patch(withPending(fresh.row, itemId));
            if (fresh.unknownRefs) relearn();
            return {
              kind: 'settled',
              item: answerOfRead(stored),
              changedElsewhere: [],
              changedBy: null,
              found: true,
            };
          }
        }
        const item = await send(itemId, request, against);
        settle(itemId, pending, 'taken');
        const { row: answered, unknownRefs } = answeredRow(item, before);
        if (answered === null || item.projectId !== projectId) {
          removeFromSnapshot(client, workspaceId, projectId, itemId);
        } else {
          patch(withPending(answered, itemId));
          if (unknownRefs) relearn();
        }
        const changedElsewhere: readonly (ItemField | ValueField)[] =
          answered === null || before === undefined
            ? []
            : elsewhere(answered, withShown(before, optimistic), optimistic);
        const changedBy = changedElsewhere.length === 0 ? null : item.previousUpdatedBy;
        return { kind: 'settled', item, changedElsewhere, changedBy };
      } catch (failure) {
        settle(itemId, pending, endOfFailed(failure));
        if (
          before !== undefined &&
          seenRow !== undefined &&
          isApiError(failure) &&
          failure.code === 'WORK_ITEM_CHANGED'
        ) {
          const reread = await read(itemId).then(
            (item) => answeredRow(item, before),
            () => null,
          );
          const fresh = reread?.row ?? null;
          if (fresh !== null) {
            const shown = measuredFrom(seenRow, fresh);
            readInstead(itemId, pending, fresh);
            patch(withPending(fresh, itemId));
            if (reread?.unknownRefs === true) relearn();
            return { kind: 'conflict', shown, current: fresh };
          }
        }
        const current = rowOf(itemId) ?? drawn;
        // This change's fields taken off, every other change still in flight kept.
        const restored =
          current === undefined
            ? undefined
            : withPending(without(current, itemId, pending), itemId);
        if (restored !== undefined) patch(restored);
        onMoveBack(itemId);
        if (isUnconfirmedMutation(failure)) relearn();
        return { kind: 'refused', failure, restored: restored ?? emptyRow(itemId) };
      }
    };
    return inTurn([itemId], () => {
      const ended = run();
      // Beside the end, not before it: what the end says under the row is drawn in the row's own frame (`afterRowsDrawn`).
      void ended.then(owed.settled, owed.settled);
      return ended;
    });
  };

  const write: OptimisticChanges['write'] = (itemId, seen, request, sending) =>
    inTurn([itemId], async () => {
      const against = expectedAt(itemId, seen);
      sending?.(against);
      const item = await send(itemId, request, against);
      // The row's time follows, under any change still in flight.
      if (item.projectId !== null) {
        const { row, unknownRefs } = answeredRowOf(client, workspaceId, item.projectId, item);
        if (row !== null)
          patchSnapshot(client, workspaceId, item.projectId, withPending(row, itemId));
        // A label, a field or an option made since the snapshot was read is learnt by reading it again.
        if (unknownRefs)
          void client.invalidateQueries({
            queryKey: projectSnapshotKey(workspaceId, item.projectId),
          });
      }
      return item;
    });
  const many = { workspaceId, api, shape, readAll, rows, flight, turns, owed, onMoveBack };
  const saves = asSaves(client, workspaceId, projectId);
  return { change: saves(change), changeMany: saves(manyChanges(many)), write: saves(write) };
};

/**
 * An item read, given as the answer to a change it already holds: nothing was written now, so the writer before it is the
 * one it names. Its labels and values are copied, as an answer's are the caller's to keep.
 */
const answerOfRead = ({ labelIds, fieldValues, ...item }: AnsweredItem): ChangedWorkItem => ({
  ...item,
  ...(labelIds === undefined ? {} : { labelIds: [...labelIds] }),
  ...(fieldValues === undefined ? {} : { fieldValues: { ...fieldValues } }),
  previousUpdatedBy: item.updatedBy,
});

/** A row for an item the snapshot no longer held when its change was refused: its id, and nothing to draw. */
const emptyRow = (itemId: string): SnapshotItem => ({
  id: itemId,
  number: 1,
  rank: 'V',
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: '',
  title: '',
  state: 'open',
  statusId: '',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '',
  updatedBy: null,
  createdBy: null,
});

/** The server of a list, made for the workspace and the project the list is of. */
export type ItemsServerOf = (
  api: ProjectsApi,
  workspaceId: string,
  projectId: string,
) => ItemsServer;

/** A project's items: its server takes and answers their changes as they are. */
export const projectServer: ItemsServerOf = (api, workspaceId, projectId) => ({
  read: (itemId) => api.workItem(workspaceId, itemId),
  readAll: async (signal) => (await api.projectSnapshot(workspaceId, projectId, signal)).items,
});

/**
 * A list's changes shown at once, sent through the module's client: a project's, or those of the list whose server is given
 * (`serverOf`, the same function on every draw). `onMoveBack` is the screen's, which plays the move back (`ui/motion.ts`'s
 * `move-back`), or nothing under reduced motion.
 */
export const useOptimisticChanges = (
  projectId: string,
  onMoveBack: (itemId: string) => void,
  serverOf: ItemsServerOf = projectServer,
): OptimisticChanges => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const reduced = useReducedMotion();
  const moveBack = useRef(onMoveBack);
  moveBack.current = onMoveBack;
  return useMemo(
    () =>
      optimisticChanges({
        client,
        workspaceId: workspace.id,
        projectId,
        api,
        ...serverOf(api, workspace.id, projectId),
        onMoveBack: (itemId) => {
          if (!reduced) moveBack.current(itemId);
        },
      }),
    [api, client, workspace.id, projectId, serverOf, reduced],
  );
};
