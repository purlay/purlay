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
 *
 * **Links** (plan G2, design §6.29): the snapshot carries every link with an end in the project and the items of other projects,
 * or of none, at the far ends, which the browser derives the Blocked chip from (`blockedIds`). Both are hashed into the validator
 * in the same database snapshot, so a blocker finished, renamed or archived in another project changes it.
 *
 * **Labels** (D-439): the project's labels once, in its order, and on each item that wears one its `labelRefs`, their places in
 * that list, read in one statement for every item (never one an item). Both are hashed into the validator in the items' own
 * statement, the labels by their name, tone and place, the items' by label and place: a label renamed, recoloured, reordered or
 * deleted changes what an item's refs say without changing the item, and so changes the validator.
 */
import { createHash } from 'node:crypto';
import { Value } from '@sinclair/typebox/value';
import {
  Uuid,
  type LinkedItem,
  type ProjectLabel,
  type ProjectSnapshot,
  type SnapshotItem,
  type WorkItemLink,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { labelsOfProject } from './labels';
import { linkedItemsOf } from './links';
import { rowHash } from './row-hash';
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
  // few milliseconds at the cap (design §6.23); two different contents meeting on one sum is a chance of one in 2^64. Each hash
  // is seeded by its row's id (`rowHash`): unseeded, two items that trade a rank, a title or an assignee sum alike.
  const hashed = await transaction
    .selectFrom('work_items')
    .select((builder) => [
      builder.fn.countAll<string>().as('rows'),
      builder.fn
        .sum<string | null>(
          rowHash(
            builder,
            builder.ref('id'),
            SNAPSHOT_COLUMNS.filter((column) => column !== 'id').map((column) =>
              builder.ref(column),
            ),
          ),
        )
        .as('sum'),
      // The project's labels, by what the snapshot says of each: its name, its tone and its place in the order. A row's hash is
      // seeded by its own id: a plain record hash is linear in its fields (modulo 2^64), so a sum of them misses two labels that
      // swap places or names about half the time; seeded per row, it does not.
      builder
        .selectFrom('project_labels as label')
        .select((inner) =>
          inner.fn
            .sum<string | null>(
              inner.fn('hash_record_extended', [
                inner.fn('row', [
                  inner.ref('label.name'),
                  inner.ref('label.tone'),
                  inner.ref('label.position'),
                ]),
                inner.fn('uuid_hash_extended', [inner.ref('label.id'), inner.lit(0)]),
              ]),
            )
            .as('labels'),
        )
        .where('label.project_id', '=', projectId)
        .as('labels'),
      // The labels its items wear, each by item, label and place, read through the project's labels by their key: the label's
      // hash seeded by its item and place, so labels swapped within an item or between two items change the sum.
      builder
        .selectFrom('project_labels as label')
        .innerJoin('work_item_labels as worn', 'worn.label_id', 'label.id')
        .select((inner) =>
          inner.fn
            .sum<string | null>(
              inner.fn('uuid_hash_extended', [
                inner.ref('worn.label_id'),
                inner.fn('uuid_hash_extended', [
                  inner.ref('worn.work_item_id'),
                  inner.ref('worn.position'),
                ]),
              ]),
            )
            .as('worn'),
        )
        .where('label.project_id', '=', projectId)
        .as('worn'),
    ])
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  const linked = await hashOfLinks(transaction, projectId);
  const validator = createHash('sha256')
    .update(
      `${hashed.rows}:${hashed.sum ?? '0'}:${linked}:${hashed.labels ?? '0'}:${hashed.worn ?? '0'}`,
    )
    .digest('hex')
    .slice(0, 32);
  if (held(validator)) return { unchanged: true, validator };
  const rows = await transaction
    .selectFrom('work_items')
    .select(SNAPSHOT_COLUMNS)
    .where('project_id', '=', projectId)
    .orderBy('id')
    .execute();
  const labels = await labelsOfProject(transaction, projectId);
  const refsOf = await labelRefsOf(transaction, projectId, labels);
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
    ...refsOf(row.id),
  }));
  const links = await linksOf(transaction, projectId);
  const own = new Set(items.map((item) => item.id));
  const far = [
    ...new Set(
      links.flatMap((link) => [link.sourceId, link.targetId]).filter((id) => !own.has(id)),
    ),
  ];
  const linkedItems: readonly LinkedItem[] = await linkedItemsOf(transaction, far);
  return {
    unchanged: false,
    validator,
    snapshot: {
      projectId,
      items,
      links: [...links],
      linkedItems: [...linkedItems],
      labels: [...labels],
    },
  };
};

/**
 * The labels every item of the project wears, in one statement read through the project's labels by their key, each item's
 * aggregated in its order; answered as each item's `labelRefs`, their places in `labels`, for an item that wears one.
 */
