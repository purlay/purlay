/**
 * What a request of many changes holds and reads before anything is judged (`judge.ts`): every lock first, in the one order of
 * `lock-order.ts` and one statement a level, then the facts under them. The number of statements is the same for one item and for
 * the most a request names; only the rows grow.
 *
 * - **The look.** Where the items are is read without a lock, to know which projects and parents to hold. An item that moved
 *   between the look and the lock is refused alone, as a change its sender has not seen (`changedMeanwhile`).
 * - **The items are one statement**: those named, the branches of those that move, the parents they go under and the parents of
 *   those that may reopen, deepest first. In two, two requests could each hold what the other asks for next.
 * - **For update, the parents too**, where a single change holds a parent for key share: one statement has one strength.
 */
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { OpenBlocker } from '../blocking';
import { holdFields, peopleNamedIn, valuesHeldBy } from '../item-fields';
import { holdLabels, labelsWornBy } from '../item-labels';
import { liveItems } from '../live-items';
import { holdManyProjects, lockWorkspace } from '../lock-order';
import type { Ranked, SiblingSet } from '../rank';
import type { ProjectsTx } from '../schema';
import { waitGraphOf } from '../trash-links';
import { assignableAmong, mayReopen, readsLeads } from '../work-items';
import { branchesUnder, known, look } from './branches';
import type { Change, FarEnd, HeldShape, Plan } from './judge';
import { ordersOf, type Orders } from './orders';
import { waitsOf, type Waits } from './waits';
import { HELD_COLUMNS, worldOf, type HeldItem, type World } from './world';

/** The projects of the items that these done ones block, whose leads a reopen asks (`projectsOfTheSay`). */
const projectsWaitingOn = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<readonly (string | null)[]> =>
  itemIds.length === 0
    ? []
    : (
        await transaction
          .selectFrom('work_item_links')
          .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
          .select('blocked.project_id')
          .distinct()
          .where('work_item_links.source_id', 'in', itemIds)
          .where('work_item_links.kind', '=', 'blocks')
          .execute()
      ).map((row) => row.project_id);

/** The types and the statuses of these projects, held for key share: a change of either waits, or is read here. */
const shapesOf = async (
  transaction: ProjectsTx,
  projectIds: readonly string[],
): Promise<ReadonlyMap<string, HeldShape>> => {
  if (projectIds.length === 0) return new Map();
  const types = await transaction
    .selectFrom('project_types')
    .select(['id', 'project_id', 'position', 'contains'])
    .where('project_id', 'in', projectIds)
    .orderBy('project_id')
    .orderBy('position')
    .forKeyShare()
    .execute();
  const statuses = await transaction
    .selectFrom('project_statuses')
    .select(['id', 'project_id', 'position', 'category', 'name', 'wip_limit', 'wip_mode'])
    .where('project_id', 'in', projectIds)
    .orderBy('project_id')
    .orderBy('position')
    .forKeyShare()
    .execute();
  return new Map(
    projectIds.map((projectId) => [
      projectId,
      {
        types: types.filter((type) => type.project_id === projectId),
        statuses: statuses
          .filter((status) => status.project_id === projectId)
          .map(({ id, position, category, name, wip_limit: limit, wip_mode: mode }) => ({
            id,
            position,
            category,
            name,
            hardLimit: mode === 'hard' ? limit : null,
          })),
      },
    ]),
  );
};

/** The status a change brings its item to, as far as it can be said before it is judged. */
const landingOf = (
  item: HeldItem,
  { set }: Change,
  shape: HeldShape | undefined,
): HeldShape['statuses'][number] | undefined =>
  shape?.statuses.find(({ id, category }) =>
    set.status === undefined
      ? set.state !== undefined && set.state !== item.state && category === set.state
      : id === set.status,
  );

/** The items that finish, and those that reopen, if their changes pass. */
interface Turning {
  readonly finishing: readonly string[];
  readonly reopening: readonly string[];
}

const turningOf = (
  items: ReadonlyMap<string, HeldItem>,
  changes: readonly Change[],
  shapes: ReadonlyMap<string, HeldShape>,
): Turning => {
  const turns = changes.flatMap((change) => {
    const item = items.get(change.itemId);
    if (item === undefined) return [];
    const to =
      item.project_id === null
        ? change.set.state
        : landingOf(item, change, shapes.get(item.project_id))?.category;
    return to === undefined || to === item.state ? [] : [{ id: item.id, to }];
  });
  return {
    finishing: turns.filter(({ to }) => to === 'done').map(({ id }) => id),
    reopening: turns.filter(({ to }) => to === 'open').map(({ id }) => id),
  };
};

/**
 * The `blocks` links into the items that finish and out of those that reopen, held in one statement by id: a finish and a reopen
 * take turns on them (`passBlockers`, `passDependants`). Each end's index finds its own: an `or` of the two reads the table.
 */
