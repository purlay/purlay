/**
 * The overview (D-364, design §6.4, §6.5): every project in use with its health and why, against the viewer's today. Health is
 * `projectHealth`'s, the one rule the web reads too; this file only gathers what it reads and puts the answer in order.
 */
import {
  NO_WORK_LEFT,
  projectHealth,
  type BlockedChain,
  type DatedCount,
  type Health,
  type OverviewRow,
  type ProjectFacts,
  type ProjectOverview,
  type PushLocale,
  type StageFacts,
  type User,
} from '@purlay/types';
import { createHash } from 'node:crypto';
import type { AliasableExpression, Expression } from '@purlay/db';
import manifest from '../../../../../package.json' with { type: 'json' };
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { blockerChainsOf, NOT_WIDENED, unestimatedOf, widenedFactsOf } from './overview-why';
import { languageOf } from './projects';
import { rowHash } from './row-hash';
import type { ProjectsDb } from './schema';

const GROUP_ORDER: Readonly<Record<Health, number>> = { late: 0, at_risk: 1, on_track: 2, done: 3 };

/** The soonest date first, the undated last: ISO days sort as text. */
const bySoonest = (a: OverviewRow, b: OverviewRow): number => {
  if (a.date === b.date) return 0;
  if (a.date === null) return 1;
  if (b.date === null) return -1;
  return a.date < b.date ? -1 : 1;
};

/**
 * Groups Late, At risk, On track, Done; Late by most days over, At risk and On track by the soonest date with the undated
 * last, Done by name. Names are compared in the reader's language, as the web orders every name (`lib/collation.ts`), and
 * equals then by name and id, so one set of projects always reads in one order.
 */
export const orderOverview = (
  rows: readonly OverviewRow[],
  language: PushLocale,
): OverviewRow[] => {
  const names = new Intl.Collator(language);
  const withinGroup = (a: OverviewRow, b: OverviewRow): number => {
    if (a.health === 'late') return (b.daysOver ?? 0) - (a.daysOver ?? 0);
    if (a.health === 'done') return 0;
    return bySoonest(a, b);
  };
  return [...rows].sort(
    (a, b) =>
      GROUP_ORDER[a.health] - GROUP_ORDER[b.health] ||
      withinGroup(a, b) ||
      names.compare(a.name, b.name) ||
      (a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0),
  );
};

interface Tally {
  items: number;
  openItems: number;
  tasks: number;
  openTasks: number;
  readonly openTaskDueDates: DatedCount[];
  readonly openStages: StageFacts[];
  firstOpenTask: ProjectFacts['firstOpenTask'];
  lastCompletedAt: string | null;
}

/** The facts beyond §6.4's (design §6.15), none read: what the date rules alone judge by. */
const DATES_ONLY = {
  work: NO_WORK_LEFT,
  firstCrossProjectBlocker: null,
  blockedBy: [],
} as const satisfies Partial<ProjectFacts>;

const emptyTally = (): Tally => ({
  items: 0,
  openItems: 0,
  tasks: 0,
  openTasks: 0,
  openTaskDueDates: [],
  openStages: [],
  firstOpenTask: null,
  lastCompletedAt: null,
});

/**
 * What `projectHealth` reads of every project in use, from four statements over the workspace's items and never one
 * per project: the items counted by `(project_id, state, due_on)` and whether their type holds others, with the latest finish
 * of each group; the open containers; the open items under each item at the top of a branch, at both levels below it; and the
 * open dated item that holds no others due first in each project, whose title the words of an overdue project name (design
 * §6.26). An archived project's items are in none.
 */
