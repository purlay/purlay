/**
 * Manual order in the database (D-366 design §6.28): an item's rank among its siblings — the items of the same project under the
 * same parent — read and written in the lock order of `lock-order.ts`. The keys themselves are `@purlay/types`' pure functions.
 *
 * - **A make, or a move to another parent or project,** goes last: after the largest key of its new siblings, read without a
 *   stronger lock. Two at once may draw one key; the tie falls to the id, the order they were made in.
 * - **A reorder** (`after` on a change) holds the sibling set's **head** while it reads its neighbours, so two reorders in one set
 *   serialise and never draw one key: the project's row for an item at the top (level 2, before any item), the parent for an item
 *   under one (after the item, deepest first). The head is held for no key update, which no child's key share waits on.
 * - **At the length bound** (or on two neighbours that tie) the reorder is refused with `RankRoomNeeded`, rolled back, and the set
 *   is renumbered in a transaction of its own shape, the head first at the top, every sibling by id, the parent last under one;
 *   then the change is run again. Holding the head and then the siblings would wait on a sibling whose own reorder holds its row
 *   and waits on the head: a cycle.
 */
import { rankAfter, rankBetween, rankFits, rankSpread } from '@purlay/types';
import type { Expression, ExpressionBuilder, SqlBool } from '@purlay/db';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid, type Place } from './item-row';
import type { ProjectsSchema, ProjectsTx } from './schema';

/** A sibling set: the items of one project under one parent, or at its top. */
export interface SiblingSet {
  readonly projectId: string;
  readonly parentId: string | null;
}

/** A reorder found no key between its neighbours within the bound: its set is renumbered, and the change run again. */
export class RankRoomNeeded extends Error {
  readonly siblings: SiblingSet;
  constructor(siblings: SiblingSet) {
    super('The sibling set has no room for a key between these neighbours: renumber it first.');
    this.siblings = siblings;
  }
}

/** The item changed place between the read that found its set's head and the lock of the item: the caller reads it again. */
const movedMeanwhile = (): AppError =>
  new AppError({
    code: 'WORK_ITEM_CHANGED',
    message: 'Somebody changed this item since you read it: read it again.',
  });

/** Where an item is, read without a lock: what a reorder's head is found by before anything is locked. */
export interface Whereabouts {
  readonly project_id: string | null;
  readonly parent_id: string | null;
}

export const whereaboutsOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<Whereabouts | undefined> =>
  await transaction
    .selectFrom('work_items')
    .select(['project_id', 'parent_id'])
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();

/** The set an item lands in, from where it is and what the change names: a project moves it to the top unless a parent is given. */
export const targetSet = (
  where: Whereabouts,
  input: { readonly projectId?: string | null; readonly parentId?: string | null },
): SiblingSet | null => {
  const projectId = input.projectId === undefined ? where.project_id : input.projectId;
  if (projectId === null) return null;
  const moves = projectId !== where.project_id;
  const parentId = input.parentId === undefined ? (moves ? null : where.parent_id) : input.parentId;
  return { projectId, parentId };
};

/**
 * The item is still where the head was found by, now that it is locked: else another write moved it between the two reads, and
 * the head held is not its set's.
 */
export const requireStill = (
  found: Whereabouts,
  locked: Whereabouts,
  input: { readonly parentId?: string | null },
): void => {
  if (
    locked.project_id !== found.project_id ||
    (input.parentId === undefined && locked.parent_id !== found.parent_id)
  )
    throw movedMeanwhile();
};

