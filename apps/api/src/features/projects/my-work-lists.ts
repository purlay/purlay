/**
 * My work's two other lists (D-532): the items the caller made, and the items they follow, whoever each is assigned to. Newest
 * made first, a page at a time, on the plain list's own statement (`list.ts`), so what no list shows is not shown here either: an
 * item in the trash, one of an archived project, one of another workspace. A stage is left out, as in My work.
 *
 * - **Only the caller's.** The condition names `context.userId`: no request says whose list it reads.
 * - **What a person may no longer see is asked of the server each time.** Every project is seen by whoever reaches the module in
 *   its workspace, so the membership the route reads first is the whole of it: an item made, or a follow, shows nothing by itself.
 */
import { expressionBuilder, rowsCounted, type Expression, type SqlBool } from '@purlay/db';
import type { MyWorkItemsQuery, MyWorkList, WorkItemPage } from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { workItemPage } from './list';
import type { ProjectsDb, ProjectsSchema } from './schema';

const items = expressionBuilder<ProjectsSchema, 'work_items'>();

/**
 * Whether the person follows the item, which the planner may start from either side of: from the few follows of one person, or
 * from the newest items where they follow many. Where the statistics count no follow it read all of theirs once for every item
 * (as the open waits did, #2837); there each item is asked for its own followers, `FOLLOWERS_PER_ITEM_MAX` at most: `offset 0`
 * keeps the planner from a join, and the person as text from the index of their follows. That alone would walk the whole
 * workspace for somebody who follows little. Both say the same of every item.
 */
const isFollowed = async (executor: ProjectsDb, userId: string): Promise<Expression<SqlBool>> => {
  const { counted } = await executor
    .selectFrom(rowsCounted(items, 'work_items', 'work_item_followers'))
    .select('known.counted')
    .executeTakeFirstOrThrow();
  const follow = items
    .selectFrom('work_item_followers')
    .select('work_item_followers.item_id')
    .whereRef('work_item_followers.item_id', '=', 'work_items.id');
  return items.exists(
    counted
      ? follow.where('work_item_followers.user_id', '=', userId)
      : follow
          .where((of) => of(of.cast<string>('work_item_followers.user_id', 'text'), '=', userId))
          .offset(0),
  );
};

/** What makes an item one of the list's. */
const HELD_BY: Readonly<
  Record<
    MyWorkList,
    (executor: ProjectsDb, userId: string) => Expression<SqlBool> | Promise<Expression<SqlBool>>
  >
> = {
  made: (_executor, userId) => items('work_items.created_by', '=', userId),
  following: isFollowed,
};

/** `GET my-work/items`: a page of the caller's list, newest made first, the last page's `nextCursor` its `before`. */
export const myWorkItemsPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  { list, ...page }: MyWorkItemsQuery,
): Promise<WorkItemPage> =>
  await workItemPage(executor, context, page, {
    onlyWork: true,
    also: await HELD_BY[list](executor, context.userId),
  });
