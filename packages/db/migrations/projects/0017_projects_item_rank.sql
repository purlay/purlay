-- purlay: no-transaction
-- purlay: large-table-ok: ranks are given a project at a time, at most 5 000 rows a statement, each project committed on its own
-- projects/0017_projects_item_rank
--
-- Manual order (D-366 design §6.28, decision 18): an item of a project has a rank among its siblings, the items of the same
-- project under the same parent, a fractional key of base-62 digits compared byte by byte (`COLLATE "C"`), made by
-- `packages/types/src/projects-rank.ts`. An item in no project has none. `work_items` holds every item a workspace ever made, so
-- this follows `DATA.md` §5 as `0006` and `0011` do: outside the migrator's transaction, the column added nullable with no
-- default (no rewrite), the backfill committed a project at a time, each check added NOT VALID after it and validated as a
-- statement of its own. In this order: a NOT VALID check still applies to every later write of an old row, so a check added
-- before the backfill would refuse any write of an item not yet ranked. Every step is skipped or finds nothing left to do when
-- the file runs again. The index the sibling reads use is `0018`'s, built CONCURRENTLY.
--
--   * Each sibling set is given evenly spaced keys in the order its items were made, which is the order a project's list showed
--     them in until now: their number in the project, then their id (a template makes its stages within one millisecond, where
--     an id alone is random). The keys are `rankSpread`'s, computed here by `purlay_rank_spread` and held to it by a test
--     (`projects-migration.integration.test.ts`); the function is dropped at the end.
--   * A set is given keys only while one of its items has none, and then whole, those without a key first: a make by the new
--     service while this runs ranks its item after its set's largest key, and the set is spread again around it in one statement
--     under the project's row, which a make or a top-level reorder holds too.
--
-- Undone by a later migration, never by editing this one: `ALTER TABLE work_items DROP CONSTRAINT IF EXISTS
-- work_items_rank_shape, DROP CONSTRAINT IF EXISTS work_items_rank_in_project, DROP COLUMN IF EXISTS rank` (with `0018`'s index,
-- which the column's drop takes with it). Nothing else reads the column, so dropping it changes no other answer.

SET lock_timeout = '10s';

ALTER TABLE work_items ADD COLUMN IF NOT EXISTS rank TEXT COLLATE "C";

-- The key at `place` (from 1) of `total` evenly spaced keys: `rankSpread(total)[place - 1]`.
CREATE OR REPLACE FUNCTION purlay_rank_spread(place BIGINT, total BIGINT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    digits CONSTANT TEXT := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    width INTEGER := 1;
    value NUMERIC;
    key TEXT := '';
BEGIN
    WHILE 62::NUMERIC ^ width < 62 * (total + 1) LOOP
        width := width + 1;
    END LOOP;
    value := floor(place * (62::NUMERIC ^ width) / (total + 1));
    FOR position IN 1..width LOOP
        key := substr(digits, (mod(value, 62))::INTEGER + 1, 1) || key;
        value := floor(value / 62);
    END LOOP;
    RETURN rtrim(key, '0');
END
$$;

-- Each project's sets that hold an item without a key, a project at a time under its row, each committed.
DO $$
DECLARE
    target UUID;
BEGIN
    FOR target IN SELECT DISTINCT project_id FROM work_items WHERE rank IS NULL AND project_id IS NOT NULL ORDER BY project_id LOOP
        PERFORM 1 FROM projects WHERE id = target FOR NO KEY UPDATE;
        UPDATE work_items AS item
           SET rank = spread.rank
          FROM (SELECT sibling.id,
                       purlay_rank_spread(row_number() OVER siblings, count(*) OVER (PARTITION BY sibling.parent_id)) AS rank
                  FROM work_items AS sibling
                 WHERE sibling.project_id = target
                   AND EXISTS (SELECT 1 FROM work_items AS unranked
                                WHERE unranked.project_id = target
                                  AND unranked.parent_id IS NOT DISTINCT FROM sibling.parent_id
                                  AND unranked.rank IS NULL)
                WINDOW siblings AS (PARTITION BY sibling.parent_id
                                    ORDER BY sibling.rank IS NOT NULL, sibling.rank, sibling.number, sibling.id)) AS spread
         WHERE item.id = spread.id
           AND item.rank IS DISTINCT FROM spread.rank;
        COMMIT;
    END LOOP;
END
$$;

DROP FUNCTION IF EXISTS purlay_rank_spread(BIGINT, BIGINT);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_rank_in_project') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_rank_in_project
            CHECK ((project_id IS NULL) = (rank IS NULL)) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_rank_shape') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_rank_shape
            CHECK (rank ~ '^[0-9A-Za-z]{1,48}$') NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_rank_in_project;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_rank_shape;
RESET lock_timeout;