/** The head of a set under a parent: the parent, for no key update, after the item (deepest first). */
export const lockParentHead = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  parentId: string,
): Promise<void> => {
  await transaction
    .selectFrom('work_items')
    .select('id')
    .where('id', '=', parentId)
    .where('workspace_id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
};

type ItemsWhere = ExpressionBuilder<ProjectsSchema, 'work_items'>;

/** The items of a sibling set, one of them left out (the item that moves; none: a fresh id). */
const inSet =
  (siblings: SiblingSet, besides: string) =>
  (where: ItemsWhere): Expression<SqlBool> =>
    where.and([
      where('project_id', '=', siblings.projectId),
      siblings.parentId === null
        ? where('parent_id', 'is', null)
        : where('parent_id', '=', siblings.parentId),
      where('id', '<>', besides),
    ]);

/** A key after every sibling's: where a make or a move goes. */
export const rankLast = async (
  transaction: ProjectsTx,
  siblings: SiblingSet,
  itemId: string,
): Promise<string> => {
  const last = await transaction
    .selectFrom('work_items')
    .where(inSet(siblings, itemId))
    .select('rank')
    .orderBy('rank', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return rankAfter(last?.rank ?? null);
};

/** Keys and ids in the order the database compares them: byte by byte (`COLLATE "C"`, a UUID's bytes). */
const byBytes = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface Ranked {
  readonly id: string;
  readonly rank: string | null;
}

/** The sibling that comes right after `after` (`null`: the first), the item itself left out. */
const nextAfter = async (
  transaction: ProjectsTx,
  siblings: SiblingSet,
  itemId: string,
  after: Ranked | null,
): Promise<Ranked | undefined> => {
  let next = transaction
    .selectFrom('work_items')
    .where(inSet(siblings, itemId))
    .select(['id', 'rank']);
  if (after !== null)
    next = next.where((where) =>
      where(where.refTuple('rank', 'id'), '>', where.tuple(after.rank, after.id)),
    );
  return await next.orderBy('rank').orderBy('id').limit(1).executeTakeFirst();
};

/** The sibling right before the item where it is, `undefined` when it is the first. */
const previousOf = async (
  transaction: ProjectsTx,
  siblings: SiblingSet,
  item: Ranked,
): Promise<Ranked | undefined> =>
  await transaction
    .selectFrom('work_items')
    .where(inSet(siblings, item.id))
    .select(['id', 'rank'])
    .where((where) => where(where.refTuple('rank', 'id'), '<', where.tuple(item.rank, item.id)))
    .orderBy('rank', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();

/**
 * The rank a change gives the item at its new place: none out of every project; its own while it stays in its set and names no
 * `after`; last in a set it moves into; and with `after`, a key between that sibling and the next, the set's head held by the
 * caller. Already right after `after`, it keeps its key, so a repeated reorder changes nothing.
 */
export const rankFor = async (
  transaction: ProjectsTx,
  before: Ranked & Whereabouts,
  place: Place,
  after: string | null | undefined,
): Promise<string | null> => {
  if (place.project_id === null) {
    if (after !== undefined)
      throw invalid('after', 'Only an item in a project has a place among others.');
    return null;
  }
  const siblings: SiblingSet = { projectId: place.project_id, parentId: place.parent_id };
  const staysInSet = place.project_id === before.project_id && place.parent_id === before.parent_id;
  if (after === undefined)
    return staysInSet && before.rank !== null
      ? before.rank
      : await rankLast(transaction, siblings, before.id);
  if (after === before.id) throw invalid('after', 'An item does not go after itself.');
  let previous: Ranked | null = null;
  if (after !== null) {
    const found = await transaction
      .selectFrom('work_items')
      .where(inSet(siblings, before.id))
      .select(['id', 'rank'])
      .where('id', '=', after)
      .executeTakeFirst();
    if (found === undefined)
      throw invalid('after', 'Choose an item under the same parent, in the same project.');
    previous = found;
  }
  if (staysInSet && before.rank !== null) {
    const now = await previousOf(transaction, siblings, before);
    if ((now?.id ?? null) === (previous?.id ?? null)) return before.rank;
  }
  const next = await nextAfter(transaction, siblings, before.id, previous);
  const low = previous?.rank ?? null;
  const high = next?.rank ?? null;
  if (low !== null && high !== null && low >= high) throw new RankRoomNeeded(siblings);
  const key = rankBetween(low, high);
  if (!rankFits(key)) throw new RankRoomNeeded(siblings);
  return key;
};

/**
 * Gives a sibling set evenly spaced keys in its order, in a transaction of its own: at the top, the project's row first and then
 * every sibling by id; under a parent, every sibling by id and then the parent, deepest first. Each held for no key update: only
 * the rank changes, which no key reads. `updated_at` and the rest of the row stay.
 */
export const renumberSiblings = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  siblings: SiblingSet,
): Promise<void> => {
  if (siblings.parentId === null)
    await transaction
      .selectFrom('projects')
      .select('id')
      .where('id', '=', siblings.projectId)
      .where('workspace_id', '=', context.workspaceId)
      .forNoKeyUpdate()
      .executeTakeFirst();
  const set = (
    siblings.parentId === null
      ? transaction.selectFrom('work_items').where('parent_id', 'is', null)
      : transaction.selectFrom('work_items').where('parent_id', '=', siblings.parentId)
  )
    .where('project_id', '=', siblings.projectId)
    .where('workspace_id', '=', context.workspaceId);
  const held = await set.select(['id', 'rank']).orderBy('id').forNoKeyUpdate().execute();
  if (siblings.parentId !== null) await lockParentHead(transaction, context, siblings.parentId);
  const ordered = held.toSorted(
    (a, b) => byBytes(a.rank ?? '', b.rank ?? '') || byBytes(a.id, b.id),
  );
  const keys = rankSpread(ordered.length);
  const changed = ordered
    .map((row, at) => ({ id: row.id, was: row.rank, rank: keys[at] ?? '' }))
    .filter((row) => row.was !== row.rank);
  if (changed.length === 0) return;
  // A statement for many rows at a time, by id: the rows are this transaction's, locked above.
  for (let from = 0; from < changed.length; from += RENUMBER_ROWS_PER_STATEMENT) {
    const batch = changed.slice(from, from + RENUMBER_ROWS_PER_STATEMENT);
    const [first, ...rest] = batch;
    if (first === undefined) break;
    await transaction
      .updateTable('work_items')
      .set((builder) => ({
        rank: rest
          .reduce(
            (cases, row) => cases.when('id', '=', row.id).then(row.rank),
            builder.case().when('id', '=', first.id).then(first.rank),
          )
          .end(),
      }))
      .where(
        'id',
        'in',
        batch.map((row) => row.id),
      )
      .execute();
  }
};

/** Rows one statement of a renumber rewrites: a set of five thousand is ten statements, each well within the parameters' limit. */
const RENUMBER_ROWS_PER_STATEMENT = 500;
