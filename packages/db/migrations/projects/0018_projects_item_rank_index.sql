-- purlay: no-transaction
-- projects/0018_projects_item_rank_index
--
-- The sibling reads of manual order (D-366 design §6.28): a make's largest key among its siblings, a reorder's neighbours, a
-- renumber's set, each by project and parent in key order, ties by id. Built CONCURRENTLY, outside the migrator's transaction
-- (D-86), so the build does not block the writers of `work_items`; a build that failed half way leaves an invalid index, which is
-- dropped and built again when the file runs again.
--
-- Undone by a later migration: `DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_sibling_rank`.

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_sibling_rank;
CREATE INDEX CONCURRENTLY idx_work_items_sibling_rank ON work_items(project_id, parent_id, rank, id)
    WHERE project_id IS NOT NULL;
