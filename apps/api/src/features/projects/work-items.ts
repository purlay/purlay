/**
 * A workspace's work items (D-364; issues', D-254, until projects hold them). Every query is scoped to the caller's
 * `WorkspaceContext`, so an item of another workspace is as absent as one that never was (D-21).
 *
 * - **Any member** makes an item and changes any of them: title, body, state or status, assignee, due day, parent,
 *   project. The last write wins; there is no version to conflict on, because nothing here is long enough to lose.
 * - **An item in a project** has a type, a status and maybe a parent, all of that project; its state is its status's category.
 *   It moves between projects by category and position (`move.ts`, design §6.1), and a project holds at most
 *   `WORK_ITEMS_PER_PROJECT_MAX`, counted under the workspace's row lock as the workspace's own count is.
 * - **A change of status** tells the build (`projects.item-status-changed`) in the change's own transaction.
 * - **Every container is a gate** (design §6.6): it closes only once none of its items is open, and while it is closed
 *   nothing is put in it or reopened in it. Passing a gate, either way, is for the project's lead or whoever holds
 *   `projects.close-any-stage`; with no lead, only the latter (design §6.7).
 * - **The assignee is a current member** of the workspace, or a guest whose live access lets them into projects, checked
 *   under the membership row's share lock so a member removed at that moment is not assigned. One who leaves later is
 *   taken off the open items when the core's fact of it is delivered (`facts.ts`, D-355).
 * - **An assignee is told** in the core's inbox, in the same transaction as the assignment (D-286): the notice is committed with
 *   the assignment or not at all, and the caller announces what was written once it has committed.
 * - **Only its creator, or an owner or admin, deletes it.** Deleting is for real, and a container's items go with it.
 */
import { Value } from '@sinclair/typebox/value';
import {
  PROJECTS_ITEM_STATUS_CHANGED,
  WORK_ITEMS_PER_PROJECT_MAX,
  WORK_ITEMS_PER_WORKSPACE_MAX,
  isIsoDate,
  messageId as newId,
  type CreateWorkItemRequest,
  type WorkItem,
  type WorkItemPage,
  type WorkItemQuery,
  type WorkItemState,
  type UpdateWorkItemRequest,
  Uuid,
} from '@purlay/types';
import { recordAudit, type AuditEntry } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import type { FactPublisher } from '../../platform/ports/fact-publisher';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitOf } from '../../platform/pagination';
import { limitFor, passes } from '../../platform/quotas';
import { membershipReachesModule, type WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { lockItems } from './lock-order';
import { moveTarget, type Destination } from './move';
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
  'project_id',
  'type_id',
  'status_id',
  'parent_id',
  'depth',
  'starts_on',
  'due_on',
  'estimate_minutes',
  'remaining_minutes',
  'completed_at',
] as const;

/** Where an item is: a project and its type, status and parent there, or none of them, its depth, and the state. */
interface Place {
  readonly project_id: string | null;
  readonly type_id: string | null;
  readonly status_id: string | null;
  readonly parent_id: string | null;
  /** 1 with no parent, the parent's plus one under one (D-366). */
  readonly depth: number;
  readonly state: WorkItemState;
}

/** The columns a place is written as: the parent's depth beside the parent, which the depth key reads (`projects/0008`). */
const placeColumns = (place: Place): Place & { readonly parent_depth: number | null } => ({
  project_id: place.project_id,
  type_id: place.type_id,
  status_id: place.status_id,
  parent_id: place.parent_id,
  depth: place.depth,
  parent_depth: place.parent_id === null ? null : place.depth - 1,
  state: place.state,
});

