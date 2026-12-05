/**
 * The Overview's dashboard (G0b, approved design v1.5): per project in use, what the overview's rows do not say — tasks finished
 * and made by the viewer's day over twelve weeks, open tasks due by day over six, those with no date, those by where they stand
 * and those overdue by person, every stage with its work, and the tasks due after their stage. A fixed number of grouped
 * statements, whatever the number of projects; nothing is stored, and health stays the overview's.
 *
 * A moment is put on the viewer's day by their zone, in the database (`timezone(zone, moment)`), so the day boundaries move with summer
 * time as the viewer's do. The answer is laid out in one order (projects by id, days ascending), so the same rows always hash
 * to the same validator.
 */
import { createHash } from 'node:crypto';
import {
  dashboardWindow,
  statusKinds,
  type DashboardProject,
  type DashboardStage,
  type DashboardStatusKind,
  type DayCount,
  type ProjectDashboard,
  type User,
} from '@purlay/types';
import type { AliasableExpression, Expression } from '@purlay/db';
import type { WorkspaceContext } from '../../platform/tenancy';
import manifest from '../../../../../package.json' with { type: 'json' };
import { dayOf } from './dates';
import { shippedTemplateNamed } from './shipped-templates';
import type { ProjectsDb } from './schema';

/** The pattern a day is written in, `YYYY-MM-DD`, read in the database so the driver's own zone never takes part. */
const DAY_FORMAT = 'YYYY-MM-DD';

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every open status's kind (`statusKinds`), each project's statuses read apart. */
export const kindsOf = (
  statuses: readonly {
    readonly id: string;
    readonly projectId: string;
    readonly position: number;
    readonly category: 'open' | 'done';
    readonly glyph: string;
  }[],
): ReadonlyMap<string, DashboardStatusKind> => {
  const byProject = new Map<string, (typeof statuses)[number][]>();
  for (const status of statuses)
    byProject.set(status.projectId, [...(byProject.get(status.projectId) ?? []), status]);
  return new Map([...byProject.values()].flatMap((list) => [...statusKinds(list)]));
};

/** A list of counts by day, in day order. */
const daysOf = (counts: ReadonlyMap<string, number> | undefined): DayCount[] =>
  [...(counts ?? new Map<string, number>())]
    .toSorted(([a], [b]) => byText(a, b))
    .map(([day, count]) => ({ day, count }));

interface Draft {
  readonly projectId: string;
  readonly templateName: string | null;
  readonly key: string;
  readonly finished: Map<string, number>;
  readonly created: Map<string, number>;
  readonly due: Map<string, number>;
  noDue: number;
  readonly status: Record<DashboardStatusKind, number>;
  readonly overdue: Map<string | null, number>;
  readonly stages: DashboardStage[];
  next: DashboardProject['next'];
  lateForStage: DashboardProject['lateForStage'];
  blocked: NonNullable<DashboardProject['blocked']>;
}

/**
 * The dashboard of the workspace's projects in use against the viewer's `today` and `zone`. The caller holds one snapshot of
 * the database (`snapshotOn`), so every count is of the same rows.
 */
