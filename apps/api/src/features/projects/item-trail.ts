/**
 * What a change of an item says of itself, one item's change (`work-items.ts`) and many at once (`many/`) alike: the trail's entry of
 * each thing it changed, the fact of a change of status, and the notices to people. The trail and the fact carry ids and states,
 * never an item's words; a notice carries its title.
 */
import type { Static } from '@sinclair/typebox';
import type { ItemTemplateLeft, PROJECTS_ITEM_STATUS_CHANGED } from '@purlay/types';
import { targetsRecordedAt, type AuditEntry } from '../../modules/audit/audit';
import type { ModuleNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ItemWriter } from './item-changes';
import type { ItemRow, Place } from './item-row';
import type { ProjectsTx } from './schema';

/** What the trail says of an item: who, what, which one, and for a change from what to what — never its words. */
export const audit = (
  writer: ItemWriter,
  action:
    | 'work_item.created'
    | 'work_item.status_changed'
    | 'work_item.assigned'
    | 'work_item.moved'
    | 'work_item.priority_changed',
  itemId: string,
  metadata: Readonly<Record<string, string>> = {},
): AuditEntry => ({
  workspaceId: writer.workspaceId,
  actorUserId: writer.userId,
  action,
  targetType: 'work_item',
  targetId: itemId,
  metadata,
});

/** What the trail says of an item a use of a template made: which template, and the first item of that use. */
export const trailOfUse = (
  templateId: string,
  first: string,
): Readonly<Record<string, string>> => ({
  itemTemplate: templateId,
  first,
});

/** What the trail says of an item a copy made (D-526): which item it is a copy of, or of what is under it, and the first item of that copy. */
export const trailOfCopy = (copyOf: string, first: string): Readonly<Record<string, string>> => ({
  copyOf,
  first,
});

/** What the trail says of an item made with others in one request (D-535): the first item of that request. */
export const trailOfBatch = (first: string): Readonly<Record<string, string>> => ({ batch: first });

/**
 * The items one request by this person made, by the trail: those whose making says just this (`trailOfUse`, `trailOfCopy`,
 * `trailOfBatch`). Read
 * by the instant they were made, which the ids of their entries are made from, so on the workspace's index however long the trail is.
 */
export const madeTogether = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  trail: Readonly<Record<string, string>>,
  first: { readonly id: string; readonly created_at: Date },
): Promise<readonly string[]> => {
  const making = audit(context, 'work_item.created', first.id, trail);
  return await targetsRecordedAt(transaction, first.created_at, making);
};

/**
 * What the trail says of an item a repeat made: which repeat, the day it was made for, and the kinds of what it named that were gone, so that an
 * item given to nobody says why (D-521).
 */
export const trailOfRepeat = (
  repeatId: string,
  day: string,
  left: readonly ItemTemplateLeft[],
): Readonly<Record<string, string>> => ({
  repeat: repeatId,
  day,
  ...(left.length === 0 ? {} : { left: left.map(({ kind }) => kind).join(',') }),
});

/**
 * Whether a repeat made the item, by the trail, which goes on saying it when the repeat is deleted: nobody else makes one without a
 * person's hand. Read by the instant it was made, as `madeTogether` is.
 */
export const isMadeByRepeat = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  item: { readonly id: string; readonly createdAt: string },
): Promise<boolean> => {
  const making = audit(
    { workspaceId: context.workspaceId, userId: null },
    'work_item.created',
    item.id,
  );
  return (await targetsRecordedAt(transaction, new Date(item.createdAt), making)).includes(item.id);
};

type Placed = Place & Pick<ItemRow, 'id'>;

export const movedEntry = (context: WorkspaceContext, before: Place, row: Placed): AuditEntry =>
  audit(context, 'work_item.moved', row.id, {
    fromProject: before.project_id ?? '',
    toProject: row.project_id ?? '',
    fromParent: before.parent_id ?? '',
    toParent: row.parent_id ?? '',
  });

export const statusEntry = (context: WorkspaceContext, before: Place, row: Placed): AuditEntry =>
  audit(context, 'work_item.status_changed', row.id, {
    from: before.state,
    to: row.state,
    ...(before.status_id !== null || row.status_id !== null
      ? { fromStatus: before.status_id ?? '', toStatus: row.status_id ?? '' }
      : {}),
  });

