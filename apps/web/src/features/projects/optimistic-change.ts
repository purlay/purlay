/**
 * A change to an item of a project shown at once (D-366, design §6.25): the row in the project's snapshot changes before the
 * request leaves, the server's answer settles it, and a refusal puts it back. Loaded with a project's screen, not with the
 * module's entry: only a project's views and its item panel change items this way.
 */
import { useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  ChangedWorkItem,
  ProjectSnapshot,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import { isApiError, isUnconfirmedMutation } from '../../data/errors';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { useReducedMotion } from '../../ui/reduced-motion';
import { useWorkspace } from '../shell/workspace';
import {
  answeredRowOf,
  type AnsweredItem,
  patchSnapshot,
  projectSnapshotKey,
  removeFromSnapshot,
  snapshotRowOf,
} from './project-store';
import { holdsAll } from './conflict';
import {
  valueField,
  valuesChanged,
  withShown,
  type ShownFields,
  type ValueField,
  type ValuesPatch,
} from './fields/field-values';
import { itemTurns, type ItemTurns, type UnguardedRequest } from './item-turns';
import { useProjectsApi } from './projects-api';
import { sameValue } from './same-value';

/** The fields of a row a person changes; the rest (its depth, its times) follow from them on the server. */
const CHANGED_FIELDS = [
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
type ChangedField = (typeof CHANGED_FIELDS)[number] | 'rank';

/**
 * What a change shown at once looks like on its row: the fields it sets, and the values of its project's fields it sets, each
 * by its place (D-457), laid over the row one by one (`withShown`).
 */
type OptimisticFields = Partial<Pick<SnapshotItem, ChangedField>> & {
  readonly values?: ValuesPatch;
};

/**
 * What an answer changed that the change did not set, against the row the change expected (`expected`, the row before it with
 * the change laid over): somebody else's write that landed between, each value by its field.
 */
const elsewhere = (
  answered: SnapshotItem,
  expected: SnapshotItem,
  change: OptimisticFields,
): readonly (ChangedField | ValueField)[] => {
  const set = new Set(Object.keys(change.values ?? {}).map(valueField));
  return [
    ...CHANGED_FIELDS.filter(
      (field) => !(field in change) && !sameValue(answered[field], expected[field]),
    ),
    ...valuesChanged(answered, expected).filter((field) => !set.has(field)),
  ];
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

/**
 * How a change ended: settled by the server's answer, which its row now is, naming any field the person did not touch that the
 * answer changed (somebody else's write landed between) and who wrote it (`changedBy`, from the answer's `previousUpdatedBy`;
 * `null` when nothing changed elsewhere or nobody is known); or refused, its row put back as it was before the change.
 */
export type ChangeOutcome =
  | {
      readonly kind: 'settled';
      readonly item: ChangedWorkItem;
      readonly changedElsewhere: readonly (ChangedField | ValueField)[];
      readonly changedBy: string | null;
    }
  | { readonly kind: 'refused'; readonly failure: unknown; readonly restored: SnapshotItem }
  /**
   * A guarded change the server refused as stale (`WORK_ITEM_CHANGED`: somebody wrote since the person's view, and nothing
   * was written): the item read again, `current`, which its row now shows, and `shown`, the row the person changed.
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

interface Pending {
  readonly fields: OptimisticFields;
}

/** The changes shown and not yet answered, by item, in the order they were made. */
const changesInFlight = (): {
  readonly add: (itemId: string, pending: Pending) => void;
  readonly settle: (itemId: string, pending: Pending) => void;
  /** A row with the changes still in flight laid over it. */
  readonly withPending: (base: SnapshotItem, itemId: string) => SnapshotItem;
} => {
  const inFlight = new Map<string, Pending[]>();
  return {
    add: (itemId: string, pending: Pending): void => {
      inFlight.set(itemId, [...(inFlight.get(itemId) ?? []), pending]);
    },
    settle: (itemId: string, pending: Pending): void => {
      const left = (inFlight.get(itemId) ?? []).filter((each) => each !== pending);
      if (left.length === 0) inFlight.delete(itemId);
      else inFlight.set(itemId, left);
    },
    withPending: (base, itemId) =>
      (inFlight.get(itemId) ?? []).reduce<SnapshotItem>(
        (row, pending) => withShown(row, pending.fields),
        base,
      ),
  };
};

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
  onMoveBack,
}: {
  readonly client: QueryClient;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly api: Pick<ProjectsApi, 'updateWorkItem'>;
  /** A change as this list's server takes it, before its guard is put on. */
  readonly shape?: (change: UnguardedRequest) => UnguardedRequest;
  /** An answer as this list draws it. */
  readonly draw?: (item: ChangedWorkItem) => ChangedWorkItem;
  /** The item as the server has it now, with the labels it wears: read after a guarded change was refused as stale. */
  readonly read: (itemId: string) => Promise<AnsweredItem>;
  readonly onMoveBack: (itemId: string) => void;
}): OptimisticChanges => {
  const { add, settle, withPending } = changesInFlight();
  const { inTurn, expectedAt, send } = listTurns({ api, workspaceId, shape, draw });
  const rowOf = (itemId: string): SnapshotItem | undefined => {
    const items = client.getQueryData<ProjectSnapshot>(
      projectSnapshotKey(workspaceId, projectId),
    )?.items;
    return items === undefined ? undefined : snapshotRowOf(items, itemId);
  };
  /** Reads the snapshot again: an answer wore a label made since it was read, which its `labels` do not hold yet. */
  const relearn = (): void => {
    void client.invalidateQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
  };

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
    const pending: Pending = { fields: optimistic };
    add(itemId, pending);
    // A read of the snapshot already in flight would overwrite the change with what was there before it: it is let go.
    void client.cancelQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
    if (before !== undefined)
      patchSnapshot(client, workspaceId, projectId, withShown(before, optimistic));
    const run = async (): Promise<ChangeOutcome> => {
      const against = seen === undefined ? undefined : expectedAt(itemId, seen);
      try {
        if (options?.reread === true) {
          // Try again (spec §7.8): a first send whose answer was lost may have been taken. An item that already holds what this
          // change shows is saved as it is, never sent twice nor refused as somebody else's write.
          const stored = await read(itemId);
          const fresh = answeredRowOf(client, workspaceId, projectId, stored, before);
          if (
            fresh.row !== null &&
            stored.projectId === projectId &&
            holdsAll(fresh.row, optimistic)
          ) {
            settle(itemId, pending);
            patchSnapshot(client, workspaceId, projectId, withPending(fresh.row, itemId));
            if (fresh.unknownRefs) relearn();
            return {
              kind: 'settled',
              item: answerOfRead(stored),
              changedElsewhere: [],
              changedBy: null,
            };
          }
        }
        const item = await send(itemId, request, against);
        settle(itemId, pending);
        const { row: answered, unknownRefs } = answeredRowOf(
          client,
          workspaceId,
          projectId,
          item,
          before,
        );
        if (answered === null || item.projectId !== projectId) {
          removeFromSnapshot(client, workspaceId, projectId, itemId);
        } else {
          patchSnapshot(client, workspaceId, projectId, withPending(answered, itemId));
          if (unknownRefs) relearn();
        }
        const changedElsewhere: readonly (ChangedField | ValueField)[] =
          answered === null || before === undefined
            ? []
            : elsewhere(answered, withShown(before, optimistic), optimistic);
        const changedBy = changedElsewhere.length === 0 ? null : item.previousUpdatedBy;
        return { kind: 'settled', item, changedElsewhere, changedBy };
      } catch (failure) {
        settle(itemId, pending);
        if (
          before !== undefined &&
          seenRow !== undefined &&
          isApiError(failure) &&
          failure.code === 'WORK_ITEM_CHANGED'
        ) {
          const reread = await read(itemId).then(
            (item) => answeredRowOf(client, workspaceId, projectId, item, before),
            () => null,
          );
          const fresh = reread?.row ?? null;
          if (fresh !== null) {
            patchSnapshot(client, workspaceId, projectId, withPending(fresh, itemId));
            if (reread?.unknownRefs === true) relearn();
            return { kind: 'conflict', shown: seenRow, current: fresh };
          }
        }
        const current = rowOf(itemId);
        // This change's fields taken off, every other change still in flight kept.
        const restored =
          before === undefined
            ? undefined
            : withPending(
                current === undefined ? before : withShown(current, undone(before, optimistic)),
                itemId,
              );
        if (restored !== undefined) patchSnapshot(client, workspaceId, projectId, restored);
        onMoveBack(itemId);
        if (isUnconfirmedMutation(failure))
          void client.invalidateQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
        return { kind: 'refused', failure, restored: restored ?? before ?? emptyRow(itemId) };
      }
    };
    return inTurn(itemId, run);
  };

  const write: OptimisticChanges['write'] = (itemId, seen, request, sending) =>
    inTurn(itemId, async () => {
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
  return { change, write };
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

/**
 * The project's changes shown at once, sent through the module's client; `onMoveBack` is the screen's, which plays the move
 * back (`ui/motion.ts`'s `move-back`), or nothing under reduced motion.
 */
export const useOptimisticChanges = (
  projectId: string,
  onMoveBack: (itemId: string) => void,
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
        read: (itemId) => api.workItem(workspace.id, itemId),
        onMoveBack: (itemId) => {
          if (!reduced) moveBack.current(itemId);
        },
      }),
    [api, client, workspace.id, projectId, reduced],
  );
};
