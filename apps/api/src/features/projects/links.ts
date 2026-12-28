/**
 * Links between items (plan G2, design §6.12, §6.29): one item blocks another, or two are related, across projects within a
 * workspace and never across workspaces. One link per pair of items whatever the kind and the direction; never to itself; a
 * `blocks` link never between an item and its own ancestor or descendant, and never closing a cycle in the **wait graph**: the
 * `blocks` edges plus an implicit edge from every child to its parent (a parent waits for its children, §6.11).
 *
 * **The lock order** (`lock-order.ts`): a link's write takes the workspace's row first, which serialises every check of the wait
 * graph (two links written at once over four items could otherwise each see no cycle and close one together) and every count of
 * the limits; then the one or two projects of its items, by id, held for share, so neither is archived or deleted under it;
 * then its two items for key share, deepest first and then by id; the link's own row last, by the statement that writes it.
 *
 * **Who.** Any member who sees both items makes a link, and removes a related one; a `blocks` link, whatever its ends' states,
 * is removed only by the lead of each project it joins (its one project's lead when both ends are in it) or whoever holds
 * `projects.override-block` (`deleteLink`, D-378).
 *
 * **The walk** is one recursive statement that carries only the node's id and de-duplicates with `UNION`, so each item is visited
 * once whatever the number of paths to it, bounded by `WAIT_GRAPH_VISIT_MAX`: a graph that reaches the bound is refused
 * `WAIT_GRAPH_TOO_LARGE` rather than walked long under the workspace's row. The path a `LINK_CYCLE` names is rebuilt only when a
 * cycle is found, by a second bounded walk that keeps each node's predecessor.
 */
import { Value } from '@sinclair/typebox/value';
import {
  LINK_CYCLE_PATH_MAX,
  Uuid,
  WAIT_GRAPH_VISIT_MAX,
  WORK_ITEM_LINKS_PER_ITEM_MAX,
  WORK_ITEM_LINKS_PER_WORKSPACE_MAX,
  itemKeyOf,
  messageId as newId,
  type CreateWorkItemLinkRequest,
  type LinkedItem,
  type NamedItem,
  type WorkItemLink,
  type WorkItemLinkEntry,
  type WorkItemLinks,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { PROJECTS_OVERRIDE_BLOCK, leadRequired } from './blocking';
import { dayOf } from './dates';
import { invalid, itemNotFound, requireItemId, requireWriter } from './item-row';
import { liveItems, notInTrash } from './live-items';
import { holdProjects, lockWorkspace, type HeldProjects } from './lock-order';
import type { ProjectsTx } from './schema';
import { projectArchived } from './write-rule';

const linkNotFound = (): AppError =>
  new AppError({ code: 'LINK_NOT_FOUND', message: 'Link not found.' });

/** An item as a link's write reads it: where it is, how deep, and whether it is done. */
interface LinkEnd {
  readonly id: string;
  readonly project_id: string | null;
  readonly parent_id: string | null;
  readonly depth: number;
  readonly state: 'open' | 'done';
}

interface LinkRow {
  readonly id: string;
  readonly kind: 'blocks' | 'relates';
  readonly source_id: string;
  readonly target_id: string;
}

const toLink = (row: LinkRow): WorkItemLink => ({
  id: row.id,
  kind: row.kind,
  sourceId: row.source_id,
  targetId: row.target_id,
});

const LINK_COLUMNS = ['id', 'kind', 'source_id', 'target_id'] as const;

/** The items a request names, of this workspace: one missing is not found, as one that never was. */
const endsOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ids: readonly string[],
  lock: boolean,
): Promise<ReadonlyMap<string, LinkEnd>> => {
  let statement = transaction
    .selectFrom(liveItems())
    .select(['id', 'project_id', 'parent_id', 'depth', 'state'])
    .where('workspace_id', '=', context.workspaceId)
    .where('id', 'in', ids)
    .orderBy('depth', 'desc')
    .orderBy('id');
  if (lock) statement = statement.forKeyShare();
  const rows = await statement.execute();
  if (rows.length !== new Set(ids).size) throw itemNotFound();
  return new Map(rows.map((row) => [row.id, row]));
};

/**
 * The projects of a link's items, held for share by id (`lock-order.ts`, level 2), so a link is never written into a project
 * archived or deleted at the same moment; an archived one refuses the link (D-371: nothing of an archived project changes).
 * Each project's lead by id, read under the same hold, so no change of lead lands between the read and the write.
 */
const holdProjectsOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ends: Iterable<LinkEnd>,
): Promise<HeldProjects> => {
  const held = await holdProjects(
    transaction,
    context,
    [...ends].map((end) => end.project_id),
  );
  if ([...held.values()].some((project) => project.archived)) throw projectArchived();
  return held;
};

/** The items above one: its parent and its parent's parent, at most `WORK_ITEM_DEPTH_MAX - 1`. */
const ancestorsOf = async (transaction: ProjectsTx, end: LinkEnd): Promise<readonly string[]> => {
  if (end.parent_id === null) return [];
  const parent = await transaction
    .selectFrom(liveItems())
    .select('parent_id')
    .where('id', '=', end.parent_id)
    .executeTakeFirst();
  return parent?.parent_id == null ? [end.parent_id] : [end.parent_id, parent.parent_id];
};

/** What a walk of the wait graph found: the goal, or not; or the bound reached before either. */
type Walked = 'found' | 'clear' | 'too_large';

/**
 * Whether `goal` is reached from `start` through the wait graph: `blocks` edges, source to target, and every child to its parent.
 * One statement over node ids alone, de-duplicated by `UNION`, read only as far as the bound.
 */
const walkWaitGraph = async (
  transaction: ProjectsTx,
  start: string,
  goal: string,
): Promise<Walked> => {
  const walked = await transaction
    .withRecursive('reach(id)', (db) =>
      db
        .selectNoFrom((eb) => eb.cast<string>(eb.val(start), 'uuid').as('id'))
        .union((eb) =>
          eb
            .selectFrom('reach')
            // A node's next steps by the index each edge has, its row by its key and its links by `(source_id, kind)`: its
            // parent and the items it blocks, as one set the next round reads (`unnest`), and nothing for an item it has not.
            .innerJoin(liveItems('item'), 'item.id', 'reach.id')
            .leftJoin('work_item_links as link', (join) =>
              join.onRef('link.source_id', '=', 'reach.id').on('link.kind', '=', 'blocks'),
            )
            .select((step) =>
              step
                .fn<string>('unnest', [
                  step.fn('array_append', [
                    step.fn('array_append', [step.lit(null), step.ref('item.parent_id')]),
                    step.ref('link.target_id'),
                  ]),
                ])
                .as('id'),
            ),
        ),
    )
    .selectFrom((db) =>
      db
        .selectFrom('reach')
        .select('reach.id')
        .where('reach.id', 'is not', null)
        .limit(WAIT_GRAPH_VISIT_MAX + 1)
        .as('bounded'),
    )
    .select((eb) => [
      eb.fn.countAll<string>().as('visited'),
      eb.fn<boolean | null>('bool_or', [eb('bounded.id', '=', goal)]).as('found'),
    ])
    .executeTakeFirstOrThrow();
  if (walked.found === true) return 'found';
  return Number(walked.visited) > WAIT_GRAPH_VISIT_MAX ? 'too_large' : 'clear';
};

/**
 * The path from `start` round to `goal`, rebuilt only once a walk found one: breadth first, a layer two statements, keeping each
 * node's predecessor, bounded as the walk is. The ids, `start` first and `goal` last.
 */
const pathOf = async (
  transaction: ProjectsTx,
  start: string,
  goal: string,
): Promise<readonly string[]> => {
  const before = new Map<string, string | null>([[start, null]]);
  let frontier = [start];
  while (frontier.length > 0 && !before.has(goal) && before.size <= WAIT_GRAPH_VISIT_MAX) {
    const blocked = await transaction
      .selectFrom('work_item_links')
      .select(['work_item_links.source_id as from', 'work_item_links.target_id as to'])
      .where('work_item_links.kind', '=', 'blocks')
      .where('work_item_links.source_id', 'in', frontier)
      .where((where) => notInTrash(where.ref('work_item_links.target_id')))
      .execute();
    const parents = await transaction
      .selectFrom(liveItems())
      .select(['id as from', 'parent_id as to'])
      .where('id', 'in', frontier)
      .where('parent_id', 'is not', null)
      .execute();
    const next: string[] = [];
    // In id order, so the path named is the same however the rows came back.
    for (const { from, to } of [...blocked, ...parents].toSorted((a, b) =>
      (a.to ?? '') < (b.to ?? '') ? -1 : 1,
    )) {
      if (to === null || before.has(to)) continue;
      before.set(to, from);
      next.push(to);
    }
    frontier = next;
  }
  const path: string[] = [];
  for (let at: string | null = goal; at !== null && path.length <= WAIT_GRAPH_VISIT_MAX;) {
    path.unshift(at);
    at = before.get(at) ?? null;
  }
  return path;
};

