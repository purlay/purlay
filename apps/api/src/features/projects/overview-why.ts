/**
 * What the overview reads beyond the dates (design §6.15, plan G5): the work left in each project and each of its stages, the
 * blocker due first of the open items held by an open item of another project — from every such link, never a cut — with its
 * names, and, for `detail=cause`, the chains of at most `BLOCKED_ITEMS_READ_MAX` blocked items per project. A fixed number of
 * statements over the workspace, whatever the number of projects; an archived project has no row, so its items are never the
 * ones held, but an item of an archived project or of none is a blocker like any other.
 *
 * Every read starts from the workspace's own rows (`work_items.workspace_id`, `work_item_links.workspace_id`), and a link joins two
 * items of one workspace by construction (D-378), so nothing of another workspace is ever read. Who may read the names is the
 * overview's reader: every member and every guest let into projects reads every project and item (design §6.7, D-382).
 *
 * The items are never joined to themselves (`branch-top.ts`): what one asks of its parent or its sub-tasks is looked up, and
 * "none" is a lookup that found nothing (`foundNone`), never `not exists` (#2811).
 */
import {
  BLOCKED_ITEMS_READ_MAX,
  BLOCKER_CHAIN_MAX,
  NO_WORK_LEFT,
  WORK_ITEM_DEPTH_MAX,
  type BlockedChain,
  type BlockerStep,
  type CrossProjectBlocker,
  type WorkLeft,
} from '@purlay/types';
import { expressionBuilder, type Expression } from '@purlay/db';
import { topOfBranch } from './branch-top';
import { dayOf } from './dates';
import { liveItems } from './live-items';
import type { ProjectsDb, ProjectsSchema } from './schema';

/** One project's facts beyond the dates, chains apart. */
export interface WidenedFacts {
  readonly work: WorkLeft;
  readonly firstCrossProjectBlocker: CrossProjectBlocker | null;
}

/** What `widenedFactsOf` reads: each project's, and the work left under each item at the top of a branch, by its id. */
export interface Widened {
  readonly projects: ReadonlyMap<string, WidenedFacts>;
  readonly workUnder: ReadonlyMap<string, WorkLeft>;
}

export const NOT_WIDENED: WidenedFacts = {
  work: NO_WORK_LEFT,
  firstCrossProjectBlocker: null,
};

interface Tally {
  remainingMinutes: number;
  estimatedOpen: number;
  unestimatedOpen: number;
  readonly people: Set<string>;
}

const settled = (tally: Tally): WorkLeft => ({
  remainingMinutes: tally.remainingMinutes,
  estimatedOpen: tally.estimatedOpen,
  unestimatedOpen: tally.unestimatedOpen,
  peopleWithWork: Math.max(1, tally.people.size),
});

const tables = expressionBuilder<ProjectsSchema>();

/**
 * That a lookup of `true` found no row. Not `not exists`, which the planner turns into a join of the items, and not `is null`,
 * which it takes to hold for one row in two hundred and plans a loop over the items for.
 */
const foundNone = (lookup: Expression<boolean>): Expression<boolean> =>
  tables.not(tables.fn.coalesce(lookup, tables.lit(false)));

/**
 * The work left by design §6.14's rule (`workLeft`, which the tests hold this to), one statement over the estimated work alone:
 * an open item of work with an estimate or a remaining set counts it, unless one of its sub-tasks has one (a parent's guess never
 * adds to its leaves'), asked of the sub-tasks by `(parent_id)`. Grouped by project, the item at the top of the branch and the
 * assignee; people are told apart across the groups here, so one person with work in two branches is one person. The work with
 * no estimate is counted apart, and only where its count is said (`unestimatedOf`).
 */
