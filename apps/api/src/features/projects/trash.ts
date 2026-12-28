/**
 * The trash of a workspace's work items (D-508): a delete, and what every reader of the trash shares. A deleted item keeps its row
 * and all that hangs off it, marked, for `TRASH_KEPT_DAYS`; every other reader leaves it out by its source (`live-items.ts`).
 *
 * - **One deletion, one id.** What one delete took carries one `deletion_id`, made from the moment of the delete, so the ids are in
 *   the order of the deletions. A sub-item already in the trash keeps its own when its parent follows it.
 * - **The deleted item leaves its parent.** It is taken out from under it and remembers it (`deleted_from_parent_id`), so a row and
 *   its parent are in one deletion or both in use: a parent in use moves, and is deleted, without a child nobody sees.
 * - **Who.** The one who made an item, or whoever holds `projects.delete-any`, deletes it. Who deleted it, the project's lead or
 *   that permission puts it back (`trash-restore.ts`); the lead or that permission deletes it for good (`trash-purge.ts`), and so
 *   does the clock.
 * - **Its own ceiling.** A project's trash, and that of the items in no project, holds `TRASH_ITEMS_MAX` items: a delete past it is
 *   refused, and nothing is deleted for good to make room.
 */
import { TRASH_ITEMS_MAX, messageId as newId, Uuid } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import {
  PROJECTS_OVERRIDE_BLOCK,
  openDependantsOf,
  passHeldBack,
  projectsHeldBackFrom,
  tellUnblocked,
} from './blocking';
import { isContainerType } from './gate';
import { recordItemChange, watchesOf } from './item-changes';
import {
  ITEM_COLUMNS,
  changedMeanwhile,
  itemNotFound,
  requireItemId,
  requireWriter,
  type ItemRow,
} from './item-row';
import { everyItem, liveItems, notInTrash } from './live-items';
import { holdProjects, lockItems, lockWorkspace, type LockedItem } from './lock-order';
import { moveBranchBelow } from './place';
import type { ProjectsTx } from './schema';

/** The permission to delete an item somebody else made, as the manifest declares it (`module.ts`). */
export const PROJECTS_DELETE_ANY = 'projects.delete-any';

/** Whether the caller may delete an item: the one who made it, or whoever holds the permission to delete any. */
export const mayDelete = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  createdBy: string | null,
): boolean => permissions.holds(context.role, PROJECTS_DELETE_ANY) || createdBy === context.userId;

export const deleteForbidden = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: 'Only the one who made an item, or an owner or an admin, can delete it.',
  });

/** The item, of this workspace and not in the trash, or not found. */
const itemInUse = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  itemId: string,
): Promise<ItemRow> => {
  const item = await transaction
    .selectFrom(liveItems())
    .select([...ITEM_COLUMNS])
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  return item;
};

/** How many links have an end among `ids`, each once: those to an item in the trash are no longer anybody's. */
const linksOfItems = async (transaction: ProjectsTx, ids: readonly string[]): Promise<number> => {
  if (ids.length === 0) return 0;
  const counted = await transaction
    .selectFrom('work_item_links')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where((where) =>
      where.or([
        where('work_item_links.source_id', 'in', ids),
        where('work_item_links.target_id', 'in', ids),
      ]),
    )
    .where((where) => notInTrash(where.ref('work_item_links.source_id')))
    .where((where) => notInTrash(where.ref('work_item_links.target_id')))
    .executeTakeFirstOrThrow();
  return Number(counted.count);
};

/**
 * The item and every item under it, locked. An item made or put back under one of them by a writer this waited for was not there
 * when the branch was looked at; it is found by looking again, since none can come under an item that is held. Its lock is then
 * asked for after its parent's, as a cascade would ask for it.
 */
const lockWholeBranch = async (
  transaction: ProjectsTx,
  workspaceId: string,
  itemId: string,
): Promise<readonly LockedItem[]> => {
  let held: readonly LockedItem[] = [];
  for (;;) {
    const branch = await lockItems(transaction, 'update', { workspaceId, withItemsOf: itemId });
    if (branch.length === held.length) return branch;
    held = branch;
  }
};

/**
 * Whether the trash of the project, or that of the items in no project, takes `adding` more items. Counted under the row the delete
 * holds for it, the project's or the workspace's, so two deletes cannot both be the last. What is there is never deleted early to
 * make room: its days are a promise.
 */
const requireTrashRoom = async (
  transaction: ProjectsTx,
  workspaceId: string,
  projectId: string | null,
  adding: number,
): Promise<void> => {
  const held = await transaction
    .selectFrom(everyItem())
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', workspaceId)
    .where('deletion_id', 'is not', null)
    .where('project_id', projectId === null ? 'is' : '=', projectId)
    .executeTakeFirstOrThrow();
  requireTrashTakes(Number(held.count), adding);
};

/** The rule of `requireTrashRoom`, on the trash as it was counted. */
export const requireTrashTakes = (held: number, adding: number): void => {
  if (held + adding > TRASH_ITEMS_MAX)
    throw new AppError({
      code: 'TRASH_LIMIT',
      message: `The trash holds at most ${String(TRASH_ITEMS_MAX)} items; delete something in it for good first.`,
    });
};

/** What a delete did, for the caller to announce after the commit: the deletion's id, how many went with it, and the notices written. */
export interface Deletion {
  readonly deletionId: string;
  readonly subItems: number;
  readonly told: readonly WrittenNotice[];
}

