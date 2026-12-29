/**
 * The open work of the projects in use held by an open item, one row for each such link: the one relation the overview's blocked
 * work is read from (`overview-why.ts`).
 *
 * It joins the items twice, and is written twice, for the planner prices a join by the rows the statistics count. Where they count
 * the items (`rowsCounted`), reading them all is dear and looking one up is cheap, whatever else the statistics know: a plain join
 * is safe there, and starts from the few links or reads the items once, by their number. Where they count none, both cost the same,
 * and with the links counted as none too the planner read every item once for every link (538 456 rows for 1 210 items, #2827).
 * There each side is read once and put together by `full join`, which PostgreSQL does by hashing or merging and never by a loop.
 * That one alone would be some 14 ms slower at 50 000 items and 500 links. Only the one that is called for runs.
 */
import {
  expressionBuilder,
  rowsCounted,
  type AliasableExpression,
  type AliasedSelectQueryBuilder,
  type Expression,
  type SqlBool,
} from '@purlay/db';
import { liveItems } from './live-items';
import type { ProjectsSchema } from './schema';

const tables = expressionBuilder<ProjectsSchema>();

/**
 * That an item of the type `typeId` is work: a task or a sub-task, never a stage. Asked as one list read once, whatever the
 * statistics say of the types; `coalesce` keeps the planner from making a join of it.
 */
export const isWork = (
  workspaceId: string,
  typeId: Expression<string | null>,
): Expression<SqlBool> =>
  tables.fn.coalesce(
    tables(
      typeId,
      'in',
      tables
        .selectFrom('project_types')
        .select('project_types.id')
        .where('project_types.workspace_id', '=', workspaceId)
        .where('project_types.contains', '=', false),
    ),
    tables.lit(false),
  );

/** That the project `projectId` names is in use, not archived, asked the same way; no project is not. */
const isInUse = (workspaceId: string, projectId: Expression<string | null>): Expression<SqlBool> =>
  tables.fn.coalesce(
    tables(
      projectId,
      'in',
      tables
        .selectFrom('projects')
        .select('projects.id')
        .where('projects.workspace_id', '=', workspaceId)
        .where('projects.archived_at', 'is', null),
    ),
    tables.lit(false),
  );

/** An open item held, and the open item that holds it. */
export interface OpenWait {
  readonly heldId: string;
  readonly heldProjectId: string | null;
  readonly heldTitle: string;
  readonly heldDueOn: Date | null;
  readonly blockerId: string;
  readonly blockerProjectId: string | null;
  readonly blockerDueOn: Date | null;
}

const linksOf = (
  workspaceId: string,
): AliasedSelectQueryBuilder<{ readonly source_id: string; readonly target_id: string }, 'link'> =>
  tables
    .selectFrom('work_item_links')
    .select(['work_item_links.source_id', 'work_item_links.target_id'])
    .where('work_item_links.workspace_id', '=', workspaceId)
    .where('work_item_links.kind', '=', 'blocks')
    .as('link');

/** That a blocker due on `dueOn` is one asked for: every one where no day is given, else those due before it. */
const isDueBefore = (
  dueOn: Expression<Date | null>,
  before: string | undefined,
): Expression<SqlBool> =>
  before === undefined
    ? tables.lit(true)
    : tables(dueOn, '<', tables.cast<Date>(tables.val(before), 'date'));

/**
 * The waits with each side read once. The rows that found no partner are left out above a fence (`offset 0`): a condition the
 * planner sees through would make the `full join` an inner join again.
 */
