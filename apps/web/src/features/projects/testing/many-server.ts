/**
 * The test world's answers for many items at once (D-511), made of its answers for one: each item is judged on its own, one after
 * another, so what a test says of one item (`refuse`, `arrives`, `over`) holds for one of many. A failure that is the whole
 * request's (no connection, a session that is over, too fast) fails the whole of it, with nothing of it done.
 */
import type {
  AppErrorBody,
  ChangeWorkItemsRequest,
  ChangedWorkItems,
  DeleteWorkItemsRequest,
  DeletedWorkItems,
  RestoreWorkItemsRequest,
  RestoredWorkItems,
  SnapshotItem,
  UpdateWorkItemRequest,
  WorkItem,
} from '@purlay/types';
import { ApiError, isApiError } from '../../../data/errors';

/** What the server refuses a whole request for, whichever item it is met at. */
const WHOLE: ReadonlySet<string> = new Set([
  'NETWORK',
  'MALFORMED',
  'UNAUTHENTICATED',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'FACT_BACKLOG_FULL',
  'INTERNAL',
]);

const isWhole = (failure: unknown): boolean => !isApiError(failure) || WHOLE.has(failure.code);

/** The refusal as an answer of many carries it. */
const bodyOf = (failure: ApiError): AppErrorBody => {
  const details = {
    VALIDATION_FAILED: { fields: failure.fields },
    STAGE_HAS_OPEN_ITEMS: { open: failure.openItems ?? 1, container: true },
    BLOCKED_BY_OPEN_ITEM: failure.blocked,
    BLOCKING_LEAD_REQUIRED: failure.blockingLead,
    WIP_LIMIT_REACHED: failure.wipLimit,
  }[failure.code as string];
  return {
    code: failure.code,
    message: failure.message,
    ...(details == null ? {} : { details }),
  } as AppErrorBody;
};

const eachOf = async <Asked, Done>(
  asked: readonly Asked[],
  idOf: (each: Asked) => string,
  answer: (each: Asked) => Promise<Done>,
  asItWas: () => void,
): Promise<(Done | { itemId: string; outcome: 'refused'; error: AppErrorBody })[]> => {
  const results: (Done | { itemId: string; outcome: 'refused'; error: AppErrorBody })[] = [];
  for (const each of asked)
    try {
      results.push(await answer(each));
    } catch (failure) {
      if (!(failure instanceof ApiError) || isWhole(failure)) {
        asItWas();
        throw failure;
      }
      results.push({ itemId: idOf(each), outcome: 'refused', error: bodyOf(failure) });
    }
  return results;
};

export interface ManyServer {
  readonly changeWorkItems: (
    workspaceId: string,
    input: ChangeWorkItemsRequest,
  ) => Promise<ChangedWorkItems>;
  readonly deleteWorkItems: (
    workspaceId: string,
    input: DeleteWorkItemsRequest,
  ) => Promise<DeletedWorkItems>;
  readonly restoreWorkItems: (
    workspaceId: string,
    input: RestoreWorkItemsRequest,
  ) => Promise<RestoredWorkItems>;
}

/** What the answers read of an item, on a project's list or a person's own. */
type Held = Pick<
  SnapshotItem | WorkItem,
  | 'state'
  | 'statusId'
  | 'assigneeId'
  | 'priority'
  | 'dueOn'
  | 'startsOn'
  | 'estimateMinutes'
  | 'parentId'
  | 'updatedAt'
>;

interface Changes {
  readonly rowOf: (itemId: string) => Held | undefined;
  readonly update: (
    itemId: string,
    request: UpdateWorkItemRequest,
  ) => Promise<{ readonly updatedAt: string }>;
  /** Remembers the items as they are; the returned function puts them back so. */
  readonly keep: () => () => void;
  /** Hears each request as it comes, with how many items it asks for. */
  readonly onRequest: (items: number) => void;
}

/** The changes alone, for a world where nothing is deleted. */
export const manyChangesServer =
  ({ rowOf, update, keep, onRequest }: Changes): ManyServer['changeWorkItems'] =>
  async (_workspaceId, { changes }): Promise<ChangedWorkItems> => {
    onRequest(changes.length);
    return {
      results: await eachOf(
        changes,
        ({ itemId }) => itemId,
        async ({ itemId, expectedUpdatedAt, set }) => {
          const was = rowOf(itemId);
          if (was !== undefined && holds(was, set))
            return { itemId, outcome: 'unchanged' as const, updatedAt: was.updatedAt };
          if (
            was !== undefined &&
            expectedUpdatedAt !== undefined &&
            expectedUpdatedAt !== was.updatedAt
          )
            throw new ApiError(409, 'WORK_ITEM_CHANGED', 'Somebody changed it.');
          const { updatedAt } = await update(itemId, {
            ...set,
            ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }),
          });
          return { itemId, outcome: 'changed' as const, updatedAt };
        },
        keep(),
      ),
    };
  };

export const manyServer = ({
  rowOf,
  update,
  remove,
  restore,
  keep,
  onRequest,
}: Changes & {
  readonly remove: (
    itemId: string,
  ) => Promise<{ readonly deletionId: string; readonly subItems: number }>;
  readonly restore: (deletionId: string) => Promise<{
    readonly item: { readonly updatedAt: string };
    readonly restored: number;
    readonly movedToTop: boolean;
    readonly linksDropped: number;
  }>;
}): ManyServer => ({
  changeWorkItems: manyChangesServer({ rowOf, update, keep, onRequest }),
  deleteWorkItems: async (_workspaceId, { itemIds }): Promise<DeletedWorkItems> => {
    onRequest(itemIds.length);
    return {
      results: await eachOf(
        itemIds,
        (itemId) => itemId,
        async (itemId) => ({ itemId, outcome: 'changed' as const, ...(await remove(itemId)) }),
        keep(),
      ),
    };
  },
  restoreWorkItems: async (_workspaceId, { deletions }): Promise<RestoredWorkItems> => {
    onRequest(deletions.length);
    return {
      results: await eachOf(
        deletions,
        ({ itemId }) => itemId,
        async ({ itemId, deletionId }) => {
          const { item, restored, movedToTop, linksDropped } = await restore(deletionId);
          return {
            itemId,
            outcome: 'changed' as const,
            updatedAt: item.updatedAt,
            restored,
            movedToTop,
            linksDropped,
          };
        },
        keep(),
      ),
    };
  },
});

/** Whether the item is as asked already, of the fields the screens change for many; a place among siblings is always a change. */
const holds = (
  { state, statusId, assigneeId, priority, dueOn, startsOn, estimateMinutes, parentId }: Held,
  { after, status, ...set }: UpdateWorkItemRequest,
): boolean => {
  const own: Readonly<Record<string, unknown>> = {
    state,
    estimateMinutes,
    assigneeId,
    priority,
    dueOn,
    startsOn,
    parentId,
  };
  return (
    after === undefined &&
    (status === undefined || status === statusId) &&
    Object.entries(set).every(([field, value]) => field in own && own[field] === value)
  );
};
