/**
 * Manual order in the database (D-366 design §6.28): an item's rank among its siblings — the items of the same project under the
 * same parent — read and written in the lock order of `lock-order.ts`. The keys themselves are `@purlay/types`' pure functions.
 *
 * - **A make, or a move to another parent or project,** goes last: after the largest key of its new siblings, read without a
 *   stronger lock. Two at once may draw one key; the tie falls to the id, the order they were made in.
 * - **A reorder** (`after` on a change) holds the **project's row** for no key update while it reads its neighbours, taken before
 *   any item as a make takes it (level 2 of the lock order), so two reorders in one project serialise and never draw one key. A
 *   head per sibling set (the parent under one) was the design's first word; one row for the project is simpler and leaves no
 *   path where a reorder that names a new parent waits on a renumber of that parent's set (independent review, G1).
 * - **At the length bound** (or on two neighbours that tie), and for a make or a move whose key after the last would pass it, the
 *   write is refused with `RankRoomNeeded`, rolled back, and the set is renumbered in a transaction of its own: the project's row,
 *   then every sibling by id; then the write is run again.
 */
import { rankAfter, rankBetween, rankFits, rankSpread } from '@purlay/types';
import type { Expression, ExpressionBuilder, SqlBool } from '@purlay/db';
import type { WorkspaceContext } from '../../platform/tenancy';
import { changedMeanwhile, invalid, type Place } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsSchema, ProjectsTx } from './schema';

/** A sibling set: the items of one project under one parent, or at its top. */
export interface SiblingSet {
  readonly projectId: string;
  readonly parentId: string | null;
}

/** A reorder found no key between its neighbours within the bound: its sets are renumbered, and the change run again. */
export class RankRoomNeeded extends Error {
  readonly sets: readonly SiblingSet[];
  constructor(...sets: readonly SiblingSet[]) {
    super('The sibling set has no room for a key between these neighbours: renumber it first.');
    this.sets = sets;
  }
}

/** Why an item takes no place after another: it is in no project, the other is itself, or no sibling of its. */
export const AFTER_REFUSALS = {
  noProject: 'Only an item in a project has a place among others.',
  itself: 'An item does not go after itself.',
  noSibling: 'Choose an item under the same parent, in the same project.',
} as const;

/**
 * Where an item is, and whether it is done, read without a lock: what a reorder's head is found by, and the projects a change
 * holds (`holdProjects`), before anything is locked.
 */
export interface Whereabouts {
  readonly project_id: string | null;
  readonly parent_id: string | null;
  readonly state: 'open' | 'done';
}

export const whereaboutsOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<Whereabouts | undefined> =>
  await transaction
    .selectFrom(liveItems())
    .select(['project_id', 'parent_id', 'state'])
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
    throw changedMeanwhile();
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

/** A key after every sibling's: where a make or a move goes; `RankRoomNeeded` when it would pass the bound. */
export const rankLast = async (
  transaction: ProjectsTx,
  siblings: SiblingSet,
  itemId: string,
): Promise<string> => {
  const last = await transaction
    .selectFrom(liveItems())
    .where(inSet(siblings, itemId))
    .select('rank')
    .orderBy('rank', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return nextRank(siblings, last?.rank ?? null);
};

/** The key after a set's last. */
export const nextRank = (siblings: SiblingSet, last: string | null): string => {
  const key = rankAfter(last);
  // Past the bound only after a set's last key has grown for some thousands of makes: renumbered first, as a reorder is.
  if (!rankFits(key)) throw new RankRoomNeeded(siblings);
  return key;
};

/**
 * The last key under each of these parents, `null` for the top of the project; a parent with nothing under it is not answered. One
 * statement for the top and one for the others, each set read by its last row alone.
 */
export const lastRanks = async (
  transaction: ProjectsTx,
  projectId: string,
  parentIds: readonly (string | null)[],
): Promise<ReadonlyMap<string | null, string | null>> => {
  const last = new Map<string | null, string | null>();
  if (parentIds.includes(null)) {
    const top = await transaction
      .selectFrom(liveItems())
      .select('rank')
      .where('project_id', '=', projectId)
      .where('parent_id', 'is', null)
      .orderBy('rank', 'desc')
      .limit(1)
      .executeTakeFirst();
    last.set(null, top?.rank ?? null);
  }
  const parents = parentIds.filter((id) => id !== null);
  if (parents.length === 0) return last;
  const rows = await transaction
    .selectFrom(liveItems('parent'))
    .select((parent) => [
      'parent.id',
      parent
        .selectFrom(liveItems('child'))
        .select('child.rank')
        .where('child.project_id', '=', projectId)
        .whereRef('child.parent_id', '=', 'parent.id')
        .orderBy('child.rank', 'desc')
        .limit(1)
        .as('last'),
    ])
    .where('parent.id', 'in', parents)
    .execute();
  for (const row of rows) last.set(row.id, row.last);
  return last;
};

/** Keys and ids in the order the database compares them: byte by byte (`COLLATE "C"`, a UUID's bytes). */
const byBytes = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface Ranked {
  readonly id: string;
  readonly rank: string | null;
}

/** Siblings in their order: by key, then by id. */
export const inOrder = <Row extends Ranked>(rows: readonly Row[]): Row[] =>
  rows.toSorted((a, b) => byBytes(a.rank ?? '', b.rank ?? '') || byBytes(a.id, b.id));

/** The sibling that comes right after `after` (`null`: the first), the item itself left out. */
const nextAfter = async (
  transaction: ProjectsTx,
  siblings: SiblingSet,
  itemId: string,
  after: Ranked | null,
): Promise<Ranked | undefined> => {
  let next = transaction
    .selectFrom(liveItems())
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
    .selectFrom(liveItems())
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
    if (after !== undefined) throw invalid('after', AFTER_REFUSALS.noProject);
    return null;
  }
  const siblings: SiblingSet = { projectId: place.project_id, parentId: place.parent_id };
  const staysInSet = place.project_id === before.project_id && place.parent_id === before.parent_id;
  if (after === undefined)
    return staysInSet && before.rank !== null
      ? before.rank
      : await rankLast(transaction, siblings, before.id);
  if (after === before.id) throw invalid('after', AFTER_REFUSALS.itself);
  let previous: Ranked | null = null;
  if (after !== null) {
    const found = await transaction
      .selectFrom(liveItems())
      .where(inSet(siblings, before.id))
      .select(['id', 'rank'])
      .where('id', '=', after)
      .executeTakeFirst();
    if (found === undefined) throw invalid('after', AFTER_REFUSALS.noSibling);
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
 * Gives a sibling set evenly spaced keys in its order, in a transaction of its own: the project's row first, as a reorder and a
 * make take it, then every sibling by id. Each held for no key update: only the rank changes, which no key reads. `updated_at` and
 * the rest of the row stay.
 */
export const renumberSiblings = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  siblings: SiblingSet,
): Promise<void> => {
  await transaction
    .selectFrom('projects')
    .select('id')
    .where('id', '=', siblings.projectId)
    .where('workspace_id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  const set = (
    siblings.parentId === null
      ? transaction.selectFrom(liveItems()).where('parent_id', 'is', null)
      : transaction.selectFrom(liveItems()).where('parent_id', '=', siblings.parentId)
  )
    .where('project_id', '=', siblings.projectId)
    .where('workspace_id', '=', context.workspaceId);
  const held = await set.select(['id', 'rank']).orderBy('id').forNoKeyUpdate().execute();
  const ordered = inOrder(held);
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
