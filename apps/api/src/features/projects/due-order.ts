/**
 * Due order: by due day and then id, the undated last, and a page of it (D-364, D-550). `idx_work_items_workspace_due` stands in this
 * order for a whole workspace, so every page is read from its own place in the index and not past the ones before it.
 */
import type { SelectQueryBuilder, Selectable } from '@purlay/db';
import { isIsoDate } from '@purlay/types';
import { invalid, type ITEM_COLUMNS } from './item-row';
import type { ProjectsDb, ProjectsSchema } from './schema';

/** Where a page goes on from: the day (`null` for an undated item) and the id of the last item of the one before. */
interface DueCursor {
  readonly day: string | null;
  readonly id: string;
}

const dueCursorOf = (after: string): DueCursor => {
  const [day = '', id = ''] = after.split('.');
  if (day !== 'none' && !isIsoDate(day)) throw invalid('after', 'Not a cursor this list gave.');
  return { day: day === 'none' ? null : day, id };
};

type Row = Pick<Selectable<ProjectsSchema['work_items']>, (typeof ITEM_COLUMNS)[number]>;
type Items = SelectQueryBuilder<ProjectsSchema, 'work_items', Row>;

const inDueOrder = (statement: Items): Items =>
  statement.orderBy('due_on', (order) => order.asc().nullsLast()).orderBy('id', 'asc');

/** The first `count` rows of `statement` in due order, after the item the cursor `after` names. */
export const rowsInDueOrder = async (
  executor: ProjectsDb,
  statement: Items,
  after: string | undefined,
  count: number,
): Promise<readonly Row[]> => {
  const page = inDueOrder(statement).limit(count);
  if (after === undefined) return await page.execute();
  const { day, id } = dueCursorOf(after);
  if (day === null) return await page.where('due_on', 'is', null).where('id', '>', id).execute();
  // Two ranges of the index, each bounded, in one statement: an "or" of them is a condition on every item from the first. An undated
  // row is after every dated one, which the comparison of rows does not say of it.
  const dated = page.where((where) =>
    where(
      where.refTuple('due_on', 'id'),
      '>',
      where.tuple(where.cast<Date>(where.val(day), 'date'), id),
    ),
  );
  return await executor
    .selectFrom(dated.as('dated'))
    .selectAll('dated')
    .unionAll(
      executor.selectFrom(page.where('due_on', 'is', null).as('undated')).selectAll('undated'),
    )
    .orderBy('due_on', (order) => order.asc().nullsLast())
    .orderBy('id', 'asc')
    .limit(count)
    .execute();
};
