/**
 * A workspace's work items (D-364; issues', D-254, until projects hold them). Every query is scoped to the caller's
 * `WorkspaceContext`, so an item of another workspace is as absent as one that never was (D-21).
 *
 * - **Any member** makes an item and changes any of them: title, body, state or status, assignee, start, due day, estimate,
 *   parent, project. The last write wins, unless the change names the `updatedAt` it was made against: then a change since
 *   refuses it (`409 WORK_ITEM_CHANGED`), so one person's edit is never laid over another's unseen (design §6.25).
 * - **A guest sees and changes nothing** (design §6.7): a guest let into projects reads every project, item and comment, and
 *   every write is `403`, checked before anything is read.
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
 *
 * Where an item goes is `place.ts`, the gates it passes `gate.ts`, the lists that read it `list.ts`, and its row `item-row.ts`.
 */
import {
  commentReferences,
  descriptionReferences,
  replaceReferences,
  requireReferable,
} from './references';
import {
  PROJECTS_ITEM_STATUS_CHANGED,
  WORK_ITEMS_PER_WORKSPACE_MAX,
  messageId as newId,
  type CreateWorkItemRequest,
  type ItemFieldValues,
  type UpdateWorkItemRequest,
  type WorkItem,
  type WorkItemBodyFormat,
  type WorkItemPriority,
} from '@purlay/types';
import { recordAudit, type AuditEntry } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import type { FactPublisher } from '../../platform/ports/fact-publisher';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitFor, passes } from '../../platform/quotas';
import { membershipReachesModule, type WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { PROJECTS_CLOSE_ANY_STAGE, isContainerType, passContainerGate } from './gate';
import {
  ITEM_COLUMNS,
  invalid,
  itemNotFound,
  placeColumns,
  requireItemId,
  requireWriter,
  toWorkItem,
  type ItemRow,
  type Place,
} from './item-row';
import {
  PROJECTS_OVERRIDE_BLOCK,
  openDependantsOf,
  passBlockers,
  passDependants,
  passHeldBack,
  projectsHeldBackFrom,
  projectsOfTheSay,
  recordOverride,
  tellUnblocked,
} from './blocking';
import { requireNoCycle } from './links';
import { labelIdsOf, putLabelsOn, requireLabelsOf, sameLabels, takeLabelsOff } from './item-labels';
import {
  changedValues,
  fieldValuesOf,
  peopleNamedIn,
  putValuesOn,
  requireFieldValues,
  takeValuesOff,
  valuesAfter,
} from './item-fields';
import {
  holdProjects,
  lockItems,
  lockWorkspace,
  type HeldProjects,
  type LockedItem,
} from './lock-order';
import { nextItemNumber, placeAfter, placeOfNew } from './place';
import { rankFor, rankLast, requireStill, targetSet, whereaboutsOf, type SiblingSet } from './rank';
import { followAutomatically, followersToTell } from './followers';
import { recordProjectChange, watchProject, type ProjectWatch } from './events';
import { dropOthersPlacements } from './my-work';
import type { ProjectsTx } from './schema';
import { requireWipRoom } from './wip-limit';

/** What a write did, for the caller to announce after the commit: the item, and the notices written with it. */
export interface WorkItemWrite {
  readonly item: WorkItem;
  readonly told: readonly WrittenNotice[];
}

/**
 * A change's write: also who had last changed the item before it, which only the locked row knew (design §6.25), and the labels
 * it wears after the change, in its order (D-439).
 */
export interface WorkItemChange extends WorkItemWrite {
  readonly previousUpdatedBy: string | null;
  readonly labelIds: readonly string[];
  /** The values it holds in its project's fields after the change, by field id (D-457). */
  readonly fieldValues: ItemFieldValues;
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

/**
 * A change's assignee and the people its person fields name (D-457), each checked once at level 0 (`lock-order.ts`), in the
 * order of their ids, so two changes naming the same two people take their locks in one order. A refusal names the assignee
 * where it is one, else `fieldValues`. Answers the people checked.
 */
const requirePeople = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  assigneeId: string | null | undefined,
  named: readonly string[],
): Promise<ReadonlySet<string>> => {
  // An assignee cleared (`null`) is nobody to check.
  const assignee = assigneeId !== undefined && assigneeId !== null ? [assigneeId] : [];
  const people = [...new Set([...assignee, ...named])].toSorted();
  for (const person of people)
    if (!(await isAssignable(transaction, context.workspaceId, person)))
      throw invalid(
        person === assigneeId ? 'assigneeId' : 'fieldValues',
        'Choose a current member of this workspace.',
      );
  return new Set(named);
};

/** What the trail says of an item: who, what, which one, and for a change from what to what — never its words. */
const audit = (
  context: WorkspaceContext,
  action:
    | 'work_item.created'
    | 'work_item.status_changed'
    | 'work_item.assigned'
    | 'work_item.moved'
    | 'work_item.priority_changed'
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
 * Whether the workspace may hold `adding` more items, counted under its row locked so that two makes at the cap cannot both be
 * the last: one for a make, a template's ready-made items for a project made from one.
 */
export const requireRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  adding = 1,
): Promise<void> => {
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
  if (passes(limit, Number(held.count), adding)) {
    throw new AppError({
      code: 'WORK_ITEMS_LIMIT',
      message: `A workspace holds at most ${String(limit)} work items; delete some first.`,
    });
  }
};

/** One item of a make: what it is sent, and the id it is made under. */
export interface ItemToMake {
  readonly id: string;
  readonly input: CreateWorkItemRequest;
}

/**
 * Makes items in one project (or in none), in the order given, so a later one may name an earlier one as its parent: what a make
 * of one item does, with the lock order held across them (`lock-order.ts`). Every assignee is checked first (level 0), the
 * workspace's room for all of them is counted once under its row (level 1), each item is then placed, numbered, ranked and
 * written as a make of one is, and the project's log is written once, last of all (level 5), with the first item as its cause:
 * written after each item, it would be taken before the next item's status row.
 */
export const createWorkItems = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  items: readonly [ItemToMake, ...ItemToMake[]],
  inbox: NotificationSink,
): Promise<readonly [WorkItemWrite, ...WorkItemWrite[]]> => {
  requireWriter(context);
  for (const { input } of items) {
    requireStartNotAfterDue(input.startsOn ?? null, input.dueOn ?? null, true);
    const assigneeId = input.assigneeId ?? null;
    if (assigneeId !== null) await requireAssignable(transaction, context, assigneeId);
  }
  await requireRoom(transaction, context, items.length);
  let watch: ProjectWatch | null | undefined;
  const made: { readonly row: ItemRow; readonly told: readonly WrittenNotice[] }[] = [];
  for (const { id, input } of items) {
    // The items its description refers to, each of this workspace (D-391).
    const references = descriptionReferences(input.body ?? '', input.bodyFormat ?? 'plain');
    await requireReferable(transaction, context.workspaceId, references);
    const place = await placeOfNew(transaction, context, permissions, input);
    if (made.length > 0 && place.project_id !== made[0]?.row.project_id)
      throw new Error('the items of one make are of one project');
    const number =
      place.project_id === null ? null : await nextItemNumber(transaction, place.project_id);
    // The project's health before the make's first write, which its log is judged against.
    watch ??=
      place.project_id === null
        ? null
        : await watchProject(transaction, clock, context.workspaceId, place.project_id);
    const now = clock.now();
    // Last among its siblings (design §6.28).
    const rank =
      place.project_id === null
        ? null
        : await rankLast(
            transaction,
            { projectId: place.project_id, parentId: place.parent_id },
            id,
          );
    // Last before the write: the status's row, when its hard limit is to be counted (`lock-order.ts`).
    await requireWipRoom(transaction, null, place);
    const row = await transaction
      .insertInto('work_items')
      .values({
        id,
        workspace_id: context.workspaceId,
        number,
        rank,
        title: titleOf(input.title),
        body: input.body ?? '',
        body_format: input.bodyFormat ?? 'plain',
        priority: input.priority ?? 'none',
        assignee_id: input.assigneeId ?? null,
        created_by: context.userId,
        created_at: now,
        updated_at: now,
        updated_by: context.userId,
        ...placeColumns(place),
        // Made done, it was finished as it was made.
        completed_at: place.state === 'done' ? now : null,
        starts_on: input.startsOn ?? null,
        due_on: input.dueOn ?? null,
      })
      .returning(ITEM_COLUMNS)
      .executeTakeFirstOrThrow();
    await replaceReferences(
      transaction,
      { workspaceId: context.workspaceId, itemId: row.id, commentId: null },
      references,
      context.userId,
      now,
    );
    await recordAudit(transaction, clock, audit(context, 'work_item.created', row.id));
    // Its maker and its assignee follow it (design §6.16), in the lock order: the new row is this transaction's own.
    await followAutomatically(
      transaction,
      context,
      row.id,
      row.assignee_id === null ? [context.userId] : [context.userId, row.assignee_id],
    );
    made.push({ row, told: await tellAssignee(transaction, inbox, context, row) });
  }
  const [first, ...rest] = made;
  if (first === undefined) throw new Error('a make makes at least one item');
  // Last, after every row the make holds (`events.ts`).
  await recordProjectChange(
    transaction,
    clock,
    context.userId,
    context.workspaceId,
    watch ?? null,
    {
      kind: 'item',
      itemId: first.row.id,
      number: first.row.number,
      container: await isContainerType(transaction, first.row.type_id),
      from: null,
      to: first.row.state,
    },
  );
  const written = ({ row, told }: (typeof made)[number]): WorkItemWrite => ({
    item: toWorkItem(row),
    told,
  });
  return [written(first), ...rest.map(written)];
};