const labelRefsOf = async (
  transaction: ProjectsTx,
  projectId: string,
  labels: readonly ProjectLabel[],
): Promise<(itemId: string) => { readonly labelRefs?: number[] }> => {
  if (labels.length === 0) return () => ({});
  const places = new Map(labels.map((label, at) => [label.id, at] as const));
  const rows = await transaction
    .selectFrom('project_labels as label')
    .innerJoin('work_item_labels as worn', 'worn.label_id', 'label.id')
    .select((builder) => [
      'worn.work_item_id',
      builder.fn
        .agg<string[]>('array_agg', ['worn.label_id'])
        .orderBy('worn.position')
        .as('label_ids'),
    ])
    .where('label.project_id', '=', projectId)
    .groupBy('worn.work_item_id')
    .execute();
  const worn = new Map(
    rows.map((row) => [
      row.work_item_id,
      // Every label an item of the project wears is the project's (`projects/0029`), so each has a place.
      row.label_ids.flatMap((labelId) => {
        const place = places.get(labelId);
        return place === undefined ? [] : [place];
      }),
    ]),
  );
  return (itemId) => {
    const refs = worn.get(itemId);
    return refs === undefined ? {} : { labelRefs: refs };
  };
};

/** Every link with an end in the project, by id. */
const linksOf = async (
  transaction: ProjectsTx,
  projectId: string,
): Promise<readonly WorkItemLink[]> => {
  // Every link with an end in the project: its items' links by each end's index, `(source_id, kind)` and `(target_id, kind)`,
  // each once (`UNION`). One `IN` of either end would read the whole table.
  const touching = transaction
    .selectFrom('work_items as mine')
    .innerJoin('work_item_links as link', 'link.source_id', 'mine.id')
    .select(['link.id', 'link.kind', 'link.source_id', 'link.target_id'])
    .where('mine.project_id', '=', projectId)
    .union(
      transaction
        .selectFrom('work_items as mine')
        .innerJoin('work_item_links as link', 'link.target_id', 'mine.id')
        .select(['link.id', 'link.kind', 'link.source_id', 'link.target_id'])
        .where('mine.project_id', '=', projectId),
    );
  const rows = await transaction
    .selectFrom(touching.as('touching'))
    .select(['touching.id', 'touching.kind', 'touching.source_id', 'touching.target_id'])
    .orderBy('touching.id')
    .execute();
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    sourceId: row.source_id,
    targetId: row.target_id,
  }));
};

/**
 * The links' share of the validator: a sum of each link's own hash, and of each far item's as `LinkedItem` names it (its key's
 * project key and number, title, state, start and due days, project, the project's name and whether it is archived), summed as the items'
 * rows are, so nothing is sorted or sent for a `304`. One statement, the links touching the project read once (audit F7).
 */
const hashOfLinks = async (transaction: ProjectsTx, projectId: string): Promise<string> => {
  const hashed = await transaction
    // Every link with an end in the project: its items' links by each end's index, `(source_id, kind)` and `(target_id, kind)`,
    // each once (`UNION`). One `IN` of either end would read the whole table. Read once, for the links and their far ends.
    .with(
      (cte) => cte('touching').materialized(),
      (db) =>
        db
          .selectFrom('work_items as mine')
          .innerJoin('work_item_links as link', 'link.source_id', 'mine.id')
          .select(['link.id', 'link.kind', 'link.source_id', 'link.target_id'])
          .where('mine.project_id', '=', projectId)
          .union(
            db
              .selectFrom('work_items as mine')
              .innerJoin('work_item_links as link', 'link.target_id', 'mine.id')
              .select(['link.id', 'link.kind', 'link.source_id', 'link.target_id'])
              .where('mine.project_id', '=', projectId),
          ),
    )
    .selectNoFrom((eb) => [
      eb.selectFrom('touching').select(eb.fn.countAll<string>().as('rows')).as('rows'),
      eb
        .selectFrom('touching')
        .select((inner) =>
          inner.fn
            .sum<string | null>(
              rowHash(inner, inner.ref('touching.id'), [
                inner.ref('touching.kind'),
                inner.ref('touching.source_id'),
                inner.ref('touching.target_id'),
              ]),
            )
            .as('sum'),
        )
        .as('sum'),
      eb
        .selectFrom('work_items as far')
        .leftJoin('projects', 'projects.id', 'far.project_id')
        .select((inner) =>
          inner.fn
            .sum<string | null>(
              rowHash(inner, inner.ref('far.id'), [
                inner.ref('far.number'),
                inner.ref('far.title'),
                inner.ref('far.state'),
                inner.ref('far.starts_on'),
                inner.ref('far.due_on'),
                inner.ref('far.project_id'),
                inner.ref('projects.key'),
                inner.ref('projects.name'),
                inner.ref('projects.archived_at'),
              ]),
            )
            .as('far'),
        )
        .where('far.id', 'in', (ends) =>
          ends
            .selectFrom('touching')
            .select('touching.source_id as id')
            .union(ends.selectFrom('touching').select('touching.target_id as id')),
        )
        .where((where) =>
          where.or([where('far.project_id', 'is', null), where('far.project_id', '<>', projectId)]),
        )
        .as('far'),
    ])
    .executeTakeFirstOrThrow();
  if (Number(hashed.rows ?? 0) === 0) return '0';
  return `${hashed.rows ?? '0'}:${hashed.sum ?? '0'}:${hashed.far ?? '0'}`;
};
