/**
 * What every place that changes a work item shares (D-364): asking and reading the list again either way, the server's
 * refusal said where it belongs, and the reason a title would be refused, said before anything is sent.
 */
import { useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  WORK_ITEM_TITLE_MAX,
  type ChangedWorkItem,
  type ProjectSnapshot,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type WorkItem,
} from '@purlay/types';
import { isApiError, isUnconfirmedMutation } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import type { MessageKey, Translate } from '../../i18n/types';
import { useToast } from '../../ui/toast';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { SAID_WHILE_TYPING, characters, titleProblem, type TitleProblem } from './work-item-text';
import {
  patchSnapshot,
  projectSnapshotKey,
  removeFromSnapshot,
  snapshotItemOf,
} from './project-store';
import { useProjectsApi } from './projects-api';
import { useReducedMotion } from '../../ui/reduced-motion';

/**
 * Whether Delete is offered on an item: to the one who made it and to the workspace's owners and admins, the rule the server
 * holds (`features/projects/work-items.ts`); anyone else is not shown the button.
 */
export const useCanDelete = (): ((item: WorkItem) => boolean) => {
  const { user } = useSession();
  const role = useWorkspaceRole();
  const admin = role === 'owner' || role === 'admin';
  const canDelete = (item: WorkItem): boolean => admin || item.createdBy === user.id;
  return canDelete;
};

/**
 * Asks, reads the list again either way, and says why when the server refused: in a toast, unless the
 * form that asked says it beside the field it concerns (`saidInPlace` answers whether it did). A failure
 * said here is taken back when the same change, asked again from the same place, succeeds: the toast
 * must not say the item was not deleted once it has been.
 */
export const useChange = (): ((
  ask: () => Promise<unknown>,
  failed: string,
  saidInPlace?: (failure: unknown) => boolean,
) => Promise<boolean>) => {
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const { show, dismiss } = useToast();
  const describe = useDescribeFailure();
  // The toast each kind of failure said, by its sentence: what a later success of the same change takes back.
  const said = useRef(new Map<string, number>());
  return async (ask, failed, saidInPlace) => {
    try {
      await ask();
      const earlier = said.current.get(failed);
      if (earlier !== undefined) {
        dismiss(earlier);
        said.current.delete(failed);
      }
      return true;
    } catch (failure) {
      if (saidInPlace?.(failure) !== true) {
        said.current.set(failed, show({ message: `${failed} ${describe(failure)}` }));
      }
      return false;
    } finally {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    }
  };
};

export type ItemField = 'title' | 'body';

/**
 * What is wrong with a field the server refused, by the field it names. The server's own words are for a
 * log (`data/failure.ts`); the rule each field breaks is the contract's (`name` and `plain-text`).
 */
export const REFUSED = {
  title: 'projects.items.titleInvalid',
  body: 'projects.items.bodyInvalid',
} as const satisfies Readonly<Record<ItemField, MessageKey>>;

/** The fields of an item a refusal names, title first; none for any other failure. */
export const refusedFields = (failure: unknown): readonly ItemField[] =>
  isApiError(failure) && failure.code === 'VALIDATION_FAILED'
    ? (['title', 'body'] as const).filter((field) => field in failure.fields)
    : [];

/** The sentence for each thing a title may be refused for, but its length, which says the count. */
const TITLE_REASON = {
  lineBreak: 'projects.items.title.lineBreak',
  tab: 'projects.items.title.tab',
  direction: 'projects.items.title.direction',
  control: 'projects.items.title.control',
  unsaveable: 'projects.items.titleInvalid',
  empty: 'projects.items.title.empty',
  blank: 'projects.items.title.blank',
  invisible: 'projects.items.title.invisible',
} as const satisfies Readonly<Record<Exclude<TitleProblem, 'tooLong'>, MessageKey>>;

/**
 * What is wrong with the title typed, said before anything is sent; null when nothing is, or nothing yet.
 * A new title with nothing to see is only said once the person has tried to send it (`tried`), or a first
 * keystroke would be scolded; a title being edited had words, so taking them all away is said at once.
 */
export const titleReason = (t: Translate, typed: string, tried: boolean): string | null => {
  const problem = titleProblem(typed);
  if (problem === null || (!tried && !SAID_WHILE_TYPING.has(problem))) return null;
  return problem === 'tooLong'
    ? t('projects.items.title.tooLong', {
        max: WORK_ITEM_TITLE_MAX,
        count: characters(typed.trim()),
      })
    : t(TITLE_REASON[problem]);
};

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
