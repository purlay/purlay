-- purlay: no-transaction
-- projects/0006_projects_depth
--
-- Items nest three levels and carry a start, an estimate, a remaining and the moment they were finished (D-366, design
-- §6.11, §6.13, §6.18). `work_items` holds every item a workspace ever made, so this file follows `DATA.md` §5: outside the
-- migrator's transaction, each column added with no check and a constant default (no rewrite), the backfill in batches that
-- commit, then each check added NOT VALID and validated as a statement of its own. In this order: a NOT VALID check is still
-- applied to every later UPDATE of an old row, so a check added before the backfill would refuse any write to a child row not
-- yet backfilled. Every step is skipped or finds nothing left to do when the file runs again.
--
--   * `depth` is 1 for an item with no parent and its parent's depth plus one otherwise, at most 3; `parent_depth` is written
--     beside `parent_id` so that the key of `0008` can hold a child's depth to its parent's.
--   * The first draft had two levels: an item with a parent is at depth 2. A third level is read by the parent's own parent,
--     so a database that somehow holds one is backfilled right rather than refused by the checks.
--   * `completed_at` is the moment an item reached done. Items done before this file carry their `updated_at`, which is
--     approximate (a later edit moved it), and `DATA.md` says so.
--   * The type's glyph list gains `epic`, the Software team template's own (design §6.11); every value already stored passes.

SET lock_timeout = '10s';

ALTER TABLE work_items
    ADD COLUMN IF NOT EXISTS depth SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS parent_depth SMALLINT,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS starts_on DATE,
    ADD COLUMN IF NOT EXISTS estimate_minutes INTEGER,
    ADD COLUMN IF NOT EXISTS remaining_minutes INTEGER;

-- An item with a parent, a batch at a time by the parent index, until none is left without its parent's depth.
DO $$
DECLARE
    changed INTEGER;
BEGIN
    LOOP
        UPDATE work_items AS child
           SET depth = CASE WHEN parent.parent_id IS NULL THEN 2 ELSE 3 END,
               parent_depth = CASE WHEN parent.parent_id IS NULL THEN 1 ELSE 2 END
          FROM work_items AS parent
         WHERE parent.id = child.parent_id
           AND child.id IN (
               SELECT id FROM work_items
                WHERE parent_id IS NOT NULL AND parent_depth IS NULL
                ORDER BY id LIMIT 5000);
        GET DIAGNOSTICS changed = ROW_COUNT;
        EXIT WHEN changed = 0;
        COMMIT;
    END LOOP;
END $$;

-- A done item's finish, a batch at a time in the order of the key, so each batch starts where the last one ended.
DO $$
DECLARE
    last_id UUID := '00000000-0000-0000-0000-000000000000';
    batch_end UUID;
BEGIN
    LOOP
        SELECT id INTO batch_end
          FROM (SELECT id FROM work_items WHERE id > last_id ORDER BY id LIMIT 5000) AS batch
         ORDER BY id DESC LIMIT 1;
        EXIT WHEN batch_end IS NULL;
        UPDATE work_items SET completed_at = updated_at
         WHERE id > last_id AND id <= batch_end AND state = 'done' AND completed_at IS NULL;
        last_id := batch_end;
        COMMIT;
    END LOOP;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_depth_range') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_depth_range CHECK (depth BETWEEN 1 AND 3) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_depth_root') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_depth_root
            CHECK ((parent_id IS NULL) = (depth = 1)) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_parent_depth_given') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_parent_depth_given
            CHECK ((parent_id IS NULL) = (parent_depth IS NULL)) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_parent_depth_above') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_parent_depth_above
            CHECK (parent_depth IS NULL OR parent_depth = depth - 1) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_dates_in_order') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_dates_in_order
            CHECK (starts_on IS NULL OR due_on IS NULL OR due_on >= starts_on) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_estimate_range') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_estimate_range
            CHECK (estimate_minutes IS NULL OR estimate_minutes BETWEEN 0 AND 59940) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_remaining_range') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_remaining_range
            CHECK (remaining_minutes IS NULL OR remaining_minutes BETWEEN 0 AND 59940) NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_depth_range;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_depth_root;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_parent_depth_given;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_parent_depth_above;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_dates_in_order;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_estimate_range;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_remaining_range;

-- A project's types are a handful of rows each: the check is replaced in place, NOT VALID then validated as the rest.
ALTER TABLE project_types DROP CONSTRAINT IF EXISTS project_types_glyph_known;
ALTER TABLE project_types ADD CONSTRAINT project_types_glyph_known
    CHECK (glyph IN ('item', 'task', 'bug', 'milestone', 'stage', 'document', 'epic')) NOT VALID;
ALTER TABLE project_types VALIDATE CONSTRAINT project_types_glyph_known;

RESET lock_timeout;