export const dashboardOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  zone: string,
): Promise<ProjectDashboard> => {
  const window = dashboardWindow(today);
  const projects = await executor
    .selectFrom('projects')
    .select(['id', 'template_name', 'key'])
    .where('workspace_id', '=', context.workspaceId)
    .where('archived_at', 'is', null)
    .orderBy('id')
    .execute();
  const drafts = new Map<string, Draft>(
    projects.map((project) => [
      project.id,
      {
        projectId: project.id,
        templateName: project.template_name,
        key: project.key,
        finished: new Map(),
        created: new Map(),
        due: new Map(),
        noDue: 0,
        status: { todo: 0, doing: 0, review: 0 },
        overdue: new Map(),
        stages: [],
        next: null,
        lateForStage: { count: 0, first: null },
        blocked: { count: 0, first: null },
      },
    ]),
  );
  if (projects.length === 0) return { today, zone, window, projects: [], people: [] };

  // Every task of a project in use, the statements below start from: an item of a type that holds no others. A builder is
  // immutable, so each statement adds to this one without changing it.
  const tasks = executor
    .selectFrom('work_items')
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', false);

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

  const open = await tasks
    .select((builder) => [
      'work_items.project_id as projectId',
      'work_items.status_id as statusId',
      builder.fn.countAll<string>().as('count'),
      builder.fn.countAll<string>().filterWhere('work_items.due_on', 'is', null).as('undated'),
    ])
    .where('work_items.state', '=', 'open')
    .groupBy(['work_items.project_id', 'work_items.status_id'])
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const group of open) {
    const draft = drafts.get(group.projectId);
    if (draft === undefined) continue;
    // An open status is always one of the project's open statuses; were it not, it counts as to do, never lost.
    const kind = (group.statusId === null ? undefined : kindOf.get(group.statusId)) ?? 'todo';
    draft.status[kind] += Number(group.count);
    draft.noDue += Number(group.undated);
  }

  const overdue = await tasks
    .select((builder) => [
      'work_items.project_id as projectId',
      'work_items.assignee_id as assigneeId',
      builder.fn.countAll<string>().as('count'),
    ])
    .where('work_items.state', '=', 'open')
    .where((eb) => eb('work_items.due_on', '<', eb.cast<Date>(eb.val(today), 'date')))
    .groupBy(['work_items.project_id', 'work_items.assignee_id'])
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const group of overdue)
    drafts.get(group.projectId)?.overdue.set(group.assigneeId, Number(group.count));

  const due = await tasks
    .select((builder) => [
      'work_items.project_id as projectId',
      'work_items.due_on as dueOn',
      builder.fn.countAll<string>().as('count'),
    ])
    .where('work_items.state', '=', 'open')
    .where((eb) =>
      eb.between(
        'work_items.due_on',
        eb.cast<Date>(eb.val(today), 'date'),
        eb.cast<Date>(eb.val(window.dueTo), 'date'),
      ),
    )
    .groupBy(['work_items.project_id', 'work_items.due_on'])
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const group of due) {
    const day = dayOf(group.dueOn);
    if (day !== null) drafts.get(group.projectId)?.due.set(day, Number(group.count));
  }

  // A moment on the viewer's day: grouped outside the read that works it out, since the zone is a parameter, and the same
  // expression with a parameter of its own in `GROUP BY` would be another expression to the database.
  const finishedMoments = tasks
    .select((eb) => [
      'work_items.project_id as projectId',
      eb
        .fn<string>('to_char', [
          eb.fn('timezone', [eb.val(zone), eb.ref('work_items.completed_at')]),
          eb.val(DAY_FORMAT),
        ])
        .as('day'),
    ])
    .where('work_items.state', '=', 'done')
    .where((eb) =>
      eb(
        'work_items.completed_at',
        '>=',
        eb.fn<Date>('timezone', [eb.val(zone), eb.cast(eb.val(window.from), 'timestamp')]),
      ),
    )
    .as('moment');
  const finished = await executor
    .selectFrom(finishedMoments)
    .select((eb) => ['moment.projectId', 'moment.day', eb.fn.countAll<string>().as('count')])
    .groupBy(['moment.projectId', 'moment.day'])
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const group of finished)
    drafts.get(group.projectId)?.finished.set(group.day, Number(group.count));

  const createdMoments = tasks
    .select((eb) => [
      'work_items.project_id as projectId',
      eb
        .fn<string>('to_char', [
          eb.fn('timezone', [eb.val(zone), eb.ref('work_items.created_at')]),
          eb.val(DAY_FORMAT),
        ])
        .as('day'),
    ])
    .where((eb) =>
      eb(
        'work_items.created_at',
        '>=',
        eb.fn<Date>('timezone', [eb.val(zone), eb.cast(eb.val(window.from), 'timestamp')]),
      ),
    )
    .as('moment');
  const created = await executor
    .selectFrom(createdMoments)
    .select((eb) => ['moment.projectId', 'moment.day', eb.fn.countAll<string>().as('count')])
    .groupBy(['moment.projectId', 'moment.day'])
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const group of created)
    drafts.get(group.projectId)?.created.set(group.day, Number(group.count));

  await addStages(executor, context, zone, drafts);
  await addLateForStage(executor, context, drafts);
  await addBlocked(executor, context, drafts);

  const next = await tasks
    .distinctOn('work_items.project_id')
    .select([
      'work_items.id',
      'work_items.project_id as projectId',
      'work_items.number',
      'work_items.title',
      'work_items.assignee_id as assigneeId',
      'work_items.due_on as dueOn',
    ])
    .where('work_items.state', '=', 'open')
    .orderBy('work_items.project_id')
    .orderBy('work_items.due_on', (order) => order.asc().nullsLast())
    .orderBy('work_items.number')
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const task of next) {
    const draft = drafts.get(task.projectId);
    if (draft === undefined) continue;
    draft.next = {
      id: task.id,
      key: `${draft.key}-${String(task.number ?? 0)}`,
      title: task.title,
      assigneeId: task.assigneeId,
      dueOn: dayOf(task.dueOn),
    };
  }

  const assignees = [
    ...new Set(
      [...drafts.values()].flatMap((draft) =>
        [...draft.overdue.keys(), draft.next?.assigneeId ?? null].filter(
          (id): id is string => id !== null,
        ),
      ),
    ),
  ];
  return {
    today,
    zone,
    window,
    projects: [...drafts.values()].map((draft): DashboardProject => ({
      projectId: draft.projectId,
      templateName: draft.templateName,
      templateId: shippedTemplateNamed(draft.templateName),
      finished: daysOf(draft.finished),
      created: daysOf(draft.created),
      due: daysOf(draft.due),
      noDue: draft.noDue,
      status: draft.status,
      overdue: [...draft.overdue]
        .toSorted(([a], [b]) => byText(a ?? '', b ?? ''))
        .map(([assigneeId, count]) => ({ assigneeId, count })),
      stages: draft.stages,
      next: draft.next,
      lateForStage: draft.lateForStage,
      blocked: draft.blocked,
    })),
    people: await membersAmong(executor, context, assignees),
  };
};