const tallies = async (
  executor: ProjectsDb,
  workspaceId: string,
  projectId?: string,
): Promise<ReadonlyMap<string, Tally>> => {
  const counted = await executor
    .selectFrom('work_items')
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => [
      'work_items.project_id as projectId',
      'work_items.state',
      'work_items.due_on',
      'project_types.contains',
      builder.fn.countAll<string>().as('count'),
      builder.fn.max('work_items.completed_at').as('lastCompletedAt'),
    ])
    .where('work_items.workspace_id', '=', workspaceId)
    .$if(projectId !== undefined, (query) =>
      query.where('work_items.project_id', '=', projectId ?? ''),
    )
    .where('projects.archived_at', 'is', null)
    .groupBy([
      'work_items.project_id',
      'work_items.state',
      'work_items.due_on',
      'project_types.contains',
    ])
    .$narrowType<{ projectId: string }>()
    .execute();
  const stages = await executor
    .selectFrom('work_items as stage')
    .innerJoin('projects', 'projects.id', 'stage.project_id')
    .innerJoin('project_types', 'project_types.id', 'stage.type_id')
    .select([
      'stage.id',
      'stage.project_id as projectId',
      'stage.title',
      'stage.number',
      'stage.due_on',
      'stage.created_at',
    ])
    .where('stage.workspace_id', '=', workspaceId)
    .$if(projectId !== undefined, (query) => query.where('stage.project_id', '=', projectId ?? ''))
    .where('stage.state', '=', 'open')
    .where('project_types.contains', '=', true)
    .where('projects.archived_at', 'is', null)
    .$narrowType<{ projectId: string }>()
    .execute();
  // A stage's open work at both levels below it (D-366): an item under it, or under one of its items. One grouped read by the
  // item at the top of each branch, the item's parent when it is one level down, the parent's parent when it is two.
  const openUnder = await executor
    .selectFrom('work_items as item')
    .innerJoin('work_items as parent', 'parent.id', 'item.parent_id')
    .select((builder) => [
      builder.fn.coalesce('parent.parent_id', 'item.parent_id').$castTo<string>().as('topId'),
      builder.fn.countAll<string>().as('count'),
    ])
    .where('item.workspace_id', '=', workspaceId)
    .$if(projectId !== undefined, (query) => query.where('item.project_id', '=', projectId ?? ''))
    .where('item.state', '=', 'open')
    .groupBy((builder) => builder.fn.coalesce('parent.parent_id', 'item.parent_id'))
    .execute();
  const openUnderTop = new Map(openUnder.map((row) => [row.topId, Number(row.count)]));
  const firstDue = await executor
    .selectFrom('work_items')
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .distinctOn('work_items.project_id')
    .select(['work_items.project_id as projectId', 'work_items.title', 'work_items.due_on'])
    .where('work_items.workspace_id', '=', workspaceId)
    .$if(projectId !== undefined, (query) =>
      query.where('work_items.project_id', '=', projectId ?? ''),
    )
    .where('work_items.state', '=', 'open')
    .where('work_items.due_on', 'is not', null)
    .where('project_types.contains', '=', false)
    .where('projects.archived_at', 'is', null)
    .orderBy('work_items.project_id')
    .orderBy('work_items.due_on')
    .orderBy('work_items.id')
    .$narrowType<{ projectId: string }>()
    .execute();

  const byProject = new Map<string, Tally>();
  const tallyOf = (projectId: string): Tally => {
    const found = byProject.get(projectId);
    if (found !== undefined) return found;
    const made = emptyTally();
    byProject.set(projectId, made);
    return made;
  };
  for (const group of counted) {
    const tally = tallyOf(group.projectId);
    const count = Number(group.count);
    tally.items += count;
    if (!group.contains) tally.tasks += count;
    const finished =
      group.lastCompletedAt === null ? null : new Date(group.lastCompletedAt).toISOString();
    if (finished !== null && (tally.lastCompletedAt === null || finished > tally.lastCompletedAt))
      tally.lastCompletedAt = finished;
    if (group.state !== 'open') continue;
    tally.openItems += count;
    if (!group.contains) tally.openTasks += count;
    const dueOn = dayOf(group.due_on);
    if (!group.contains && dueOn !== null) tally.openTaskDueDates.push({ dueOn, count });
  }
  for (const task of firstDue) {
    const dueOn = dayOf(task.due_on);
    if (dueOn !== null) tallyOf(task.projectId).firstOpenTask = { title: task.title, dueOn };
  }
  for (const stage of stages) {
    tallyOf(stage.projectId).openStages.push({
      id: stage.id,
      // A stage is always in a project, so it always has a number.
      number: stage.number ?? 0,
      title: stage.title,
      dueOn: dayOf(stage.due_on),
      createdAt: stage.created_at.toISOString(),
      openChildren: openUnderTop.get(stage.id) ?? 0,
      work: NO_WORK_LEFT,
    });
  }
  return byProject;
};

/**
 * What `projectHealth` reads of one project in use, by the same statements as the overview's, narrowed to it: the dates and
 * counts a recorded change is judged by (`events.ts`). The week records by dates alone (D-382): the widened facts are the
 * overview's.
 */
export const projectFactsOf = async (
  executor: ProjectsDb,
  workspaceId: string,
  project: { readonly id: string; readonly due_on: Date | null },
): Promise<ProjectFacts> => ({
  dueOn: dayOf(project.due_on),
  ...DATES_ONLY,
  ...((await tallies(executor, workspaceId, project.id)).get(project.id) ?? emptyTally()),
});

/**
 * Every active project's facts in a workspace, by the overview's statements, for the daily date check (`events.ts`): the dates
 * alone, as `projectFactsOf`; the overview adds the widened facts to them.
 */
