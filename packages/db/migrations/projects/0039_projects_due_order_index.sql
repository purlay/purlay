-- purlay: no-transaction
-- projects/0039_projects_due_order_index
--
-- The items of a whole workspace in due order (D-550, #2386): by the due day, then the id, the undated last, as every list in due
-- order reads them (NULLS LAST is a b-tree's own order). Without it the first page sorts every item of the workspace: 19 to 28 ms at
-- 50,000 items, against 0.1 ms with it. `work_items` holds every item a workspace ever made, so it is built CONCURRENTLY, outside
-- the migrator's transaction (D-86), and no write waits for the build.
--
--   * Whole, not partial. Over the items in use alone (`deleted_at IS NULL`) it spares a read of one item by its id that condition,
--     and where the statistics know nothing of the columns PostgreSQL then takes it for the cheaper way to that item, and walks the
--     workspace for each one (`overview-why.integration.test.ts`). Over the open ones alone a generic plan never uses it: the state
--     reaches the statement as a parameter.
--
-- There is no `lock_timeout` here, as in `0034`: a build waits for every transaction that began before it, and one cancelled on the
-- way leaves an invalid index. Waiting blocks no writer. A build that failed half way is dropped and built again when the file runs
-- again.
--
-- Undone by a later migration, never by editing this one; the list then sorts what it reads, and nothing is lost.
--
--   DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_workspace_due;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_workspace_due;
CREATE INDEX CONCURRENTLY idx_work_items_workspace_due ON work_items (workspace_id, due_on, id);
