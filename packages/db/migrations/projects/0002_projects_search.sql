-- purlay: no-transaction
-- projects/0002_projects_search
--
-- The workspace-wide find reads a work item's title and its body for the words (D-285, D-364): the two trigram indexes
-- `issues/0002_issues_search` made, under the work items' names. Each is the trigram index of the folded text, in a
-- workspace, which is the expression the query states (`purlay_fold(title)` compared with the folded words); `purlay_fold`
-- and `pg_trgm` are the core's (`0043`).
--
-- On an upgraded database the issues' indexes moved with the table in `0001` and are renamed here: a change of the catalogue
-- that reads no row, so the upgrade, during which no node reports ready, does not wait for two builds over every title and
-- every body. On a fresh database they are built, outside the migrator's transaction (D-86) so the build does not block the
-- writers. A build interrupted part way leaves its index invalid under its name, which `IF NOT EXISTS` would keep for good:
-- such an index is dropped first, so running the file again builds it again. It is never a working index, so dropping it
-- loses nothing; the lock it takes is the table's for that instant, and waits at most `lock_timeout` for it.

ALTER INDEX IF EXISTS idx_issues_search_title RENAME TO idx_work_items_search_title;
ALTER INDEX IF EXISTS idx_issues_search_body RENAME TO idx_work_items_search_body;

DO $$
DECLARE
    invalid TEXT;
BEGIN
    SET LOCAL lock_timeout = '10s';
    FOR invalid IN
        SELECT built.relname
        FROM pg_index
        JOIN pg_class built ON built.oid = pg_index.indexrelid
        WHERE built.relname IN ('idx_work_items_search_title', 'idx_work_items_search_body')
          AND built.relnamespace = current_schema()::regnamespace
          AND NOT pg_index.indisvalid
    LOOP
        EXECUTE format('DROP INDEX %I', invalid);
    END LOOP;
END $$;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_work_items_search_title
    ON work_items USING gin (workspace_id, purlay_fold(title) gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_work_items_search_body
    ON work_items USING gin (workspace_id, purlay_fold(body) gin_trgm_ops);
