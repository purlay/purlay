/**
 * The keyset lists of work items (D-364): a workspace's items newest first, or in due order for My work and the calendar, each
 * filter narrowing the last; and one item by its id. A project's own views read its snapshot instead (D-366, design §6.25).
 */
import {
  isIsoDate,
  itemKeyOf,
  parseItemKey,
  type BlockedBy,
  type WorkItem,
  type WorkItemPage,
  type WorkItemQuery,
} from '@purlay/types';
import { limitOf } from '../../platform/pagination';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import {
  ITEM_COLUMNS,
  invalid,
  itemNotFound,
  requireItemId,
  toWorkItem,
  type ItemRow,
} from './item-row';
import type { ProjectsDb } from './schema';

/** Where a page in due order goes on from: the day (`null` for an undated item) and the id of the last item of the one before. */
const dueCursorOf = (after: string): { readonly day: string | null; readonly id: string } => {
  const [day = '', id = ''] = after.split('.');
  if (day !== 'none' && !isIsoDate(day)) throw invalid('after', 'Not a cursor this list gave.');
  return { day: day === 'none' ? null : day, id };
};

/**
 * The workspace's items, narrowed by the filters given. Newest first, from the one before `query.before`; or in due order, by due
 * day and then id with the undated last, from the one after `query.after`. That cursor carries the day and the id, since the id
 * alone does not say where in that order the last page ended. Days are compared as text cast to a `DATE`, never as an instant,
 * so no zone moves them.
 */
export const workItemPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  query: WorkItemQuery,
): Promise<WorkItemPage> => {
  const inDueOrder = query.order === 'due';
  if (inDueOrder && query.before !== undefined)
    throw invalid('before', 'A list in due order goes on from `after`.');
  if (!inDueOrder && query.after !== undefined)
    throw invalid('after', 'Only a list in due order goes on from `after`.');
  const limit = limitOf(query);
  let statement = executor
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .limit(limit + 1);
  const named = query.key === undefined ? null : parseItemKey(query.key);
  // An item's key names its project as `project` does, so an archived project's item is found by it, as by its id.
  if (named !== null)
    statement = statement
      .where('number', '=', named.number)
      .where('project_id', '=', (where) =>
        where
          .selectFrom('projects')
          .select('projects.id')
          .where('projects.workspace_id', '=', context.workspaceId)
          .where('projects.key', '=', named.projectKey),
      );
  if (query.project === 'none') statement = statement.where('project_id', 'is', null);
  else if (query.project !== undefined)
    statement = statement.where('project_id', '=', query.project);
  // An archived project's items drop out of every list that does not name it, as they drop out of every count (design §6.4).
  // In the query and not after it, so a page is as long as it says.
  else if (named === null)
    statement = statement.where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('projects')
            .select('projects.id')
            .whereRef('projects.id', '=', 'work_items.project_id')
            .where('projects.archived_at', 'is not', null),
        ),
      ),
    );
  if (query.state !== undefined) statement = statement.where('state', '=', query.state);
  if (query.status !== undefined) statement = statement.where('status_id', '=', query.status);
  if (query.priority !== undefined) statement = statement.where('priority', '=', query.priority);
  if (query.assignee !== undefined)
    statement = statement.where(
      'assignee_id',
      '=',
      query.assignee === 'me' ? context.userId : query.assignee,
    );
  if (query.parent !== undefined) statement = statement.where('parent_id', '=', query.parent);
  // Blocked: open, with an open blocker (plan G2, design §6.12), by the links' `(target_id, kind)` index.
  if (query.blocked === true)
    statement = statement
      .where('state', '=', 'open')
      .where((where) =>
        where.exists(
          where
            .selectFrom('work_item_links')
            .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
            .select('work_item_links.id')
            .whereRef('work_item_links.target_id', '=', 'work_items.id')
            .where('work_item_links.kind', '=', 'blocks')
            .where('blocker.state', '=', 'open'),
        ),
      );
  if (query.due_from !== undefined)
    statement = statement.where((where) =>
      where('due_on', '>=', where.cast<Date>(where.val(query.due_from), 'date')),
    );
  if (query.due_to !== undefined)
    statement = statement.where((where) =>
      where('due_on', '<=', where.cast<Date>(where.val(query.due_to), 'date')),
    );
  if (inDueOrder) {
    statement = statement
      .orderBy('due_on', (order) => order.asc().nullsLast())
      .orderBy('id', 'asc');
    if (query.after !== undefined) {
      const { day, id } = dueCursorOf(query.after);
      // A row compared with an undated one is unknown, not after it: the undated rows are a branch of their own.
      statement =
        day === null
          ? statement.where('due_on', 'is', null).where('id', '>', id)
          : statement.where((where) =>
              where.or([
                where('due_on', '>', where.cast<Date>(where.val(day), 'date')),
                where.and([
                  where('due_on', '=', where.cast<Date>(where.val(day), 'date')),
                  where('id', '>', id),
                ]),
                where('due_on', 'is', null),
              ]),
            );
    }
  } else {
    statement = statement.orderBy('id', 'desc');
    if (query.before !== undefined) statement = statement.where('id', '<', query.before);
  }
  const rows = await statement.execute();
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const cursorOf = (item: ItemRow): string =>
    inDueOrder ? `${dayOf(item.due_on) ?? 'none'}.${item.id}` : item.id;
  return {
    data: page.map(toWorkItem),
    nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null,
    blocked: await blockedOf(
      executor,
      page.filter((item) => item.state === 'open').map((item) => item.id),
    ),
  };
};

/**
 * Why each of a page's open items is blocked (plan G2, design §6.29): its open blockers' count and the first by due day (the
 * undated last, then by id), in one statement over the page's ids, never one a row. An item with no open blocker is not named.
 */
const blockedOf = async (
  executor: ProjectsDb,
  ids: readonly string[],
): Promise<Record<string, BlockedBy>> => {
  if (ids.length === 0) return {};
  const rows = await executor
    .selectFrom('work_item_links')
    .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
    .leftJoin('projects', 'projects.id', 'blocker.project_id')
    .select([
      'work_item_links.target_id',
      'blocker.id',
      'blocker.title',
      'blocker.number',
      'projects.key',
    ])
    .where('work_item_links.target_id', 'in', ids)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocker.state', '=', 'open')
    .orderBy('work_item_links.target_id')
    .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
    .orderBy('blocker.id')
    .execute();
  const blocked: Record<string, BlockedBy> = {};
  for (const row of rows) {
    const held = blocked[row.target_id];
    blocked[row.target_id] =
      held === undefined
        ? {
            count: 1,
            first: {
              id: row.id,
              key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
              title: row.title,
            },
          }
        : { ...held, count: held.count + 1 };
  }
  return blocked;
};

/**
 * One item of the workspace, by its id (design §6.6): as the list and a change answer it. Named by its id, an archived project's
 * item is read as any other. One of another workspace, or an id that is no UUID, is not found, as one that never was.
 */
export const workItemOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
): Promise<WorkItem> => {
  requireItemId(itemId);
  const row = await executor
    .selectFrom('work_items')
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (row === undefined) throw itemNotFound();
  return toWorkItem(row);
};
