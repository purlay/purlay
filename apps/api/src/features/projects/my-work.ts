/**
 * My work's personal sections (D-386, plan G4, MW1): the caller's own list with each item's placement, and the writes that
 * place, move, reorder and unplace their work. A placement is a person's private plan, a second "when" beside the item's due
 * date, which nothing here reads or changes.
 *
 * - **Only its person.** Every statement names `context.userId`: no request names whose placement it reads or writes, so
 *   nobody reads another's, an admin included. An item that is not the caller's work now (not assigned to them, a container,
 *   or not in the workspace) is `404 WORK_ITEM_NOT_FOUND`, as one that never was.
 * - **Taken away where the work goes**, in the transaction that moves it: given to somebody else (`dropOthersPlacements`), the
 *   person leaving the workspace (`facts.ts`) or erased (`module.ts`); with its item, its person and its workspace by the
 *   table's keys. An archived project's items keep theirs, unread and unwritable until the project is restored. The read
 *   joins on the assignee too, so a placement left behind by any path is never shown.
 * - **Locks** (`lock-order.ts`): the person's own My work lock, a transaction-level advisory lock that serialises their
 *   placement writes, so two tabs never draw one key or spread one section twice; then the items, deepest first and by id, for
 *   share, so a reassignment waits for the write or the write sees the item given away; then the placements.
 */
import {
  rankAfter,
  rankBetween,
  rankFits,
  rankSpread,
  type MyWorkPage,
  type MyWorkPlacement,
  type MyWorkQuery,
  type MyWorkSection,
  type PlacedMyWork,
  type PlaceMyWorkBulkRequest,
  type PlaceMyWorkRequest,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid, itemNotFound, requireItemId } from './item-row';
import { workItemPage } from './list';
import { liveItems } from './live-items';
import type { ProjectsDb, ProjectsTx } from './schema';
import { projectArchived } from './write-rule';

/** How many keys one statement of a section's spread writes. */
const SPREAD_ROWS_PER_STATEMENT = 500;

interface PlacementRow {
  readonly work_item_id: string;
  readonly section: string;
  readonly rank: string;
  readonly updated_at: Date;
}

const PLACEMENT_COLUMNS = ['work_item_id', 'section', 'rank', 'updated_at'] as const;

const placementOf = (row: PlacementRow): MyWorkPlacement => ({
  // The table's check holds it to the three.
  section: row.section as MyWorkSection,
  rank: row.rank,
  updatedAt: row.updated_at.toISOString(),
});

/**
 * The caller's own work, in due order, with each item's placement (`null`: unplaced). A guest let into projects reads and
 * keeps theirs as a member does: a placement changes no item.
 */
export const myWorkPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  query: MyWorkQuery,
): Promise<MyWorkPage> => {
  const page = await workItemPage(
    executor,
    context,
    { ...query, assignee: 'me', order: 'due' },
    { onlyWork: true },
  );
  const ids = page.data.map((item) => item.id);
  const rows =
    ids.length === 0
      ? []
      : await executor
          .selectFrom('my_work_placements')
          .select(PLACEMENT_COLUMNS)
          .where('user_id', '=', context.userId)
          .where('workspace_id', '=', context.workspaceId)
          .where('work_item_id', 'in', ids)
          .execute();
  const byItem = new Map(rows.map((row) => [row.work_item_id, placementOf(row)]));
  return {
    ...page,
    placements: Object.fromEntries(ids.map((id) => [id, byItem.get(id) ?? null])),
  };
};

/** Serialises one person's placement writes in a workspace: a key of its own, taken first (`lock-order.ts`). */
const holdMyWork = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
  const key = `projects:my-work:${context.workspaceId}:${context.userId}`;
  await transaction
    .selectNoFrom((builder) =>
      builder
        .fn('pg_advisory_xact_lock', [
          builder.fn('hashtextextended', [builder.val(key), builder.val(0)]),
        ])
        .as('lock'),
    )
    .execute();
};

/**
 * Holds the items for share, deepest first and then by id (level 3), and refuses unless every one is the caller's work now:
 * an archived project's is `409`, before whose it is is looked at, as every write of one is (D-371); one that is not theirs,
 * a container, or not here is `404`.
 */
const holdMyItems = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemIds: readonly string[],
): Promise<void> => {
  const held = await transaction
    .selectFrom(liveItems())
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .leftJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select([
      'work_items.id',
      'work_items.assignee_id',
      'projects.archived_at',
      'project_types.contains',
    ])
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where('work_items.id', 'in', itemIds)
    .orderBy('work_items.depth', 'desc')
    .orderBy('work_items.id')
    .forShare('work_items')
    .execute();
  if (held.some((item) => item.archived_at !== null)) throw projectArchived();
  const mine = held.filter((item) => item.assignee_id === context.userId && item.contains !== true);
  if (mine.length !== new Set(itemIds).size) throw itemNotFound();
};

