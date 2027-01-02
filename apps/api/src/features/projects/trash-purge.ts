/**
 * The end of the trash (D-508): a deletion deleted for good by the project's lead or whoever holds `projects.delete-any`, or by the
 * clock once it has lain there `TRASH_KEPT_DAYS`. The rows go, and all that hangs off them by their keys; their numbers are never
 * given again (`nextItemNumber`), and nothing of theirs lies outside the database.
 */
import { columnExists } from '@purlay/db';
import { TRASH_KEPT_DAYS } from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import { DAY_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { holdWorkspace } from '../../modules/auth/person-locks';
import { atomicallyOn } from '../../platform/transactions';
import { recordItemChange, type ItemWriter } from './item-changes';
import { itemNotFound, requireWriter } from './item-row';
import { everyItem } from './live-items';
import { holdProjects, lockItems } from './lock-order';
import type { ProjectsDb, ProjectsTx } from './schema';
import { deletedItemOf, mayPurge } from './trash';
import { projectArchived } from './write-rule';
import { retainableWorkspace } from '../../platform/workspace-standing';

/** The items one turn of the clock's purge looks at: what they are part of goes whole, in one transaction. */
export const PURGE_BATCH_ITEMS = 500;

/** What one turn ended: the deletions that were still there once they were locked, and their items. */
interface Ended {
  readonly deletions: number;
  readonly items: number;
}

/** Ends the deletions' rows. Each is recorded on its own, unless the act that ends them is recorded as one (`emptyTrash`). */
export const endDeletions = async (
  transaction: ProjectsTx,
  clock: Clock,
  writer: ItemWriter,
  deletionIds: readonly [string, ...string[]],
  recorded: 'each' | 'as-one' = 'each',
): Promise<Ended> => {
  // Every item of them at once, in the one order: a departure may be taking items of two of them (`lock-order.ts`).
  await lockItems(transaction, 'update', { workspaceId: writer.workspaceId, deletionIds });
  // Read once they are locked: what a restore put back at the same moment is part of no deletion any more.
  const items = await transaction
    .selectFrom(everyItem())
    .select(['id', 'type_id', 'depth', 'deletion_id'])
    .where('workspace_id', '=', writer.workspaceId)
    .where('deletion_id', 'in', deletionIds)
    .execute();
  const deleted = items.filter((item) => item.depth === 1);
  if (deleted.length === 0) return { deletions: 0, items: 0 };
  await transaction
    .deleteFrom('work_items')
    .where('workspace_id', '=', writer.workspaceId)
    .where('deletion_id', 'in', deletionIds)
    .execute();
  for (const item of deleted) {
    const under = items.filter((each) => each.deletion_id === item.deletion_id).length - 1;
    if (recorded === 'each')
      await recordAudit(transaction, clock, {
        workspaceId: writer.workspaceId,
        actorUserId: writer.userId,
        action: 'work_item.purged',
        targetType: 'work_item',
        targetId: item.id,
        metadata: under === 0 ? {} : { children: String(under) },
      });
    // Its project lost it when it was deleted: no health moves now.
    await recordItemChange(transaction, clock, writer, [], {
      id: item.id,
      typeId: item.type_id,
      before: null,
      after: null,
    });
  }
  return { deletions: deleted.length, items: items.length };
};

/** The moment before which what was deleted has had its days. */
const dueBefore = (clock: Clock): Date =>
  new Date(clock.now().getTime() - TRASH_KEPT_DAYS * DAY_MS);

/** Deletes one deletion for good, for the project's lead or whoever may delete anybody's item. */
export const purgeDeletion = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  deletionId: string,
): Promise<void> => {
  requireWriter(context);
  const seen = await deletedItemOf(transaction, context, deletionId);
  // Held for share, so the lead read here leads until the commit and the project is not archived under it.
  const held = await holdProjects(transaction, context, [seen.project_id]);
  const project = seen.project_id === null ? undefined : held.get(seen.project_id);
  if (seen.project_id !== null && project === undefined) throw itemNotFound();
  if (!mayPurge(permissions, context, project?.leadId ?? null))
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only the project’s lead, or an owner or an admin, can delete it for good.',
    });
  if (project?.archived === true) throw projectArchived();
  if ((await endDeletions(transaction, clock, context, [deletionId])).deletions === 0)
    throw itemNotFound();
};

