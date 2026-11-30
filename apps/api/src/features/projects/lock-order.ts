/**
 * The one order in which every writer of projects' tables that holds several rows takes them, so that no two writers wait for
 * each other in a circle (PostgreSQL would end one as a deadlock's victim, and nothing on a request retries it: a 500):
 *
 * 1. the workspace's row (a make, a move, a project's delete: `lockWorkspace`);
 * 2. projects, by id (a project's delete takes its own; the departure sweep and the erasure hook take those the person led);
 * 3. work items: those that hold no others before the stages, each group by id (the items of a project's delete, a stage's
 *    items before the stage on its delete, everything assigned to a person who left or was erased, every item of a deleted
 *    workspace's purge).
 *
 * A writer may skip a level, never go back up one. A single item's write (`updateWorkItem`) takes its item and then asks for its
 * project and container only under a key-share lock, which none of these locks conflicts with but a delete's own `FOR UPDATE`,
 * and a delete takes its items before it removes anything, so the item's write is either before it or after it.
 */
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ProjectsTx } from './schema';

/** Which items a writer is about to change: every condition given narrows the last. */
export interface ItemsToLock {
  readonly workspaceId?: string;
  readonly projectId?: string;
  readonly assigneeId?: string;
  readonly openOnly?: boolean;
  /** An item and the items it holds. */
  readonly withItemsOf?: string;
}

/**
 * Locks the items `which` names, in the order above: `update` for a writer that deletes them, `no key update` for one that
 * changes a column no key reads (an assignee), which leaves an item made in a stage or put in one free to name it meanwhile.
 * PostgreSQL sorts before it locks, so the rows are locked in the order asked for.
 */
export const lockItems = async (
  transaction: ProjectsTx,
  strength: 'update' | 'no key update',
  which: ItemsToLock,
): Promise<void> => {
  let items = transaction
    .selectFrom('work_items')
    .leftJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select('work_items.id')
    // An item in no project has no type, and holds no others.
    .orderBy((order) => order.fn.coalesce('project_types.contains', order.lit(false)))
    .orderBy('work_items.id');
  if (which.workspaceId !== undefined)
    items = items.where('work_items.workspace_id', '=', which.workspaceId);
  if (which.projectId !== undefined)
    items = items.where('work_items.project_id', '=', which.projectId);
  if (which.assigneeId !== undefined)
    items = items.where('work_items.assignee_id', '=', which.assigneeId);
  if (which.openOnly === true) items = items.where('work_items.state', '=', 'open');
  const holder = which.withItemsOf;
  if (holder !== undefined) {
    items = items.where((where) =>
      where.or([where('work_items.parent_id', '=', holder), where('work_items.id', '=', holder)]),
    );
  }
  await (
    strength === 'update' ? items.forUpdate('work_items') : items.forNoKeyUpdate('work_items')
  ).execute();
};

/** Locks, for no key update and by id, the projects a person leads: in this workspace, or in every one. */
export const lockProjectsLedBy = async (
  transaction: ProjectsTx,
  userId: string,
  workspaceId?: string,
): Promise<void> => {
  let led = transaction
    .selectFrom('projects')
    .select('id')
    .where('lead_id', '=', userId)
    .orderBy('id');
  if (workspaceId !== undefined) led = led.where('workspace_id', '=', workspaceId);
  await led.forNoKeyUpdate().execute();
};

/**
 * The workspace's row, locked for no key update: the first level of the order above. A make, a move and a project's delete take
 * it first, so two makes at a cap count one after the other, and a count and not bytes is what they compare
 * (`WORK_ITEMS_PER_WORKSPACE_MAX`).
 */
export const lockWorkspace = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
};