const workLeftOf = async (
  executor: ProjectsDb,
  workspaceId: string,
): Promise<{
  readonly projects: ReadonlyMap<string, WorkLeft>;
  readonly tops: ReadonlyMap<string, WorkLeft>;
}> => {
  // Counted by parent first, so the top of a branch is looked up once a parent and not once an item (as in `overview.ts`). The
  // sub-items are asked for above a fence (`offset 0`): priced into the scan itself, the lookup makes the planner read the
  // workspace once for each type.
  const estimated = tables
    .selectFrom(liveItems('item'))
    .innerJoin('projects', 'projects.id', 'item.project_id')
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .select((builder) => [
      'item.id',
      'item.project_id',
      'item.parent_id',
      'item.assignee_id',
      'item.depth',
      builder.fn.coalesce('item.remaining_minutes', 'item.estimate_minutes').as('minutes'),
    ])
    .where('item.workspace_id', '=', workspaceId)
    .where('item.state', '=', 'open')
    .where((where) =>
      where.or([
        where('item.estimate_minutes', 'is not', null),
        where('item.remaining_minutes', 'is not', null),
      ]),
    )
    .where('projects.archived_at', 'is', null)
    .where('project_types.contains', '=', false)
    .offset(0);
  const byParent = tables
    .selectFrom(estimated.as('item'))
    .select((builder) => [
      'item.project_id',
      'item.parent_id',
      'item.assignee_id',
      builder.fn.sum<string>('item.minutes').as('remaining'),
      builder.fn.countAll<string>().as('estimated'),
    ])
    .where((where) =>
      where.or([
        where('item.depth', '=', WORK_ITEM_DEPTH_MAX),
        foundNone(
          where
            .selectFrom(liveItems('kid'))
            .select((kid) => kid.lit(true).as('found'))
            .whereRef('kid.parent_id', '=', 'item.id')
            .where((inner) =>
              inner.or([
                inner('kid.estimate_minutes', 'is not', null),
                inner('kid.remaining_minutes', 'is not', null),
              ]),
            )
            .limit(1)
            .$asScalar(),
        ),
      ]),
    )
    .groupBy(['item.project_id', 'item.parent_id', 'item.assignee_id']);
  const groups = await executor
    .selectFrom(byParent.as('under'))
    .select((builder) => [
      'under.project_id as projectId',
      topOfBranch(builder.ref('under.parent_id')).as('topId'),
      'under.assignee_id as assigneeId',
      builder.fn.sum<string>('under.remaining').as('remaining'),
      builder.fn.sum<string>('under.estimated').as('estimated'),
    ])
    .groupBy([
      'under.project_id',
      (builder): Expression<string | null> => topOfBranch(builder.ref('under.parent_id')),
      'under.assignee_id',
    ])
    .$narrowType<{ projectId: string }>()
    .execute();
  const projects = new Map<string, Tally>();
  const tops = new Map<string, Tally>();
  const tallyIn = (map: Map<string, Tally>, key: string): Tally => {
    const found = map.get(key);
    if (found !== undefined) return found;
    const made = {
      remainingMinutes: 0,
      estimatedOpen: 0,
      unestimatedOpen: 0,
      people: new Set<string>(),
    };
    map.set(key, made);
    return made;
  };
  for (const group of groups) {
    const remaining = Number(group.remaining);
    const scopes = [tallyIn(projects, group.projectId)];
    if (group.topId !== null) scopes.push(tallyIn(tops, group.topId));
    for (const tally of scopes) {
      tally.remainingMinutes += remaining;
      tally.estimatedOpen += Number(group.estimated);
      if (remaining > 0 && group.assigneeId !== null) tally.people.add(group.assigneeId);
    }
  }
  const settle = (map: Map<string, Tally>): ReadonlyMap<string, WorkLeft> =>
    new Map([...map].map(([key, tally]) => [key, settled(tally)]));
  return { projects: settle(projects), tops: settle(tops) };
};

/**
 * The open work with no estimate in the given projects, by the item at the top of its branch (design §6.15: "4 items without
 * estimate", said and never counted as none): an open item of work with neither an estimate nor a remaining, no sub-task, and no
 * parent standing for it — a parent estimated while none of its sub-tasks is. Read for the projects `short_of_time` names, so the
 * workspace's work with no estimate is never scanned for a count nobody reads; one statement, by `project_id`, however many.
 */