export const createWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  input: CreateWorkItemRequest,
  inbox: NotificationSink,
): Promise<WorkItemWrite> => {
  const [made] = await createWorkItems(
    transaction,
    clock,
    context,
    permissions,
    [{ id: newId(clock.now()), input }],
    inbox,
  );
  return made;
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

/** The words, the priority, the assignee and the due day a change gives, as the row stores them. */
interface Changes {
  readonly title?: string;
  readonly body?: string;
  readonly body_format?: WorkItemBodyFormat;
  readonly priority?: WorkItemPriority;
  readonly assignee_id?: string | null;
  readonly due_on?: string | null;
  readonly starts_on?: string | null;
  readonly estimate_minutes?: number | null;
}

/**
 * A start after the due day is refused here by the field the change gave, rather than by the table's check as a 500: the start
 * when it gave one, else the due day.
 */
const requireStartNotAfterDue = (
  startsOn: string | null,
  dueOn: string | null,
  startGiven: boolean,
): void => {
  if (startsOn === null || dueOn === null || startsOn <= dueOn) return;
  if (startGiven) throw invalid('startsOn', 'The start is on or before the due date.');
  throw invalid('dueOn', 'The due date is on or after the start.');
};

const requireDatesInOrder = (before: ItemRow, changes: Changes): void => {
  requireStartNotAfterDue(
    changes.starts_on === undefined ? dayOf(before.starts_on) : changes.starts_on,
    changes.due_on === undefined ? dayOf(before.due_on) : changes.due_on,
    changes.starts_on !== undefined,
  );
};

/** Whether a change leaves the item as it was: every field it gives already holds that value, and it stays where it is. */
const changesNothing = (before: ItemRow, changes: Changes, place: Place): boolean =>
  (changes.title === undefined || changes.title === before.title) &&
  (changes.body === undefined || changes.body === before.body) &&
  (changes.body_format === undefined || changes.body_format === before.body_format) &&
  (changes.priority === undefined || changes.priority === before.priority) &&
  (changes.assignee_id === undefined || changes.assignee_id === before.assignee_id) &&
  (changes.due_on === undefined || changes.due_on === dayOf(before.due_on)) &&
  (changes.starts_on === undefined || changes.starts_on === dayOf(before.starts_on)) &&
  (changes.estimate_minutes === undefined ||
    changes.estimate_minutes === before.estimate_minutes) &&
  place.project_id === before.project_id &&
  place.type_id === before.type_id &&
  place.status_id === before.status_id &&
  place.parent_id === before.parent_id &&
  place.state === before.state;

/**
 * The items under a moved item follow it by as many levels as it moved, in one statement; the depth key checks the branch at the
 * commit, when it is whole (`projects/0008`). They were locked with it, deepest first.
 */
const moveBranchBelow = async (
  transaction: ProjectsTx,
  itemId: string,
  branch: readonly LockedItem[],
  levels: number,
): Promise<void> => {
  const below = branch.filter((row) => row.id !== itemId).map((row) => row.id);
  if (levels === 0 || below.length === 0) return;
  await transaction
    .updateTable('work_items')
    .set((builder) => ({
      depth: builder('depth', '+', levels),
      parent_depth: builder('parent_depth', '+', levels),
    }))
    .where('id', 'in', below)
    .execute();
};

/**
 * Whether a change may ask a project's lead: one that may change the item's state or project, by a caller who does not hold both
 * permissions that pass without one (a gate's, a block's).
 */
const readsLeads = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  input: UpdateWorkItemRequest,
): boolean =>
  (input.state !== undefined || input.status !== undefined || input.projectId !== undefined) &&
  !(
    permissions.holds(context.role, PROJECTS_CLOSE_ANY_STAGE) &&
    permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)
  );

