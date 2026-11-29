-- purlay: no-transaction
-- projects/0002_projects_search
--
-- The workspace-wide find reads a work item's title and its body for the words (D-285, D-364): the two trigram indexes
-- `issues/0002_issues_search` made, under the work items' names. Each is the trigram index of the folded text, in a
-- workspace, which is the expression the query states (`purlay_fold(title)` compared with the folded words); `purlay_fold`
-- and `pg_trgm` are the core's (`0043`).
--
-- On an upgraded database the issues' indexes moved with the table in `0001`; they are dropped and built again under the
-- new names. Outside the migrator's transaction (D-86) so the build does not block the writers, and every drop comes
-- first so a run interrupted mid-build can be run again.

DROP INDEX CONCURRENTLY IF EXISTS idx_issues_search_title;
DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_search_title;
CREATE INDEX CONCURRENTLY idx_work_items_search_title
    ON work_items USING gin (workspace_id, purlay_fold(title) gin_trgm_ops);

DROP INDEX CONCURRENTLY IF EXISTS idx_issues_search_body;
DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_search_body;
CREATE INDEX CONCURRENTLY idx_work_items_search_body
    ON work_items USING gin (workspace_id, purlay_fold(body) gin_trgm_ops);