/**
 * Every stage of the projects in use, open and closed, by number, with its tasks at both levels below it: one read of the
 * stages, one grouped read of the tasks by the item at the top of their branch (the parent one level down, the parent's
 * parent two), as the overview counts a stage's open work (D-366).
 */
const addStages = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  zone: string,
  drafts: ReadonlyMap<string, Draft>,
): Promise<void> => {
  const stages = await executor
    .selectFrom('work_items as stage')
    .innerJoin('projects', 'projects.id', 'stage.project_id')
    .innerJoin('project_types', 'project_types.id', 'stage.type_id')
    .select((eb) => [
      'stage.id',
      'stage.project_id as projectId',
      'stage.number',
      'stage.title',
      'stage.due_on',
      eb
        .fn<string | null>('to_char', [
          eb.fn('timezone', [eb.val(zone), eb.ref('stage.completed_at')]),
          eb.val(DAY_FORMAT),
        ])
        .as('closedOn'),
    ])
    .where('stage.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', true)
    .orderBy('stage.project_id')
    .orderBy('stage.number')
    .orderBy('stage.id')
    .$narrowType<{ projectId: string }>()
    .execute();
  if (stages.length === 0) return;
  const under = await executor
    .selectFrom('work_items as item')
    .innerJoin('work_items as parent', 'parent.id', 'item.parent_id')
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .select((builder) => [
      builder.fn.coalesce('parent.parent_id', 'item.parent_id').$castTo<string>().as('topId'),
      builder.fn.countAll<string>().as('tasks'),
      builder.fn.countAll<string>().filterWhere('item.state', '=', 'done').as('done'),
    ])
    .where('item.workspace_id', '=', context.workspaceId)
    .where('project_types.contains', '=', false)
    .groupBy((builder) => builder.fn.coalesce('parent.parent_id', 'item.parent_id'))
    .execute();
  const tally = new Map(under.map((row) => [row.topId, row]));
  for (const stage of stages) {
    const counted = tally.get(stage.id);
    const total = Number(counted?.tasks ?? 0);
    const done = Number(counted?.done ?? 0);
    drafts.get(stage.projectId)?.stages.push({
      id: stage.id,
      number: stage.number ?? 0,
      title: stage.title,
      dueOn: dayOf(stage.due_on),
      closedOn: stage.closedOn,
      tasks: total,
      doneTasks: done,
      openTasks: total - done,
    });
  }
};

/**
 * Open tasks due after the stage they are in (the stage at the top of their branch, with a date): how many in each project, and
 * the one due latest, which the plan check names.
 */