const hashedWaits = (
  workspaceId: string,
  blockerDueBefore: string | undefined,
): AliasableExpression<OpenWait> => {
  const openItems = tables
    .selectFrom(liveItems())
    .select(['work_items.id', 'work_items.project_id', 'work_items.title', 'work_items.due_on'])
    .where('work_items.workspace_id', '=', workspaceId)
    .where('work_items.state', '=', 'open')
    .offset(0);
  const blockers = openItems.where((where) =>
    isDueBefore(where.ref('work_items.due_on'), blockerDueBefore),
  );
  const held = openItems
    .where((where) => isInUse(workspaceId, where.ref('work_items.project_id')))
    .where((where) => isWork(workspaceId, where.ref('work_items.type_id')));
  const blocked = tables
    .selectFrom(tables.selectFrom(linksOf(workspaceId)).selectAll('link').offset(0).as('link'))
    .fullJoin(blockers.as('blocker'), 'blocker.id', 'link.source_id')
    .select([
      'link.target_id',
      'blocker.id as blockerId',
      'blocker.project_id as blockerProjectId',
      'blocker.due_on as blockerDueOn',
    ])
    .offset(0);
  const paired = tables
    .selectFrom(blocked.as('blocked'))
    .fullJoin(held.as('held'), 'held.id', 'blocked.target_id')
    .select([
      'held.id as heldId',
      'held.project_id as heldProjectId',
      'held.title as heldTitle',
      'held.due_on as heldDueOn',
      'blocked.blockerId',
      'blocked.blockerProjectId',
      'blocked.blockerDueOn',
    ])
    .offset(0)
    .$castTo<OpenWait>();
  return tables
    .selectFrom(paired.as('paired'))
    .selectAll('paired')
    .where('paired.heldId', 'is not', null)
    .where('paired.blockerId', 'is not', null);
};

/**
 * The waits by a plain join. The project and the type are taken from the held item alone (`left join`, and conditions that hold for
 * no row too, so it stays one): as an inner join the planner may start from the project and read all its items for every link. An
 * item with a type has a project (`work_items_project_shape`); asking for the project itself would open the indexes on it to the same
 * end.
 */
const joinedWaits = (
  workspaceId: string,
  blockerDueBefore: string | undefined,
): AliasableExpression<OpenWait> =>
  tables
    .selectFrom(linksOf(workspaceId))
    .innerJoin(liveItems('held'), 'held.id', 'link.target_id')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'link.source_id')
    .leftJoin('projects as heldProject', 'heldProject.id', 'held.project_id')
    .leftJoin('project_types as heldType', 'heldType.id', 'held.type_id')
    .select([
      'held.id as heldId',
      'held.project_id as heldProjectId',
      'held.title as heldTitle',
      'held.due_on as heldDueOn',
      'blocker.id as blockerId',
      'blocker.project_id as blockerProjectId',
      'blocker.due_on as blockerDueOn',
    ])
    .where('held.state', '=', 'open')
    .where('held.type_id', 'is not', null)
    .where('heldType.contains', 'is not', true)
    .where('heldProject.archived_at', 'is', null)
    .where('blocker.state', '=', 'open')
    .where((where) => isDueBefore(where.ref('blocker.due_on'), blockerDueBefore));

/**
 * Every open task and sub-task of a project in use held by an open item, with both, to be read `from`; with `blockerDueBefore`, a
 * day as `YYYY-MM-DD`, those alone whose blocker is due before it. A stage held is a gate, as a template makes them, and never one
 * of these (`projectHealth`).
 *
 * The one place that chooses between the two ways, by what the statistics say as the statement runs. Both give the same rows
 * (`open-waits.integration.test.ts`), so a choice the next `ANALYZE` would make otherwise costs time and never an answer; it is read
 * once for both, or an `ANALYZE` between two readings could have neither run, or both.
 */
export const openWaits = (
  workspaceId: string,
  blockerDueBefore?: string,
): AliasableExpression<OpenWait> =>
  tables
    .selectFrom(rowsCounted(tables, 'work_items'))
    .innerJoinLateral(
      (from) =>
        from
          .selectFrom(joinedWaits(workspaceId, blockerDueBefore).as('joined'))
          .selectAll('joined')
          .where('known.counted', '=', true)
          .unionAll(
            from
              .selectFrom(hashedWaits(workspaceId, blockerDueBefore).as('hashed'))
              .selectAll('hashed')
              .where('known.counted', '=', false),
          )
          .offset(0)
          .as('wait'),
      (join) => join.onTrue(),
    )
    .selectAll('wait');
