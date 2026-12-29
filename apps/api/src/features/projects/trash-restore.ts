/**
 * A deletion put back (D-508): the item and all that went with it, with their comments, links and numbers, where they were.
 *
 * What changed while it was away is met here, and said: its parent gone, done, elsewhere or too deep puts it at the top of its
 * project (`movedToTop`); a link that would now close a circle of items waiting on each other is removed (`linksDropped`); and it
 * is no longer the work of an idea that has been decided anew or has other work by now. A full workspace, project or status refuses
 * it, and so do an archived project and a wait graph too tangled to judge: nothing is put back in part.
 *
 * It takes its locks in the order of `lock-order.ts`: the workspace's row, the ideas, the project's row, the deletion's items deepest
 * first, their parent, the statuses, the project's log.
 */
import { expressionBuilder, type Expression } from '@purlay/db';
import { type RestoredWorkItem } from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';

import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { recordItemChange, watchesOf } from './item-changes';
import {
  ITEM_COLUMNS,
  changedMeanwhile,
  itemNotFound,
  requireWriter,
  toWorkItem,
} from './item-row';
import { everyItem, liveItems } from './live-items';
import { holdProjects, lockItems, lockWorkspace, type LockedItem } from './lock-order';
import { depthUnder, moveBranchBelow, requireProjectRoom, requireRoom } from './place';
import { rankLast } from './rank';
import type { ProjectsSchema, ProjectsTx } from './schema';
import { deletedItemOf, mayRestore, restoreForbidden, type DeletedItem } from './trash';
import { dropClosingLinks } from './trash-links';
import { requireStatusRoom } from './wip-limit';
import { projectArchived } from './write-rule';

const tables = expressionBuilder<ProjectsSchema>();

/** Any of the ids `ids` asks for, read once into a list: a value and no table, so that nothing is joined to it. */
const amongThese = (ids: Expression<unknown>): Expression<string> =>
  tables.fn.any(tables.fn<string[]>('array', [ids]));

/**
 * Holds for share the ideas the deletions' items were made from, by id, so that none is decided or converted under the restore.
 *
 * Step by step in one statement, the items, their ideas and the ideas' rows: joined, and the statistics counting no row of the
 * three, every item was read once for every pair of an idea and its work, for minutes (#2837).
 */
export const holdIdeasOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  deletionIds: readonly string[],
): Promise<void> => {
  await transaction
    .selectFrom('ideas')
    .select('id')
    .where('workspace_id', '=', context.workspaceId)
    .where((where) => {
      const items = where
        .selectFrom(everyItem())
        .select('work_items.id')
        .where('work_items.workspace_id', '=', context.workspaceId)
        .where('work_items.deletion_id', 'in', deletionIds);
      const ideas = where
        .selectFrom('idea_work_items')
        .select('idea_work_items.idea_id')
        .where('idea_work_items.workspace_id', '=', context.workspaceId)
        .where('idea_work_items.work_item_id', '=', amongThese(items));
      return where('ideas.id', '=', amongThese(ideas));
    })
    .orderBy('id')
    .forShare()
    .execute();
};

/**
 * An idea is the work of one convert. While this work was away the idea had none, so it may have been decided otherwise, merged, or
 * converted anew: then these items come back as items of the project and no longer as its work. Its own convert's other items, one
 * deleted apart from the rest, are told by the moment they were made at.
 */
const leaveIdeas = async (transaction: ProjectsTx, ids: readonly string[]): Promise<void> => {
  await transaction
    .deleteFrom('idea_work_items')
    .where('work_item_id', 'in', ids)
    .where((where) =>
      where.or([
        where.not(
          where.exists(
            where
              .selectFrom('ideas')
              .select('ideas.id')
              .whereRef('ideas.id', '=', 'idea_work_items.idea_id')
              .where('ideas.status', '=', 'decided')
              .where('ideas.decision', '=', 'do'),
          ),
        ),
        where.exists(
          where
            .selectFrom('idea_work_items as anew')
            .innerJoin(liveItems(), 'work_items.id', 'anew.work_item_id')
            .select('anew.idea_id')
            .whereRef('anew.idea_id', '=', 'idea_work_items.idea_id')
            .whereRef('anew.created_at', '<>', 'idea_work_items.created_at'),
        ),
      ]),
    )
    .execute();
};

