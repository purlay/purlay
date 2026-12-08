/**
 * What the overview reads beyond the dates (design §6.15, plan G5): the work left in each project and each of its stages, the
 * open items held by an open item of another project — complete, counted per the blocker's date, and the blocker due first with
 * its names — and, for `detail=cause`, the chains of at most `BLOCKED_ITEMS_READ_MAX` blocked items per project. A fixed number of
 * statements over the workspace, whatever the number of projects; an archived project has no row, so its items are never the
 * ones held, but an item of an archived project or of none is a blocker like any other.
 *
 * Every read starts from the workspace's own rows (`work_items.workspace_id`, `work_item_links.workspace_id`), and a link joins two
 * items of one workspace by construction (D-378), so nothing of another workspace is ever read. Who may read the names is the
 * overview's reader: every member and every guest let into projects reads every project and item (design §6.7, D-382).
 */
import {
  BLOCKED_ITEMS_READ_MAX,
  BLOCKER_CHAIN_MAX,
  NO_WORK_LEFT,
  type BlockedChain,
  type BlockerStep,
  type CrossProjectBlocker,
  type DatedCount,
  type WorkLeft,
} from '@purlay/types';
import type { Expression } from '@purlay/db';
import { dayOf } from './dates';
import type { ProjectsDb } from './schema';

/** One project's facts beyond the dates, chains apart. */
export interface WidenedFacts {
  readonly work: WorkLeft;
  readonly crossProjectBlockerDueDates: readonly DatedCount[];
  readonly firstCrossProjectBlocker: CrossProjectBlocker | null;
}

/** What `widenedFactsOf` reads: each project's, and the work left under each item at the top of a branch, by its id. */
export interface Widened {
  readonly projects: ReadonlyMap<string, WidenedFacts>;
  readonly workUnder: ReadonlyMap<string, WorkLeft>;
}

