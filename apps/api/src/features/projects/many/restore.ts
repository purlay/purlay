/**
 * Many deletions put back in one request (D-511), the Undo of a delete of many: held in the one order of `lock-order.ts`, judged in
 * memory (`restorations.ts`), and written together, as a single restore writes each (`restoreDeletion`), in a number of statements
 * that does not grow with the deletions.
 *
 * A deletion is asked for by each item it was asked for by: an item that went with another names that one's deletion, comes back
 * with it, and is answered for beside it.
 */
import {
  rankAfter,
  rankFits,
  type RestoreWorkItemsRequest,
  type RestoredWorkItems,
} from '@purlay/types';
import { updateRows } from '@purlay/db';
import { recordAudits } from '../../../modules/audit/audit';
import type { Clock } from '../../../platform/clock';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { containerTypesAmong } from '../gate';
import { recordItemChanges, watchesOf } from '../item-changes';
import { invalid, itemNotFound } from '../item-row';
import { everyItem, liveItems } from '../live-items';
import { holdManyProjects, lockWorkspace } from '../lock-order';
import { RankRoomNeeded } from '../rank';
import type { ProjectsTx } from '../schema';
import { dropClosingLinksOf } from '../trash-links';
import { holdIdeasOf } from '../trash-restore';
import { workspaceItems } from '../work-items';
import { known } from './branches';
import {
  planRestores,
  type IdeaWork,
  type PlannedRestore,
  type PlannedRestores,
  type RestoreFacts,
  type TrashedDeletion,
  type TrashedRow,
} from './restorations';
import { HELD_COLUMNS, type PlacedItem } from './world';

/** Every item of these deletions, locked deepest first as `lockItems` locks them, by deletion: its item is the one at the top. */
const holdTrashed = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  deletionIds: readonly string[],
): Promise<readonly TrashedDeletion[]> => {
  const rows = await transaction
    .selectFrom(everyItem())
    .select([...HELD_COLUMNS, 'deletion_id', 'deleted_by', 'deleted_from_parent_id'])
    .where('workspace_id', '=', context.workspaceId)
    .where('deletion_id', 'in', deletionIds)
    .orderBy('depth', 'desc')
    .orderBy('id')
    .forUpdate()
    .$narrowType<{ deletion_id: string }>()
    .execute();
  const byDeletion = new Map<string, TrashedRow[]>();
  for (const row of rows)
    byDeletion.set(row.deletion_id, [...(byDeletion.get(row.deletion_id) ?? []), row]);
  return deletionIds.flatMap((id) => {
    const held = byDeletion.get(id) ?? [];
    const item = held.find(({ depth }) => depth === 1);
    return item === undefined ? [] : [{ id, item, rows: held }];
  });
};

/** The parents the items were deleted from that are in use, held for key share as a make under them holds them (`depthUnder`). */
const holdParents = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ids: readonly string[],
): Promise<readonly PlacedItem[]> =>
  ids.length === 0
    ? []
    : await transaction
        .selectFrom(liveItems())
        .select(['id', 'project_id', 'type_id', 'status_id', 'parent_id', 'depth', 'state'])
        .where('workspace_id', '=', context.workspaceId)
        .where('id', 'in', ids)
        .orderBy('depth', 'desc')
        .orderBy('id')
        .forKeyShare()
        .execute();

/** How many items in use each of these projects holds, counted under the workspace's row (`requireProjectRoom`). */
const itemsIn = async (
  transaction: ProjectsTx,
  projectIds: readonly string[],
): Promise<ReadonlyMap<string, number>> => {
  if (projectIds.length === 0) return new Map();
  const counted = await transaction
    .selectFrom(liveItems())
    .select((builder) => ['project_id', builder.fn.countAll<string>().as('count')])
    .where('project_id', 'in', projectIds)
    .groupBy('project_id')
    .execute();
  return new Map(
    counted.flatMap((row) =>
      row.project_id === null ? [] : [[row.project_id, Number(row.count)] as const],
    ),
  );
};