interface ItemRow extends Place {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly assignee_id: string | null;
  readonly created_by: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly starts_on: Date | null;
  readonly due_on: Date | null;
  readonly estimate_minutes: number | null;
  readonly remaining_minutes: number | null;
  readonly completed_at: Date | null;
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
  projectId: row.project_id,
  typeId: row.type_id,
  statusId: row.status_id,
  parentId: row.parent_id,
  depth: row.depth,
  startsOn: dayOf(row.starts_on),
  dueOn: dayOf(row.due_on),
  estimateMinutes: row.estimate_minutes,
  remainingMinutes: row.remaining_minutes,
  completedAt: row.completed_at?.toISOString() ?? null,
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

const forbidden = (message: string): AppError => new AppError({ code: 'FORBIDDEN', message });

/** What the trail says of an item: who, what, which one, and for a change from what to what — never its words. */
const audit = (
  context: WorkspaceContext,
  action:
    | 'work_item.created'
    | 'work_item.status_changed'
    | 'work_item.assigned'
    | 'work_item.moved'
    | 'work_item.deleted',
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

const requireRoom = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
  await lockWorkspace(transaction, context);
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

/**
 * Whether the project may hold one more item, counted under the workspace's row locked, as the workspace's count is: a make and
 * a move into the same project at once cannot both be the last.
 */
const requireProjectRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
): Promise<void> => {
  await lockWorkspace(transaction, context);
  const held = await transaction
    .selectFrom('work_items')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= WORK_ITEMS_PER_PROJECT_MAX) {
    throw new AppError({
      code: 'PROJECT_ITEMS_LIMIT',
      message: `A project holds at most ${String(WORK_ITEMS_PER_PROJECT_MAX)} items; move or delete some first.`,
    });
  }
};

/** A project's types and statuses, each in its order, as an item is placed by them, and whether it is archived. */
interface Shape extends Destination {
  readonly statuses: readonly (Destination['statuses'][number] & { readonly name: string })[];
  readonly archived: boolean;
}

/**
 * The project of this workspace an item is placed in, with its types and statuses, under a key-share lock: a change of the
 * project's types or statuses (`projects.ts`, `usedIn`) locks its rows for update, so it either sees this item or waits for it,
 * and the category read here is the one the item is written with. A project of another workspace is as absent as one that is not.
 */