/** The section's keys in order, the item being placed left out: what a spread gives keys to. */
const sectionKeys = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  section: MyWorkSection,
  except: string,
): Promise<readonly { readonly work_item_id: string; readonly rank: string }[]> =>
  await transaction
    .selectFrom('my_work_placements')
    .select(['work_item_id', 'rank'])
    .where('workspace_id', '=', context.workspaceId)
    .where('user_id', '=', context.userId)
    .where('section', '=', section)
    .where('work_item_id', '!=', except)
    .orderBy('rank')
    .orderBy('work_item_id')
    .execute();

/** Gives the section evenly spaced keys in its order, the item being placed left out (`rankSpread`). */
const spreadSection = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  section: MyWorkSection,
  except: string,
): Promise<void> => {
  const ordered = await sectionKeys(transaction, context, section, except);
  const keys = rankSpread(ordered.length);
  const changed = ordered
    .map((row, at) => ({ id: row.work_item_id, was: row.rank, rank: keys[at] ?? '' }))
    .filter((row) => row.was !== row.rank);
  for (let from = 0; from < changed.length; from += SPREAD_ROWS_PER_STATEMENT) {
    const [first, ...rest] = changed.slice(from, from + SPREAD_ROWS_PER_STATEMENT);
    if (first === undefined) break;
    await transaction
      .updateTable('my_work_placements')
      .set((builder) => ({
        rank: rest
          .reduce(
            (cases, row) => cases.when('work_item_id', '=', row.id).then(row.rank),
            builder.case().when('work_item_id', '=', first.id).then(first.rank),
          )
          .else(builder.ref('rank'))
          .end(),
      }))
      .where('workspace_id', '=', context.workspaceId)
      .where('user_id', '=', context.userId)
      .where('work_item_id', 'in', [first.id, ...rest.map((row) => row.id)])
      .execute();
  }
};

type Where =
  | { readonly kind: 'last' }
  | { readonly kind: 'after'; readonly itemId: string | null }
  | { readonly kind: 'before'; readonly itemId: string };

/**
 * Where the item goes in the section: its neighbours' keys, low (`null`: the top) and high (`null`: the bottom), each read by
 * one step of the section's index, never the whole section. An item `after` or `before` names that is not in the section is
 * refused; the item itself is left out of the section, so neither is it.
 */
const neighboursOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  section: MyWorkSection,
  itemId: string,
  where: Where,
): Promise<{ readonly low: string | null; readonly high: string | null }> => {
  // The section's placements, the item being placed left out: what a key is drawn among.
  const others = transaction
    .selectFrom('my_work_placements')
    .select('rank')
    .where('workspace_id', '=', context.workspaceId)
    .where('user_id', '=', context.userId)
    .where('section', '=', section)
    .where('work_item_id', '!=', itemId);
  const edge = async (
    order: 'asc' | 'desc',
    beyond?: { readonly than: string },
  ): Promise<string | null> => {
    let statement = others.orderBy('rank', order).limit(1);
    if (beyond !== undefined)
      statement = statement.where('rank', order === 'asc' ? '>' : '<', beyond.than);
    return (await statement.executeTakeFirst())?.rank ?? null;
  };
  if (where.kind === 'last') return { low: await edge('desc'), high: null };
  if (where.itemId === null) return { low: null, high: await edge('asc') };
  const neighbour = await others.where('work_item_id', '=', where.itemId).executeTakeFirst();
  if (neighbour === undefined) throw invalid(where.kind, 'Not an item of this section.');
  return where.kind === 'after'
    ? { low: neighbour.rank, high: await edge('asc', { than: neighbour.rank }) }
    : { low: await edge('desc', { than: neighbour.rank }), high: neighbour.rank };
};

/** Where the body puts the item: last with neither `after` nor `before`, else next to the one it names. */
const whereOf = (input: PlaceMyWorkRequest): Where => {
  if (input.after !== undefined && input.before !== undefined)
    throw invalid('before', 'Give `after` or `before`, not both.');
  if (input.before !== undefined) return { kind: 'before', itemId: input.before };
  if (input.after !== undefined) return { kind: 'after', itemId: input.after };
  return { kind: 'last' };
};

/** Whether the item, where it is now, already sits between its would-be neighbours: then nothing moves. */
const alreadyThere = (
  current: PlacementRow | undefined,
  section: MyWorkSection,
  where: Where,
  low: string | null,
  high: string | null,
): current is PlacementRow => {
  if (current?.section !== section) return false;
  if (where.kind === 'last') return true;
  return (low === null || low < current.rank) && (high === null || current.rank < high);
};