/**
 * A workspace's deletions past their days, the oldest first, a batch at a time; answers how many went, none once
 * none is due. An archived project's go too: its trash is not kept longer for being out of sight. A deletion is whole in one
 * transaction, so a purge cut off half way leaves some deletions for the next run and none in part.
 */
export const purgeTrash = async (
  transaction: ProjectsTx,
  clock: Clock,
  workspaceId: string,
): Promise<number> => {
  // By `idx_work_items_trash`, in the order of the deletions, which is that of their days; one that is not due is passed over.
  const oldest = await transaction
    .selectFrom(everyItem())
    .select('deletion_id')
    .where('workspace_id', '=', workspaceId)
    .where('deletion_id', 'is not', null)
    .where('deleted_at', '<=', dueBefore(clock))
    .orderBy('deletion_id')
    .limit(PURGE_BATCH_ITEMS)
    .$narrowType<{ deletion_id: string }>()
    .execute();
  const [first, ...rest] = new Set(oldest.map((item) => item.deletion_id));
  if (first === undefined) return 0;
  const nobody = { workspaceId, userId: null };
  return (await endDeletions(transaction, clock, nobody, [first, ...rest])).deletions;
};

/**
 * `purge:trash`: every workspace's trash past its days, a batch a transaction until none is due, so a run cut off half way goes on
 * from the oldest left. One workspace that fails does not keep the others' trash: they are purged, and then the job fails and says which. It asks nothing of the grant of projects. A workspace that is deleted is left to `purge:workspaces`, which
 * takes all it has. A database that has not reached `projects/0033`, on a server that does not run projects, has no trash.
 */
export const purgeTrashOfAll = async (
  database: ProjectsDb,
  clock: Clock,
): Promise<{ readonly deletions: number }> => {
  if (!(await columnExists(database, 'work_items', 'deletion_id'))) return { deletions: 0 };
  const due = await database
    .selectFrom(everyItem())
    .innerJoin('workspaces', 'workspaces.id', 'work_items.workspace_id')
    .select('work_items.workspace_id')
    .distinct()
    .where('work_items.deletion_id', 'is not', null)
    .where('work_items.deleted_at', '<=', dueBefore(clock))
    .where(retainableWorkspace(clock.now(), 'workspaces'))
    .execute();
  let deletions = 0;
  const failed: { readonly workspaceId: string; readonly error: unknown }[] = [];
  for (const { workspace_id: workspaceId } of due) {
    try {
      let ended: number;
      do {
        ended = await atomicallyOn(database)(async (transaction) => {
          await holdWorkspace(transaction, workspaceId);
          // Its deletion may be what was waited for: from then on `purge:workspaces` has it, or the next run if it is taken back.
          const standing = await transaction
            .selectFrom('workspaces')
            .select('id')
            .where('id', '=', workspaceId)
            .where(retainableWorkspace(clock.now()))
            .executeTakeFirst();
          if (standing === undefined) return 0;
          return await purgeTrash(transaction, clock, workspaceId);
        });
        deletions += ended;
      } while (ended > 0);
    } catch (error) {
      failed.push({ workspaceId, error });
    }
  }
  if (failed.length > 0)
    throw new AggregateError(
      failed.map(({ error }) => error),
      `the purge of the trash failed in ${String(failed.length)} workspace(s): ${failed.map(({ workspaceId }) => workspaceId).join(', ')}`,
    );
  return { deletions };
};