export const workspaceFactsOf = async (
  executor: ProjectsDb,
  workspaceId: string,
  projects: readonly { readonly id: string; readonly due_on: Date | null }[],
): Promise<ReadonlyMap<string, ProjectFacts>> => {
  const byProject = await tallies(executor, workspaceId);
  return new Map(
    projects.map((project) => [
      project.id,
      {
        dueOn: dayOf(project.due_on),
        ...DATES_ONLY,
        ...(byProject.get(project.id) ?? emptyTally()),
      },
    ]),
  );
};

/**
 * The sidebar's two counts: every item in no project, and the caller's open work outside archived projects; a container given
 * to them (a stage they lead the work of) is not work, as nowhere else (`projectHealth`).
 */
const sidebarCounts = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
): Promise<{ readonly noProjectCount: number; readonly myOpenCount: number }> => {
  const counts = await executor
    .selectFrom('work_items')
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .leftJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => [
      builder.fn
        .countAll<string>()
        .filterWhere('work_items.project_id', 'is', null)
        .as('noProject'),
      builder.fn
        .countAll<string>()
        .filterWhere((where) =>
          where.and([
            where('work_items.assignee_id', '=', context.userId),
            where('work_items.state', '=', 'open'),
            where('projects.archived_at', 'is', null),
            where.or([
              where('project_types.contains', 'is', null),
              where('project_types.contains', '=', false),
            ]),
          ]),
        )
        .as('myOpen'),
    ])
    .where('work_items.workspace_id', '=', context.workspaceId)
    .where((where) =>
      where.or([
        where('work_items.project_id', 'is', null),
        where('work_items.assignee_id', '=', context.userId),
      ]),
    )
    .executeTakeFirstOrThrow();
  return { noProjectCount: Number(counts.noProject), myOpenCount: Number(counts.myOpen) };
};

/**
 * The rows' leads who are current members, by name (`ProjectOverview.people`): a guest's members list holds only the people of
 * their conversations, and the Lead column names them all. One statement, whatever the number of projects.
 */
const leadsOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projects: readonly { readonly lead_id: string | null }[],
): Promise<User[]> => {
  const leadIds = [
    ...new Set(projects.flatMap((project) => (project.lead_id === null ? [] : [project.lead_id]))),
  ];
  if (leadIds.length === 0) return [];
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
    .where('users.id', 'in', leadIds)
    .orderBy('users.id')
    .execute();
};

/** How deep the overview reads (design §6.15): the health and its reason, or with each row's cause too. */
export type OverviewDepth = 'health' | 'cause';

/**
 * Every project in use with its health and why, against `today`, the viewer's own date (`today.ts`), in the overview's
 * order. A fixed number of statements, whatever the number of projects: the overview is one answer, not pages. Its health reads
 * the widened facts (`widenedFactsOf`); at the `cause` depth each row also carries what one blocked item waits on.
 */
export const overviewOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  depth: OverviewDepth = 'health',
): Promise<ProjectOverview> => {
  // Every project, archived ones too, in one statement: those in use are the rows, and every one's key is held, so a new
  // project's dialog never offers a key the server would replace (G0 minor 6).
  const every = await executor
    .selectFrom('projects')
    .select(['id', 'name', 'lead_id', 'due_on', 'key', 'archived_at'])
    .where('workspace_id', '=', context.workspaceId)
    .execute();
  const projects = every.filter((project) => project.archived_at === null);
  const factsByProject = await workspaceFactsOf(executor, context.workspaceId, projects);
  const widened = await widenedFactsOf(executor, context.workspaceId, today);
  const chains =
    depth === 'cause'
      ? await blockerChainsOf(executor, context.workspaceId)
      : new Map<string, readonly BlockedChain[]>();
  const factsOfProject = (project: (typeof projects)[number]): ProjectFacts => {
    const dates = factsByProject.get(project.id) ?? {
      dueOn: dayOf(project.due_on),
      ...DATES_ONLY,
      ...emptyTally(),
    };
    return {
      ...dates,
      ...(widened.projects.get(project.id) ?? NOT_WIDENED),
      openStages: dates.openStages.map((stage) => ({
        ...stage,
        work: widened.workUnder.get(stage.id) ?? NO_WORK_LEFT,
      })),
      blockedBy: chains.get(project.id) ?? [],
    };
  };
  const firstJudged = projects.map((project) => {
    const facts = factsOfProject(project);
    return { project, facts, health: projectHealth(facts, today) };
  });
  // The work with no estimate is counted only where `short_of_time` says it, and those judged again with it: the count is in the
  // words alone, so the health stays what it was.
  const unestimated = await unestimatedOf(
    executor,
    context.workspaceId,
    firstJudged
      .filter(({ health }) => health.reason?.code === 'short_of_time')
      .map(({ project }) => project.id),
  );
  const judged = firstJudged.map((each) => {
    if (each.health.reason?.code !== 'short_of_time') return each;
    const facts: ProjectFacts = {
      ...each.facts,
      work: { ...each.facts.work, unestimatedOpen: unestimated.projects.get(each.project.id) ?? 0 },
      openStages: each.facts.openStages.map((stage) => ({
        ...stage,
        work: { ...stage.work, unestimatedOpen: unestimated.tops.get(stage.id) ?? 0 },
      })),
    };
    return { ...each, facts, health: projectHealth(facts, today) };
  });
  const rows = judged.map(({ project, facts, health }): OverviewRow => ({
    projectId: project.id,
    name: project.name,
    leadId: project.lead_id,
    health: health.health,
    reason: health.reason,
    stage: health.currentStage?.title ?? null,
    stageDueOn: health.currentStage?.dueOn ?? null,
    dueOn: facts.dueOn,
    date: health.date,
    daysOver: health.daysOver,
    openItems: health.openItems,
    overdueItems: health.overdueItems,
    totalItems: facts.tasks,
    doneItems: facts.tasks - facts.openTasks,
    containerItems: facts.items - facts.tasks,
    finishedAt: health.finishedAt,
    ...(depth === 'cause' ? { cause: health.cause } : {}),
  }));
  return {
    rows: orderOverview(rows, await languageOf(executor, context.userId)),
    ...(await sidebarCounts(executor, context)),
    people: await leadsOf(executor, context, projects),
    takenKeys: every.map((project) => project.key).toSorted(),
  };
};