export const priorityEntry = (
  context: WorkspaceContext,
  before: Pick<ItemRow, 'priority'>,
  row: Pick<ItemRow, 'id' | 'priority'>,
): AuditEntry =>
  audit(context, 'work_item.priority_changed', row.id, {
    from: before.priority,
    to: row.priority,
  });

export const assignedEntry = (
  context: WorkspaceContext,
  before: Pick<ItemRow, 'assignee_id'>,
  row: Pick<ItemRow, 'id' | 'assignee_id'>,
): AuditEntry =>
  audit(context, 'work_item.assigned', row.id, {
    from: before.assignee_id ?? '',
    to: row.assignee_id ?? '',
  });

/**
 * Whether the item's status changed: its state, or its status within the project it stays in. A move that keeps the state only
 * maps the status to the destination's, which is no change anybody made (design §6.1).
 */
export const statusChanged = (before: Place, after: Place): boolean =>
  after.state !== before.state ||
  (after.project_id === before.project_id && after.status_id !== before.status_id);

/** The fact of a change of status, with the names the two statuses have now. */
export const statusFact = (
  context: WorkspaceContext,
  before: Place,
  row: Placed,
  names: { readonly from: string | null; readonly to: string | null },
): Static<(typeof PROJECTS_ITEM_STATUS_CHANGED)['schema']> => ({
  itemId: row.id,
  projectId: row.project_id,
  actorId: context.userId,
  fromStatus: names.from,
  toStatus: names.to,
  fromState: before.state,
  toState: row.state,
});

/** The kind of notice an assignment writes: a `type` of the manifest's `notifications` (`PROJECTS_NOTIFICATION_KINDS`). */
const ASSIGNED = 'work_item_assigned';

/** The notice of an assignment. */
export const assignedNotice = (
  item: Pick<ItemRow, 'id' | 'title'>,
  recipientId: string,
): ModuleNotice => ({
  kind: ASSIGNED,
  recipientId,
  subject: { type: 'work_item', id: item.id },
  params: { title: item.title },
});

/** The notice to whom an item that repeats gives the one it made today: nobody gave it to them now, their own repeat's too (D-521). */
export const repeatedNotice = (
  item: Pick<ItemRow, 'id' | 'title'> & { readonly assigneeId: string },
): ModuleNotice => ({ ...assignedNotice(item, item.assigneeId), kind: 'work_item_repeated' });

/**
 * The notice that an item that repeats could not be made, and why, of the project it belongs to, with how many others of it the person has
 * that cannot be made either; it has no title where it cannot be read.
 */
export const repeatRefusedNotice = (
  recipientId: string,
  {
    projectId,
    title,
    reason,
    others,
  }: {
    readonly projectId: string;
    readonly title: string | undefined;
    readonly reason: string;
    readonly others: number;
  },
): ModuleNotice => ({
  kind: 'item_repeat_refused',
  recipientId,
  subject: { type: 'project', id: projectId },
  params: {
    reason,
    ...(title === undefined ? {} : { title }),
    ...(others === 0 ? {} : { others }),
  },
});

/**
 * The reminder a person asked for on an item, told by nobody (D-522): its title, and its due date where it has one, for one that moved so near
 * that the moment before it is past says by itself when it is due.
 */
export const reminderNotice = (
  recipientId: string,
  { id, title, dueOn }: Pick<ItemRow, 'id' | 'title'> & { readonly dueOn: string | null },
): ModuleNotice => ({
  kind: 'work_item_reminder',
  recipientId,
  subject: { type: 'work_item', id },
  params: { title, ...(dueOn === null ? {} : { dueOn }) },
});

/** The notice of an item finished or reopened: a client says which of the two it was, not both. */
export const stateNotice = (
  item: Pick<ItemRow, 'id' | 'title' | 'state'>,
  recipientId: string,
): ModuleNotice => ({
  kind: 'work_item_status_changed',
  recipientId,
  subject: { type: 'work_item', id: item.id },
  params: { title: item.title, state: item.state },
});