export const unestimatedOf = async (
  executor: ProjectsDb,
  workspaceId: string,
  projectIds: readonly string[],
): Promise<{
  readonly projects: ReadonlyMap<string, number>;
  readonly tops: ReadonlyMap<string, number>;
}> => {
  const unestimated = tables
    .selectFrom(liveItems('item'))
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .select(['item.id', 'item.project_id', 'item.parent_id', 'item.depth'])
    .where('item.project_id', '=', (builder) => builder.fn.any(builder.val([...projectIds])))
    .where('item.workspace_id', '=', workspaceId)
    .where('item.state', '=', 'open')
    .where('item.estimate_minutes', 'is', null)
    .where('item.remaining_minutes', 'is', null)
    .where('project_types.contains', '=', false)
    .offset(0);
  const byParent = tables
    .selectFrom(unestimated.as('item'))
    .select((builder) => [
      'item.project_id',
      'item.parent_id',
      builder.fn.countAll<string>().as('items'),
    ])
    .where((where) =>
      where.or([
        where('item.depth', '=', WORK_ITEM_DEPTH_MAX),
        foundNone(
          where
            .selectFrom(liveItems('kid'))
            .select((kid) => kid.lit(true).as('found'))
            .whereRef('kid.parent_id', '=', 'item.id')
            .limit(1)
            .$asScalar(),
        ),
      ]),
    )
    .groupBy(['item.project_id', 'item.parent_id']);
  const groups = await executor
    .selectFrom(byParent.as('under'))
    .select((builder) => [
      'under.project_id as projectId',
      topOfBranch(builder.ref('under.parent_id')).as('topId'),
      builder.fn.sum<string>('under.items').as('count'),
    ])
    // No parent standing for it: none, a stage, or one with no estimate of its own, or one with an estimated sub-task.
    .where((where) =>
      foundNone(
        where
          .selectFrom(liveItems('up'))
          .innerJoin('project_types as upType', 'upType.id', 'up.type_id')
          .select((up) => up.lit(true).as('found'))
          .whereRef('up.id', '=', 'under.parent_id')
          .where('upType.contains', '=', false)
          .where((inner) =>
            inner.or([
              inner('up.estimate_minutes', 'is not', null),
              inner('up.remaining_minutes', 'is not', null),
            ]),
          )
          .where((inner) =>
            foundNone(
              inner
                .selectFrom(liveItems('sibling'))
                .select((sibling) => sibling.lit(true).as('found'))
                .whereRef('sibling.parent_id', '=', 'up.id')
                .where((deep) =>
                  deep.or([
                    deep('sibling.estimate_minutes', 'is not', null),
                    deep('sibling.remaining_minutes', 'is not', null),
                  ]),
                )
                .limit(1)
                .$asScalar(),
            ),
          )
          .$asScalar(),
      ),
    )
    .groupBy([
      'under.project_id',
      (builder): Expression<string | null> => topOfBranch(builder.ref('under.parent_id')),
    ])
    .$narrowType<{ projectId: string }>()
    .execute();
  const projects = new Map<string, number>();
  const tops = new Map<string, number>();
  for (const group of groups) {
    const count = Number(group.count);
    projects.set(group.projectId, (projects.get(group.projectId) ?? 0) + count);
    if (group.topId !== null) tops.set(group.topId, (tops.get(group.topId) ?? 0) + count);
  }
  return { projects, tops };
};

/** A blocker read with its project: the project's name and whether it is archived, none for an item in no project. */
interface StepRow {
  readonly id: string;
  readonly title: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly projectArchivedAt: Date | null;
  readonly dueOn: Date | null;
}

const stepOf = (row: StepRow): BlockerStep => ({
  id: row.id,
  title: row.title,
  projectId: row.projectId,
  projectName: row.projectName,
  projectArchived: row.projectArchivedAt !== null,
  dueOn: dayOf(row.dueOn),
});

/**
 * Of each project in use, the overdue blocker due first (then by id) of its open items held by an open item of another project —
 * of none, or of an archived one — with the item it holds; none for a project no overdue item of another holds. One statement,
 * read from the workspace's overdue open items and their links by `(source_id, kind)`: complete, never a cut, and as cheap at the
 * workspace's hundred thousand links as at ten, since only an overdue blocker is read. The earliest date of each project is found
 * by grouping, and only the links on it are ordered.
 */
