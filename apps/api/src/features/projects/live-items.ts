/**
 * The work items in use, the one source every read of them starts from (D-508): a deleted item stays in `work_items` for thirty
 * days, in the trash, and nothing but the trash itself reads it there. It stands wherever the table's name would, in a `from` or a
 * join, under the name the statement gives it:
 *
 *   executor.selectFrom(liveItems()).where('work_items.id', '=', itemId)
 *   executor.selectFrom('work_item_links').innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
 *
 * PostgreSQL pulls the subquery up into the statement, so its plan is the table's with one condition more, and a lock on it
 * (`forUpdate('work_items')`) is a lock on the table's rows, whose condition is asked again of a row that changed while the lock
 * was waited for: a writer that waited for a delete finds the item gone, as it did when the row was.
 *
 * **`notInTrash()`** asks it of an id another table holds, where the statement wants nothing else of the item: a statement that
 * starts from a few links stays one that does. A join lets the planner start from the items instead, and where the statistics say
 * the table is empty (a vacuum beside fifty thousand rows not committed yet) it did, for minutes.
 *
 * **`everyItem()`** is the other source, and says so where it is read: the trash's own statements, and the few that must reach an
 * item wherever it is (a person's departure or erasure, a project's or a workspace's delete, a type or a status still named by
 * a row).
 *
 * The lint refuses the table's own name in a `from` or a join, so a new read chooses one of the two; and a delete of the table's
 * rows outside the files that delete for good (`purlay/live-items`, `scripts/live-items.mjs`).
 */
import {
  expressionBuilder,
  rowWriter,
  type AliasableExpression,
  type AliasedSelectQueryBuilder,
  type Expression,
  type Selectable,
  type SqlBool,
} from '@purlay/db';
import type { ProjectsSchema } from './schema';

type ItemRow = Selectable<ProjectsSchema['work_items']>;

const tables = expressionBuilder<ProjectsSchema>();

/** The items in use, named `work_items`, or `alias` where a statement holds them more than once. */
export function liveItems(): AliasedSelectQueryBuilder<ItemRow, 'work_items'>;
export function liveItems<Alias extends string>(
  alias: Alias,
): AliasedSelectQueryBuilder<ItemRow, Alias>;
export function liveItems(alias = 'work_items'): AliasedSelectQueryBuilder<ItemRow, string> {
  return tables.selectFrom('work_items').selectAll().where('deleted_at', 'is', null).as(alias);
}

/** Whether the item `id` names, by a key that holds it to one, is in use. */
export const notInTrash = (id: Expression<string>): Expression<SqlBool> =>
  tables.not(
    tables.exists(
      tables
        .selectFrom('work_items as trashed')
        .select('trashed.id')
        .where('trashed.id', '=', id)
        .where('trashed.deleted_at', 'is not', null),
    ),
  );

/**
 * The item in use that `id` names in the workspace, all its columns, for a `join lateral`: looked up row by row
 * by the workspace and the id, and never joined, for `offset 0` keeps the planner from it. Where the statistics count no item, a join
 * looks as cheap with every item read for every row as with the key (`branch-top.ts`, #2837).
 */
export const itemLookedUp = (
  workspaceId: string | Expression<string>,
  id: Expression<string | null>,
): AliasableExpression<ItemRow> =>
  tables
    .selectFrom(liveItems())
    .selectAll('work_items')
    .where('work_items.workspace_id', '=', workspaceId)
    .where('work_items.id', '=', id)
    .offset(0);

/** Every item, those in the trash too, named as `liveItems` names them: for a statement that must reach both. */
export function everyItem(): AliasedSelectQueryBuilder<ItemRow, 'work_items'>;
export function everyItem<Alias extends string>(
  alias: Alias,
): AliasedSelectQueryBuilder<ItemRow, Alias>;
export function everyItem(alias = 'work_items'): AliasedSelectQueryBuilder<ItemRow, string> {
  return tables.selectFrom('work_items').selectAll().as(alias);
}

/** The items in use, each with the transaction that wrote its row last (`rowWriter`), which a subquery does not carry by itself. */
export const liveItemsAndWriters = (): AliasedSelectQueryBuilder<
  ItemRow & { readonly row_writer: string },
  'work_items'
> =>
  tables
    .selectFrom('work_items')
    .selectAll()
    .select((item) => rowWriter(item, 'work_items').as('row_writer'))
    .where('deleted_at', 'is', null)
    .as('work_items');