/** Those of these statuses with a hard limit, held by id, and the cards each holds: counted after, as `requireStatusRoom` does. */
const holdLimited = async (
  transaction: ProjectsTx,
  statusIds: readonly string[],
): Promise<RestoreFacts['limited']> => {
  if (statusIds.length === 0) return new Map();
  const statuses = await transaction
    .selectFrom('project_statuses')
    .select(['id', 'wip_limit'])
    .where('id', 'in', statusIds)
    .where('wip_mode', '=', 'hard')
    .where('wip_limit', 'is not', null)
    .orderBy('id')
    .forNoKeyUpdate()
    .$narrowType<{ wip_limit: number }>()
    .execute();
  if (statuses.length === 0) return new Map();
  const counted = await transaction
    .selectFrom(liveItems())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => ['work_items.status_id', builder.fn.countAll<string>().as('count')])
    .where(
      'work_items.status_id',
      'in',
      statuses.map(({ id }) => id),
    )
    .where('project_types.contains', '=', false)
    .groupBy('work_items.status_id')
    .execute();
  const cards = new Map(counted.map((row) => [row.status_id, Number(row.count)]));
  return new Map(
    statuses.map(({ id, wip_limit: limit }) => [id, { limit, count: cards.get(id) ?? 0 }]),
  );
};

/** The ideas these deletions' items are the work of, and the converts of those ideas whose work is in use. */
const ideasOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  deletionIds: readonly string[],
): Promise<Pick<RestoreFacts, 'ideas' | 'converts'>> => {
  const works = await transaction
    .selectFrom('idea_work_items')
    .innerJoin(everyItem(), 'work_items.id', 'idea_work_items.work_item_id')
    .innerJoin('ideas', 'ideas.id', 'idea_work_items.idea_id')
    .select([
      'idea_work_items.work_item_id',
      'idea_work_items.idea_id',
      'idea_work_items.created_at',
      'ideas.status',
      'ideas.decision',
    ])
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where('work_items.deletion_id', 'in', deletionIds)
    .execute();
  const ideas = works.map((row): IdeaWork => ({
    itemId: row.work_item_id,
    ideaId: row.idea_id,
    madeAt: row.created_at.getTime(),
    decided: row.status === 'decided' && row.decision === 'do',
  }));
  const converts = new Map<string, Set<number>>();
  if (ideas.length === 0) return { ideas, converts };
  const inUse = await transaction
    .selectFrom('idea_work_items')
    .innerJoin(liveItems(), 'work_items.id', 'idea_work_items.work_item_id')
    .select(['idea_work_items.idea_id', 'idea_work_items.created_at'])
    .distinct()
    .where('idea_work_items.idea_id', 'in', known(ideas.map(({ ideaId }) => ideaId)))
    .execute();
  for (const row of inUse)
    converts.set(
      row.idea_id,
      (converts.get(row.idea_id) ?? new Set()).add(row.created_at.getTime()),
    );
  return { ideas, converts };
};

/** Holds everything the restores write or are judged by, every lock before any judging. */
const holdRestores = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  deletionIds: readonly string[],
  projectIds: readonly (string | null)[],
): Promise<RestoreFacts> => {
  await lockWorkspace(transaction, context);
  await holdIdeasOf(transaction, context, deletionIds);
  const projects = await holdManyProjects(transaction, context, projectIds, 'no key update');
  const deletions = await holdTrashed(transaction, context, deletionIds);
  const parents = await holdParents(
    transaction,
    context,
    known(deletions.map(({ item }) => item.deleted_from_parent_id)),
  );
  const rows = deletions.flatMap((deletion) => deletion.rows);
  const limited = await holdLimited(transaction, known(rows.map((row) => row.status_id)));
  return {
    context,
    permissions,
    deletions,
    projects,
    parents,
    workspace: await workspaceItems(transaction, context),
    projectItems: await itemsIn(transaction, known(projectIds)),
    limited,
    containers: await containerTypesAmong(
      transaction,
      rows.map((row) => row.type_id),
    ),
    ...(await ideasOf(transaction, context, deletionIds)),
  };
};