/** Items named by key and title, in the order of `ids`. */
export const namedItems = async (
  transaction: ProjectsTx,
  ids: readonly string[],
): Promise<readonly NamedItem[]> => {
  if (ids.length === 0) return [];
  const rows = await transaction
    .selectFrom(liveItems())
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .select(['work_items.id', 'work_items.title', 'work_items.number', 'projects.key'])
    .where('work_items.id', 'in', ids)
    .execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row === undefined
      ? []
      : [
          {
            id,
            key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
            title: row.title,
          },
        ];
  });
};

export const waitGraphTooLarge = (): AppError =>
  new AppError({
    code: 'WAIT_GRAPH_TOO_LARGE',
    message: 'Too many dependencies to check: remove some first.',
  });

/**
 * Refuses an edge from `from` to `to` that would close a cycle: `to` already reaches `from`. The path named runs from `to` round
 * to `from`, at most `LINK_CYCLE_PATH_MAX` items.
 */
export const requireNoCycle = async (
  transaction: ProjectsTx,
  from: string,
  to: string,
): Promise<void> => {
  const walked = await walkWaitGraph(transaction, to, from);
  if (walked === 'clear') return;
  if (walked === 'too_large') throw waitGraphTooLarge();
  const path = await namedItems(
    transaction,
    (await pathOf(transaction, to, from)).slice(0, LINK_CYCLE_PATH_MAX),
  );
  throw linkCycle(path);
};

export const linkCycle = (path: readonly NamedItem[]): AppError =>
  new AppError({
    code: 'LINK_CYCLE',
    message: 'This link would close a circle of items waiting on each other.',
    details: { path: [...path] },
  });

/** How many links an item has, both directions and kinds. */
const linksOfItem = async (transaction: ProjectsTx, itemId: string): Promise<number> => {
  const counted = await transaction
    .selectFrom('work_item_links')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where((where) => where.or([where('source_id', '=', itemId), where('target_id', '=', itemId)]))
    .executeTakeFirstOrThrow();
  return Number(counted.count);
};

const linksLimit = (message: string): AppError => new AppError({ code: 'LINKS_LIMIT', message });

/**
 * Whether the workspace may hold `adding` more links, its hundred thousand counted under the workspace's row the caller already
 * holds (`lockWorkspace`): a link's write, or a project made from a template that has links.
 */
export const requireWorkspaceLinksRoom = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  adding: number,
): Promise<void> => {
  const counted = await transaction
    .selectFrom('work_item_links')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  if (Number(counted.count) + adding > WORK_ITEM_LINKS_PER_WORKSPACE_MAX)
    throw linksLimit('This workspace has as many links as it may: remove some first.');
};

/** The limits, counted under the workspace's row the write already holds: an item's fifty, the workspace's hundred thousand. */
const requireRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ends: readonly string[],
): Promise<void> => {
  for (const end of ends) {
    if ((await linksOfItem(transaction, end)) >= WORK_ITEM_LINKS_PER_ITEM_MAX)
      throw linksLimit(
        `An item has at most ${String(WORK_ITEM_LINKS_PER_ITEM_MAX)} links: remove one first.`,
      );
  }
  await requireWorkspaceLinksRoom(transaction, context, 1);
};

/** What the trail says of a link: on the item the request named, the other end, the kind, and which end the item is. */
const linkAudit = (
  context: WorkspaceContext,
  action: 'work_item.link_added' | 'work_item.link_removed',
  itemId: string,
  link: LinkRow,
): Parameters<typeof recordAudit>[2] => ({
  workspaceId: context.workspaceId,
  actorUserId: context.userId,
  action,
  targetType: 'work_item',
  targetId: itemId,
  metadata: {
    linkId: link.id,
    kind: link.kind,
    role: link.source_id === itemId ? 'source' : 'target',
    other: link.source_id === itemId ? link.target_id : link.source_id,
  },
});