export const NOT_WIDENED: WidenedFacts = {
  work: NO_WORK_LEFT,
  crossProjectBlockerDueDates: [],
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
  const groups = await executor
    .selectFrom('work_items as item')
    .innerJoin('projects', 'projects.id', 'item.project_id')
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .leftJoin('work_items as parent', 'parent.id', 'item.parent_id')
    .select((builder) => [
      'item.project_id as projectId',
      // The item at the top of its branch: its parent's parent, else its parent; none for an item at the top.
      builder.fn.coalesce('parent.parent_id', 'item.parent_id').as('topId'),
      'item.assignee_id as assigneeId',
      builder.fn
        .sum<string>(builder.fn.coalesce('item.remaining_minutes', 'item.estimate_minutes'))
        .as('remaining'),
      builder.fn.countAll<string>().as('estimated'),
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
    .where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('work_items as kid')
            .select('kid.id')
            .whereRef('kid.parent_id', '=', 'item.id')
            .where((inner) =>
              inner.or([
                inner('kid.estimate_minutes', 'is not', null),
                inner('kid.remaining_minutes', 'is not', null),
              ]),
            ),
        ),
      ),
    )
    .groupBy([
      'item.project_id',
      (builder): Expression<string | null> =>
        builder.fn.coalesce('parent.parent_id', 'item.parent_id'),
      'item.assignee_id',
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
  const groups = await executor
    .selectFrom('work_items as item')
    .innerJoin('project_types', 'project_types.id', 'item.type_id')
    .leftJoin('work_items as parent', 'parent.id', 'item.parent_id')
    .select((builder) => [
      'item.project_id as projectId',
      builder.fn.coalesce('parent.parent_id', 'item.parent_id').as('topId'),
      builder.fn.countAll<string>().as('count'),
    ])
    .where('item.project_id', '=', (builder) =>
      builder.fn.any(builder.val(projectIds.length === 0 ? [] : [...projectIds])),
    )
    .where('item.workspace_id', '=', workspaceId)
    .where('item.state', '=', 'open')
    .where('item.estimate_minutes', 'is', null)
    .where('item.remaining_minutes', 'is', null)
    .where('project_types.contains', '=', false)
    .where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('work_items as kid')
            .select('kid.id')
            .whereRef('kid.parent_id', '=', 'item.id'),
        ),
      ),
    )
    // No parent standing for it: none, a stage, or one with no estimate of its own, or one with an estimated sub-task.
    .where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('work_items as up')
            .innerJoin('project_types as upType', 'upType.id', 'up.type_id')
            .select('up.id')
            .whereRef('up.id', '=', 'item.parent_id')
            .where('upType.contains', '=', false)
            .where((inner) =>
              inner.or([
                inner('up.estimate_minutes', 'is not', null),
                inner('up.remaining_minutes', 'is not', null),
              ]),
            )
            .where((inner) =>
              inner.not(
                inner.exists(
                  inner
                    .selectFrom('work_items as sibling')
                    .select('sibling.id')
                    .whereRef('sibling.parent_id', '=', 'up.id')
                    .where((deep) =>
                      deep.or([
                        deep('sibling.estimate_minutes', 'is not', null),
                        deep('sibling.remaining_minutes', 'is not', null),
                      ]),
                    ),
                ),
              ),
            ),
        ),
      ),
    )
    .groupBy([
      'item.project_id',
      (builder): Expression<string | null> =>
        builder.fn.coalesce('parent.parent_id', 'item.parent_id'),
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
 * The open items of the workspace's projects in use held by an open item of another project — of none, or of an archived one —
 * by the links' own rows: counted per the blocker's date (each held item once a date, undated blockers left out, as they are
 * never late), and the blocker due first per project (the undated last, then by id) with the item it holds. Two statements;
 * complete, never cut.
 */
const crossProjectBlockersOf = async (
  executor: ProjectsDb,
  workspaceId: string,
): Promise<{
  readonly dated: ReadonlyMap<string, readonly DatedCount[]>;
  readonly first: ReadonlyMap<string, CrossProjectBlocker>;
}> => {
  const crossing = executor
    .selectFrom('work_item_links as link')
    .innerJoin('work_items as held', 'held.id', 'link.target_id')
    .innerJoin('work_items as blocker', 'blocker.id', 'link.source_id')
    .innerJoin('projects as heldProject', 'heldProject.id', 'held.project_id')
    .where('link.workspace_id', '=', workspaceId)
    .where('link.kind', '=', 'blocks')
    .where('held.state', '=', 'open')
    .where('blocker.state', '=', 'open')
    .where('heldProject.archived_at', 'is', null)
    // Another project: a blocker of no project is one too.
    .where((where) =>
      where.or([
        where('blocker.project_id', 'is', null),
        where('blocker.project_id', '!=', where.ref('held.project_id')),
      ]),
    );
  const dated = await crossing
    .select((builder) => [
      'held.project_id as projectId',
      'blocker.due_on as dueOn',
      builder.fn.count<string>('held.id').distinct().as('count'),
    ])
    .where('blocker.due_on', 'is not', null)
    .groupBy(['held.project_id', 'blocker.due_on'])
    .$narrowType<{ projectId: string; dueOn: Date }>()
    .execute();
  const firsts = await crossing
    .leftJoin('projects as blockerProject', 'blockerProject.id', 'blocker.project_id')
    .distinctOn('held.project_id')
    .select([
      'held.project_id as heldProjectId',
      'held.id as heldId',
      'held.title as heldTitle',
      'blocker.id',
      'blocker.title',
      'blocker.project_id as projectId',
      'blockerProject.name as projectName',
      'blockerProject.archived_at as projectArchivedAt',
      'blocker.due_on as dueOn',
    ])
    .orderBy('held.project_id')
    .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
    .orderBy('blocker.id')
    .$narrowType<{ heldProjectId: string }>()
    .execute();
  const byProject = new Map<string, DatedCount[]>();
  for (const row of dated) {
    const dueOn = dayOf(row.dueOn);
    if (dueOn === null) continue;
    const list = byProject.get(row.projectId) ?? [];
    list.push({ dueOn, count: Number(row.count) });
    byProject.set(row.projectId, list);
  }
  return {
    dated: byProject,
    first: new Map(
      firsts.map((row) => [
        row.heldProjectId,
        { item: { id: row.heldId, title: row.heldTitle }, blocker: stepOf(row) },
      ]),
    ),
  };
};

/**
 * Every project's facts beyond the dates, in three statements over the workspace (design §6.15's first depth: the sidebar's and
 * a project's head's, and the Overview's with the chains beside).
 */
export const widenedFactsOf = async (
  executor: ProjectsDb,
  workspaceId: string,
): Promise<Widened> => {
  const work = await workLeftOf(executor, workspaceId);
  const blockers = await crossProjectBlockersOf(executor, workspaceId);
  const ids = new Set([
    ...work.projects.keys(),
    ...blockers.dated.keys(),
    ...blockers.first.keys(),
  ]);
  return {
    projects: new Map(
      [...ids].map((id) => [
        id,
        {
          work: work.projects.get(id) ?? NO_WORK_LEFT,
          crossProjectBlockerDueDates: blockers.dated.get(id) ?? [],
          firstCrossProjectBlocker: blockers.first.get(id) ?? null,
        },
      ]),
    ),
    workUnder: work.tops,
  };
};

/**
 * The chains of design §6.15 for `detail=cause`, one statement: of each project in use, the `BLOCKED_ITEMS_READ_MAX` open items
 * whose first open blocker is due earliest (the undated last, ties by the blocker's id and then the item's), each followed through
 * open blockers, each step the open blocker due first (ties by id), at most `BLOCKER_CHAIN_MAX` steps. A step reads the links by
 * `(target_id, kind)` and the item by its key; the wait graph has no cycle (D-378), and the bound holds the walk anyway.
 */
export const blockerChainsOf = async (
  executor: ProjectsDb,
  workspaceId: string,
): Promise<ReadonlyMap<string, readonly BlockedChain[]>> => {
  const rows = await executor
    // Recursive from the first, so the whole `with` is: the walk below is.
    .withRecursive('firsts', (db) =>
      db
        .selectFrom('work_item_links as link')
        .innerJoin('work_items as held', 'held.id', 'link.target_id')
        .innerJoin('work_items as blocker', 'blocker.id', 'link.source_id')
        .innerJoin('projects', 'projects.id', 'held.project_id')
        .distinctOn('link.target_id')
        .select([
          'link.target_id as itemId',
          'held.project_id as projectId',
          'blocker.id as blockerId',
          'blocker.due_on as blockerDue',
        ])
        .where('link.workspace_id', '=', workspaceId)
        .where('link.kind', '=', 'blocks')
        .where('held.state', '=', 'open')
        .where('blocker.state', '=', 'open')
        .where('projects.archived_at', 'is', null)
        .orderBy('link.target_id')
        .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
        .orderBy('blocker.id'),
    )
    .with('chosen', (db) =>
      db
        .selectFrom((inner) =>
          inner
            .selectFrom('firsts')
            .selectAll('firsts')
            .select((builder) =>
              builder.fn
                .agg<string>('row_number')
                .over((over) =>
                  over
                    .partitionBy('firsts.projectId')
                    .orderBy('firsts.blockerDue', (order) => order.asc().nullsLast())
                    .orderBy('firsts.blockerId')
                    .orderBy('firsts.itemId'),
                )
                .as('place'),
            )
            .as('ranked'),
        )
        .selectAll('ranked')
        .where('ranked.place', '<=', String(BLOCKED_ITEMS_READ_MAX)),
    )
    .withRecursive('walk(itemId, depth, stepId)', (db) =>
      db
        .selectFrom('chosen')
        .select((builder) => [
          'chosen.itemId',
          builder.lit(1).as('depth'),
          'chosen.blockerId as stepId',
        ])
        .unionAll((union) =>
          union
            .selectFrom('walk')
            .innerJoinLateral(
              (lateral) =>
                lateral
                  .selectFrom('work_item_links as link')
                  .innerJoin('work_items as blocker', 'blocker.id', 'link.source_id')
                  .select('blocker.id')
                  .whereRef('link.target_id', '=', 'walk.stepId')
                  .where('link.kind', '=', 'blocks')
                  .where('blocker.state', '=', 'open')
                  .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
                  .orderBy('blocker.id')
                  .limit(1)
                  .as('next'),
              (join) => join.onTrue(),
            )
            .select((builder) => [
              'walk.itemId',
              builder(builder.ref('walk.depth'), '+', 1).as('depth'),
              'next.id as stepId',
            ])
            .where('walk.depth', '<', BLOCKER_CHAIN_MAX),
        ),
    )
    .selectFrom('walk')
    .innerJoin('chosen', 'chosen.itemId', 'walk.itemId')
    .innerJoin('work_items as held', 'held.id', 'walk.itemId')
    .innerJoin('work_items as step', 'step.id', 'walk.stepId')
    .leftJoin('projects as stepProject', 'stepProject.id', 'step.project_id')
    .select([
      'chosen.projectId',
      'held.id as heldId',
      'held.title as heldTitle',
      'held.due_on as heldDue',
      'walk.depth',
      'step.id',
      'step.title',
      'step.project_id as stepProjectId',
      'stepProject.name as projectName',
      'stepProject.archived_at as projectArchivedAt',
      'step.due_on as dueOn',
    ])
    .orderBy('chosen.projectId')
    .orderBy('walk.itemId')
    .orderBy('walk.depth')
    .$narrowType<{ projectId: string }>()
    .execute();
  // The rows come by project, item and step: each item's chain is its steps in order.
  const byItem = new Map<
    string,
    { readonly projectId: string; readonly chain: BlockedChain & { readonly steps: BlockerStep[] } }
  >();
  for (const row of rows) {
    const held = byItem.get(row.heldId) ?? {
      projectId: row.projectId,
      chain: {
        item: { id: row.heldId, title: row.heldTitle, dueOn: dayOf(row.heldDue) },
        steps: [],
      },
    };
    held.chain.steps.push(stepOf({ ...row, projectId: row.stepProjectId }));
    byItem.set(row.heldId, held);
  }
  const chains = new Map<string, BlockedChain[]>();
  for (const { projectId, chain } of byItem.values())
    chains.set(projectId, [...(chains.get(projectId) ?? []), chain]);
  return chains;
};
