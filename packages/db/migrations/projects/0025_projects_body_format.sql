-- purlay: no-transaction
-- projects/0025_projects_body_format
--
-- How an item's description is written (D-384, the owner's approval of 2026-12-08): `plain`, the words as typed, which a
-- screen draws as they are with their line breaks; or `markdown`, written by the formatted editor and drawn by the one
-- renderer. Every description stored before is plain, so it reads exactly as it did; the editor's first save of one writes
-- its words as escaped Markdown and sets `markdown`; one made in the editor or the New item dialog is `markdown` from the
-- start. The text and its limit are unchanged.
--
-- `work_items` holds every item a workspace ever made, so this follows `DATA.md` §5: outside the migrator's transaction, the
-- column added with a constant default (no rewrite, every row `plain`), the check added NOT VALID and validated as a
-- statement of its own. There is no backfill: the default is what every existing row is. Each step finds nothing left to do
-- when the file runs again.
--
-- Undone by a later migration, never by editing this one. Rows written `markdown` meanwhile keep their Markdown characters
-- and are read as plain again:
--
--   ALTER TABLE work_items DROP COLUMN IF EXISTS body_format;

SET lock_timeout = '10s';

ALTER TABLE work_items ADD COLUMN IF NOT EXISTS body_format TEXT NOT NULL DEFAULT 'plain';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_body_format_known') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_body_format_known CHECK (body_format IN ('plain', 'markdown')) NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_body_format_known;
RESET lock_timeout;
