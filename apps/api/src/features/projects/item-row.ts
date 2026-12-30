/**
 * A work item as a row and as the contract's `WorkItem` (D-364, D-366): the columns every read of an item selects, where it is
 * (`Place`), and the refusals every file of the item's writes and reads shares.
 */
import { Value } from '@sinclair/typebox/value';
import {
  Uuid,
  type WorkItem,
  type WorkItemBodyFormat,
  type WorkItemPriority,
  type WorkItemState,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import { requireFullMembership, type WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';

export const itemNotFound = (): AppError =>
  new AppError({ code: 'WORK_ITEM_NOT_FOUND', message: 'Work item not found.' });

/** An id the client gave a new item that is another's: here, in the trash, of another project, person or workspace, never said which. */
export const itemIdReused = (): AppError =>
  new AppError({
    code: 'WORK_ITEM_ID_REUSED',
    message: 'This id is already another item’s: make the item under a new id.',
  });

/** An id that is no UUID is no work item, and is not sent to the database to be refused there as a 500. */
export const requireItemId = (itemId: string): void => {
  if (!Value.Check(Uuid, itemId)) throw itemNotFound();
};

/**
 * A guest sees projects and changes nothing in them (design §6.7: "see" for a guest whose access names projects; "create and
 * edit" for any member): every write of an item, a comment or a project asks this first.
 */
export const requireWriter = (context: Pick<WorkspaceContext, 'guest'>): void => {
  requireFullMembership(context, 'A guest sees projects and changes nothing in them.');
};

/** The item changed between a write's look at it and its lock of it: the caller reads it again (design §6.25). */
export const changedMeanwhile = (): AppError =>
  new AppError({
    code: 'WORK_ITEM_CHANGED',
    message: 'Somebody changed this item since you read it: read it again.',
  });

export const invalid = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

/**
 * Runs what judges one item of several that were asked for: what it refuses of the item's own fields names the item too, as the
 * request does (`items/3/title`). Without a `named` the item was asked for alone, and its fields are the request's.
 */
export const naming = <Judged>(named: string | undefined, judge: () => Judged): Judged => {
  if (named === undefined) return judge();
  try {
    return judge();
  } catch (error) {
    if (!(error instanceof AppError) || error.body.code !== 'VALIDATION_FAILED') throw error;
    const fields = Object.entries(error.body.details.fields).map(
      ([field, says]) => [`${named}/${field}`, says] as const,
    );
    throw new AppError({ ...error.body, details: { fields: Object.fromEntries(fields) } });
  }
};

export const ITEM_COLUMNS = [
  'id',
  'title',
  'body',
  'body_format',
  'state',
  'priority',
  'assignee_id',
  'created_by',
  'created_at',
  'updated_at',
  'updated_by',
  'project_id',
  'type_id',
  'status_id',
  'parent_id',
  'number',
  'depth',
  'rank',
  'starts_on',
  'due_on',
  'estimate_minutes',
  'remaining_minutes',
  'completed_at',
  'comment_count',
] as const;

/** Where an item is: a project and its type, status and parent there, or none of them, its depth, and the state. */
export interface Place {
  readonly project_id: string | null;
  readonly type_id: string | null;
  readonly status_id: string | null;
  readonly parent_id: string | null;
  /** 1 with no parent, the parent's plus one under one (D-366). */
  readonly depth: number;
  readonly state: WorkItemState;
}

/** The columns a place is written as: the parent's depth beside the parent, which the depth key reads (`projects/0008`). */
export const placeColumns = (place: Place): Place & { readonly parent_depth: number | null } => ({
  project_id: place.project_id,
  type_id: place.type_id,
  status_id: place.status_id,
  parent_id: place.parent_id,
  depth: place.depth,
  parent_depth: place.parent_id === null ? null : place.depth - 1,
  state: place.state,
});

/**
 * The time a change of an item's content is stamped with: the clock's, or a millisecond past the item's own where the clock
 * has not passed it. `expectedUpdatedAt` tells one reading from another by this time alone, to the millisecond the wire
 * carries, so two changes never share one.
 */
export const changeStamp = (previous: Date, now: Date): Date =>
  new Date(Math.max(now.getTime(), previous.getTime() + 1));

export interface ItemRow extends Place {
  readonly id: string;
  readonly number: number | null;
  /** Its place among its siblings (design §6.28); none in no project. */
  readonly rank: string | null;
  readonly title: string;
  readonly body: string;
  /** `plain` or `markdown`, as the table's check holds it (`projects/0025`). */
  readonly body_format: string;
  readonly priority: WorkItemPriority;
  readonly assignee_id: string | null;
  readonly created_by: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;

  readonly updated_by: string | null;
  readonly starts_on: Date | null;
  readonly due_on: Date | null;
  readonly estimate_minutes: number | null;
  readonly remaining_minutes: number | null;
  readonly completed_at: Date | null;
  readonly comment_count: number;
}

/** A body's format as the contract names it; the table holds it to the two (`work_items_body_format_known`). */
const bodyFormatOf = (stored: string): WorkItemBodyFormat =>
  stored === 'markdown' ? 'markdown' : 'plain';

export const toWorkItem = (row: ItemRow): WorkItem => ({
  id: row.id,
  title: row.title,
  body: row.body,
  bodyFormat: bodyFormatOf(row.body_format),
  state: row.state,
  priority: row.priority,
  assigneeId: row.assignee_id,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  updatedBy: row.updated_by,
  projectId: row.project_id,
  typeId: row.type_id,
  statusId: row.status_id,
  parentId: row.parent_id,
  number: row.number,
  depth: row.depth,
  rank: row.rank,
  startsOn: dayOf(row.starts_on),
  dueOn: dayOf(row.due_on),
  estimateMinutes: row.estimate_minutes,
  remainingMinutes: row.remaining_minutes,
  completedAt: row.completed_at?.toISOString() ?? null,
  commentCount: row.comment_count,
});