const requireShape = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
): Promise<Shape> => {
  const project = await transaction
    .selectFrom('projects')
    .select('archived_at')
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .forKeyShare()
    .executeTakeFirst();
  if (project === undefined) throw invalid('projectId', 'Choose a project of this workspace.');
  const types = await transaction
    .selectFrom('project_types')
    .select(['id', 'position', 'contains'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .forKeyShare()
    .execute();
  const statuses = await transaction
    .selectFrom('project_statuses')
    .select(['id', 'position', 'category', 'name'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .forKeyShare()
    .execute();
  return { projectId, types, statuses, archived: project.archived_at !== null };
};

/**
 * An archived project is out of sight (design §6.4): nothing is made in it or moved into it, where nobody would see it arrive.
 * What it holds can still be changed and moved out. A make that meets an archiving at the same moment may land just before it:
 * the item is then one more of the project's, hidden with the rest, which nothing here needs to prevent.
 */
const requireNotArchived = (shape: Shape): void => {
  if (shape.archived)
    throw invalid('projectId', 'This project is archived: restore it first to add items to it.');
};

/** The project's first status of a category: what a state given in a project means. */
const firstStatusOf = (shape: Shape, state: WorkItemState): Shape['statuses'][number] => {
  const status = shape.statuses.find((row) => row.category === state);
  // A project keeps at least one status of each category (`shape.ts`), so there is always one.
  if (status === undefined) throw invalid('state', `This project has no ${state} status.`);
  return status;
};

/** A status of the project, named on a make as `statusId` and on a change as `status`. */
const statusOf = (
  shape: Shape,
  statusId: string,
  field: 'statusId' | 'status',
): Shape['statuses'][number] => {
  const status = shape.statuses.find((row) => row.id === statusId);
  if (status === undefined) throw invalid(field, 'Choose a status of this project.');
  return status;
};

const holdsOthers = (shape: Shape, typeId: string | null): boolean =>
  shape.types.find((row) => row.id === typeId)?.contains === true;

/**
 * A parent is an item of the same project whose type holds others, and only an item that holds none sits in one: nesting is two
 * levels (design §6.1). Read under a key-share lock, so it is not deleted between this read and the write that names it; the
 * same lock the gate's read of it then takes (`requireOpenParent`), so one row is never asked for in two strengths.
 */
const requireParent = async (
  transaction: ProjectsTx,
  projectId: string,
  parentId: string,
  childHoldsOthers: boolean,
): Promise<number> => {
  if (childHoldsOthers)
    throw invalid('parentId', 'An item that holds others cannot sit inside another.');
  const parent = await transaction
    .selectFrom('work_items')
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select(['project_types.contains', 'work_items.depth'])
    .where('work_items.id', '=', parentId)
    .where('work_items.project_id', '=', projectId)
    .forKeyShare()
    .executeTakeFirst();
  if (parent === undefined) throw invalid('parentId', 'Choose an item of the same project.');
  if (!parent.contains) throw invalid('parentId', 'Choose an item whose type holds others.');
  return parent.depth + 1;
};

/**
 * The gate an item's write passes (design §6.6): put in a container it was not in, or reopened in one, it needs the container
 * open. The container is read under a key-share lock, which conflicts with the lock for update its close takes before it
 * counts its open items (`passContainerGate`): whichever asks second waits for the other's commit and then reads what it wrote,
 * so a close and this write never both pass. Key share and not share (design §6.6 says share): a write that changes no key of
 * the container, as the member-left and erasure sweeps over many items do, must not be waited for here, or a sweep that holds
 * the container and reaches for this item waits on a write that holds this item and reaches for the container.
 *
 * This file's writes take rows in the one order of `lock-order.ts`, so no two of them wait for each other in a circle: the
 * workspace's row (a make, a move: `lockWorkspace`), then the item's own, then its container's. A close takes the workspace's
 * only when it also moves, then the container's, and never an item's; a delete takes a container's items before the container
 * (`deleteWorkItem`). A project's delete, the departure sweep and the erasure hook take them in that order too.
 */
const requireOpenParent = async (
  transaction: ProjectsTx,
  before: Place | null,
  after: Place,
): Promise<void> => {
  if (after.parent_id === null) return;
  const joins = before?.parent_id !== after.parent_id;
  const reopens = before?.state === 'done' && after.state === 'open';
  if (!joins && !reopens) return;
  const parent = await transaction
    .selectFrom('work_items')
    .select('state')
    .where('id', '=', after.parent_id)
    .forKeyShare()
    .executeTakeFirstOrThrow();
  if (parent.state === 'done')
    throw new AppError({
      code: 'CONTAINER_DONE',
      message: 'The stage this item is in is done. Reopen the stage first.',
    });
};

/**
 * An item of an archived project is given to nobody new (design §6.4): its project is out of sight, so the notice would point
 * at an item in none of the person's lists. Taking it back stays allowed, and so does a move out with a new assignee. Read
 * without a lock, as a make reads it: an assignment that meets an archiving at the same moment may land just before it.
 */
const requireProjectInSight = async (
  transaction: ProjectsTx,
  assigneeId: string | null,
  projectId: string | null,
): Promise<void> => {
  if (assigneeId === null || projectId === null) return;
  const project = await transaction
    .selectFrom('projects')
    .select('archived_at')
    .where('id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (project.archived_at !== null)
    throw invalid(
      'assigneeId',
      'This project is archived: restore it first to give its items to somebody.',
    );
};

const NO_PROJECT = {
  project_id: null,
  type_id: null,
  status_id: null,
  parent_id: null,
  depth: 1,
} as const;

/** The permission to change a project's lead without being it, and to pass any gate, as the manifest declares it. */
export const PROJECTS_CLOSE_ANY_STAGE = 'projects.close-any-stage';

const CLOSE_REFUSAL = 'Only the project’s lead, or an owner or an admin, can close or reopen this.';
const MAKE_DONE_REFUSAL = 'Only the project’s lead, or an owner or an admin, can make this done.';
const MOVE_REFUSAL =
  'Only the lead of the project it leaves and of the one it enters, or an owner or an admin, can move this.';

/**
 * Whether the caller passes the project's gates (design §6.7): its lead, or whoever holds the permission to pass any; with no lead,
 * only the latter. Every door to a passed gate asks it: a close or a reopen, a stage made done, and a stage carried into or out
 * of a project, which would otherwise let a member close a stage in a project they lead and carry it back.
 */
const requireGatekeeper = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  refusal: string,
): Promise<void> => {
  if (permissions.holds(context.role, PROJECTS_CLOSE_ANY_STAGE)) return;
  const project = await transaction
    .selectFrom('projects')
    .select('lead_id')
    .where('id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (project.lead_id !== context.userId) throw forbidden(refusal);
};

/** Whether items of this type hold others: whether an item of it is a container, and so a gate. */
const isContainerType = async (
  transaction: ProjectsTx,
  typeId: string | null,
): Promise<boolean> => {
  if (typeId === null) return false;
  const type = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', typeId)
    .executeTakeFirstOrThrow();
  return type.contains;
};

/** Where a new item goes: in no project, open; or in the project named, by what was given and the project's first rows. */
const placeOfNew = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  input: CreateWorkItemRequest,
): Promise<Place> => {
  if (input.projectId === undefined) {
    for (const field of ['typeId', 'statusId', 'parentId'] as const) {
      if (input[field] !== undefined)
        throw invalid(field, 'Only an item in a project has one: name the project.');
    }
    return { ...NO_PROJECT, state: 'open' };
  }
  const shape = await requireShape(transaction, context, input.projectId);
  requireNotArchived(shape);
  await requireProjectRoom(transaction, context, shape.projectId);
  const type =
    input.typeId === undefined
      ? shape.types.find((row) => !row.contains)
      : shape.types.find((row) => row.id === input.typeId);
  if (type === undefined) throw invalid('typeId', 'Choose a type of this project.');
  const status =
    input.statusId === undefined
      ? firstStatusOf(shape, 'open')
      : statusOf(shape, input.statusId, 'statusId');
  if (type.contains && status.category === 'done')
    await requireGatekeeper(transaction, context, permissions, shape.projectId, MAKE_DONE_REFUSAL);
  const depth =
    input.parentId === undefined
      ? 1
      : await requireParent(transaction, shape.projectId, input.parentId, type.contains);
  const place: Place = {
    project_id: shape.projectId,
    type_id: type.id,
    status_id: status.id,
    parent_id: input.parentId ?? null,
    depth,
    state: status.category,
  };
  await requireOpenParent(transaction, null, place);
  return place;
};

export const createWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  input: CreateWorkItemRequest,
  inbox: NotificationSink,
): Promise<WorkItemWrite> => {
  const title = titleOf(input.title);
  const assigneeId = input.assigneeId ?? null;
  if (assigneeId !== null) await requireAssignable(transaction, context, assigneeId);
  await requireRoom(transaction, context);
  const place = await placeOfNew(transaction, context, permissions, input);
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
      ...placeColumns(place),
      due_on: input.dueOn ?? null,
    })
    .returning(ITEM_COLUMNS)
    .executeTakeFirstOrThrow();
  await recordAudit(transaction, clock, audit(context, 'work_item.created', row.id));
  return { item: toWorkItem(row), told: await tellAssignee(transaction, inbox, context, row) };
};

/** Where a page in due order goes on from: the day (`null` for an undated item) and the id of the last item of the one before. */
const dueCursorOf = (after: string): { readonly day: string | null; readonly id: string } => {
  const [day = '', id = ''] = after.split('.');
  if (day !== 'none' && !isIsoDate(day)) throw invalid('after', 'Not a cursor this list gave.');
  return { day: day === 'none' ? null : day, id };
};

/**
 * The workspace's items, narrowed by the filters given. Newest first, from the one before `query.before`; or in due order, by due
 * day and then id with the undated last, from the one after `query.after`. That cursor carries the day and the id, since the id
 * alone does not say where in that order the last page ended. Days are compared as text cast to a `DATE`, never as an instant,
 * so no zone moves them.
 */
export const workItemPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  query: WorkItemQuery,
): Promise<WorkItemPage> => {
  const inDueOrder = query.order === 'due';
  if (inDueOrder && query.before !== undefined)
    throw invalid('before', 'A list in due order goes on from `after`.');
  if (!inDueOrder && query.after !== undefined)
    throw invalid('after', 'Only a list in due order goes on from `after`.');
  const limit = limitOf(query);
  let statement = executor
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .limit(limit + 1);
  if (query.project === 'none') statement = statement.where('project_id', 'is', null);
  else if (query.project !== undefined)
    statement = statement.where('project_id', '=', query.project);
  // An archived project's items drop out of every list that does not name it, as they drop out of every count (design §6.4).
  // In the query and not after it, so a page is as long as it says.
  else
    statement = statement.where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('projects')
            .select('projects.id')
            .whereRef('projects.id', '=', 'work_items.project_id')
            .where('projects.archived_at', 'is not', null),
        ),
      ),
    );
  if (query.state !== undefined) statement = statement.where('state', '=', query.state);
  if (query.status !== undefined) statement = statement.where('status_id', '=', query.status);
  if (query.assignee !== undefined)
    statement = statement.where(
      'assignee_id',
      '=',
      query.assignee === 'me' ? context.userId : query.assignee,
    );
  if (query.parent !== undefined) statement = statement.where('parent_id', '=', query.parent);
  if (query.due_from !== undefined)
    statement = statement.where((where) =>
      where('due_on', '>=', where.cast<Date>(where.val(query.due_from), 'date')),
    );
  if (query.due_to !== undefined)
    statement = statement.where((where) =>
      where('due_on', '<=', where.cast<Date>(where.val(query.due_to), 'date')),
    );
  if (inDueOrder) {
    statement = statement
      .orderBy('due_on', (order) => order.asc().nullsLast())
      .orderBy('id', 'asc');
    if (query.after !== undefined) {
      const { day, id } = dueCursorOf(query.after);
      // A row compared with an undated one is unknown, not after it: the undated rows are a branch of their own.
      statement =
        day === null
          ? statement.where('due_on', 'is', null).where('id', '>', id)
          : statement.where((where) =>
              where.or([
                where('due_on', '>', where.cast<Date>(where.val(day), 'date')),
                where.and([
                  where('due_on', '=', where.cast<Date>(where.val(day), 'date')),
                  where('id', '>', id),
                ]),
                where('due_on', 'is', null),
              ]),
            );
    }
  } else {
    statement = statement.orderBy('id', 'desc');
    if (query.before !== undefined) statement = statement.where('id', '<', query.before);
  }
  const rows = await statement.execute();
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const cursorOf = (item: ItemRow): string =>
    inDueOrder ? `${dayOf(item.due_on) ?? 'none'}.${item.id}` : item.id;
  return {
    data: page.map(toWorkItem),
    nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null,
  };
};