const holdLinks = async (
  transaction: ProjectsTx,
  { finishing, reopening }: Turning,
): Promise<void> => {
  if (finishing.length === 0 && reopening.length === 0) return;
  const links = transaction
    .selectFrom('work_item_links')
    .select('id')
    .where('id', 'in', (where) =>
      where
        .selectFrom('work_item_links as into')
        .select('into.id')
        .where('into.target_id', 'in', orNone(finishing))
        .where('into.kind', '=', 'blocks')
        .unionAll(
          where
            .selectFrom('work_item_links as out')
            .select('out.id')
            .where('out.source_id', 'in', orNone(reopening))
            .where('out.kind', '=', 'blocks'),
        ),
    )
    .orderBy('id');
  await (reopening.length === 0 ? links.forShare() : links.forNoKeyUpdate()).execute();
};

/** A list the `in` of a statement takes: `null` matches nothing, where an empty list is no SQL. */
const orNone = (ids: readonly string[]): readonly (string | null)[] =>
  ids.length === 0 ? [null] : ids;

const grouped = <Row, Value>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  valueOf: (row: Row) => Value,
): ReadonlyMap<string, readonly Value[]> => {
  const groups = new Map<string, Value[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group === undefined) groups.set(keyOf(row), [valueOf(row)]);
    else group.push(valueOf(row));
  }
  return groups;
};

/** What blocks each item that finishes, the first by due day (the undated last), then by id, as a refusal names them. */
const blockersOf = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, readonly (OpenBlocker & FarEnd)[]>> =>
  itemIds.length === 0
    ? new Map()
    : grouped(
        await transaction
          .selectFrom('work_item_links')
          .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
          .leftJoin('projects', 'projects.id', 'blocker.project_id')
          .select([
            'work_item_links.target_id',
            'blocker.id',
            'blocker.title',
            'blocker.number',
            'blocker.project_id',
            'blocker.state',
            'projects.key',
            'projects.archived_at',
          ])
          .where('work_item_links.target_id', 'in', itemIds)
          .where('work_item_links.kind', '=', 'blocks')
          .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
          .orderBy('blocker.id')
          .execute(),
        (row) => row.target_id,
        (row) => row,
      );

/** What waits on each item that reopens. */
const dependantsOf = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, readonly FarEnd[]>> =>
  itemIds.length === 0
    ? new Map()
    : grouped(
        await transaction
          .selectFrom('work_item_links')
          .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
          .select([
            'work_item_links.source_id',
            'blocked.id',
            'blocked.project_id',
            'blocked.state',
          ])
          .where('work_item_links.source_id', 'in', itemIds)
          .where('work_item_links.kind', '=', 'blocks')
          .orderBy('blocked.id')
          .execute(),
        (row) => row.source_id,
        (row) => row,
      );

/** The changes that put their item in a sibling set or order it there, each with the set it lands in. */
const ordersFor = async (
  transaction: ProjectsTx,
  items: ReadonlyMap<string, HeldItem>,
  changes: readonly Change[],
): Promise<Orders> => {
  const sets = changes.flatMap(({ itemId, set }): SiblingSet[] => {
    const item = items.get(itemId);
    if (item === undefined || item.project_id === null) return [];
    const parentId = set.parentId === undefined ? item.parent_id : set.parentId;
    return set.after === undefined && parentId === item.parent_id
      ? []
      : [{ projectId: item.project_id, parentId }];
  });
  const tops = known(
    sets.flatMap(({ projectId, parentId }) => (parentId === null ? projectId : [])),
  );
  const parents = known(sets.map(({ parentId }) => parentId));
  const columns = ['id', 'rank', 'project_id', 'parent_id'] as const;
  const rows = [
    ...(tops.length === 0
      ? []
      : await transaction
          .selectFrom(liveItems())
          .select(columns)
          .where('project_id', 'in', tops)
          .where('parent_id', 'is', null)
          .execute()),
    ...(parents.length === 0
      ? []
      : await transaction
          .selectFrom(liveItems())
          .select(columns)
          .where('parent_id', 'in', parents)
          .execute()),
  ];
  const read = new Map<string, { readonly set: SiblingSet; readonly rows: Ranked[] }>();
  const nameOf = (projectId: string | null, parentId: string | null): string =>
    `${projectId ?? ''} ${parentId ?? ''}`;
  for (const set of sets) read.set(nameOf(set.projectId, set.parentId), { set, rows: [] });
  for (const row of rows) read.get(nameOf(row.project_id, row.parent_id))?.rows.push(row);
  return ordersOf([...read.values()].map(({ set, rows: ranked }) => [set, ranked]));
};

/** The wait graph, read whole and once when an item goes under a parent, as a restore reads it (`trash-links.ts`). */
const waitsFor = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  world: World,
  goesUnder: boolean,
): Promise<Waits> => {
  if (!goesUnder) return waitsOf([], () => null);
  const { links, parents } = await waitGraphOf(transaction, context.workspaceId);
  const above = new Map(parents.map(({ from, to }) => [from, to]));
  return waitsOf(links, (id) => {
    const item = world.find(id);
    return item === undefined ? (above.get(id) ?? null) : item.parent_id;
  });
};

