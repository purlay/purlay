/**
 * Many work items put in the trash in one request (D-511): held in the one order of `lock-order.ts`, judged in memory
 * (`deletions.ts`), and written together, as a single delete writes each (`deleteWorkItem`), in a number of statements that does not
 * grow with the items. Each item deleted is a deletion of its own, with the items under it, so each is put back alone or with the
 * others, by the rules of a single restore.
 */
import {
  messageId as newId,
  type DeleteWorkItemsRequest,
  type DeletedWorkItems,
} from '@purlay/types';
import { updateRows } from '@purlay/db';
import { recordAudits } from '../../../modules/audit/audit';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { WrittenNotice } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import {
  PROJECTS_OVERRIDE_BLOCK,
  openDependantsOf,
  projectsHeldBackFrom,
  unblockedNotices,
} from '../blocking';
import { containerTypesAmong } from '../gate';
import { recordItemChanges, watchesOf } from '../item-changes';
import { itemNotFound } from '../item-row';
import { everyItem, itemLookedUp, liveItems } from '../live-items';
import { holdManyProjects, lockWorkspace } from '../lock-order';
import type { ProjectsTx } from '../schema';
import { branchesUnder, known, look } from './branches';
import {
  planDeletions,
  type DeletionFacts,
  type DoomedItem,
  type LinkEnds,
  type PlannedDeletion,
} from './deletions';
import { gathered } from './notices';
import { HELD_COLUMNS, worldOf } from './world';
import type { Writer } from './write';

export interface ManyDeleted {
  readonly answer: DeletedWorkItems;
  readonly told: readonly WrittenNotice[];
}

/**
 * The items named and every item under them, locked in one statement, deepest first. One made or put back under them by a writer this
 * waited for was not there when the branches were read: it is found by reading again, and none can come under an item that is held.
 */
const holdBranches = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ids: readonly string[],
): Promise<readonly DoomedItem[]> => {
  const lock = async (which: readonly string[]): Promise<readonly DoomedItem[]> =>
    which.length === 0
      ? []
      : await transaction
          .selectFrom(liveItems())
          .select([...HELD_COLUMNS, 'created_by'])
          .where('workspace_id', '=', context.workspaceId)
          .where('id', 'in', which)
          .orderBy('depth', 'desc')
          .orderBy('id')
          .forUpdate()
          .execute();
  let held = await lock(
    known([...ids, ...(await branchesUnder(transaction, ids)).map(({ id }) => id)]),
  );
  for (;;) {
    const holding = new Set(held.map(({ id }) => id));
    const below = await branchesUnder(
      transaction,
      ids.filter((id) => holding.has(id)),
    );
    if (below.every(({ id }) => holding.has(id))) return held;
    held = await lock([...new Set([...holding, ...below.map(({ id }) => id)])]);
  }
};

/** The items in each trash that takes one of these, counted under the rows the request holds for them (`requireTrashRoom`). */
const trashedIn = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
): Promise<ReadonlyMap<string | null, number>> => {
  const counted = await transaction
    .selectFrom(everyItem())
    .select((builder) => ['project_id', builder.fn.countAll<string>().as('count')])
    .where('workspace_id', '=', context.workspaceId)
    .where('deletion_id', 'is not', null)
    .groupBy('project_id')
    .execute();
  return new Map(counted.map((row) => [row.project_id, Number(row.count)]));
};

/** Every link with an end among these items and both of them in use, read from each end by its index. */
export const linksAt = async (
  transaction: ProjectsTx,
  ids: readonly string[],
): Promise<readonly LinkEnds[]> => {
  if (ids.length === 0) return [];
  const rows = [];
  for (const end of ['source_id', 'target_id'] as const)
    rows.push(
      ...(await transaction
        .selectFrom((from) =>
          from
            .selectFrom('work_item_links')
            .selectAll()
            .where(`work_item_links.${end}`, 'in', ids)
            .offset(0)
            .as('link'),
        )
        .innerJoinLateral(
          (from) =>
            itemLookedUp(from.ref('link.workspace_id'), from.ref('link.source_id')).as('source'),
          (join) => join.onTrue(),
        )
        .innerJoinLateral(
          (from) =>
            itemLookedUp(from.ref('link.workspace_id'), from.ref('link.target_id')).as('target'),
          (join) => join.onTrue(),
        )
        .select([
          'link.id',
          'link.kind',
          'link.source_id',
          'link.target_id',
          'source.state as source_state',
          'source.project_id as source_project',
          'target.state as target_state',
          'target.project_id as target_project',
        ])
        .execute()),
    );
  return [
    ...new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          kind: row.kind,
          source: { id: row.source_id, state: row.source_state, project_id: row.source_project },
          target: { id: row.target_id, state: row.target_state, project_id: row.target_project },
        },
      ]),
    ).values(),
  ];
};

/** Holds everything the deletions take or are judged by, every lock before any judging. */
const holdDeletions = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemIds: readonly string[],
): Promise<DeletionFacts> => {
  const seen = await look(transaction, context, itemIds);
  const ids = seen.map(({ id }) => id);
  const workspaceHeld = seen.some((item) => item.project_id === null);
  if (workspaceHeld) await lockWorkspace(transaction, context);
  // The projects at the ends of the branches' blocking links too, so that the leads asked stay the leads (`deleteWorkItem`).
  const reached =
    ids.length === 0 || permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)
      ? []
      : await projectsHeldBackFrom(transaction, context, {
          itemIds: [...ids, ...(await branchesUnder(transaction, ids)).map(({ id }) => id)],
        });
  const projects = await holdManyProjects(
    transaction,
    context,
    [...seen.map((item) => item.project_id), ...reached],
    'no key update',
  );
  const held = await holdBranches(transaction, context, ids);
  const asked = new Set(ids);
  return {
    context,
    permissions,
    named: held.filter(({ id }) => asked.has(id)).toSorted((a, b) => a.depth - b.depth),
    world: worldOf(held),
    projects,
    workspaceHeld,
    trashed: await trashedIn(transaction, context),
    links: await linksAt(
      transaction,
      held.map(({ id }) => id),
    ),
  };
};

