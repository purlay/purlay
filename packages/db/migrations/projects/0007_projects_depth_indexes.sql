-- purlay: no-transaction
-- projects/0007_projects_depth_indexes
--
-- The indexes three levels and the views of a project read by (D-366, design §6.18, §6.23), each built CONCURRENTLY outside
-- the migrator's transaction, each drop first so a build that was cut off is built again (`DATA.md` §5).
--
--   * `(project_id, id, depth)` is unique so that the key of `0008` can name a parent with its depth: a key needs a unique
--     index on the columns it references.
--   * `(workspace_id, id)` is unique so that every row that hangs off an item (a comment, a follower, later a link, a time entry
--     or a timer) names the item's workspace by key, and a row of another workspace's item is unrepresentable. The
--     `(workspace_id, id DESC)` index stays: the list of items with no project pages by it.
--   * A project's board reads its items by status and then by due date.

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_project_item_depth;
CREATE UNIQUE INDEX CONCURRENTLY idx_work_items_project_item_depth ON work_items(project_id, id, depth);

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_workspace_item;
CREATE UNIQUE INDEX CONCURRENTLY idx_work_items_workspace_item ON work_items(workspace_id, id);

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_project_status_due;
CREATE INDEX CONCURRENTLY idx_work_items_project_status_due ON work_items(project_id, status_id, due_on, id)
    WHERE project_id IS NOT NULL;