/**
 * How many cards each status with a hard limit holds, of those a change brings one to: counted in a statement after the one that
 * holds the statuses, by id and last of the rows, so the count sees every write that held one before (`requireStatusRoom`).
 */
const cardsIn = async (
  transaction: ProjectsTx,
  items: ReadonlyMap<string, HeldItem>,
  changes: readonly Change[],
  shapes: ReadonlyMap<string, HeldShape>,
): Promise<Map<string, number>> => {
  const statusIds = known(
    changes.map((change) => {
      const item = items.get(change.itemId);
      if (item === undefined || item.project_id === null) return null;
      const landing = landingOf(item, change, shapes.get(item.project_id));
      return landing === undefined || landing.hardLimit === null || landing.id === item.status_id
        ? null
        : landing.id;
    }),
  );
  if (statusIds.length === 0) return new Map();
  await transaction
    .selectFrom('project_statuses')
    .select('id')
    .where('id', 'in', statusIds)
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const counted = await transaction
    .selectFrom(liveItems())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => ['work_items.status_id', builder.fn.countAll<string>().as('count')])
    .where('work_items.status_id', 'in', statusIds)
    .where('project_types.contains', '=', false)
    .groupBy('work_items.status_id')
    .execute();
  const cards = new Map(statusIds.map((id) => [id, 0]));
  for (const row of counted)
    if (row.status_id !== null) cards.set(row.status_id, Number(row.count));
  return cards;
};

/** Holds everything the changes may read or write, and answers it to be judged. */
export const holdAll = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  changes: readonly Change[],
): Promise<Plan> => {
  const sets = changes.map(({ set }) => set);
  const given = sets.flatMap(({ fieldValues }) => (fieldValues === undefined ? [] : [fieldValues]));
  const people = await assignableAmong(
    transaction,
    context.workspaceId,
    known([
      ...sets.map(({ assigneeId }) => assigneeId),
      ...(await peopleNamedIn(transaction, context, ...given)),
    ]),
  );
  const moving = changes.filter(({ set }) => set.parentId !== undefined);
  if (moving.length > 0) await lockWorkspace(transaction, context);
  const ids = changes.map(({ itemId }) => itemId);
  const seen = await look(transaction, context, ids);
  const setOf = new Map(changes.map(({ itemId, set }) => [itemId, set]));
  const reopenable = seen.filter(
    ({ id, state }) => state === 'done' && mayReopen(setOf.get(id) ?? {}),
  );
  const asksLeads = sets.some((set) => readsLeads(context, permissions, set));
  const projects = await holdManyProjects(
    transaction,
    context,
    [
      ...seen.map((item) => item.project_id),
      ...(asksLeads
        ? await projectsWaitingOn(
            transaction,
            reopenable.map(({ id }) => id),
          )
        : []),
    ],
    sets.some(({ after }) => after !== undefined)
      ? 'no key update'
      : asksLeads
        ? 'share'
        : 'key share',
  );
  // Under the workspace's row no item is moved or made, so a branch read here is the branch that is locked.
  const branches = await branchesUnder(
    transaction,
    moving.map(({ itemId }) => itemId),
  );
  const held = await transaction
    .selectFrom(liveItems())
    .select(HELD_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .where(
      'id',
      'in',
      known([
        ...ids,
        ...branches.map(({ id }) => id),
        ...moving.map(({ set }) => set.parentId),
        ...reopenable.map((item) => item.parent_id),
      ]),
    )
    .orderBy('depth', 'desc')
    .orderBy('id')
    .forUpdate()
    .execute();
  const named = new Set(ids);
  const items = new Map(held.filter(({ id }) => named.has(id)).map((item) => [item.id, item]));
  const projectIds = known([...items.values()].map((item) => item.project_id)).filter((id) =>
    projects.has(id),
  );
  const shapes = await shapesOf(transaction, projectIds);
  const turning = turningOf(items, changes, shapes);
  await holdLinks(transaction, turning);
  const labels = await holdLabels(
    transaction,
    projectIds,
    known(sets.flatMap(({ labelIds }) => labelIds ?? [])),
  );
  const fields = await holdFields(transaction, projectIds, given, people);
  const cards = await cardsIn(transaction, items, changes, shapes);
  const world = worldOf([...(await branchesUnder(transaction, turning.finishing)), ...held]);
  return {
    context,
    permissions,
    items,
    held,
    projects,
    shapes,
    people,
    blockers: await blockersOf(transaction, turning.finishing),
    dependants: await dependantsOf(transaction, turning.reopening),
    worn: await labelsWornBy(
      transaction,
      changes.filter(({ set }) => set.labelIds !== undefined).map(({ itemId }) => itemId),
    ),
    labels,
    values: await valuesHeldBy(
      transaction,
      changes.filter(({ set }) => set.fieldValues !== undefined).map(({ itemId }) => itemId),
    ),
    fields,
    world,
    orders: await ordersFor(transaction, items, changes),
    waits: await waitsFor(
      transaction,
      context,
      world,
      moving.some(({ set }) => set.parentId !== null),
    ),
    cards,
  };
};
