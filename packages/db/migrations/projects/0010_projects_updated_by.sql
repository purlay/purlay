-- purlay: no-transaction
-- projects/0010_projects_updated_by
--
-- Who last changed an item (D-366, design §6.25): what a view says beside a change somebody else made ("changed by Ayşe").
-- A file of its own rather than an edit of `0006`: the migrator records each file's checksum, and every database that already
-- applied `0006`–`0009` would refuse to start on an edited one. `work_items` holds every item a workspace ever made, so this
-- follows `DATA.md` §5 as `0006`–`0008` do: outside the migrator's transaction, the column added with no default (no rewrite),
-- the key added NOT VALID and validated as a statement of its own, the index built CONCURRENTLY. Every step is skipped or
-- finds nothing left to do when the file runs again.
--
--   * No backfill: who last changed an item before this file is not known, and `created_by` would be a guess for every item
--     edited since. Such an item, and one the server changed itself (a departure's fact taking an assignee off), names nobody.
--   * The key is `created_by`'s: an erased account is anonymised and its row stays, so the item keeps naming it, under the
--     anonymised name (D-256); a row deleted outright, which the product never does, leaves the item naming nobody.

SET lock_timeout = '10s';

ALTER TABLE work_items ADD COLUMN IF NOT EXISTS updated_by UUID;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_updated_by_fkey') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_updated_by_fkey
            FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_updated_by_fkey;
RESET lock_timeout;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_updated_by;
CREATE INDEX CONCURRENTLY idx_work_items_updated_by ON work_items(updated_by) WHERE updated_by IS NOT NULL;
