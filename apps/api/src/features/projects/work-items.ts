/**
 * A workspace's work items (D-364; issues', D-254, until projects hold them). Every query is scoped to the caller's
 * `WorkspaceContext`, so an item of another workspace is as absent as one that never was (D-21).
 *
 * - **Any member** makes an item and changes any of them: title, body, state, assignee. The last write wins; there
 *   is no version to conflict on, because nothing here is long enough to lose.
 * - **The assignee is a current member** of the workspace, or a guest whose live access lets them into projects, checked
 *   under the membership row's share lock so a member removed at that moment is not assigned. One who leaves later is
 *   taken off the open items when the core's fact of it is delivered (`facts.ts`, D-355).
 * - **An assignee is told** in the core's inbox, in the same transaction as the assignment (D-286): the notice is committed with
 *   the assignment or not at all, and the caller announces what was written once it has committed.
 * - **Only its creator, or an owner or admin, deletes it.** Deleting is for real.
 */
import { Value } from '@sinclair/typebox/value';
import {
  WORK_ITEMS_PER_WORKSPACE_MAX,
  messageId as newId,
  type CreateWorkItemRequest,
  type WorkItem,
  type WorkItemPage,
  type WorkItemQuery,
  type UpdateWorkItemRequest,
  Uuid,
} from '@purlay/types';
import { recordAudit, type AuditEntry } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitOf } from '../../platform/pagination';
import { limitFor, passes } from '../../platform/quotas';
import { membershipReachesModule, type WorkspaceContext } from '../../platform/tenancy';
import type { ProjectsDb, ProjectsTx } from './schema';

const itemNotFound = (): AppError =>
  new AppError({ code: 'WORK_ITEM_NOT_FOUND', message: 'Work item not found.' });

/** An id that is no UUID is no work item, and is not sent to the database to be refused there as a 500. */
const requireItemId = (itemId: string): void => {
  if (!Value.Check(Uuid, itemId)) throw itemNotFound();
};

const invalid = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

const ITEM_COLUMNS = [
  'id',
  'title',
  'body',
  'state',
  'assignee_id',
  'created_by',
  'created_at',
  'updated_at',
] as const;

interface ItemRow {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly state: WorkItem['state'];
  readonly assignee_id: string | null;
  readonly created_by: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const toWorkItem = (row: ItemRow): WorkItem => ({
  id: row.id,
  title: row.title,
  body: row.body,
  state: row.state,
  assigneeId: row.assignee_id,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

/** What a write did, for the caller to announce after the commit: the item, and the notices written with it. */
export interface WorkItemWrite {
  readonly item: WorkItem;
  readonly told: readonly WrittenNotice[];
}

/** The kind of notice an assignment writes: a `type` of the manifest's `notifications` (`PROJECTS_NOTIFICATION_KINDS`). */
const ASSIGNED = 'work_item_assigned';

/** Tells the new assignee, in the caller's transaction; nobody when there is none, and nobody twice for one write. */
const tellAssignee = async (
  transaction: ProjectsTx,
  inbox: NotificationSink,
  context: WorkspaceContext,
  item: ItemRow,
): Promise<readonly WrittenNotice[]> => {
  if (item.assignee_id === null) return [];
  const written = await inbox.notify(transaction, context, {
    kind: ASSIGNED,
    recipientId: item.assignee_id,
    subject: { type: 'work_item', id: item.id },
    params: { title: item.title },
  });
  return written === undefined ? [] : [written];
};

/** A title's edges are trimmed; the contract has already refused one with nothing visible in it (the `name` format). */
const titleOf = (title: string): string => title.trim();

/** This module's id, as a guest's access names the modules it lets them into. */
const PROJECTS_MODULE = 'projects';

/**
 * Whether the person may be given an item of the workspace now: a member whose account is not erased, or a guest whose access is
 * live and lets them into projects — whoever the guard would let open it (`membershipReachesModule`), so nobody is told of an item they
 * cannot see (D-300). Serialize the check with assignments and departure cleanup for the same person and workspace.
 * The membership row's share lock also prevents a removal from racing an assignment.
 */
export const isAssignable = async (
  transaction: ProjectsTx,
  workspaceId: string,
  userId: string,
): Promise<boolean> => {
  const key = `projects:assignee:${workspaceId}:${userId}`;
  await transaction
    .selectNoFrom((builder) =>
      builder
        .fn('pg_advisory_xact_lock', [
          builder.fn('hashtextextended', [builder.val(key), builder.val(0)]),
        ])
        .as('lock'),
    )
    .execute();
  const member = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select('workspace_members.user_id')
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('workspace_members.user_id', '=', userId)
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule(PROJECTS_MODULE))
    .forKeyShare()
    .executeTakeFirst();
  return member !== undefined;
};

const requireAssignable = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  assigneeId: string,
): Promise<void> => {
  if (!(await isAssignable(transaction, context.workspaceId, assigneeId)))
    throw invalid('assigneeId', 'Choose a current member of this workspace.');
};

/** What the trail says of an item: who, what, which one, and for a change from what to what — never its words. */
const audit = (
  context: WorkspaceContext,
  action:
    'work_item.created' | 'work_item.status_changed' | 'work_item.assigned' | 'work_item.deleted',
  itemId: string,
  metadata: Readonly<Record<string, string>> = {},
): AuditEntry => ({
  workspaceId: context.workspaceId,
  actorUserId: context.userId,
  action,
  targetType: 'work_item',
  targetId: itemId,
  metadata,
});

/**
 * Whether the workspace may hold one more, counted under the workspace's row locked so that two makes at the cap
 * cannot both be the last. A count and not bytes: see `WORK_ITEMS_PER_WORKSPACE_MAX`.
 */
const requireRoom = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  const held = await transaction
    .selectFrom('work_items')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  // The workspace's own limit when the operator set one (`quota:set`), else the same for every workspace.
  const limit = await limitFor(
    transaction,
    context.workspaceId,
    'projects:items',
    WORK_ITEMS_PER_WORKSPACE_MAX,
  );
  if (passes(limit, Number(held.count), 1)) {
    throw new AppError({
      code: 'WORK_ITEMS_LIMIT',
      message: `A workspace holds at most ${String(limit)} work items; delete some first.`,
    });
  }
};