/** Whether a change may reopen the item: it names a state of open, or a status, whose category is read only once it is locked. */
const mayReopen = (input: UpdateWorkItemRequest): boolean =>
  input.state === 'open' || input.status !== undefined;

export const updateWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
  input: UpdateWorkItemRequest,
  inbox: NotificationSink,
  publishFact: FactPublisher,
): Promise<WorkItemChange> => {
  requireItemId(itemId);
  requireWriter(context);
  if (input.state !== undefined && input.status !== undefined)
    throw invalid('status', 'Give a status or a state, not both.');
  // A reason the lead gives is words, kept trimmed: one of spaces alone is no reason (design §6.12).
  if (input.override?.reason.trim() === '')
    throw invalid('override', 'Give the reason this is finished while something blocks it.');
  // A format says how the body given with it is written (D-384): alone, it would re-read the words already there.
  if (input.bodyFormat !== undefined && input.body === undefined)
    throw invalid('bodyFormat', 'Give the body this format is for.');
  const changes: Changes = {
    ...(input.title === undefined ? {} : { title: titleOf(input.title) }),
    ...(input.body === undefined ? {} : { body: input.body }),
    ...(input.bodyFormat === undefined ? {} : { body_format: input.bodyFormat }),
    ...(input.priority === undefined ? {} : { priority: input.priority }),
    ...(input.assigneeId === undefined ? {} : { assignee_id: input.assigneeId }),
    ...(input.dueOn === undefined ? {} : { due_on: input.dueOn }),
    ...(input.startsOn === undefined ? {} : { starts_on: input.startsOn }),
    ...(input.estimateMinutes === undefined ? {} : { estimate_minutes: input.estimateMinutes }),
  };
  // The assignee, and the people its person fields name, read by their fields' kinds without a lock (a kind never changes).
  const checkedPeople = await requirePeople(
    transaction,
    context,
    input.assigneeId,
    await peopleNamedIn(transaction, context, input.fieldValues),
  );
  // A reorder holds the project's row while it reads its neighbours (design §6.28, as built), taken before any item as a make
  // takes it: so where the item is, and so the project it lands in, is read first without a lock, and checked again once the
  // item is locked. A change that may pass a gate or a block reads its projects' leads under their rows held from before the
  // item too (`holdProjects`, audit finding 5), so it reads where the item is first as well.
  const asksLeads = readsLeads(context, permissions, input);
  const seen =
    input.after === undefined && !asksLeads
      ? undefined
      : await whereaboutsOf(transaction, context, itemId);
  const found = input.after === undefined ? undefined : seen;
  const landing: SiblingSet | null = found === undefined ? null : targetSet(found, input);
  // A move counts the destination under the workspace's row lock. Taken before the item's, as a make takes it before the parent's,
  // so a move and a make that both reach for the two rows take them in one order and never wait on each other in a circle. A new
  // parent moves the item's branch (D-366): the workspace's row first, then the branch, deepest first (`lock-order.ts`), so a
  // write of an item under it, which holds its own row and asks for its parent's, is before the move or after it.
  if (input.projectId !== undefined || input.parentId !== undefined)
    await lockWorkspace(transaction, context);
  // A project named is held for no key update before any item: a move into it numbers the item under its row (design §6.26).
  // Two reorders in one project take turns on it the same way; a renumber takes the same row first, so neither waits on the
  // other in a circle. The projects whose leads the change may ask are held for share in the same pass, by id.
  const held = await holdProjects(
    transaction,
    context,
    asksLeads && seen !== undefined
      ? await projectsOfTheSay(transaction, itemId, seen, mayReopen(input))
      : [],
    input.projectId ?? landing?.projectId ?? null,
  );
  const branch =
    input.parentId === undefined
      ? []
      : await lockItems(transaction, 'update', {
          workspaceId: context.workspaceId,
          withItemsOf: itemId,
        });
  const before = await transaction
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (before === undefined) throw itemNotFound();
  if (found !== undefined) requireStill(found, before, input);
  if (
    input.expectedUpdatedAt !== undefined &&
    Date.parse(input.expectedUpdatedAt) !== before.updated_at.getTime()
  )
    throw new AppError({
      code: 'WORK_ITEM_CHANGED',
      message: 'Somebody changed this item since you read it: read it again.',
    });
  requireDatesInOrder(before, changes);
  // A new description's references, each one it did not have an item of this workspace (D-391).
  const source = { workspaceId: context.workspaceId, itemId: before.id, commentId: null };
  const references =
    changes.body === undefined
      ? undefined
      : descriptionReferences(changes.body, changes.body_format ?? before.body_format);
  if (references !== undefined)
    await requireReferable(
      transaction,
      context.workspaceId,
      references,
      // What the description referred to before, read from its words: an item deleted since is no longer a row.
      new Set(descriptionReferences(before.body, before.body_format)),
    );
  // A finishing reason refers only to items of the workspace, as a comment does (D-391): asked after the item is held, as every
  // reference's items are, and before anything is written.
  if (input.override !== undefined)
    await requireReferable(
      transaction,
      context.workspaceId,
      commentReferences(input.override.reason),
      new Set(),
      'override',
    );
  const place = await placeAfter(transaction, context, before, input, branch);
  // A new parent adds an edge to the wait graph, the parent waiting on the child (design §6.12): refused when the child already waits,
  // through links, on the new parent. The walk a link's write runs, under the workspace's row this
  // change already holds.
  if (place.parent_id !== null && place.parent_id !== before.parent_id)
    await requireNoCycle(transaction, before.id, place.parent_id);
  await passContainerGate(transaction, context, permissions, held, before, place);
  // After the gate, so a gate's refusal comes first (design §6.12).
  const override = await passBlockers(
    transaction,
    context,
    permissions,
    held,
    before,
    place,
    input.override,
    before.id,
  );
  await passDependants(transaction, context, permissions, held, before, place, before.id);
  const rank = await rankFor(transaction, before, place, input.after);
  // The labels it wears, and those it will (D-439): those given, held for key share; else none once it leaves its project, whose
  // labels its row may then no longer name (`projects/0029`); else its own.
  const wearing = await labelIdsOf(transaction, before.id);
  if (input.labelIds !== undefined)
    await requireLabelsOf(transaction, place.project_id, input.labelIds);
  const labelIds =
    input.labelIds ?? (place.project_id === before.project_id ? wearing : ([] as const));
  const relabels = !sameLabels(labelIds, wearing);
  // The values it holds in its project's fields, and those it will (D-457): those given, checked against the fields of the
  // project it will be in and held for key share; none of its own once it leaves its project, whose fields its rows may then no
  // longer name (`projects/0031`). Only a value that differs from the one held is a change.
  const holding = await fieldValuesOf(transaction, before.id);
  const moves = place.project_id !== before.project_id;
  const kept = moves ? {} : holding;
  const valueChanges = changedValues(
    kept,
    input.fieldValues === undefined
      ? []
      : await requireFieldValues(transaction, place.project_id, input.fieldValues, checkedPeople),
  );
  const leavesValues = moves && Object.keys(holding).length > 0;
  const fieldValues = valuesAfter(kept, valueChanges);
  // Last before the write: the status's row, when its hard limit is to be counted (`lock-order.ts`).
  await requireWipRoom(transaction, before, place);
  // A save of what is already there is answered with the item as it is: its time and author of change stay, and the trail has
  // nothing.
  if (!relabels && valueChanges.length === 0 && changesNothing(before, changes, place)) {
    if (rank === before.rank)
      return {
        item: toWorkItem(before),
        told: [],
        previousUpdatedBy: before.updated_by,
        labelIds: wearing,
        fieldValues: holding,
      };
    // A reorder alone is the item's place, not its content: its time and author of change, the trail and notices stay.
    const reordered = await transaction
      .updateTable('work_items')
      .set({ rank })
      .where('id', '=', itemId)
      .returning(ITEM_COLUMNS)
      .executeTakeFirstOrThrow();
    return {
      item: toWorkItem(reordered),
      told: [],
      previousUpdatedBy: before.updated_by,
      labelIds: wearing,
      fieldValues: holding,
    };
  }
  // What the change may move of a project's health, read before it: the project it leaves and the one it lands in.
  const healthMoves =
    changes.due_on !== undefined ||
    place.state !== before.state ||
    place.project_id !== before.project_id ||
    place.parent_id !== before.parent_id;
  const watches: readonly ProjectWatch[] = healthMoves
    ? await watchesOf(transaction, clock, context, [before.project_id, place.project_id])
    : [];
  const now = clock.now();
  // Moved into another project, it is that project's next; moved out of every one, it has none (design §6.26).
  const number =
    place.project_id === before.project_id
      ? before.number
      : place.project_id === null
        ? null
        : await nextItemNumber(transaction, place.project_id);
  // Off before the row leaves its project: a label of it names the item by the project it is in, and so does a value.
  if (relabels) await takeLabelsOff(transaction, before.id);
  if (leavesValues) await takeValuesOff(transaction, before.id);
  else
    await takeValuesOff(
      transaction,
      before.id,
      valueChanges.map((write) => write.fieldId),
    );
  const row = await transaction
    .updateTable('work_items')
    .set({
      ...changes,
      ...placeColumns(place),
      number,
      rank,
      // The moment it reached done, kept while it stays done whatever its status, and cleared when it reopens (design §6.13).
      ...(place.state === before.state
        ? {}
        : { completed_at: place.state === 'done' ? now : null }),
      updated_at: now,
      updated_by: context.userId,
    })
    // By id alone: the row is this workspace's and locked above.
    .where('id', '=', itemId)
    .returning(ITEM_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) throw itemNotFound();
  if (relabels) await putLabelsOn(transaction, context, row, labelIds);
  await putValuesOn(transaction, context, row, valueChanges);
  if (references !== undefined)
    await replaceReferences(transaction, source, references, context.userId, now);
  await moveBranchBelow(transaction, itemId, branch, row.depth - before.depth);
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
  if (row.priority !== before.priority) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'work_item.priority_changed', row.id, {
        from: before.priority,
        to: row.priority,
      }),
    );
  }
  if (row.assignee_id !== before.assignee_id) {
    // Whoever it was given away from loses their plan for it (D-386).
    await dropOthersPlacements(transaction, row.id, row.assignee_id);
    await recordAudit(
      transaction,
      clock,
      audit(context, 'work_item.assigned', row.id, {
        from: before.assignee_id ?? '',
        to: row.assignee_id ?? '',
      }),
    );
  }
  // The assignee is told when they change, and follows from then on.
  const assigned =
    row.assignee_id === before.assignee_id
      ? []
      : await tellAssignee(transaction, inbox, context, row);
  if (row.assignee_id !== null && row.assignee_id !== before.assignee_id)
    await followAutomatically(transaction, context, row.id, [row.assignee_id]);
  // Its followers are told when it is finished or reopened, never of a move between open statuses (design §6.16, §6.21).
  const categoryTold =
    row.state === before.state
      ? []
      : await inbox.notifyMany(
          transaction,
          context,
          (await followersToTell(transaction, context, row.id)).map((recipientId) => ({
            kind: 'work_item_status_changed',
            recipientId,
            subject: { type: 'work_item', id: row.id },
            // Which of the two it was: a client says "finished" or "reopened", not both.
            params: { title: row.title, state: row.state },
          })),
        );
  if (override !== null) await recordOverride(transaction, clock, context, row.id, override);
  // Finished, it may have been the last open blocker of the items it blocks (design §6.21).
  const unblocked =
    row.state === 'done' && before.state === 'open'
      ? await tellUnblocked(
          transaction,
          inbox,
          context,
          await openDependantsOf(transaction, row.id),
        )
      : [];
  await recordItemChange(transaction, clock, context, watches, before, row);
  return {
    item: toWorkItem(row),
    told: [...assigned, ...categoryTold, ...unblocked],
    previousUpdatedBy: before.updated_by,
    labelIds,
    fieldValues,
  };
};

