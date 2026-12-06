-- purlay: no-transaction
-- projects/0015_projects_search_bare
--
-- The workspace-wide find reads a work item's title and body, and a project's name, with the marks folded away as a project's
-- own search does (G0a B4): "igdir" finds "Iğdır", "isik" finds "ışık", "sube" finds "şube", and the other way round. A person
-- typing on a keyboard without the Turkish letters wrote the words the item holds and found nothing, while the search inside
-- the project, which folds marks in the browser, found them.
--
-- `purlay_fold_bare` is `purlay_fold` (the core's, `0043`: lowered by ICU's root collation, the four i's one) with every
-- combining mark taken off after the canonical decomposition, so ğ is g, ş is s, ç is c, ö is o, ü is u and é is e. It is the
-- module's own: chat's search keeps `purlay_fold` and its indexes, and its answers do not change. The folded text is marked C
-- again, as `purlay_fold`'s is, so a LIKE with a C pattern can use the trigram index built on it.
--
-- The three trigram indexes are of that expression, in a workspace, beside the ones of `purlay_fold` (`0002`, `0004`), built
-- outside the migrator's transaction (D-86) so the build does not block the writers. A build interrupted part way leaves its
-- index invalid under its name, which `IF NOT EXISTS` would keep for good: such an index is dropped first, so running the file
-- again builds it again. The indexes of `purlay_fold` are left as they are: dropping them is a decision of its own, with the
-- upgrade's tests that hold them (`projects-migration.integration.test.ts`).

CREATE OR REPLACE FUNCTION purlay_fold_bare(value text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    RETURN regexp_replace(normalize(purlay_fold(value), NFD), '[\u0300-\u036f]', '', 'g') COLLATE "C";

DO $$
DECLARE
    invalid TEXT;
BEGIN
    SET LOCAL lock_timeout = '10s';
    FOR invalid IN
        SELECT built.relname
        FROM pg_index
        JOIN pg_class built ON built.oid = pg_index.indexrelid
        WHERE built.relname IN (
                'idx_work_items_search_title_bare',
                'idx_work_items_search_body_bare',
                'idx_projects_search_name_bare'
            )
          AND built.relnamespace = current_schema()::regnamespace
          AND NOT pg_index.indisvalid
    LOOP
        EXECUTE format('DROP INDEX %I', invalid);
    END LOOP;
END $$;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_work_items_search_title_bare
    ON work_items USING gin (workspace_id, purlay_fold_bare(title) gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_work_items_search_body_bare
    ON work_items USING gin (workspace_id, purlay_fold_bare(body) gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_projects_search_name_bare
    ON projects USING gin (workspace_id, purlay_fold_bare(name) gin_trgm_ops);