/** The room its cards take in the statuses they come back to, the statuses in the order of their ids. */
const requireStatusesRoom = async (
  transaction: ProjectsTx,
  ids: readonly string[],
): Promise<void> => {
  const cards = await transaction
    .selectFrom(everyItem())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => ['work_items.status_id', builder.fn.countAll<string>().as('count')])
    .where('work_items.id', 'in', ids)
    .where('project_types.contains', '=', false)
    .groupBy('work_items.status_id')
    .orderBy('work_items.status_id')
    .execute();
  for (const { status_id: statusId, count } of cards)
    if (statusId !== null) await requireStatusRoom(transaction, statusId, Number(count));
};

/** Where the item comes back to: under the parent it was deleted from, or at the top when that takes it no longer. */
const placeBack = async (
  transaction: ProjectsTx,
  item: DeletedItem,
  branch: readonly LockedItem[],
): Promise<{
  readonly parentId: string | null;
  readonly depth: number;
  readonly rank: string | null;
}> => {
  const { project_id: projectId, deleted_from_parent_id: parentId } = item;
  if (projectId === null || parentId === null) return { parentId: null, depth: 1, rank: item.rank };
  // It lies at the top of its deletion, so its deepest item's level is the branch's height.
  const height = Math.max(...branch.map((row) => row.depth));
  const depth = await depthUnder(transaction, projectId, parentId, item.state, height);
  return depth === null
    ? {
        parentId: null,
        depth: 1,
        rank: await rankLast(transaction, { projectId, parentId: null }, item.id),
      }
    : { parentId, depth, rank: item.rank };
};

export const restoreDeletion = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  deletionId: string,
): Promise<RestoredWorkItem> => {
  requireWriter(context);
  // Read before anything is locked: which project to hold. An item in the trash changes no project.
  const seen = await deletedItemOf(transaction, context, deletionId);
  await lockWorkspace(transaction, context);
  await holdIdeasOf(transaction, context, [deletionId]);
  const held = await holdProjects(transaction, context, [], seen.project_id);
  const project = seen.project_id === null ? undefined : held.get(seen.project_id);
  // Its project gone since the look took the deletion with it.
  if (seen.project_id !== null && project === undefined) throw itemNotFound();
  const branch = await lockItems(transaction, 'update', {
    workspaceId: context.workspaceId,
    deletionIds: [deletionId],
  });
  // Read once it is locked: of two restores, or of a restore and a purge, the second finds the deletion gone.
  const item = await deletedItemOf(transaction, context, deletionId);
  if (!mayRestore(permissions, context, project?.leadId ?? null, item.deleted_by))
    throw restoreForbidden();
  if (project?.archived === true) throw projectArchived();
  const ids = branch.map((row) => row.id);
  await requireRoom(transaction, context, ids.length);
  if (item.project_id !== null)
    await requireProjectRoom(transaction, context, item.project_id, ids.length);
  const place = await placeBack(transaction, item, branch);
  await requireStatusesRoom(transaction, ids);
  const watches = await watchesOf(transaction, clock, context, [item.project_id]);
  const now = clock.now();
  await leaveIdeas(transaction, ids);
  await transaction
    .updateTable('work_items')
    .set({ deleted_at: null, deleted_by: null, deletion_id: null, deleted_from_parent_id: null })
    .where('id', 'in', ids)
    .execute();
  // A change of the item, by whoever put it back: a copy of it read before the delete is not the newest any more.
  const row = await transaction
    .updateTable('work_items')
    .set({
      parent_id: place.parentId,
      parent_depth: place.parentId === null ? null : place.depth - 1,
      depth: place.depth,
      rank: place.rank,
      updated_at: now,
      updated_by: context.userId,
    })
    .where('id', '=', item.id)
    .returning(ITEM_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) throw changedMeanwhile();
  await moveBranchBelow(transaction, item.id, branch, place.depth - 1);
  const linksDropped = await dropClosingLinks(transaction, context, ids);
  const movedToTop = item.deleted_from_parent_id !== null && place.parentId === null;
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'work_item.restored',
    targetType: 'work_item',
    targetId: item.id,
    metadata: {
      ...(ids.length === 1 ? {} : { children: String(ids.length - 1) }),
      ...(movedToTop ? { movedToTop: 'true' } : {}),
      ...(linksDropped === 0 ? {} : { linksDropped: String(linksDropped) }),
    },
  });
  await recordItemChange(transaction, clock, context, watches, {
    id: item.id,
    typeId: item.type_id,
    before: null,
    after: row,
  });
  return { item: toWorkItem(row), restored: ids.length, movedToTop, linksDropped };
};