/** The watches of the projects a change touches, each once, none for an item in no project (`events.ts`). */
const watchesOf = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectIds: readonly (string | null)[],
): Promise<readonly ProjectWatch[]> => {
  const watches: ProjectWatch[] = [];
  // By id, as the date check takes them: two moves between the same two projects take their logs in one order (`lock-order.ts`).
  const ids = [...new Set(projectIds)].filter((id): id is string => id !== null).toSorted();
  for (const projectId of ids) {
    const watch = await watchProject(transaction, clock, context.workspaceId, projectId);
    if (watch !== null) watches.push(watch);
  }
  return watches;
};

/** What a change of an item did to the projects it touched, recorded last, after every row the change holds (`events.ts`). */
const recordItemChange = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  watches: readonly ProjectWatch[],
  before: {
    readonly project_id: string | null;
    readonly number: number | null;
    readonly state: 'open' | 'done';
    readonly due_on: Date | null;
  },
  row: {
    readonly id: string;
    readonly project_id: string | null;
    readonly number: number | null;
    readonly type_id: string | null;
    readonly state: 'open' | 'done';
    readonly due_on: Date | null;
  },
): Promise<void> => {
  if (watches.length === 0) return;
  const container = await isContainerType(transaction, row.type_id);
  const from = dayOf(before.due_on);
  const to = dayOf(row.due_on);
  for (const watch of watches) {
    await recordProjectChange(transaction, clock, context.userId, context.workspaceId, watch, {
      kind: 'item',
      itemId: row.id,
      // The project it left names it by the number it had there; the row now holds the next project's (G9.6 E1).
      number: watch.projectId === row.project_id ? row.number : before.number,
      container,
      from: before.state,
      to: row.state,
      ...(from === to ? {} : { due: { from, to } }),
    });
  }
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
  inbox: NotificationSink,
): Promise<readonly WrittenNotice[]> => {
  requireItemId(itemId);
  requireWriter(context);
  // The projects at the ends of its branch's blocking links are held for share before any item, so the leads `passHeldBack`
  // asks stay the leads until the delete commits (`holdProjects`); not read for whoever holds the permission that passes it.
  const reached: HeldProjects = permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)
    ? new Map()
    : await holdProjects(
        transaction,
        context,
        await projectsHeldBackFrom(transaction, context, { branchOf: itemId }),
      );
  // An item's branch is deleted with it, and an item's write locks the item and then its parent (`requireOpenParent`): so the
  // whole branch is locked here first, deepest first (`lock-order.ts`), and no write two levels down, sweep or project's delete
  // waits for this in a circle (D-366, design §6.11).
  const branch = await lockItems(transaction, 'update', {
    workspaceId: context.workspaceId,
    withItemsOf: itemId,
  });
  const item = await transaction
    .selectFrom('work_items')
    .select(['created_by', 'type_id', 'project_id', 'number', 'state'])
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
  const ids = branch.map((row) => row.id);
  // Its links go with it: one that holds open work back is the say of who may remove it (D-378), whoever made the item.
  await passHeldBack(transaction, context, permissions, reached, ids);
  // Every item under it, at both levels, goes with it; a container's trail says how many even when none.
  const held = branch.filter((row) => row.id !== itemId).length;
  const container = await isContainerType(transaction, item.type_id);
  const children = held > 0 || container ? held : null;
  const watch =
    item.project_id === null
      ? null
      : await watchProject(transaction, clock, context.workspaceId, item.project_id);
  // The links its branch held go with it by their keys; the trail counts them. An item that holds no others, deleted on its own,
  // may have been the last open blocker of the items it blocks; a branch's delete tells nobody (design §6.21).
  const links = await linksOfItems(transaction, ids);
  const dependants =
    held === 0
      ? (await openDependantsOf(transaction, itemId)).filter((row) => !ids.includes(row.id))
      : [];
  await transaction.deleteFrom('work_items').where('id', '=', itemId).execute();
  await recordAudit(
    transaction,
    clock,
    audit(context, 'work_item.deleted', itemId, {
      ...(children === null ? {} : { children: String(children) }),
      ...(links === 0 ? {} : { links: String(links) }),
    }),
  );
  const told = await tellUnblocked(transaction, inbox, context, dependants);
  await recordProjectChange(transaction, clock, context.userId, context.workspaceId, watch, {
    kind: 'item',
    itemId,
    number: item.number,
    container,
    from: item.state,
    to: null,
  });
  return told;
};

/** How many links have an end among `ids`, each once. */
const linksOfItems = async (transaction: ProjectsTx, ids: readonly string[]): Promise<number> => {
  if (ids.length === 0) return 0;
  const counted = await transaction
    .selectFrom('work_item_links')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where((where) => where.or([where('source_id', 'in', ids), where('target_id', 'in', ids)]))
    .executeTakeFirstOrThrow();
  return Number(counted.count);
};

// Trial only: a change to the server alone.
