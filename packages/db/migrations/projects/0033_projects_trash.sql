-- purlay: no-transaction
-- projects/0033_projects_trash
--
-- The trash of work items (D-508): a deleted item keeps its row for thirty days, marked, and can be put back with everything
-- that hangs off it. Four nullable columns on `work_items`; no row is changed and none is in the trash yet.
--
--   * `deleted_at`, `deleted_by`: when it was deleted and by whom. `deleted_at` null is an item in use, which is what every
--     reader but the trash reads (`features/projects/live-items.ts`).
--   * `deletion_id`: one for every item that went in the same delete, an item and its branch; what a restore, a delete for good
--     and the purge name. Made from the moment of the delete, so its order is theirs.
--   * `deleted_from_parent_id`: the parent the deleted item sat under. The item itself is taken out from under it (its own
--     `parent_id` cleared), so a row and its parent are in one deletion or both in use: a parent in use moves and is deleted
--     without meeting a child nobody sees. No key: the parent may be gone when the item is put back, which then says so.
--
-- `work_items` holds every item a workspace ever made, so this follows `DATA.md` §5 as `0010` does: outside the migrator's
-- transaction, the columns added with no default (no rewrite), the key and the check added NOT VALID and validated as statements
-- of their own. Every step is skipped or finds nothing left to do when the file runs again. The indexes are `0034`'s.
--
-- Locks: `ACCESS EXCLUSIVE` on `work_items` for each `ALTER` that adds, the catalogue only, and `SHARE ROW EXCLUSIVE` on it and
-- `users` for the key, each for milliseconds and at most `lock_timeout` in waiting; the validations read the table under
-- `SHARE UPDATE EXCLUSIVE`, which reads and writes do not wait for.
--
-- Undone by a later migration, never by editing this one. Without the columns every item in the trash is an item in use again,
-- at the top of its project: empty the trash first, or put back what is to be kept (docs/runbooks/migrations-0.21.0.md).
--
--   ALTER TABLE work_items DROP COLUMN IF EXISTS deleted_from_parent_id, DROP COLUMN IF EXISTS deletion_id,
--       DROP COLUMN IF EXISTS deleted_by, DROP COLUMN IF EXISTS deleted_at;

SET lock_timeout = '10s';

ALTER TABLE work_items
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID,
    ADD COLUMN IF NOT EXISTS deletion_id UUID,
    ADD COLUMN IF NOT EXISTS deleted_from_parent_id UUID;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_deleted_by_fkey') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_deleted_by_fkey
            FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL NOT VALID;
    END IF;
    -- In the trash, a row says when and with what it went; in use, it says neither, nor who nor where from.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_trash_shape') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_trash_shape
            CHECK (
                (deleted_at IS NULL) = (deletion_id IS NULL)
                AND (deleted_at IS NOT NULL OR (deleted_by IS NULL AND deleted_from_parent_id IS NULL))
            ) NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_deleted_by_fkey;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_trash_shape;
RESET lock_timeout;