/** The link as stored: `blocked_by` is the other blocking this; a related pair is stored the smaller id first. */
const storedAs = (
  itemId: string,
  input: CreateWorkItemLinkRequest,
): Pick<LinkRow, 'kind' | 'source_id' | 'target_id'> => {
  if (input.kind === 'blocks')
    return { kind: 'blocks', source_id: itemId, target_id: input.otherId };
  if (input.kind === 'blocked_by')
    return { kind: 'blocks', source_id: input.otherId, target_id: itemId };
  const [first, second] = [itemId, input.otherId].toSorted();
  return { kind: 'relates', source_id: first ?? itemId, target_id: second ?? input.otherId };
};

/** A link from `itemId` to `input.otherId`, in the lock order above; `201` with the link. */
export const createLink = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  input: CreateWorkItemLinkRequest,
): Promise<WorkItemLink> => {
  requireItemId(itemId);
  requireWriter(context);
  if (input.otherId === itemId) throw invalid('otherId', 'An item cannot be linked to itself.');
  await lockWorkspace(transaction, context);
  // Under the workspace's row no item moves between projects (a move takes it first), so the projects read here are theirs.
  const seen = await endsOf(transaction, context, [itemId, input.otherId], false);
  await holdProjectsOf(transaction, context, seen.values());
  const ends = await endsOf(transaction, context, [itemId, input.otherId], true);
  const existing = await transaction
    .selectFrom('work_item_links')
    .select(LINK_COLUMNS)
    .where((where) =>
      where.or([
        where.and([where('source_id', '=', itemId), where('target_id', '=', input.otherId)]),
        where.and([where('source_id', '=', input.otherId), where('target_id', '=', itemId)]),
      ]),
    )
    .executeTakeFirst();
  if (existing !== undefined)
    throw new AppError({
      code: 'LINK_EXISTS',
      message: 'These two items are already linked.',
      details: { link: toLink(existing) },
    });
  const stored = storedAs(itemId, input);
  if (stored.kind === 'blocks') {
    const source = ends.get(stored.source_id);
    const target = ends.get(stored.target_id);
    if (source === undefined || target === undefined) throw itemNotFound();
    // A parent waits for its children already (§6.11): such a link is redundant or a deadlock.
    if (
      (await ancestorsOf(transaction, source)).includes(target.id) ||
      (await ancestorsOf(transaction, target)).includes(source.id)
    )
      throw invalid(
        'otherId',
        'An item cannot block, or be blocked by, an item it is under or holds.',
      );
  }
  await requireRoom(transaction, context, [itemId, input.otherId]);
  if (stored.kind === 'blocks')
    await requireNoCycle(transaction, stored.source_id, stored.target_id);
  const row = await transaction
    .insertInto('work_item_links')
    .values({
      id: newId(clock.now()),
      workspace_id: context.workspaceId,
      ...stored,
      created_by: context.userId,
    })
    .returning(LINK_COLUMNS)
    .executeTakeFirstOrThrow();
  await recordAudit(transaction, clock, linkAudit(context, 'work_item.link_added', itemId, row));
  return toLink(row);
};

/**
 * A link's two ends, of this workspace, or not found: what the route checks the write rule against before anything else, and
 * what the delete locks.
 */
export const linkEnds = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  linkId: string,
): Promise<LinkRow | undefined> => {
  if (!Value.Check(Uuid, linkId)) return undefined;
  return await transaction
    .selectFrom('work_item_links')
    .select(LINK_COLUMNS)
    .where('id', '=', linkId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
};

/**
 * Whether the caller may remove a `blocks` link: whoever holds `projects.override-block`, or the lead of every
 * project the link joins (one, when both ends are in it). An end in no project, or in a project with no lead, has nobody to
 * lead it, so only the permission passes, as an override of such an item does (D-378).
 */
const mayRemoveBlocking = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  ends: Iterable<LinkEnd>,
  held: HeldProjects,
): boolean =>
  permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK) ||
  [...ends].every(
    (end) => end.project_id !== null && held.get(end.project_id)?.leadId === context.userId,
  );

/**
 * Removes a link, recorded on the link's source. Any `blocks` link, whatever its ends' states and wherever they are, is the say
 * of `mayRemoveBlocking` (D-378, amended 2026-12-05 and in P0.3c): else any member could take it away and finish the dependant
 * over the lead the override is for, or, with a done end, remove it, reopen the blocker and finish the dependant. A related link
 * is any member's who sees both items (design §6.12); a refusal is `403 BLOCKING_LEAD_REQUIRED`, `act: unlink`. The ends are
 * read under the items' key share, as the finish's check reads them.
 */
