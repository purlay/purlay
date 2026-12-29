/**
 * The item at the top of a branch (D-366), for a read that counts items by it: an item's parent, or the parent's own parent where
 * it has one, three levels being all there are.
 *
 * It is looked up by the workspace and the parent's id, never joined. Where the statistics say the table holds no row (an `ANALYZE` beside a large
 * project not committed yet, or right after its items were deleted), a join of the items to themselves looks as cheap with the
 * whole table read for every item as with its key: 25 million rows for a project of 5 000, past the request's deadline (#2807). A
 * lookup has the key as its only way in but a read of the table's pages, which PostgreSQL counts and does not estimate. With the id
 * alone it had another: an index that holds the id in a later column, walked whole for every parent (#2837).
 */
import { expressionBuilder, type AliasableExpression, type Expression } from '@purlay/db';
import { liveItems } from './live-items';
import type { ProjectsSchema } from './schema';

const tables = expressionBuilder<ProjectsSchema>();

/** The id of the item at the top of the branch that what is under `parentId` is in; none where `parentId` is none. */
export const topOfBranch = <Id extends string | null>(
  workspaceId: Expression<string>,
  parentId: Expression<Id>,
): AliasableExpression<Id> =>
  tables.fn
    .coalesce(
      tables
        .selectFrom(liveItems('parent'))
        .select('parent.parent_id')
        .where('parent.workspace_id', '=', workspaceId)
        .where('parent.id', '=', parentId),
      parentId,
    )
    .$castTo<Id>();
