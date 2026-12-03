-- purlay: no-transaction
-- projects/0016_projects_search_drop_folded
--
-- The workspace-wide find reads a work item's title and body, and a project's name, by `purlay_fold_bare` and its three trigram
-- indexes (`0015`); no query of the product compares `purlay_fold` of those columns any more (chat's search keeps `purlay_fold`
-- for its own tables). The three indexes of `purlay_fold` that `0002` and `0004` made were kept beside the new ones, and every
-- write of an item's title or body kept both up to date. They are dropped here, outside the migrator's transaction (D-86), so
-- the drop does not block the writers.
--
-- Undone by a later migration, never by editing this one: the three statements that build them again are `0002`'s and
-- `0004`'s, `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_work_items_search_title ON work_items USING gin (workspace_id,
-- purlay_fold(title) gin_trgm_ops)`, the same of `body` (`idx_work_items_search_body`), and of `projects.name`
-- (`idx_projects_search_name`). Nothing reads them, so dropping them changes no answer.

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_search_title;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_search_body;

DROP INDEX CONCURRENTLY IF EXISTS idx_projects_search_name;