export const createWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  input: CreateWorkItemRequest,
  inbox: NotificationSink,
): Promise<WorkItemWrite> => {
  const title = titleOf(input.title);
  const assigneeId = input.assigneeId ?? null;
  if (assigneeId !== null) await requireAssignable(transaction, context, assigneeId);
  await requireRoom(transaction, context);
  const now = clock.now();
  const row = await transaction
    .insertInto('work_items')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      title,
      body: input.body ?? '',
      assignee_id: assigneeId,
      created_by: context.userId,
      created_at: now,
      updated_at: now,
    })
    .returning(ITEM_COLUMNS)
    .executeTakeFirstOrThrow();
  await recordAudit(transaction, clock, audit(context, 'work_item.created', row.id));
  return { item: toWorkItem(row), told: await tellAssignee(transaction, inbox, context, row) };
};

/** The workspace's items, newest first, from the one before `query.before`, of one state if asked; with `project=none`, only the items in no project, which is every item until projects hold items. */
export const workItemPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  query: WorkItemQuery,
): Promise<WorkItemPage> => {
  const limit = limitOf(query);
  let statement = executor
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .orderBy('id', 'desc')
    .limit(limit + 1);
  if (query.state !== undefined) statement = statement.where('state', '=', query.state);
  if (query.before !== undefined) statement = statement.where('id', '<', query.before);
  const rows = await statement.execute();
  const page = rows.slice(0, limit);
  return {
    data: page.map(toWorkItem),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
};

export const updateWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  input: UpdateWorkItemRequest,
  inbox: NotificationSink,
): Promise<WorkItemWrite> => {
  requireItemId(itemId);
  const changes = {
    ...(input.title === undefined ? {} : { title: titleOf(input.title) }),
    ...(input.body === undefined ? {} : { body: input.body }),
    ...(input.state === undefined ? {} : { state: input.state }),
    ...(input.assigneeId === undefined ? {} : { assignee_id: input.assigneeId }),
  };
  if (input.assigneeId !== undefined && input.assigneeId !== null) {
    await requireAssignable(transaction, context, input.assigneeId);
  }
  const before = await transaction
    .selectFrom('work_items')
    .select(['state', 'assignee_id'])
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (before === undefined) throw itemNotFound();
  const row = await transaction
    .updateTable('work_items')
    .set({ ...changes, updated_at: clock.now() })
    // By id alone: the row is this workspace's and locked above.
    .where('id', '=', itemId)
    .returning(ITEM_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) throw itemNotFound();
  if (row.state !== before.state) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'work_item.status_changed', row.id, { from: before.state, to: row.state }),
    );
  }
  if (row.assignee_id !== before.assignee_id) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'work_item.assigned', row.id, {
        from: before.assignee_id ?? '',
        to: row.assignee_id ?? '',
      }),
    );
  }
  // Told only when the assignee changed: a retitle or a change of state tells nobody.
  const told =
    row.assignee_id === before.assignee_id
      ? []
      : await tellAssignee(transaction, inbox, context, row);
  return { item: toWorkItem(row), told };
};

/** The permission to delete an item somebody else made, as the manifest declares it (`module.ts`). */
export const PROJECTS_DELETE_ANY = 'projects.delete-any';

/** Whether the caller may delete an item: the one who made it, or whoever holds the permission to delete any. */
const mayDelete = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  createdBy: string | null,
): boolean => permissions.holds(context.role, PROJECTS_DELETE_ANY) || createdBy === context.userId;

export const deleteWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
): Promise<void> => {
  requireItemId(itemId);
  const item = await transaction
    .selectFrom('work_items')
    .select('created_by')
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  if (!mayDelete(permissions, context, item.created_by)) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only the one who made an item, or an owner or an admin, can delete it.',
    });
  }
  await transaction.deleteFrom('work_items').where('id', '=', itemId).execute();
  await recordAudit(transaction, clock, audit(context, 'work_item.deleted', itemId));
};
