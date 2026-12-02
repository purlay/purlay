/**
 * What a number on the dashboard counts (G0b, design v1.5 §3 "Drill list"): the open tasks of projects in use behind a heat
 * cell, the overdue and no-date tiles, a status, or a person's overdue items, a page at a time. The same tasks the dashboard
 * counted (`dashboard.ts`), so a list is as long as the number clicked.
 *
 * In one order whatever the kind: by due day, the undated last, then by id; so the longest late come first in an overdue list.
 * The cursor is the last row's day (`-` for none) and id.
 */
import {
  DASHBOARD_ITEMS_PAGE_MAX,
  type DashboardItem,
  type DashboardItemPage,
  type DashboardItemsQuery,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { kindsOf, membersAmong } from './dashboard';
import { dayOf } from './dates';
import type { ProjectsDb } from './schema';

/** The day an undated task sorts as: after every real one. */
const UNDATED = '9999-12-31';

const refused = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

/** The value a kind needs, which must be given with it and with no other. */
const NEEDS: Readonly<Record<DashboardItemsQuery['kind'], 'status' | 'due' | 'person' | null>> = {
  overdue: null,
  no_due: null,
  status: 'status',
  due: 'due',
  person: 'person',
};

export const dashboardItemsOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  query: DashboardItemsQuery,
): Promise<DashboardItemPage> => {
  const needed = NEEDS[query.kind];
  for (const field of ['status', 'due', 'person'] as const) {
    if (field === needed && query[field] === undefined)
      throw refused(field, `Needed with ${query.kind}.`);
    if (field !== needed && query[field] !== undefined) throw refused(field, `Only with ${field}.`);
  }
  const limit = query.limit ?? DASHBOARD_ITEMS_PAGE_MAX;

  const statuses = await executor
    .selectFrom('project_statuses')
    .innerJoin('projects', 'projects.id', 'project_statuses.project_id')
    .select([
      'project_statuses.id',
      'project_statuses.project_id as projectId',
      'project_statuses.position',
      'project_statuses.category',
    ])
    .where('projects.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .execute();
  const kindOf = kindsOf(statuses);

  let select = executor
    .selectFrom('work_items')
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
  if (query.kind === 'no_due') select = select.where('work_items.due_on', 'is', null);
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
  }));
  const last = page.at(-1);
  return {
    data,
    nextCursor:
      rows.length > limit && last !== undefined ? `${dayOf(last.dueOn) ?? '-'}_${last.id}` : null,
    people: await membersAmong(executor, context, [
      ...new Set(data.flatMap((item) => (item.assigneeId === null ? [] : [item.assigneeId]))),
    ]),
  };
};