/**
 * One item of the workspace, by its id (design §6.6): as the list and a change answer it. Named by its id, an archived project's
 * item is read as any other. One of another workspace, or an id that is no UUID, is not found, as one that never was.
 */
export const workItemOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
): Promise<WorkItem> => {
  requireItemId(itemId);
  const row = await executor
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (row === undefined) throw itemNotFound();
  return toWorkItem(row);
};

/** What the move rule reads of an item: whether its type holds others, and whether it holds any now. */
const movingOf = async (
  transaction: ProjectsTx,
  before: ItemRow,
  state: WorkItemState,
): Promise<Parameters<typeof moveTarget>[0]> => {
  if (before.type_id === null) return { state, isContainer: false, hasChildren: false };
  const type = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', before.type_id)
    .executeTakeFirstOrThrow();
  const child = await transaction
    .selectFrom('work_items')
    .select('id')
    .where('parent_id', '=', before.id)
    .limit(1)
    .executeTakeFirst();
  return { state, isContainer: type.contains, hasChildren: child !== undefined };
};

const moved = async (
  transaction: ProjectsTx,
  before: ItemRow,
  state: WorkItemState,
  destination: Shape | null,
): Promise<Place> => {
  const plan = moveTarget(await movingOf(transaction, before, state), destination);
  if ('refused' in plan) throw invalid('projectId', plan.refused);
  return {
    project_id: plan.projectId,
    type_id: plan.typeId,
    status_id: plan.statusId,
    parent_id: plan.parentId,
    // An item moves between projects only with nothing under it, and lands at the top (design §6.11).
    depth: 1,
    state: plan.state,
  };
};