/** Marks the rows, each with its deletion's id, and takes each deletion's item out from under its parent, its branch with it. */
const writeRows = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  now: Date,
  deletions: readonly (PlannedDeletion & { readonly deletionId: string })[],
): Promise<void> => {
  await updateRows(
    transaction,
    'work_items',
    [
      'deleted_at',
      'deleted_by',
      'deletion_id',
      'deleted_from_parent_id',
      'parent_id',
      'parent_depth',
      'depth',
    ],
    deletions.flatMap(({ item, branch, deletionId }) =>
      branch.map((row) => {
        const top = row.id === item.id;
        const depth = row.depth - item.depth + 1;
        return {
          id: row.id,
          deleted_at: now.toISOString(),
          deleted_by: context.userId,
          deletion_id: deletionId,
          deleted_from_parent_id: top ? item.parent_id : null,
          parent_id: top ? null : row.parent_id,
          parent_depth: top ? null : depth - 1,
          depth,
        };
      }),
    ),
  );
};

/** What the caller put in the trash before, of the items named that are in use no more: the deletion of each, and its size. */
const deletedBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, { readonly deletionId: string; readonly subItems: number }>> => {
  if (itemIds.length === 0) return new Map();
  const rows = await transaction
    .selectFrom(everyItem())
    .select((item) => [
      'work_items.id',
      'work_items.depth',
      'work_items.deletion_id',
      item
        .selectFrom(everyItem('mate'))
        .select((mate) => mate.fn.countAll<string>().as('count'))
        .where('mate.workspace_id', '=', context.workspaceId)
        .whereRef('mate.deletion_id', '=', 'work_items.deletion_id')
        .as('size'),
    ])
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where('work_items.id', 'in', itemIds)
    .where('work_items.deleted_by', '=', context.userId)
    .execute();
  return new Map(
    rows.flatMap(({ id, depth, deletion_id: deletionId, size }) =>
      deletionId === null
        ? []
        : [[id, { deletionId, subItems: depth === 1 ? Number(size) - 1 : 0 }] as const],
    ),
  );
};

export const deleteWorkItems = async (
  transaction: ProjectsTx,
  { clock, inbox }: Pick<Writer, 'clock' | 'inbox'>,
  context: WorkspaceContext,
  permissions: PermissionTable,
  { itemIds }: DeleteWorkItemsRequest,
): Promise<ManyDeleted> => {
  const facts = await holdDeletions(transaction, context, permissions, itemIds);
  const planned = planDeletions(facts);
  const now = clock.now();
  const deletions = planned.deletions.map((deletion) => ({ ...deletion, deletionId: newId(now) }));
  const told: WrittenNotice[] = [];
  if (deletions.length > 0) {
    const items = deletions.map(({ item }) => item);
    const watches = await watchesOf(
      transaction,
      clock,
      context,
      items.map((item) => item.project_id),
    );
    const containers = await containerTypesAmong(
      transaction,
      items.map((item) => item.type_id),
    );
    await writeRows(transaction, context, now, deletions);
    await recordAudits(
      transaction,
      clock,
      deletions.map(({ item, branch, links }) => ({
        workspaceId: context.workspaceId,
        actorUserId: context.userId,
        action: 'work_item.deleted',
        targetType: 'work_item',
        targetId: item.id,
        metadata: {
          ...(branch.length > 1 || (item.type_id !== null && containers.has(item.type_id))
            ? { children: String(branch.length - 1) }
            : {}),
          ...(links === 0 ? {} : { links: String(links) }),
        },
      })),
    );
    // Read once all are gone: an item that waited on two of them is told once, and one that went itself is told nothing.
    const notices = await unblockedNotices(
      transaction,
      context,
      await openDependantsOf(
        transaction,
        deletions.filter(({ branch }) => branch.length === 1).map(({ item }) => item.id),
      ),
    );
    if (notices.length > 0)
      told.push(...(await inbox.notifyMany(transaction, context, gathered(notices))));
    await recordItemChanges(
      transaction,
      clock,
      context,
      watches,
      items.map((item) => ({ id: item.id, typeId: item.type_id, before: item, after: null })),
    );
  }
  const goneNow = new Map(
    deletions.flatMap(({ item, branch, deletionId }) =>
      branch.map(({ id }) => [
        id,
        { deletionId, subItems: id === item.id ? branch.length - 1 : 0 },
      ]),
    ),
  );
  const before = await deletedBefore(
    transaction,
    context,
    itemIds.filter((id) => !goneNow.has(id) && !planned.refused.has(id)),
  );
  const results = itemIds.map((itemId): DeletedWorkItems['results'][number] => {
    const gone = goneNow.get(itemId);
    if (gone !== undefined) return { itemId, outcome: 'changed', ...gone };
    const already = before.get(itemId);
    if (already !== undefined) return { itemId, outcome: 'unchanged', ...already };
    const error = planned.refused.get(itemId) ?? itemNotFound();
    return { itemId, outcome: 'refused', error: error.body };
  });
  return { answer: { results }, told };
};
