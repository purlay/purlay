-- purlay: large-table-ok: a project has at most twelve statuses, so the table is a few rows a project
-- projects/0028_projects_status_wip
--
-- A status's work-in-progress limit (D-396), the Board's column's: how many cards it may hold, and whether one more is only
-- warned of (`soft`) or refused by the server (`hard`, `409 WIP_LIMIT_REACHED`). And two more tones for a status, teal and
-- pink (D-392 left them for this file): `STATUS_TONES` in `packages/types/src/projects.ts` is the list the check holds.
--
--   * `wip_limit` is NULL for no limit, else 1 to 99; `wip_mode` is `soft` until someone chooses `hard`, with or without a
--     limit, so a limit cleared and set again keeps its mode.
--   * Expand only: two columns, the new one with a constant default, so no row is rewritten; the tone check dropped and added
--     wider, which every existing row passes. No backfill: no status has a limit until a person gives it one.
--   * One ALTER TABLE in the migrator's transaction: an ACCESS EXCLUSIVE lock on `project_statuses` alone, for the
--     milliseconds a scan of its few rows takes, waited for at most `lock_timeout`.
--
-- Undone by a later migration, never by editing this one. A status coloured teal or pink meanwhile is first given a tone the
-- narrower check holds; the limits go with their columns:
--
--   UPDATE project_statuses SET tone = 'blue' WHERE tone = 'teal';
--   UPDATE project_statuses SET tone = 'red' WHERE tone = 'pink';
--   ALTER TABLE project_statuses
--       DROP CONSTRAINT IF EXISTS project_statuses_tone_known,
--       ADD CONSTRAINT project_statuses_tone_known
--           CHECK (tone IN ('neutral', 'blue', 'violet', 'green', 'amber', 'red')),
--       DROP COLUMN IF EXISTS wip_limit,
--       DROP COLUMN IF EXISTS wip_mode;

SET LOCAL lock_timeout = '10s';

ALTER TABLE project_statuses
    ADD COLUMN wip_limit SMALLINT,
    ADD COLUMN wip_mode TEXT NOT NULL DEFAULT 'soft',
    ADD CONSTRAINT project_statuses_wip_limit_range CHECK (wip_limit BETWEEN 1 AND 99),
    ADD CONSTRAINT project_statuses_wip_mode_known CHECK (wip_mode IN ('soft', 'hard')),
    DROP CONSTRAINT project_statuses_tone_known,
    ADD CONSTRAINT project_statuses_tone_known
        CHECK (tone IN ('neutral', 'blue', 'violet', 'teal', 'green', 'amber', 'red', 'pink'));