/** A key after every sibling's at the top of its project for each item that lost its parent, one step each (`rankLast`). */
const keysAtTop = async (
  transaction: ProjectsTx,
  restores: readonly PlannedRestore[],
): Promise<ReadonlyMap<string, string>> => {
  const items = restores.flatMap(({ movedToTop, deletion: { item } }) =>
    movedToTop && item.project_id !== null ? [{ id: item.id, projectId: item.project_id }] : [],
  );
  if (items.length === 0) return new Map();
  const tops = await transaction
    .selectFrom(liveItems())
    .select((builder) => ['project_id', builder.fn.max('rank').as('last')])
    .where('project_id', 'in', known(items.map(({ projectId }) => projectId)))
    .where('parent_id', 'is', null)
    .groupBy('project_id')
    .execute();
  const last = new Map(tops.map((row) => [row.project_id, row.last]));
  const keys = new Map<string, string>();
  for (const { id, projectId } of items) {
    const key = rankAfter(last.get(projectId) ?? null);
    if (!rankFits(key)) throw new RankRoomNeeded({ projectId, parentId: null });
    last.set(projectId, key);
    keys.set(id, key);
  }
  return keys;
};

const IN_USE = {
  deleted_at: null,
  deleted_by: null,
  deletion_id: null,
  deleted_from_parent_id: null,
} as const;
const IN_USE_COLUMNS = [
  'deleted_at',
  'deleted_by',
  'deletion_id',
  'deleted_from_parent_id',
] as const;

/** The rows back in use: each deletion's item where it goes, changed by whoever put it back, and those under it with it. */
const writeRows = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  now: Date,
  restores: readonly PlannedRestore[],
): Promise<void> => {
  const keys = await keysAtTop(transaction, restores);
  await updateRows(
    transaction,
    'work_items',
    [...IN_USE_COLUMNS, 'parent_id', 'parent_depth', 'depth', 'rank', 'updated_at', 'updated_by'],
    restores.map(({ deletion: { item }, parentId, depth }) => ({
      ...IN_USE,
      id: item.id,
      parent_id: parentId,
      parent_depth: parentId === null ? null : depth - 1,
      depth,
      rank: keys.get(item.id) ?? item.rank,
      updated_at: now.toISOString(),
      updated_by: context.userId,
    })),
  );
  await updateRows(
    transaction,
    'work_items',
    [...IN_USE_COLUMNS, 'parent_depth', 'depth'],
    restores.flatMap(({ deletion: { item, rows }, depth }) =>
      rows
        .filter(({ id }) => id !== item.id)
        .map((row) => ({
          ...IN_USE,
          id: row.id,
          parent_depth: row.depth + depth - 2,
          depth: row.depth + depth - 1,
        })),
    ),
  );
};

/** Writes the restores and answers how many links of each deletion went, for closing a circle. */
const writeRestores = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  restores: readonly PlannedRestore[],
  leaveIdeas: readonly string[],
): Promise<ReadonlyMap<string, number>> => {
  const watches = await watchesOf(
    transaction,
    clock,
    context,
    restores.map(({ deletion }) => deletion.item.project_id),
  );
  const at = clock.now();
  if (leaveIdeas.length > 0)
    await transaction
      .deleteFrom('idea_work_items')
      .where('work_item_id', 'in', leaveIdeas)
      .execute();
  await writeRows(transaction, context, at, restores);
  const dropped = await dropClosingLinksOf(
    transaction,
    context,
    new Map(
      restores.flatMap(({ deletion }) => deletion.rows.map(({ id }) => [id, deletion.id] as const)),
    ),
  );
  await recordAudits(
    transaction,
    clock,
    restores.map(({ deletion, movedToTop }) => {
      const links = dropped.get(deletion.id) ?? 0;
      return {
        workspaceId: context.workspaceId,
        actorUserId: context.userId,
        action: 'work_item.restored',
        targetType: 'work_item',
        targetId: deletion.item.id,
        metadata: {
          ...(deletion.rows.length === 1 ? {} : { children: String(deletion.rows.length - 1) }),
          ...(movedToTop ? { movedToTop: 'true' } : {}),
          ...(links === 0 ? {} : { linksDropped: String(links) }),
        },
      };
    }),
  );
  await recordItemChanges(
    transaction,
    clock,
    context,
    watches,
    restores.map(({ deletion: { item } }) => ({
      id: item.id,
      typeId: item.type_id,
      before: null,
      after: item,
    })),
  );
  return dropped;
};