const crossProjectBlockersOf = async (
  executor: ProjectsDb,
  workspaceId: string,
  today: string,
): Promise<ReadonlyMap<string, CrossProjectBlocker>> => {
  const rows = await executor
    .with('crossing', (db) =>
      db
        .selectFrom('work_item_links as link')
        .innerJoin(liveItems('held'), 'held.id', 'link.target_id')
        .innerJoin(liveItems('blocker'), 'blocker.id', 'link.source_id')
        .innerJoin('projects as heldProject', 'heldProject.id', 'held.project_id')
        // Work is held, tasks and sub-tasks: a stage waiting is a gate, never counted (`projectHealth`).
        .innerJoin('project_types as heldType', 'heldType.id', 'held.type_id')
        .where('heldType.contains', '=', false)
        .select([
          'held.project_id as heldProjectId',
          'held.id as heldId',
          'blocker.id as blockerId',
          'blocker.due_on as dueOn',
        ])
        .where('link.workspace_id', '=', workspaceId)
        .where('link.kind', '=', 'blocks')
        .where('held.state', '=', 'open')
        .where('blocker.state', '=', 'open')
        // Only an overdue blocker can make it late, and the overdue are few: read from them.
        .where((where) => where('blocker.due_on', '<', where.cast<Date>(where.val(today), 'date')))
        .where('heldProject.archived_at', 'is', null)
        // Another project: a blocker of no project is one too.
        .where((where) =>
          where.or([
            where('blocker.project_id', 'is', null),
            where('blocker.project_id', '!=', where.ref('held.project_id')),
          ]),
        ),
    )
    .with('earliest', (db) =>
      db
        .selectFrom('crossing')
        .select((builder) => [
          'crossing.heldProjectId',
          builder.fn.min('crossing.dueOn').as('dueOn'),
        ])
        .groupBy('crossing.heldProjectId'),
    )
    .selectFrom('crossing')
    .innerJoin('earliest', (join) =>
      join
        .onRef('earliest.heldProjectId', '=', 'crossing.heldProjectId')
        .on((on) => on('crossing.dueOn', 'is not distinct from', on.ref('earliest.dueOn'))),
    )
    .innerJoin(liveItems('held'), 'held.id', 'crossing.heldId')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'crossing.blockerId')
    .leftJoin('projects as blockerProject', 'blockerProject.id', 'blocker.project_id')
    .distinctOn('crossing.heldProjectId')
    .select([
      'crossing.heldProjectId',
      'held.id as heldId',
      'held.title as heldTitle',
      'blocker.id',
      'blocker.title',
      'blocker.project_id as projectId',
      'blockerProject.name as projectName',
      'blockerProject.archived_at as projectArchivedAt',
      'blocker.due_on as dueOn',
    ])
    .orderBy('crossing.heldProjectId')
    .orderBy('blocker.id')
    .orderBy('held.id')
    .$narrowType<{ heldProjectId: string }>()
    .execute();
  return new Map(
    rows.map((row) => [
      row.heldProjectId,
      { item: { id: row.heldId, title: row.heldTitle }, blocker: stepOf(row) },
    ]),
  );
};

/**
 * Every project's facts beyond the dates, in two statements over the workspace (design §6.15's first depth: the sidebar's and
 * a project's head's, and the Overview's with the chains beside).
 */
export const widenedFactsOf = async (
  executor: ProjectsDb,
  workspaceId: string,
  today: string,
): Promise<Widened> => {
  const work = await workLeftOf(executor, workspaceId);
  const blockers = await crossProjectBlockersOf(executor, workspaceId, today);
  const ids = new Set([...work.projects.keys(), ...blockers.keys()]);
  return {
    projects: new Map(
      [...ids].map((id) => [
        id,
        {
          work: work.projects.get(id) ?? NO_WORK_LEFT,
          firstCrossProjectBlocker: blockers.get(id) ?? null,
        },
      ]),
    ),
    workUnder: work.tops,
  };
};

/** The steps' items, each with the open blocker of each due first (the undated last, then by id), and that blocker's project. */
const firstBlockersOf = async (
  executor: ProjectsDb,
  workspaceId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, BlockerStep>> => {
  const rows = await executor
    .selectFrom('work_item_links as link')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'link.source_id')
    .leftJoin('projects as blockerProject', 'blockerProject.id', 'blocker.project_id')
    .distinctOn('link.target_id')
    .select([
      'link.target_id as heldId',
      'blocker.id',
      'blocker.title',
      'blocker.project_id as projectId',
      'blockerProject.name as projectName',
      'blockerProject.archived_at as projectArchivedAt',
      'blocker.due_on as dueOn',
    ])
    .where('link.target_id', '=', (builder) => builder.fn.any(builder.val([...ids])))
    .where('link.workspace_id', '=', workspaceId)
    .where('link.kind', '=', 'blocks')
    .where('blocker.state', '=', 'open')
    .orderBy('link.target_id')
    .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
    .orderBy('blocker.id')
    .execute();
  return new Map(rows.map((row) => [row.heldId, stepOf(row)]));
};