const addLateForStage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  drafts: ReadonlyMap<string, Draft>,
): Promise<void> => {
  const late = await executor
    .selectFrom('work_items as item')
    .innerJoin('projects', 'projects.id', 'item.project_id')
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .innerJoin('work_items as parent', 'parent.id', 'item.parent_id')
    .innerJoin('work_items as stage', (join) =>
      join.on((on) =>
        on('stage.id', '=', on.fn.coalesce('parent.parent_id', 'item.parent_id').$castTo<string>()),
      ),
    )
    .innerJoin('project_types as stage_type', 'stage_type.id', 'stage.type_id')
    .select([
      'item.id',
      'item.project_id as projectId',
      'item.number',
      'item.title',
      'item.due_on as dueOn',
      'stage.title as stage',
      'stage.due_on as stageDueOn',
    ])
    .where('item.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', false)
    .where('stage_type.contains', '=', true)
    .where('item.state', '=', 'open')
    .where('item.due_on', 'is not', null)
    .where('stage.due_on', 'is not', null)
    .whereRef('item.due_on', '>', 'stage.due_on')
    .orderBy('item.project_id')
    .orderBy('item.due_on', 'desc')
    .orderBy('item.id')
    .$narrowType<{ projectId: string }>()
    .execute();
  for (const row of late) {
    const draft = drafts.get(row.projectId);
    if (draft === undefined) continue;
    draft.lateForStage = {
      count: draft.lateForStage.count + 1,
      first: draft.lateForStage.first ?? {
        id: row.id,
        key: `${draft.key}-${String(row.number ?? 0)}`,
        title: row.title,
        dueOn: dayOf(row.dueOn) ?? '',
        stage: row.stage,
        stageDueOn: dayOf(row.stageDueOn) ?? '',
      },
    };
  }
};

/**
 * Each project's open tasks with an open blocker (plan G2, design §6.12): counted, and the one due first named with its first open
 * blocker by due day. Two statements whatever the number of projects or of blocked tasks: each project's count and its first
 * blocked task in one row (counted by a window in the database, audit F7), then the blockers of those firsts.
 */
const addBlocked = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  drafts: ReadonlyMap<string, Draft>,
): Promise<void> => {
  const blocked = executor
    .selectFrom('work_items as item')
    .innerJoin('projects', 'projects.id', 'item.project_id')
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .select((eb) => [
      'item.id',
      'item.project_id as projectId',
      'item.number',
      'item.title',
      'item.due_on as dueOn',
      eb.fn
        .countAll<string>()
        .over((over) => over.partitionBy('item.project_id'))
        .as('count'),
      eb.fn
        .agg<string>('row_number')
        .over((over) =>
          over
            .partitionBy('item.project_id')
            .orderBy('item.due_on', (order) => order.asc().nullsLast())
            .orderBy('item.number'),
        )
        .as('place'),
    ])
    .where('item.workspace_id', '=', context.workspaceId)
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', false)
    .where('item.state', '=', 'open')
    .where((where) =>
      where.exists(
        where
          .selectFrom('work_item_links')
          .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
          .select('work_item_links.id')
          .whereRef('work_item_links.target_id', '=', 'item.id')
          .where('work_item_links.kind', '=', 'blocks')
          .where('blocker.state', '=', 'open'),
      ),
    )
    .as('blocked');
  const firstOfEach = await executor
    .selectFrom(blocked)
    .select([
      'blocked.id',
      'blocked.projectId',
      'blocked.number',
      'blocked.title',
      'blocked.dueOn',
      'blocked.count',
    ])
    .where('blocked.place', '=', '1')
    .$narrowType<{ projectId: string }>()
    .execute();
  const firsts = new Map<string, (typeof firstOfEach)[number]>();
  for (const row of firstOfEach) {
    const draft = drafts.get(row.projectId);
    if (draft === undefined) continue;
    draft.blocked = { count: Number(row.count), first: null };
    firsts.set(row.projectId, row);
  }
  if (firsts.size === 0) return;
  const blockers = await executor
    .selectFrom('work_item_links')
    .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
    .leftJoin('projects', 'projects.id', 'blocker.project_id')
    .distinctOn('work_item_links.target_id')
    .select([
      'work_item_links.target_id as blockedId',
      'blocker.id',
      'blocker.title',
      'blocker.number',
      'projects.key',
    ])
    .where(
      'work_item_links.target_id',
      'in',
      [...firsts.values()].map((row) => row.id),
    )
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocker.state', '=', 'open')
    .orderBy('work_item_links.target_id')
    .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
    .orderBy('blocker.id')
    .execute();
  const blockerOf = new Map(blockers.map((row) => [row.blockedId, row]));
  for (const [projectId, row] of firsts) {
    const draft = drafts.get(projectId);
    const blocker = blockerOf.get(row.id);
    if (draft === undefined || blocker === undefined) continue;
    draft.blocked = {
      count: draft.blocked.count,
      first: {
        id: row.id,
        key: `${draft.key}-${String(row.number ?? 0)}`,
        title: row.title,
        dueOn: dayOf(row.dueOn),
        blocker: {
          id: blocker.id,
          key:
            blocker.key === null || blocker.number === null
              ? null
              : `${blocker.key}-${String(blocker.number)}`,
          title: blocker.title,
        },
      },
    };
  }
};

