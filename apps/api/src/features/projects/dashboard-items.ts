/**
 * What a number on the dashboard counts (G0b, design v1.5 §3 "Drill list"; v1.7 §2): the open tasks of projects in use behind a
 * heat cell, the overdue and no-date tiles, a status, a person's overdue items, the hero's "Due in the next 7 days", Blocked
 * work (with each task's blockers), and the tasks its "Finished, last 7 days" counts, a page at a time. The same tasks the dashboard counted (`dashboard.ts`), with the
 * same predicates, so a list is as long as the number clicked.
 *
 * Open tasks come in one order whatever the kind: by due day, the undated last, then by id; so the longest late come first in an
 * overdue list. Finished tasks come newest day first (the viewer's day, which the row says), then by id. The cursor is the last
 * row's day (`-` for none) and id: a day and an id are exact, where a moment read back through JavaScript would lose its
 * microseconds and skip or repeat a row.
 */
import {
  DASHBOARD_ITEMS_PAGE_MAX,
  DASHBOARD_WEEK_DAYS,
  addDays,
  dashboardWindow,
  isTimeZone,
  type DashboardItem,
  type DashboardItemPage,
  type DashboardItemsQuery,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { blockedOf, openBlockerTest } from './blocked';
import { kindsOf, membersAmong } from './dashboard';
import { dayOf } from './dates';
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';

/** The day an undated task sorts as: after every real one. */
const UNDATED = '9999-12-31';
/** The pattern a day is written in, read in the database so the driver's own zone never takes part (as `dashboard.ts`). */
const DAY_FORMAT = 'YYYY-MM-DD';

type ItemField = 'status' | 'due' | 'person' | 'zone';
const FIELDS: readonly ItemField[] = ['status', 'due', 'person', 'zone'];

const refused = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

/** The value a kind needs, which must be given with it and with no other. */
const NEEDS: Readonly<Record<DashboardItemsQuery['kind'], ItemField | null>> = {
  overdue: null,
  no_due: null,
  status: 'status',
  due: 'due',
  person: 'person',
  due7: null,
  finished: 'zone',
  blocked: null,
};

/** The kind each field is given with, as a refusal names it. */
const NEEDS_OF: Readonly<Record<ItemField, string>> = {
  status: 'status',
  due: 'due',
  person: 'person',
  zone: 'finished',
};

export const dashboardItemsOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  query: DashboardItemsQuery,
): Promise<DashboardItemPage> => {
  const needed = NEEDS[query.kind];
  for (const field of FIELDS) {
    if (field === needed && query[field] === undefined)
      throw refused(field, `Needed with ${query.kind}.`);
    if (field !== needed && query[field] !== undefined)
      throw refused(field, `Only with ${NEEDS_OF[field]}.`);
  }
  if (query.zone !== undefined && !isTimeZone(query.zone))
    throw refused('zone', 'A time zone by its IANA name, such as Europe/Istanbul.');
  const limit = query.limit ?? DASHBOARD_ITEMS_PAGE_MAX;

  // A finished task has no open status to tell: its list reads none of them.
  if (query.kind === 'finished')
    return await finishedPage(executor, context, today, query.zone ?? 'UTC', query.after, limit);

  const statuses = await executor
    .selectFrom('project_statuses')
    .innerJoin('projects', 'projects.id', 'project_statuses.project_id')
    .select([
      'project_statuses.id',
      'project_statuses.project_id as projectId',
      'project_statuses.position',
      'project_statuses.category',
      'project_statuses.glyph',
    ])
    .where('projects.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .execute();
  const kindOf = kindsOf(statuses);

  let select = executor
    .selectFrom(liveItems())
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .innerJoin('project_statuses', 'project_statuses.id', 'work_items.status_id')
    .select([
      'work_items.id',
      'work_items.project_id as projectId',
      'projects.key as projectKey',
      'work_items.number',
      'work_items.title',
      'work_items.assignee_id as assigneeId',
      'work_items.status_id as statusId',
      'project_statuses.name as status',
      'work_items.due_on as dueOn',
    ])
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', false)
    .where('work_items.state', '=', 'open');

  if (query.kind === 'overdue' || query.kind === 'person')
    select = select.where((eb) =>
      eb('work_items.due_on', '<', eb.cast<Date>(eb.val(today), 'date')),
    );
  if (query.kind === 'person')
    select =
      query.person === 'none'
        ? select.where('work_items.assignee_id', 'is', null)
        : select.where('work_items.assignee_id', '=', query.person ?? '');
  if (query.kind === 'due7')
    select = select.where((eb) =>
      eb.between(
        'work_items.due_on',
        eb.cast<Date>(eb.val(today), 'date'),
        eb.cast<Date>(eb.val(addDays(today, DASHBOARD_WEEK_DAYS - 1)), 'date'),
      ),
    );
  if (query.kind === 'no_due') select = select.where('work_items.due_on', 'is', null);
  // What Blocked work counts (`dashboard.ts`), by the same definition (`blocked.ts`).
  if (query.kind === 'blocked') {
    const hasOpenBlocker = await openBlockerTest(executor);
    select = select.where((eb) => hasOpenBlocker(eb.ref('work_items.id')));
  }
  if (query.kind === 'due')
    select = select.where((eb) =>
      eb('work_items.due_on', '=', eb.cast<Date>(eb.val(query.due ?? today), 'date')),
    );
  if (query.kind === 'status') {
    const ids = [...kindOf].filter(([, kind]) => kind === query.status).map(([id]) => id);
    if (ids.length === 0) return { data: [], nextCursor: null, people: [] };
    select = select.where('work_items.status_id', 'in', ids);
  }
  if (query.after !== undefined) {
    const [day = '', id = ''] = query.after.split('_');
    const afterDay = day === '-' ? UNDATED : day;
    select = select.where((eb) => {
      const sortDay = eb.fn.coalesce('work_items.due_on', eb.cast<Date>(eb.val(UNDATED), 'date'));
      const at = eb.cast<Date>(eb.val(afterDay), 'date');
      return eb.or([
        eb(sortDay, '>', at),
        eb.and([eb(sortDay, '=', at), eb('work_items.id', '>', id)]),
      ]);
    });
  }
  const rows = await select
    .orderBy((eb) => eb.fn.coalesce('work_items.due_on', eb.cast<Date>(eb.val(UNDATED), 'date')))
    .orderBy('work_items.id')
    .limit(limit + 1)
    .$narrowType<{ projectId: string }>()
    .execute();
  const page = rows.slice(0, limit);
  const data = page.map((row): DashboardItem => ({
    id: row.id,
    projectId: row.projectId,
    key: `${row.projectKey}-${String(row.number ?? 0)}`,
    title: row.title,
    assigneeId: row.assigneeId,
    status: row.status,
    kind: (row.statusId === null ? undefined : kindOf.get(row.statusId)) ?? 'todo',
    dueOn: dayOf(row.dueOn),
    completedOn: null,
  }));
  const last = page.at(-1);
  return {
    data,
    nextCursor:
      rows.length > limit && last !== undefined ? `${dayOf(last.dueOn) ?? '-'}_${last.id}` : null,
    people: await peopleOf(executor, context, data),
    ...(query.kind === 'blocked'
      ? {
          blocked: await blockedOf(
            executor,
            data.map((item) => item.id),
          ),
        }
      : {}),
  };
};

/** The page's assignees who are current members. */
const peopleOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  data: readonly DashboardItem[],
): Promise<DashboardItemPage['people']> =>
  await membersAmong(executor, context, [
    ...new Set(data.flatMap((item) => (item.assigneeId === null ? [] : [item.assigneeId]))),
  ]);

