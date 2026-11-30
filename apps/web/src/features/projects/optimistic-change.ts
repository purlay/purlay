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
import { isUnconfirmedMutation } from '../../data/errors';
import { useReducedMotion } from '../../ui/reduced-motion';
import { useWorkspace } from '../shell/workspace';
import {
  patchSnapshot,
  projectSnapshotKey,
  removeFromSnapshot,
  snapshotItemOf,
} from './project-store';
import { useProjectsApi } from './projects-api';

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
] as const satisfies readonly (keyof SnapshotItem)[];

type ChangedField = (typeof CHANGED_FIELDS)[number];

/** What a change shown at once looks like on its row: the fields it sets. */
type OptimisticFields = Partial<Pick<SnapshotItem, ChangedField>>;

/**
 * How a change ended: settled by the server's answer, which its row now is, naming any field the person did not touch that the
 * answer changed (somebody else's write landed between) and who wrote it (`changedBy`, from the answer's `previousUpdatedBy`;
 * `null` when nothing changed elsewhere or nobody is known); or refused, its row put back as it was before the change.
 */
export type ChangeOutcome =
  | {
      readonly kind: 'settled';
      readonly item: ChangedWorkItem;
      readonly changedElsewhere: readonly ChangedField[];
      readonly changedBy: string | null;
    }
  | { readonly kind: 'refused'; readonly failure: unknown; readonly restored: SnapshotItem };

export interface OptimisticChanges {
  /** Shows `optimistic` on the item's row now, sends `request` after any change to the item still in flight, and settles. */
  readonly change: (
    itemId: string,
    optimistic: OptimisticFields,
    request: UpdateWorkItemRequest,
  ) => Promise<ChangeOutcome>;
}

interface Pending {
  readonly fields: OptimisticFields;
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
  send,
  onMoveBack,
}: {
  readonly client: QueryClient;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly send: (itemId: string, request: UpdateWorkItemRequest) => Promise<ChangedWorkItem>;
  readonly onMoveBack: (itemId: string) => void;
}): OptimisticChanges => {
  const queues = new Map<string, Promise<unknown>>();
  const inFlight = new Map<string, Pending[]>();
  const rowOf = (itemId: string): SnapshotItem | undefined =>
    client
      .getQueryData<ProjectSnapshot>(projectSnapshotKey(workspaceId, projectId))
      ?.items.find((item) => item.id === itemId);
  /** A row with the changes still in flight laid over it, in the order they were made. */
  const withPending = (base: SnapshotItem, itemId: string): SnapshotItem =>
    (inFlight.get(itemId) ?? []).reduce<SnapshotItem>(
      (row, pending) => ({ ...row, ...pending.fields }),
      base,
    );
  const settle = (itemId: string, pending: Pending): void => {
    const left = (inFlight.get(itemId) ?? []).filter((each) => each !== pending);
    if (left.length === 0) inFlight.delete(itemId);
    else inFlight.set(itemId, left);
  };

  const change: OptimisticChanges['change'] = (itemId, optimistic, request) => {
    const before = rowOf(itemId);
    const pending: Pending = { fields: optimistic };
    inFlight.set(itemId, [...(inFlight.get(itemId) ?? []), pending]);
    // A read of the snapshot already in flight would overwrite the change with what was there before it: it is let go.
    void client.cancelQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
    if (before !== undefined)
      patchSnapshot(client, workspaceId, projectId, { ...before, ...optimistic });
    const run = async (): Promise<ChangeOutcome> => {
      try {
        const item = await send(itemId, request);
        settle(itemId, pending);
        const answered = snapshotItemOf(item);
        if (answered === null || item.projectId !== projectId) {
          removeFromSnapshot(client, workspaceId, projectId, itemId);
        } else {
          patchSnapshot(client, workspaceId, projectId, withPending(answered, itemId));
        }
        const expected: Partial<SnapshotItem> = { ...before, ...optimistic };
        const changedElsewhere =
          answered === null || before === undefined
            ? []
            : CHANGED_FIELDS.filter(
                (field) => !(field in optimistic) && answered[field] !== expected[field],
              );
        const changedBy = changedElsewhere.length === 0 ? null : item.previousUpdatedBy;
        return { kind: 'settled', item, changedElsewhere, changedBy };
      } catch (failure) {
        settle(itemId, pending);
        const current = rowOf(itemId);
        // This change's fields taken off, every other change still in flight kept.
        const restored =
          before === undefined
            ? undefined
            : withPending(
                current === undefined
                  ? before
                  : {
                      ...current,
                      ...Object.fromEntries(
                        Object.keys(optimistic).map((field) => [
                          field,
                          before[field as ChangedField],
                        ]),
                      ),
                    },
                itemId,
              );
        if (restored !== undefined) patchSnapshot(client, workspaceId, projectId, restored);
        onMoveBack(itemId);
        if (isUnconfirmedMutation(failure))
          void client.invalidateQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
        return { kind: 'refused', failure, restored: restored ?? before ?? emptyRow(itemId) };
      }
    };
    // Sent at once when nothing of the item's is in flight, so the request leaves in the turn of the click; else after it.
    const previous = queues.get(itemId);
    const queued = previous === undefined ? run() : previous.then(run, run);
    queues.set(itemId, queued);
    void queued.then(() => {
      if (queues.get(itemId) === queued) queues.delete(itemId);
    });
    return queued;
  };
  return { change };
};

/** A row for an item the snapshot no longer held when its change was refused: its id, and nothing to draw. */
const emptyRow = (itemId: string): SnapshotItem => ({
  id: itemId,
  number: 1,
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
        send: (itemId, request) => api.updateWorkItem(workspace.id, itemId, request),
        onMoveBack: (itemId) => {
          if (!reduced) moveBack.current(itemId);
        },
      }),
    [api, client, workspace.id, projectId, reduced],
  );
};
