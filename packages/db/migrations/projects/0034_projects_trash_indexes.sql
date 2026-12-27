-- purlay: no-transaction
-- projects/0034_projects_trash_indexes
--
-- The two indexes of the trash (D-508, `0033`), in a file of their own: `work_items` holds every item a workspace ever made, so
-- they are built CONCURRENTLY, outside the migrator's transaction (D-86), and no write waits for the build. Both are partial, over
-- the rows in the trash alone, so they hold nothing when they are built and an item in use costs them nothing.
--
--   * `(workspace_id, deletion_id)`: a workspace's deletions in the order they were made, since a deletion's id is made from its
--     moment: the trash's list from its newest, the purge from its oldest, and the items of one deletion.
--   * `(deleted_by)`: the key to `users`, as every key has an index that starts with it.
--
-- There is no `lock_timeout` here, as in `chat/0024`: a build waits for every transaction that began before it, and one cancelled
-- on the way leaves an invalid index. Waiting blocks no writer. A build that failed half way is dropped and built again when the
-- file runs again.
--
-- Undone by a later migration, never by editing this one; the trash is then read from the whole table, and nothing is lost.
--
--   DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_trash;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_deleted_by;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_trash;
CREATE INDEX CONCURRENTLY idx_work_items_trash ON work_items (workspace_id, deletion_id) WHERE deletion_id IS NOT NULL;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_deleted_by;
CREATE INDEX CONCURRENTLY idx_work_items_deleted_by ON work_items (deleted_by) WHERE deleted_by IS NOT NULL;
