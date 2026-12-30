/**
 * The keyset lists of work items (D-364): a workspace's items newest first, or in due order for My work and the calendar, each
 * filter narrowing the last; and one item by its id. A project's own views read its snapshot instead (D-366, design §6.25).
 */
import type { Expression, SqlBool } from '@purlay/db';
import {
  isIsoDate,
  parseItemKey,
  type WorkItem,
  type WorkItemPage,
  type WorkItemQuery,
} from '@purlay/types';
import { limitOf } from '../../platform/pagination';
import { blockedOf, openBlockerTest } from './blocked';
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
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';

/** Where a page in due order goes on from: the day (`null` for an undated item) and the id of the last item of the one before. */
const dueCursorOf = (after: string): { readonly day: string | null; readonly id: string } => {
  const [day = '', id = ''] = after.split('.');
  if (day !== 'none' && !isIsoDate(day)) throw invalid('after', 'Not a cursor this list gave.');
  return { day: day === 'none' ? null : day, id };
};

/** An instant with its offset, its parts taken apart: the day, the hour, the minute, the second, the offset's hours and minutes. */
const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/;
/** The widest offset any place keeps, in minutes (Kiribati's `+14:00`); a wider one is no zone, only a mistake. */
const OFFSET_MINUTES_MAX = 14 * 60;

/**
 * `completed_from` as the statement takes it, refused unless it names a moment: the contract's `date-time` is a pattern, which
 * lets `2026-02-30T…`, an hour of 24 or an offset of `+25:00` through, and a moment PostgreSQL cannot read (the year 0000, which
 * `isIsoDate` refuses) would fail the statement instead of the request. Handed to the database as written, so a fraction
 * finer than a millisecond is kept.
 */
const completedFromOf = (value: string): string => {
  const parts = INSTANT.exec(value);
  const [, day = '', hour = '', minute = '', second = '', offsetHour = '0', offsetMinute = '0'] =
    parts ?? [];
  const named =
    parts !== null &&
    isIsoDate(day) &&
    Number(hour) <= 23 &&
    Number(minute) <= 59 &&
    Number(second) <= 59 &&
    Number(offsetMinute) <= 59 &&
    Number(offsetHour) * 60 + Number(offsetMinute) <= OFFSET_MINUTES_MAX;
  if (!named) throw invalid('completed_from', 'Not a moment: a day, a time and its offset.');
  return value;
};

/** What a list of the caller's own holds beside its request's filters: nothing a request to the plain list may ask. */
interface Narrowing {
  /** No container (a stage), as the sidebar's count of the caller's work leaves them out (My work, D-386). */
  readonly onlyWork?: boolean;
  /** One condition more on the item: whose it is (`my-work-lists.ts`, D-532). */
  readonly also?: Expression<SqlBool>;
}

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
  { onlyWork = false, also }: Narrowing = {},
): Promise<WorkItemPage> => {
  const inDueOrder = query.order === 'due';
  if (inDueOrder && query.before !== undefined)
    throw invalid('before', 'A list in due order goes on from `after`.');
  if (!inDueOrder && query.after !== undefined)
    throw invalid('after', 'Only a list in due order goes on from `after`.');
  const limit = limitOf(query);
  let statement = executor
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .limit(limit + 1);
  statement = statement.where((where) => also ?? where.lit(true));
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
  if (onlyWork)
    statement = statement.where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('project_types')
            .select('project_types.id')
            .whereRef('project_types.id', '=', 'work_items.type_id')
            .where('project_types.contains', '=', true),
        ),
      ),
    );
  // Blocked: open, with an open blocker (plan G2, design §6.12): any item, a stage too (`blocked.ts`).
  if (query.blocked === true) {
    const hasOpenBlocker = await openBlockerTest(executor);
    statement = statement
      .where('state', '=', 'open')
      .where((where) => hasOpenBlocker(where.ref('work_items.id')));
  }
  if (query.due_from !== undefined)
    statement = statement.where((where) =>
      where('due_on', '>=', where.cast<Date>(where.val(query.due_from), 'date')),
    );
  if (query.due_to !== undefined)
    statement = statement.where((where) =>
      where('due_on', '<=', where.cast<Date>(where.val(query.due_to), 'date')),
    );
  // Only done work has a moment it was done (`completed_at`, cleared when it reopens): open work never matches.
  if (query.completed_from !== undefined) {
    const from = completedFromOf(query.completed_from);
    statement = statement.where((where) =>
      where('completed_at', '>=', where.cast<Date>(where.val(from), 'timestamptz')),
    );
  }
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
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (row === undefined) throw itemNotFound();
  return toWorkItem(row);
};