/** Puts an item and every item under it in the trash, as one deletion. */
export const deleteWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
  inbox: NotificationSink,
): Promise<Deletion> => {
  requireItemId(itemId);
  requireWriter(context);
  // Read before anything is locked: whose trash it goes to, so which row its room is counted under.
  const seen = await itemInUse(transaction, context, itemId);
  if (seen.project_id === null) await lockWorkspace(transaction, context);
  // The projects at the ends of its branch's blocking links are held for share before any item, so the leads `passHeldBack`
  // asks stay the leads until the delete commits (`holdProjects`); not read for whoever holds the permission that passes it.
  const reached = await holdProjects(
    transaction,
    context,
    permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)
      ? []
      : await projectsHeldBackFrom(transaction, context, { branchOf: itemId }),
    seen.project_id,
  );
  // An item's branch is deleted with it, and an item's write locks the item and then its parent (`requireOpenParent`): so the
  // whole branch is locked here first, deepest first (`lock-order.ts`), and no write two levels down, sweep or project's delete
  // waits for this in a circle (D-366, design §6.11).
  const branch = await lockWholeBranch(transaction, context.workspaceId, itemId);
  // Read once it is locked: of two deletes of one item the second finds it in the trash, which is not here.
  const item = await itemInUse(transaction, context, itemId);
  if (!mayDelete(permissions, context, item.created_by)) throw deleteForbidden();
  // Moved to another project since the look: the row held is not the one its trash is counted under.
  if (item.project_id !== seen.project_id) throw changedMeanwhile();
  await requireTrashRoom(transaction, context.workspaceId, item.project_id, branch.length);
  const ids = branch.map((row) => row.id);
  // Its links go with it: one that holds open work back is the say of who may remove it (D-378), whoever made the item.
  await passHeldBack(transaction, context, permissions, reached, ids);
  // Every item under it, at both levels, goes with it; a container's trail says how many even when none.
  const held = branch.length - 1;
  const container = await isContainerType(transaction, item.type_id);
  const watches = await watchesOf(transaction, clock, context, [item.project_id]);
  // The links its branch held go with it; the trail counts them. An item that holds no others, deleted on its own, may have
  // been the last open blocker of the items it blocks; a branch's delete tells nobody (design §6.21).
  const links = await linksOfItems(transaction, ids);
  const dependants = held === 0 ? await openDependantsOf(transaction, [itemId]) : [];
  const now = clock.now();
  const deletionId = newId(now);
  await transaction
    .updateTable('work_items')
    .set({ deleted_at: now, deleted_by: context.userId, deletion_id: deletionId })
    .where('id', 'in', ids)
    .execute();
  if (item.parent_id !== null) {
    await transaction
      .updateTable('work_items')
      .set({
        deleted_from_parent_id: item.parent_id,
        parent_id: null,
        parent_depth: null,
        depth: 1,
      })
      .where('id', '=', itemId)
      .execute();
    await moveBranchBelow(transaction, itemId, branch, 1 - item.depth);
  }
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'work_item.deleted',
    targetType: 'work_item',
    targetId: itemId,
    metadata: {
      ...(held > 0 || container ? { children: String(held) } : {}),
      ...(links === 0 ? {} : { links: String(links) }),
    },
  });
  const told = await tellUnblocked(transaction, inbox, context, dependants);
  await recordItemChange(transaction, clock, context, watches, {
    id: itemId,
    typeId: item.type_id,
    before: item,
    after: null,
  });
  return { deletionId, subItems: held, told };
};

/** The item a deletion was asked for, as it lies in the trash: at the top of its deletion, the others under it. */
export interface DeletedItem extends ItemRow {
  readonly deleted_at: Date;
  readonly deleted_by: string | null;
  readonly deleted_from_parent_id: string | null;
}

/** The deletion's item, of this workspace, or not found: put back or deleted for good meanwhile, or never here. */
export const deletedItemOf = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  deletionId: string,
): Promise<DeletedItem> => {
  if (!Value.Check(Uuid, deletionId)) throw itemNotFound();
  const item = await transaction
    .selectFrom(everyItem())
    .select([...ITEM_COLUMNS, 'deleted_at', 'deleted_by', 'deleted_from_parent_id'])
    .where('workspace_id', '=', context.workspaceId)
    .where('deletion_id', '=', deletionId)
    .where('depth', '=', 1)
    .$narrowType<{ deleted_at: Date }>()
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  return item;
};

/** Whether the caller leads the item's project, or may delete anybody's: who deletes for good, and who puts anything back. */
export const mayPurge = (
  permissions: PermissionTable,
  context: Pick<WorkspaceContext, 'role' | 'userId'>,
  leadId: string | null,
): boolean => permissions.holds(context.role, PROJECTS_DELETE_ANY) || leadId === context.userId;

/** Whether the caller may put it back: the one who deleted it, or whoever may delete it for good. */
export const mayRestore = (
  permissions: PermissionTable,
  context: Pick<WorkspaceContext, 'role' | 'userId'>,
  leadId: string | null,
  deletedBy: string | null,
): boolean => deletedBy === context.userId || mayPurge(permissions, context, leadId);

export const restoreForbidden = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message:
      'Only the one who deleted it, the project’s lead, or an owner or an admin can put it back.',
  });
