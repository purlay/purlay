-- purlay: no-transaction
-- purlay: large-table-ok: items are numbered a project at a time, at most 5 000 rows a statement, each committed; projects are a few hundred rows a workspace
-- projects/0011_projects_item_keys
--
-- Keys (design §6.26): a project's short key (`IZM`), and each item of a project its number there, so an item reads `IZM-14`.
-- `work_items` holds every item a workspace ever made, so this follows `DATA.md` §5 as `0006`–`0010` do: outside the migrator's
-- transaction, the columns added with no default or a constant one (no rewrite), the backfills committed a project at a time,
-- each check added NOT VALID after them and validated as a statement of its own, the unique indexes built CONCURRENTLY. Every
-- step is skipped or finds nothing left to do when the file runs again.
--
--   * A project's key is made from its name as `projectKeyFrom` makes it (`packages/types/src/projects-keys.ts`): accents off,
--     the dotless ı an i, what is no Latin letter or digit a space; the first letters of up to three words that start with a
--     letter, or the first three letters of the only one, or `PRJ`. Two projects of a workspace never hold one key: the later
--     made (by id) takes the key and the smallest number from 2 that is free, shortened to ten. A test holds the two to one
--     key per name (`projects-migration.integration.test.ts`).
--   * An item's number counts up in its project and is never given twice, a deleted item's included: `last_item_number` is the
--     project's last one given. Existing items are numbered in the order they were made (their ids), a project at a time under
--     its row locked for no key update, as the service takes it to give a number, continuing from the count, so a make in that
--     project at the same moment is numbered before or after the project's turn and never twice.
--   * An item in no project has no number; an item moved into a project is given that project's next.

SET lock_timeout = '10s';

ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS key TEXT,
    ADD COLUMN IF NOT EXISTS last_item_number INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS number INTEGER;

-- The key a name suggests, as `projectKeyFrom` says it. Raised with `translate`, not `upper`, so no collation's rule (the
-- Turkish i → İ) is applied. Dropped at the end of this file: the service makes every later key.
CREATE OR REPLACE FUNCTION purlay_project_key_from(project_name TEXT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    plain TEXT;
    words TEXT[];
    made TEXT;
BEGIN
    plain := replace(replace(regexp_replace(normalize(project_name, NFKD), '[\u0300-\u036f]', '', 'g'), 'ı', 'i'), 'ß', 'ss');
    plain := translate(plain, 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    SELECT coalesce(array_agg(word ORDER BY place), '{}') INTO words
      FROM regexp_split_to_table(plain, '[^A-Za-z0-9]+') WITH ORDINALITY AS split(word, place)
     WHERE word ~ '^[A-Z]';
    IF cardinality(words) > 1 THEN
        SELECT string_agg(left(word, 1), '' ORDER BY place) INTO made
          FROM unnest(words[1:3]) WITH ORDINALITY AS initial(word, place);
    ELSE
        made := left(coalesce(words[1], ''), 3);
    END IF;
    RETURN CASE WHEN made ~ '^[A-Z][A-Z0-9]{1,9}$' THEN made ELSE 'PRJ' END;
END
$$;

-- Each project without a key, a workspace's in the order they were made; a workspace holds a few hundred at most.
DO $$
DECLARE
    project RECORD;
    base TEXT;
    candidate TEXT;
    suffix INTEGER;
BEGIN
    FOR project IN SELECT id, workspace_id, name FROM projects WHERE key IS NULL ORDER BY workspace_id, id LOOP
        base := purlay_project_key_from(project.name);
        candidate := base;
        suffix := 1;
        WHILE EXISTS (SELECT 1 FROM projects WHERE workspace_id = project.workspace_id AND key = candidate) LOOP
            suffix := suffix + 1;
            candidate := left(base, 10 - length(suffix::TEXT)) || suffix::TEXT;
        END LOOP;
        UPDATE projects SET key = candidate WHERE id = project.id;
    END LOOP;
END
$$;

-- Each project's items without a number, a project at a time under its row, each committed.
DO $$
DECLARE
    target UUID;
BEGIN
    FOR target IN SELECT id FROM projects ORDER BY id LOOP
        PERFORM 1 FROM projects WHERE id = target FOR NO KEY UPDATE;
        UPDATE work_items AS item
           SET number = numbered.number
          FROM (SELECT unnumbered.id,
                       (SELECT last_item_number FROM projects WHERE id = target)
                           + row_number() OVER (ORDER BY unnumbered.id) AS number
                  FROM work_items AS unnumbered
                 WHERE unnumbered.project_id = target AND unnumbered.number IS NULL) AS numbered
         WHERE item.id = numbered.id;
        UPDATE projects
           SET last_item_number = greatest(last_item_number,
                   (SELECT coalesce(max(number), 0) FROM work_items WHERE project_id = target))
         WHERE id = target;
        COMMIT;
    END LOOP;
END
$$;

DROP FUNCTION IF EXISTS purlay_project_key_from(TEXT);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'projects'::regclass AND conname = 'projects_key_shape') THEN
        ALTER TABLE projects ADD CONSTRAINT projects_key_shape CHECK (key ~ '^[A-Z][A-Z0-9]{1,9}$') NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'projects'::regclass AND conname = 'projects_last_item_number_range') THEN
        ALTER TABLE projects ADD CONSTRAINT projects_last_item_number_range CHECK (last_item_number >= 0) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_number_in_project') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_number_in_project
            CHECK ((project_id IS NULL) = (number IS NULL) AND (number IS NULL OR number > 0)) NOT VALID;
    END IF;
END $$;

ALTER TABLE projects VALIDATE CONSTRAINT projects_key_shape;
ALTER TABLE projects VALIDATE CONSTRAINT projects_last_item_number_range;
-- A workspace's projects are a few hundred rows: the scan of a NOT NULL is short.
ALTER TABLE projects ALTER COLUMN key SET NOT NULL;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_number_in_project;
RESET lock_timeout;

-- One key per workspace, one number per project; the second also finds an item by its key.
DROP INDEX CONCURRENTLY IF EXISTS idx_projects_workspace_key;
CREATE UNIQUE INDEX CONCURRENTLY idx_projects_workspace_key ON projects(workspace_id, key);
DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_project_number;
CREATE UNIQUE INDEX CONCURRENTLY idx_work_items_project_number ON work_items(project_id, number)
    WHERE number IS NOT NULL;