/**
 * Where a change puts the item. A project other than its own moves it first (design §6.1), and a status or a parent given with
 * the move is then the destination's; a state in a project is its first status of that category.
 */
const placeAfter = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  before: ItemRow,
  input: UpdateWorkItemRequest,
): Promise<Place> => {
  const state = input.state ?? before.state;
  const projectId = input.projectId === undefined ? before.project_id : input.projectId;
  const moves = projectId !== before.project_id;
  if (projectId === null) {
    if (input.status !== undefined)
      throw invalid('status', 'An item in no project has no status: give it a state.');
    if (input.parentId !== undefined && input.parentId !== null)
      throw invalid('parentId', 'Only an item in a project sits inside another.');
    return moves ? await moved(transaction, before, state, null) : { ...NO_PROJECT, state };
  }
  const shape = await requireShape(transaction, context, projectId);
  let place: Place;
  if (moves) {
    requireNotArchived(shape);
    await requireProjectRoom(transaction, context, projectId);
    place = await moved(transaction, before, state, shape);
  } else {
    place =
      state === before.state
        ? before
        : { ...before, status_id: firstStatusOf(shape, state).id, state };
  }
  if (input.status !== undefined) {
    const status = statusOf(shape, input.status, 'status');
    place = { ...place, status_id: status.id, state: status.category };
  }
  if (input.parentId !== undefined) {
    const depth =
      input.parentId === null
        ? 1
        : await requireParent(
            transaction,
            projectId,
            input.parentId,
            holdsOthers(shape, place.type_id),
          );
    place = { ...place, parent_id: input.parentId, depth };
  }
  await requireOpenParent(transaction, before, place);
  return place;
};

