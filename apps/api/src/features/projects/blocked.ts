/**
 * What "blocked" means wherever an item is said to be (plan G2, design §6.12, §6.29): open, with an open blocker, by the links'
 * `(target_id, kind)` index; and why, a page's blocked items' blockers in one statement. One definition for the plain list's
 * `blocked=true`, the dashboard's Blocked work count and the drill that lists it, so a list is as long as the number clicked.
 */
import { expressionBuilder, type Expression, type SqlBool } from '@purlay/db';
import { itemKeyOf, type BlockedBy } from '@purlay/types';
import { liveItems } from './live-items';
import type { ProjectsDb, ProjectsSchema } from './schema';

// Its own builder, over the tables alone: the queries it is used in name the item's table each their own way (`item`, a join).
const where = expressionBuilder<ProjectsSchema>();

/** Whether the item `item` names waits on open work: a `blocks` link to it from an open item. Its own state is the caller's. */
export const hasOpenBlocker = (item: Expression<string>): Expression<SqlBool> =>
  where.exists(
    where
      .selectFrom('work_item_links')
      .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
      .select('work_item_links.id')
      .where('work_item_links.target_id', '=', item)
      .where('work_item_links.kind', '=', 'blocks')
      .where('blocker.state', '=', 'open'),
  );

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
    .selectFrom('work_item_links')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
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
