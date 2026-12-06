-- purlay: no-transaction
-- projects/0012_projects_priority
--
-- An item's priority (design §6.26): none, low, medium, high or urgent, the order the type holds them in, so a later sort by
-- priority is the type's own. Every item has one, `none` until a person sets another. `work_items` holds every item a
-- workspace ever made: the column is added with a constant default, which PostgreSQL records once and does not write into
-- each row, so there is no rewrite and no backfill; outside the migrator's transaction and under a lock timeout, as `0010`.
-- Every step is skipped when the file runs again.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'work_item_priority') THEN
        CREATE TYPE work_item_priority AS ENUM ('none', 'low', 'medium', 'high', 'urgent');
    END IF;
END $$;

SET lock_timeout = '10s';
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS priority work_item_priority NOT NULL DEFAULT 'none';
RESET lock_timeout;