/**
 * The tasks the hero's "Finished, last 7 days" counts (`dashboard.ts`'s `finished` from `window.since`): done, finished from the
 * start of the viewer's day `since` in `zone`, in projects in use; newest day first, then by id.
 */
const finishedPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  zone: string,
  after: string | undefined,
  limit: number,
): Promise<DashboardItemPage> => {
  const { since } = dashboardWindow(today);
  // The day is worked out in a read of its own, so the zone is one parameter and the order and cursor read a column.
  const moments = executor
    .selectFrom(liveItems())
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .innerJoin('project_statuses', 'project_statuses.id', 'work_items.status_id')
    .select((eb) => [
      'work_items.id',
      'work_items.project_id as projectId',
      'projects.key as projectKey',
      'work_items.number',
      'work_items.title',
      'work_items.assignee_id as assigneeId',
      'project_statuses.name as status',
      'work_items.due_on as dueOn',
      eb
        .fn<string>('to_char', [
          eb.fn('timezone', [eb.val(zone), eb.ref('work_items.completed_at')]),
          eb.val(DAY_FORMAT),
        ])
        .as('day'),
    ])
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', false)
    .where('work_items.state', '=', 'done')
    .where((eb) =>
      eb(
        'work_items.completed_at',
        '>=',
        eb.fn<Date>('timezone', [eb.val(zone), eb.cast(eb.val(since), 'timestamp')]),
      ),
    )
    .as('moment');
  let select = executor.selectFrom(moments).selectAll();
  if (after !== undefined) {
    const [day = '', id = ''] = after.split('_');
    select = select.where((eb) =>
      eb.or([
        eb('moment.day', '<', day),
        eb.and([eb('moment.day', '=', day), eb('moment.id', '>', id)]),
      ]),
    );
  }
  const rows = await select
    .orderBy('moment.day', 'desc')
    .orderBy('moment.id')
    .limit(limit + 1)
    .$narrowType<{ projectId: string }>()
    .execute();
  const page = rows.slice(0, limit);
  const data = page.map((row): DashboardItem => ({
    id: row.id,
    projectId: row.projectId,
    key: `${row.projectKey}-${String(row.number ?? 0)}`,
    title: row.title,
    assigneeId: row.assigneeId,
    status: row.status,
    kind: 'todo',
    dueOn: dayOf(row.dueOn),
    completedOn: row.day,
  }));
  const last = page.at(-1);
  return {
    data,
    nextCursor: rows.length > limit && last !== undefined ? `${last.day}_${last.id}` : null,
    people: await peopleOf(executor, context, data),
  };
};