/**
 * The overview's validator, read before the answer as the dashboard's is (`dashboardVersion`): one statement over exactly what the
 * answer is made of — the workspace's projects, types, items (with their estimates) and links, each row's hash of the columns read,
 * summed with the count; its members' names; and the reader's own row, whose language orders the names and whose work is counted —
 * with the reader, the day, the depth and the release's version. While none of it changed the reader's copy is the answer.
 */
export const overviewVersion = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  depth: OverviewDepth,
): Promise<string> => {
  const workspaceId = context.workspaceId;
  const read = await executor
    .selectNoFrom((eb) => {
      // Each row's hash is seeded by its id (`rowHash`), so rows that trade a value are not a sum that stays the same.
      const hashOf = (
        id: Expression<string>,
        columns: readonly Expression<unknown>[],
      ): AliasableExpression<string> =>
        eb.fn<string>('concat', [
          eb.fn.countAll(),
          eb.cast(eb.val(':'), 'text'),
          eb.fn.sum(rowHash(eb, id, columns)),
        ]);
      return [
        eb
          .selectFrom('projects')
          .select((inner) =>
            hashOf(inner.ref('id'), [
              inner.ref('name'),
              inner.ref('key'),
              inner.ref('lead_id'),
              inner.ref('due_on'),
              inner.ref('archived_at'),
            ]).as('hash'),
          )
          .where('workspace_id', '=', workspaceId)
          .as('projects'),
        eb
          .selectFrom('project_types')
          .select((inner) => hashOf(inner.ref('id'), [inner.ref('contains')]).as('hash'))
          .where('workspace_id', '=', workspaceId)
          .as('types'),
        eb
          .selectFrom('work_items')
          .select((inner) =>
            hashOf(inner.ref('id'), [
              inner.ref('project_id'),
              inner.ref('type_id'),
              inner.ref('parent_id'),
              inner.ref('number'),
              inner.ref('title'),
              inner.ref('state'),
              inner.ref('assignee_id'),
              inner.ref('due_on'),
              inner.ref('estimate_minutes'),
              inner.ref('remaining_minutes'),
              inner.ref('completed_at'),
              inner.ref('created_at'),
            ]).as('hash'),
          )
          .where('workspace_id', '=', workspaceId)
          .as('items'),
        eb
          .selectFrom('work_item_links')
          .select((inner) =>
            hashOf(inner.ref('id'), [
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
            hashOf(inner.ref('users.id'), [
              inner.ref('users.username'),
              inner.ref('users.display_name'),
              inner.ref('users.avatar_url'),
              inner.ref('users.deleted_at'),
            ]).as('hash'),
          )
          .where('workspace_members.workspace_id', '=', workspaceId)
          .as('people'),
        eb.selectFrom('users').select('locale').where('id', '=', context.userId).as('locale'),
      ];
    })
    .executeTakeFirstOrThrow();
  return createHash('sha256')
    .update(
      JSON.stringify([
        manifest.version,
        context.userId,
        today,
        depth,
        read.projects,
        read.types,
        read.items,
        read.links,
        read.people,
        read.locale,
      ]),
    )
    .digest('base64url')
    .slice(0, 32);
};
