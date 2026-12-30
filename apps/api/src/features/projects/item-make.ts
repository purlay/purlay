/**
 * One item asked for, under an id the client may have made (#2850), as a project is (#2830). Asked again by the one who made it, in
 * the workspace it is in, it is answered as it stands and nothing is done twice: the answer that was lost is had after all.
 *
 * The id of any other item is refused on the key, in the same words whatever holds it: another person's, one in the trash or one of
 * another workspace, whose row is never read (`itemIdReused`). An item deleted for good leaves its id free.
 */
import { isMessageIdShape, type CreateWorkItemRequest } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { ITEM_COLUMNS, invalid, toWorkItem } from './item-row';
import { liveItems } from './live-items';
import { lockWorkspace } from './lock-order';
import type { ProjectsTx } from './schema';
import { createWorkItem, type WorkItemWrite } from './work-items';

export interface AskedItem extends WorkItemWrite {
  /** Whether this request made it (`201`), or it was there (`200`). */
  readonly made: boolean;
}

/** The item this person made under the id, as it is now, wherever in the workspace it has gone since; `null` for any other. */
export const itemMadeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  id: string | null,
): Promise<AskedItem | null> => {
  if (id === null) return null;
  const mine = await transaction
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .where('created_by', '=', context.userId)
    .executeTakeFirst();
  return mine === undefined ? null : { item: toWorkItem(mine), made: false, told: [] };
};

export const makeWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  input: CreateWorkItemRequest,
  inbox: NotificationSink,
): Promise<AskedItem> => {
  const { id } = input;
  if (id !== undefined) {
    // Lists of items are read in the order of their ids.
    if (!isMessageIdShape(id)) throw invalid('id', 'Give the item a UUIDv7 as its id.');
    // As every make takes it: of one request sent twice at once the second waits here, and finds what the first made.
    await lockWorkspace(transaction, context);
    const meanwhile = await itemMadeBefore(transaction, context, id);
    if (meanwhile !== null) return meanwhile;
  }
  const written = await createWorkItem(transaction, clock, context, permissions, input, inbox);
  return { ...written, made: true };
};
