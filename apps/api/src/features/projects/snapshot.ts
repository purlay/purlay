/**
 * A project's snapshot (D-366, design §6.20, §6.25): every item of the project in the compact shape its views draw from, in one
 * answer, and the validator a read on focus is answered `304` by while nothing in it changed.
 *
 * **The validator is the content's own.** It is a hash of exactly the columns the snapshot sends, of every row, taken in the
 * same snapshot of the database as the rows: so it changes when what the reader would be sent changes, and not otherwise
 * (design §6.20, as amended). `max(updated_at)` and the count, the design's first word, miss a change that leaves `updated_at`
 * behind (the erasure hook clears an assignee without it, a departure's fact stamps the moment it was delivered) and a write
 * that commits after another stamped later, which would answer `304` over a changed project. A save of what an item already
 * holds changes no column, and the reader is still answered `304`.
 */
import { createHash } from 'node:crypto';
import { Value } from '@sinclair/typebox/value';
import { Uuid, type ProjectSnapshot, type SnapshotItem } from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import type { ProjectsTx } from './schema';

/** The columns a snapshot sends, in one list, which the validator hashes too: a column added here is in both. */
const SNAPSHOT_COLUMNS = [
  'id',
  'number',
  'parent_id',
  'depth',
  'rank',
  'type_id',
  'title',
  'state',
  'priority',
  'status_id',
  'assignee_id',
  'starts_on',
  'due_on',
  'estimate_minutes',
  'remaining_minutes',
  'completed_at',
  'updated_at',
  'updated_by',
  'created_by',
  'comment_count',
] as const;

const projectNotFound = (): AppError =>
  new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });

/** What the snapshot read answers: the validator, and the items unless the reader holds them already. */
export type SnapshotRead =
  | { readonly unchanged: true; readonly validator: string }
  | { readonly unchanged: false; readonly validator: string; readonly snapshot: ProjectSnapshot };

/** The validator as an `ETag`: weak, since the proxy may compress the body, and a weak tag stays a match across that. */
export const etagOf = (validator: string): string => `W/"${validator}"`;

/**
 * Whether a request's `If-None-Match` names this validator: one tag of its list, or `*`, compared weakly (RFC 9110 §13.1.2), as
 * the client's files are (`ingress/http/client.ts`).
 */
export const holdsValidator = (ifNoneMatch: string | null, validator: string): boolean =>
  ifNoneMatch
    ?.split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === `"${validator}"`) ?? false;

/**
 * The project's snapshot, read in the one snapshot of the database the caller's transaction holds (`snapshotOn`): the project
 * of this workspace first, archived or not, so a project not here is `404` whatever validator was sent; then the hash of its
 * rows; then, unless `held` is that hash, the rows themselves.
 */
export const projectSnapshot = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  held: (validator: string) => boolean,
): Promise<SnapshotRead> => {
  if (!Value.Check(Uuid, projectId)) throw projectNotFound();
  const project = await transaction
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (project === undefined) throw projectNotFound();
  // Each row's own hash, summed with the count: no row is sorted or turned into text, so the read the `304` waits on stays a
  // few milliseconds at the cap (design §6.23); two different contents meeting on one sum is a chance of one in 2^64.
  const hashed = await transaction
    .selectFrom('work_items')
    .select((builder) => [
      builder.fn.countAll<string>().as('rows'),
      builder.fn
        .sum<string | null>(
          builder.fn('hash_record_extended', [
            builder.fn(
              'row',
              SNAPSHOT_COLUMNS.map((column) => builder.ref(column)),
            ),
            builder.lit(0),
          ]),
        )
        .as('sum'),
    ])
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  const validator = createHash('sha256')
    .update(`${hashed.rows}:${hashed.sum ?? '0'}`)
    .digest('hex')
    .slice(0, 32);
  if (held(validator)) return { unchanged: true, validator };
  const rows = await transaction
    .selectFrom('work_items')
    .select(SNAPSHOT_COLUMNS)
    .where('project_id', '=', projectId)
    .orderBy('id')
    .execute();
  const items = rows.map((row): SnapshotItem => ({
    id: row.id,
    // An item in a project has a number (`work_items_number_in_project`).
    number: row.number ?? 0,
    parentId: row.parent_id,
    depth: row.depth,
    // An item in a project has a rank (`work_items_rank_in_project`).
    rank: row.rank ?? '',
    // An item in a project has a type and a status (`work_items_project_shape`).
    typeId: row.type_id ?? '',
    title: row.title,
    state: row.state,
    priority: row.priority,
    statusId: row.status_id ?? '',
    assigneeId: row.assignee_id,
    startsOn: dayOf(row.starts_on),
    dueOn: dayOf(row.due_on),
    estimateMinutes: row.estimate_minutes,
    remainingMinutes: row.remaining_minutes,
    completedAt: row.completed_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
    updatedBy: row.updated_by,
    createdBy: row.created_by,
    commentCount: row.comment_count,
  }));
  return { unchanged: false, validator, snapshot: { projectId, items } };
};
