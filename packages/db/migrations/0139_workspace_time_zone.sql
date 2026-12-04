-- purlay: large-table-ok: workspaces holds one row a workspace, and the new column is NULL on every row the CHECK reads
-- 0139_workspace_time_zone
--
-- The zone a workspace's days are read in (D-375, amended 2026-12-04): the day a project's change is recorded on, the day a
-- finish is late by, and the daily date check's today. An IANA name, checked and spelled by the service against the runtime's
-- own list (as `users.time_zone`, 0029); NULL until an owner or admin sets one, when the days fall back to the project lead's
-- profile zone, then UTC. Adding a nullable column with no default rewrites nothing.
--
-- Undone by a later migration, never by editing this one: `ALTER TABLE workspaces DROP COLUMN IF EXISTS time_zone`. The days
-- then fall back as they did before this file.

ALTER TABLE workspaces
    ADD COLUMN time_zone VARCHAR(64)
        CONSTRAINT workspaces_time_zone_named CHECK (time_zone IS NULL OR btrim(time_zone) <> '');