/**
 * The gates a container's change passes (design §6.6, §6.7). Carried into or out of a project, it needs the gatekeeper of each
 * project it is in before and after, whatever its state: the lead of only one of them could close it there and carry it back.
 * Closed or reopened, it needs the gatekeeper of the project it ends in, and it closes only with none of its items open. The
 * container's row is locked for update by then (`updateWorkItem`), so an item's write that reads it open has committed and is
 * counted here, or waits for this change and then reads it done (`requireOpenParent`).
 */
const passContainerGate = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  before: ItemRow,
  after: Place,
): Promise<void> => {
  if (
    after.project_id !== before.project_id &&
    (await isContainerType(transaction, before.type_id))
  ) {
    for (const projectId of [before.project_id, after.project_id]) {
      if (projectId !== null)
        await requireGatekeeper(transaction, context, permissions, projectId, MOVE_REFUSAL);
    }
  }
  if (after.state === before.state || after.project_id === null) return;
  if (!(await isContainerType(transaction, after.type_id))) return;
  await requireGatekeeper(transaction, context, permissions, after.project_id, CLOSE_REFUSAL);
  if (after.state === 'open') return;
  const held = await transaction
    .selectFrom('work_items')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('parent_id', '=', before.id)
    .where('state', '=', 'open')
    .executeTakeFirstOrThrow();
  const open = Number(held.count);
  if (open > 0)
    throw new AppError({
      code: 'STAGE_HAS_OPEN_ITEMS',
      message: 'Some of its items are still open: finish them, or mark them not needed, first.',
      details: { open },
    });
};

const statusNameOf = async (
  transaction: ProjectsTx,
  statusId: string | null,
): Promise<string | null> =>
  statusId === null
    ? null
    : (
        await transaction
          .selectFrom('project_statuses')
          .select('name')
          .where('id', '=', statusId)
          .executeTakeFirstOrThrow()
      ).name;

/**
 * Whether the item's status changed: its state, or its status within the project it stays in. A move that keeps the state only
 * maps the status to the destination's, which is no change anybody made (design §6.1).
 */
const statusChanged = (before: Place, after: Place): boolean =>
  after.state !== before.state ||
  (after.project_id === before.project_id && after.status_id !== before.status_id);

/** The trail and the build told of a change of status, in the change's transaction. */
const recordStatusChange = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  publishFact: FactPublisher,
  before: ItemRow,
  row: ItemRow,
): Promise<void> => {
  const inAProject = before.status_id !== null || row.status_id !== null;
  await recordAudit(
    transaction,
    clock,
    audit(context, 'work_item.status_changed', row.id, {
      from: before.state,
      to: row.state,
      ...(inAProject ? { fromStatus: before.status_id ?? '', toStatus: row.status_id ?? '' } : {}),
    }),
  );
  await publishFact(transaction, context, PROJECTS_ITEM_STATUS_CHANGED, {
    itemId: row.id,
    projectId: row.project_id,
    actorId: context.userId,
    fromStatus: await statusNameOf(transaction, before.status_id),
    toStatus: await statusNameOf(transaction, row.status_id),
    fromState: before.state,
    toState: row.state,
  });
};

/** The words, the assignee and the due day a change gives, as the row stores them. */
interface Changes {
  readonly title?: string;
  readonly body?: string;
  readonly assignee_id?: string | null;
  readonly due_on?: string | null;
}