/** The people named who are current members of the workspace, by id: one statement. */
export const membersAmong = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  ids: readonly string[],
): Promise<User[]> => {
  if (ids.length === 0) return [];
  return await executor
    .selectFrom('users')
    .innerJoin('workspace_members', 'workspace_members.user_id', 'users.id')
    .select([
      'users.id',
      'users.username',
      'users.display_name as displayName',
      'users.avatar_url as avatarUrl',
    ])
    .where('workspace_members.workspace_id', '=', context.workspaceId)
    .where('users.deleted_at', 'is', null)
    .where('users.id', 'in', ids)
    .orderBy('users.id')
    .execute();
};

/**
 * The answer's validator, read before the answer (design §6.20's rule, as the snapshot's): one statement over exactly what the
 * answer is made of — the workspace's projects, statuses, types and work items, each row's hash of the columns read here, summed
 * with the count, and its members' names — with the day, the zone and the release's version (the root manifest's, D-185), which
 * a change to how the answer is made ships with. While none of it changed the reader's copy is the answer, and the twelve statements that
 * would make it again are not run. A save that changes no column leaves it as it was.
 */
export const dashboardVersion = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  zone: string,
): Promise<string> => {
  const workspaceId = context.workspaceId;
  const read = await executor
    .selectNoFrom((eb) => {
      const hashOf = (columns: readonly Expression<unknown>[]): AliasableExpression<string> =>
        eb.fn<string>('concat', [
          eb.fn.countAll(),
          eb.cast(eb.val(':'), 'text'),
          eb.fn.sum(eb.fn('hash_record_extended', [eb.fn('row', [...columns]), eb.lit(0)])),
        ]);
      return [
        eb
          .selectFrom('projects')
          .select((inner) =>
            hashOf([
              inner.ref('id'),
              inner.ref('key'),
              inner.ref('template_name'),
              inner.ref('archived_at'),
            ]).as('hash'),
          )
          .where('workspace_id', '=', workspaceId)
          .as('projects'),
        eb
          .selectFrom('project_statuses')
          .select((inner) =>
            hashOf([
              inner.ref('id'),
              inner.ref('project_id'),
              inner.ref('position'),
              inner.ref('category'),
              inner.ref('glyph'),
            ]).as('hash'),
          )
          .where('workspace_id', '=', workspaceId)
          .as('statuses'),
        eb
          .selectFrom('project_types')
          .select((inner) => hashOf([inner.ref('id'), inner.ref('contains')]).as('hash'))
          .where('workspace_id', '=', workspaceId)
          .as('types'),
        eb
          .selectFrom('work_items')
          .select((inner) =>
            hashOf([
              inner.ref('id'),
              inner.ref('project_id'),
              inner.ref('type_id'),
              inner.ref('parent_id'),
              inner.ref('number'),
              inner.ref('title'),
              inner.ref('state'),
              inner.ref('status_id'),
              inner.ref('assignee_id'),
              inner.ref('due_on'),
              inner.ref('completed_at'),
              inner.ref('created_at'),
            ]).as('hash'),
          )
          .where('workspace_id', '=', workspaceId)
          .as('items'),
        // The links decide what is blocked (plan G2).
        eb
          .selectFrom('work_item_links')
          .select((inner) =>
            hashOf([
              inner.ref('id'),
              inner.ref('kind'),
              inner.ref('source_id'),
              inner.ref('target_id'),
            ]).as('hash'),
          )
          .where('workspace_id', '=', workspaceId)
          .as('links'),
        eb
          .selectFrom('workspace_members')
          .innerJoin('users', 'users.id', 'workspace_members.user_id')
          .select((inner) =>
            hashOf([
              inner.ref('users.id'),
              inner.ref('users.username'),
              inner.ref('users.display_name'),
              inner.ref('users.avatar_url'),
              inner.ref('users.deleted_at'),
            ]).as('hash'),
          )
          .where('workspace_members.workspace_id', '=', workspaceId)
          .as('people'),
      ];
    })
    .executeTakeFirstOrThrow();
  return createHash('sha256')
    .update(
      JSON.stringify([
        manifest.version,
        today,
        zone,
        read.projects,
        read.statuses,
        read.types,
        read.items,
        read.links,
        read.people,
      ]),
    )
    .digest('base64url')
    .slice(0, 32);
};