/** A key between the neighbours: after the last of the section, or strictly between two. */
const keyBetween = (low: string | null, high: string | null, where: Where): string =>
  where.kind === 'last' ? rankAfter(low) : rankBetween(low, high);

/** Whether the neighbours have a key between them within the bound; when not, the section is spread first. */
const roomBetween = (low: string | null, high: string | null, where: Where): boolean =>
  (low === null || high === null || low < high) && rankFits(keyBetween(low, high, where));

/** Places one item, held and checked by the caller, in the section; answers its placement as it is now. */
const placeOne = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  section: MyWorkSection,
  where: Where,
): Promise<MyWorkPlacement> => {
  const current = await transaction
    .selectFrom('my_work_placements')
    .select(PLACEMENT_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .where('user_id', '=', context.userId)
    .where('work_item_id', '=', itemId)
    .executeTakeFirst();
  let { low, high } = await neighboursOf(transaction, context, section, itemId, where);
  if (alreadyThere(current, section, where, low, high)) return placementOf(current);
  // A spread section has a whole digit between any two keys and after the last.
  if (!roomBetween(low, high, where)) {
    await spreadSection(transaction, context, section, itemId);
    ({ low, high } = await neighboursOf(transaction, context, section, itemId, where));
  }
  const rank = keyBetween(low, high, where);
  const now = clock.now();
  const row = await transaction
    .insertInto('my_work_placements')
    .values({
      workspace_id: context.workspaceId,
      user_id: context.userId,
      work_item_id: itemId,
      section,
      rank,
      created_at: now,
      updated_at: now,
    })
    .onConflict((conflict) =>
      conflict.columns(['user_id', 'work_item_id']).doUpdateSet({ section, rank, updated_at: now }),
    )
    .returning(PLACEMENT_COLUMNS)
    .executeTakeFirstOrThrow();
  return placementOf(row);
};

const unplaceOne = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<void> => {
  await transaction
    .deleteFrom('my_work_placements')
    // Its workspace too, though the item was held in it: a write never reaches another workspace's row.
    .where('workspace_id', '=', context.workspaceId)
    .where('user_id', '=', context.userId)
    .where('work_item_id', '=', itemId)
    .execute();
};

/** `PUT my-work/placements/:itemId`: the item placed as the body says; the same request again changes nothing. */
export const placeMyWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  input: PlaceMyWorkRequest,
): Promise<PlacedMyWork> => {
  requireItemId(itemId);
  await holdMyWork(transaction, context);
  await holdMyItems(transaction, context, [itemId]);
  const where = whereOf(input);
  return {
    itemId,
    placement: await placeOne(transaction, clock, context, itemId, input.section, where),
  };
};

/** `DELETE my-work/placements/:itemId`: the item unplaced, whether it was placed or not. */
export const unplaceMyWorkItem = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<void> => {
  requireItemId(itemId);
  await holdMyWork(transaction, context);
  await holdMyItems(transaction, context, [itemId]);
  await unplaceOne(transaction, context, itemId);
};

/** `PUT my-work/placements`: each item in the order given, last of its section or unplaced; all or nothing. */
export const placeMyWorkItems = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  input: PlaceMyWorkBulkRequest,
): Promise<PlacedMyWork[]> => {
  const itemIds = input.placements.map((entry) => entry.itemId);
  if (new Set(itemIds).size !== itemIds.length) throw invalid('placements', 'Name each item once.');
  await holdMyWork(transaction, context);
  await holdMyItems(transaction, context, itemIds);
  const placed: PlacedMyWork[] = [];
  for (const { itemId, section } of input.placements) {
    if (section === null) {
      await unplaceOne(transaction, context, itemId);
      placed.push({ itemId, placement: null });
    } else {
      const placement = await placeOne(transaction, clock, context, itemId, section, {
        kind: 'last',
      });
      placed.push({ itemId, placement });
    }
  }
  return placed;
};

/**
 * Items given to somebody else, or to nobody, lose every placement but their new assignee's, in the transaction that gives them
 * away, once their rows say to whom (level 4, after the items it holds): given back later, one is unplaced, not where it was.
 */
export const dropOthersPlacements = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<void> => {
  if (itemIds.length === 0) return;
  await transaction
    .deleteFrom('my_work_placements')
    .where('work_item_id', 'in', itemIds)
    .where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom(liveItems())
            .select('work_items.id')
            .whereRef('work_items.id', '=', 'my_work_placements.work_item_id')
            .whereRef('work_items.assignee_id', '=', 'my_work_placements.user_id'),
        ),
      ),
    )
    .execute();
};