/** Whether a change leaves the item as it was: every field it gives already holds that value, and it stays where it is. */
const changesNothing = (before: ItemRow, changes: Changes, place: Place): boolean =>
  (changes.title === undefined || changes.title === before.title) &&
  (changes.body === undefined || changes.body === before.body) &&
  (changes.assignee_id === undefined || changes.assignee_id === before.assignee_id) &&
  (changes.due_on === undefined || changes.due_on === dayOf(before.due_on)) &&
  place.project_id === before.project_id &&
  place.type_id === before.type_id &&
  place.status_id === before.status_id &&
  place.parent_id === before.parent_id &&
  place.state === before.state;

export const updateWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
  input: UpdateWorkItemRequest,
  inbox: NotificationSink,
  publishFact: FactPublisher,
): Promise<WorkItemWrite> => {
  requireItemId(itemId);
  if (input.state !== undefined && input.status !== undefined)
    throw invalid('status', 'Give a status or a state, not both.');
  const changes: Changes = {
    ...(input.title === undefined ? {} : { title: titleOf(input.title) }),
    ...(input.body === undefined ? {} : { body: input.body }),
    ...(input.assigneeId === undefined ? {} : { assignee_id: input.assigneeId }),
    ...(input.dueOn === undefined ? {} : { due_on: input.dueOn }),
  };
  if (input.assigneeId !== undefined && input.assigneeId !== null) {
    await requireAssignable(transaction, context, input.assigneeId);
  }
  // A move counts the destination under the workspace's row lock. Taken before the item's, as a make takes it before the parent's,
  // so a move and a make that both reach for the two rows take them in one order and never wait on each other in a circle.
  if (input.projectId !== undefined) await lockWorkspace(transaction, context);
  const before = await transaction
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (before === undefined) throw itemNotFound();
  const place = await placeAfter(transaction, context, before, input);
  await passContainerGate(transaction, context, permissions, before, place);
  if (changes.assignee_id !== undefined && changes.assignee_id !== before.assignee_id) {
    await requireProjectInSight(transaction, changes.assignee_id, place.project_id);
  }
  // A save of what is already there is answered with the item as it is: its time of change stays, and the trail has nothing.
  if (changesNothing(before, changes, place)) return { item: toWorkItem(before), told: [] };
  const row = await transaction
    .updateTable('work_items')
    .set({
      ...changes,
      ...placeColumns(place),
      updated_at: clock.now(),
    })
    // By id alone: the row is this workspace's and locked above.
    .where('id', '=', itemId)
    .returning(ITEM_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) throw itemNotFound();
  if (row.project_id !== before.project_id || row.parent_id !== before.parent_id) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'work_item.moved', row.id, {
        fromProject: before.project_id ?? '',
        toProject: row.project_id ?? '',
        fromParent: before.parent_id ?? '',
        toParent: row.parent_id ?? '',
      }),
    );
  }
  if (statusChanged(before, row)) {
    await recordStatusChange(transaction, clock, context, publishFact, before, row);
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

/** How many items a container holds, which go with it; `null` for an item that is no container. */
const childrenOf = async (
  transaction: ProjectsTx,
  typeId: string | null,
  itemId: string,
): Promise<number | null> => {
  if (typeId === null) return null;
  const type = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', typeId)
    .executeTakeFirstOrThrow();
  if (!type.contains) return null;
  const held = await transaction
    .selectFrom('work_items')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('parent_id', '=', itemId)
    .executeTakeFirstOrThrow();
  return Number(held.count);
};

export const deleteWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
): Promise<void> => {
  requireItemId(itemId);
  // A container's items are deleted with it, and an item's write locks the item and then its container (`requireOpenParent`):
  // so the items and the container are locked here first, in the one order of `lock-order.ts` (the items, which hold no others,
  // before the container), and no write, sweep or project's delete waits for this in a circle.
  await lockItems(transaction, 'update', {
    workspaceId: context.workspaceId,
    withItemsOf: itemId,
  });
  const item = await transaction
    .selectFrom('work_items')
    .select(['created_by', 'type_id'])
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  if (!mayDelete(permissions, context, item.created_by)) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only the one who made an item, or an owner or an admin, can delete it.',
    });
  }
  const children = await childrenOf(transaction, item.type_id, itemId);
  await transaction.deleteFrom('work_items').where('id', '=', itemId).execute();
  await recordAudit(
    transaction,
    clock,
    audit(
      context,
      'work_item.deleted',
      itemId,
      children === null ? {} : { children: String(children) },
    ),
  );
};