/** Where the items named are, in use or in the trash. */
const whereAre = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ids: readonly string[],
): Promise<
  ReadonlyMap<
    string,
    Pick<TrashedRow, 'project_id' | 'updated_at'> & { readonly deletion_id: string | null }
  >
> => {
  if (ids.length === 0) return new Map();
  const rows = await transaction
    .selectFrom(everyItem())
    .select(['id', 'project_id', 'deletion_id', 'updated_at'])
    .where('workspace_id', '=', context.workspaceId)
    .where('id', 'in', ids)
    .execute();
  return new Map(rows.map((row) => [row.id, row]));
};

export const restoreWorkItems = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  { deletions: asked }: RestoreWorkItemsRequest,
): Promise<RestoredWorkItems> => {
  const itemIds = asked.map(({ itemId }) => itemId);
  if (new Set(itemIds).size !== itemIds.length) throw invalid('deletions', 'Name each item once.');
  // Read before anything is locked: which projects to hold. An item in the trash changes no project.
  const seen = await whereAre(transaction, context, itemIds);
  const wanted = asked.filter(
    ({ itemId, deletionId }) => seen.get(itemId)?.deletion_id === deletionId,
  );
  const deletionIds = known(wanted.map(({ deletionId }) => deletionId));
  const facts =
    deletionIds.length === 0
      ? undefined
      : await holdRestores(
          transaction,
          context,
          permissions,
          deletionIds,
          wanted.map(({ itemId }) => seen.get(itemId)?.project_id ?? null),
        );
  const planned: PlannedRestores =
    facts === undefined
      ? { restores: [], refused: new Map(), leaveIdeas: [] }
      : planRestores(facts);
  const dropped =
    planned.restores.length === 0
      ? undefined
      : await writeRestores(transaction, clock, context, planned.restores, planned.leaveIdeas);
  const back = new Map(planned.restores.map((restore) => [restore.deletion.id, restore]));
  // Read again: of two restores of one deletion, the second finds its items in use.
  const now = await whereAre(transaction, context, itemIds);
  const results = asked.map(({ itemId, deletionId }): RestoredWorkItems['results'][number] => {
    const refusal = planned.refused.get(deletionId);
    const item = now.get(itemId);
    if (refusal !== undefined && seen.get(itemId)?.deletion_id === deletionId)
      return { itemId, outcome: 'refused', error: refusal.body };
    if (item?.deletion_id !== null)
      return { itemId, outcome: 'refused', error: itemNotFound().body };
    const restore = back.get(deletionId);
    const updatedAt = item.updated_at.toISOString();
    if (restore?.deletion.rows.some(({ id }) => id === itemId) !== true)
      return {
        itemId,
        outcome: 'unchanged',
        updatedAt,
        restored: 0,
        movedToTop: false,
        linksDropped: 0,
      };
    const asItself = restore.deletion.item.id === itemId;
    return {
      itemId,
      outcome: 'changed',
      updatedAt,
      restored: asItself ? restore.deletion.rows.length : 0,
      movedToTop: asItself && restore.movedToTop,
      linksDropped: asItself ? (dropped?.get(deletionId) ?? 0) : 0,
    };
  });
  return { results };
};