/**
 * The chains of design §6.15 for `detail=cause`: of each project in use, the `BLOCKED_ITEMS_READ_MAX` open items whose first open
 * blocker is due earliest (the undated last, ties by the item's id), in one statement that finds each item's first date by
 * grouping the workspace's links and ranks them within their project; then each chain followed a step at a time through open
 * blockers, each step the open blocker due first (ties by id), `BLOCKER_CHAIN_MAX` statements by `(target_id, kind)` over the ids
 * of the step before, whatever the number of projects. The wait graph has no cycle (D-378), and the bound holds the walk anyway.
 * Steps, not one recursive statement: its estimates are wild enough for the planner to compile it on every read.
 */
export const blockerChainsOf = async (
  executor: ProjectsDb,
  workspaceId: string,
): Promise<ReadonlyMap<string, readonly BlockedChain[]>> => {
  const chosen = await executor
    .selectFrom((outer) =>
      outer
        .selectFrom((inner) =>
          inner
            .selectFrom('work_item_links as link')
            .innerJoin(liveItems('held'), 'held.id', 'link.target_id')
            .innerJoin(liveItems('blocker'), 'blocker.id', 'link.source_id')
            .innerJoin('projects', 'projects.id', 'held.project_id')
            // A blocked task or sub-task: a stage waiting on the one before it, as a template makes them, is a gate, not work.
            .innerJoin('project_types as heldType', 'heldType.id', 'held.type_id')
            .where('heldType.contains', '=', false)
            .select((builder) => [
              'held.id',
              'held.project_id as projectId',
              'held.title',
              'held.due_on as dueOn',
              builder.fn.min('blocker.due_on').as('firstDue'),
            ])
            .where('link.workspace_id', '=', workspaceId)
            .where('link.kind', '=', 'blocks')
            .where('held.state', '=', 'open')
            .where('blocker.state', '=', 'open')
            .where('projects.archived_at', 'is', null)
            .groupBy(['held.id', 'held.project_id', 'held.title', 'held.due_on'])
            .as('firsts'),
        )
        .selectAll('firsts')
        .select((builder) =>
          builder.fn
            .agg<string>('row_number')
            .over((over) =>
              over
                .partitionBy('firsts.projectId')
                .orderBy('firsts.firstDue', (order) => order.asc().nullsLast())
                .orderBy('firsts.id'),
            )
            .as('place'),
        )
        .as('ranked'),
    )
    .select(['ranked.id', 'ranked.projectId', 'ranked.title', 'ranked.dueOn'])
    .where('ranked.place', '<=', String(BLOCKED_ITEMS_READ_MAX))
    .orderBy('ranked.projectId')
    .orderBy('ranked.place')
    .$narrowType<{ projectId: string }>()
    .execute();
  const chains = chosen.map((item) => {
    const steps: BlockerStep[] = [];
    return {
      projectId: item.projectId,
      item: { id: item.id, title: item.title, dueOn: dayOf(item.dueOn) },
      steps,
    };
  });
  let frontier = chains;
  for (let step = 0; step < BLOCKER_CHAIN_MAX; step += 1) {
    // Every step is asked, an empty one too, so the statements are as many whatever the chains are.
    const next = await firstBlockersOf(
      executor,
      workspaceId,
      frontier.map((chain) => chain.steps.at(-1)?.id ?? chain.item.id),
    );
    frontier = frontier.filter((chain) => {
      const blocker = next.get(chain.steps.at(-1)?.id ?? chain.item.id);
      if (blocker === undefined) return false;
      chain.steps.push(blocker);
      return true;
    });
  }
  const byProject = new Map<string, BlockedChain[]>();
  for (const { projectId, ...chain } of chains)
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), chain]);
  return byProject;
};