export const deleteLink = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  linkId: string,
): Promise<void> => {
  requireWriter(context);
  await lockWorkspace(transaction, context);
  const link = await linkEnds(transaction, context, linkId);
  if (link === undefined) throw linkNotFound();
  const seen = await endsOf(transaction, context, [link.source_id, link.target_id], false);
  const projects = await holdProjectsOf(transaction, context, seen.values());
  const ends = await endsOf(transaction, context, [link.source_id, link.target_id], true);
  const both = [...ends.values()];
  // Whatever its ends' states and wherever they are: with a done end it could be removed and the blocker reopened free, and the
  // dependant finished over its lead (D-378, 2026-12-05, inside one project too since P0.3c).
  if (link.kind === 'blocks' && !mayRemoveBlocking(context, permissions, both, projects))
    throw leadRequired(
      'unlink',
      both.some((end) => end.project_id === null || projects.get(end.project_id)?.leadId == null),
    );
  const gone = await transaction
    .deleteFrom('work_item_links')
    .where('id', '=', link.id)
    .executeTakeFirst();
  if (Number(gone.numDeletedRows) === 0) throw linkNotFound();
  await recordAudit(
    transaction,
    clock,
    linkAudit(context, 'work_item.link_removed', link.source_id, link),
  );
};

/** An item at a link's far end, as `LinkedItem` names it. */
interface LinkedRow {
  readonly id: string;
  readonly title: string;
  readonly state: 'open' | 'done';
  readonly starts_on: Date | null;
  readonly due_on: Date | null;
  readonly number: number | null;
  readonly project_id: string | null;
  readonly key: string | null;
  readonly name: string | null;
  readonly archived_at: Date | null;
}

const toLinkedItem = (row: LinkedRow): LinkedItem => ({
  id: row.id,
  key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
  title: row.title,
  state: row.state,
  startsOn: dayOf(row.starts_on),
  dueOn: dayOf(row.due_on),
  projectId: row.project_id,
  projectName: row.name,
  archived: row.archived_at !== null,
});

/** The far items of links, read in one statement with their projects. */
export const linkedItemsOf = async (
  transaction: ProjectsTx,
  ids: readonly string[],
): Promise<readonly LinkedItem[]> => {
  if (ids.length === 0) return [];
  const rows = await transaction
    .selectFrom(liveItems())
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .select([
      'work_items.id',
      'work_items.title',
      'work_items.state',
      'work_items.starts_on',
      'work_items.due_on',
      'work_items.number',
      'work_items.project_id',
      'projects.key',
      'projects.name',
      'projects.archived_at',
    ])
    .where('work_items.id', 'in', ids)
    .orderBy('work_items.id')
    .execute();
  return rows.map(toLinkedItem);
};

/** By the other item's due day, the undated last, then its id. */
const byDue = (a: WorkItemLinkEntry, b: WorkItemLinkEntry): number => {
  const left = a.item.dueOn;
  const right = b.item.dueOn;
  if (left !== right) {
    if (left === null) return 1;
    if (right === null) return -1;
    return left < right ? -1 : 1;
  }
  return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0;
};

/** An item's Dependencies (design §6.29): what it blocks, what blocks it, and what it is related to. Two statements. */
export const linksOfItemRead = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<WorkItemLinks> => {
  requireItemId(itemId);
  await endsOf(transaction, context, [itemId], false);
  const rows = await transaction
    .selectFrom('work_item_links')
    .select(LINK_COLUMNS)
    .where((where) => where.or([where('source_id', '=', itemId), where('target_id', '=', itemId)]))
    .execute();
  const others = rows.map((row) => (row.source_id === itemId ? row.target_id : row.source_id));
  const items = new Map((await linkedItemsOf(transaction, others)).map((item) => [item.id, item]));
  const entries = (keep: (row: LinkRow) => boolean): WorkItemLinkEntry[] =>
    rows
      .filter(keep)
      .flatMap((row) => {
        const item = items.get(row.source_id === itemId ? row.target_id : row.source_id);
        return item === undefined ? [] : [{ linkId: row.id, item }];
      })
      .toSorted(byDue);
  return {
    itemId,
    blocks: entries((row) => row.kind === 'blocks' && row.source_id === itemId),
    blockedBy: entries((row) => row.kind === 'blocks' && row.target_id === itemId),
    related: entries((row) => row.kind === 'relates'),
  };
};
