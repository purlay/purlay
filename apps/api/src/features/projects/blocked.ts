/**
 * What "blocked" means wherever an item is said to be (plan G2, design §6.12, §6.29): open, with an open blocker, by the links'
 * `(target_id, kind)` index; and why, a page's blocked items' blockers in one statement. One definition for the plain list's
 * `blocked=true`, the dashboard's Blocked work count and the drill that lists it, so a list is as long as the number clicked.
 */
import { expressionBuilder, rowsCounted, type Expression, type SqlBool } from '@purlay/db';
import { itemKeyOf, type BlockedBy } from '@purlay/types';
import { liveItems } from './live-items';
import type { ProjectsDb, ProjectsSchema } from './schema';

// Its own builder, over the tables alone: the queries it is used in name the item's table each their own way (`item`, a join).
const tables = expressionBuilder<ProjectsSchema>();

/** Of the item an expression names, whether it waits on open work. */
export type OpenBlockerTest = (item: Expression<string>) => Expression<SqlBool>;

/** By a join the planner may start from either side of: from the few links there are, or from a page of items. */
const joined: OpenBlockerTest = (item) =>
  tables.exists(
    tables
      .selectFrom('work_item_links')
      .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
      .select('work_item_links.id')
      .where('work_item_links.target_id', '=', item)
      .where('work_item_links.kind', '=', 'blocks')
      .where('blocker.state', '=', 'open'),
  );

/**
 * By asking each item for its links, and each link for its blocker's state. `offset 0` keeps the planner from making a join of the
 * `exists`, and the state is a value looked up, which it cannot.
 */
const lookedUp: OpenBlockerTest = (item) =>
  tables.exists(
    tables
      .selectFrom('work_item_links')
      .select('work_item_links.id')
      .where('work_item_links.target_id', '=', item)
      .where('work_item_links.kind', '=', 'blocks')
      .where(
        (link) =>
          link
            .selectFrom(liveItems('blocker'))
            .select('blocker.state')
            .whereRef('blocker.workspace_id', '=', 'work_item_links.workspace_id')
            .whereRef('blocker.id', '=', 'work_item_links.source_id'),
        '=',
        'open',
      )
      .offset(0),
  );

/**
 * The test for a `blocks` link to an item from an open item; the item's own state is the caller's to ask.
 *
 * It is written twice, as the open waits are (`open-waits.ts`), and this is the one place that chooses, by what the statistics say
 * now. Where they count no item or no link, the join read every link once for every item, and every item once for each pair of
 * them, for minutes (#2837); there each is looked up. That one alone would be some 20 ms slower over 50 000 items with few links or
 * none. Both say the same of every item, so a choice the next `ANALYZE` would make otherwise costs time and never an answer.
 */
export const openBlockerTest = async (executor: ProjectsDb): Promise<OpenBlockerTest> => {
  const { counted } = await executor
    .selectFrom(rowsCounted(tables, 'work_items', 'work_item_links'))
    .select('known.counted')
    .executeTakeFirstOrThrow();
  return counted ? joined : lookedUp;
};

/**
 * Why each of a page's open items is blocked: its open blockers' count and the first by due day (the undated last, then by id),
 * in one statement over the page's ids, never one a row. An item with no open blocker is not named.
 */
export const blockedOf = async (
  executor: ProjectsDb,
  ids: readonly string[],
): Promise<Record<string, BlockedBy>> => {
  if (ids.length === 0) return {};
  const rows = await executor
    .selectFrom((from) =>
      from
        .selectFrom('work_item_links')
        .select([
          'work_item_links.workspace_id',
          'work_item_links.target_id',
          'work_item_links.source_id',
        ])
        .where('work_item_links.target_id', 'in', ids)
        .where('work_item_links.kind', '=', 'blocks')
        .offset(0)
        .as('link'),
    )
    // Each blocker looked up by its link, never joined to it (`offset 0`), as `lookedUp` asks for it.
    .innerJoinLateral(
      (from) =>
        from
          .selectFrom(liveItems())
          .select([
            'work_items.id',
            'work_items.title',
            'work_items.number',
            'work_items.project_id',
            'work_items.due_on',
            'work_items.state',
          ])
          .whereRef('work_items.workspace_id', '=', 'link.workspace_id')
          .whereRef('work_items.id', '=', 'link.source_id')
          .offset(0)
          .as('blocker'),
      (join) => join.onTrue(),
    )
    .leftJoin('projects', 'projects.id', 'blocker.project_id')
    .select(['link.target_id', 'blocker.id', 'blocker.title', 'blocker.number', 'projects.key'])
    .where('blocker.state', '=', 'open')
    .orderBy('link.target_id')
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
