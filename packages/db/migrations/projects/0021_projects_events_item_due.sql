-- purlay: large-table-ok: project_events was made in this release (0019) and holds a few lines a project, so the check is brief
-- projects/0021_projects_events_item_due
--
-- A task's or a sub-task's due date moved is a line of the recorded week of its own (D-375, plan G1c): who moved it, which item
-- (`cause_ref`, with the item's number and title kept beside it as 0020 keeps them, so a deleted one stays named), and from which
-- day to which. Until now only a move that changed the project's health was written, on that health line; a move that left the
-- health as it was left no trace, so "what changed" missed it. A stage's and a project's moves keep their own kinds.
--
--   * `item_due_moved` joins `project_event_kind`. A new enum value cannot be used in the transaction that adds it, so the dates
--     check names the kinds as text: the check is the same rule, now with the third kind of moved date.
--   * Nothing is backfilled: the moves before this file were not recorded, and a health line already written keeps its days.
--   * The table was made in this release (0019) and is small; the check is validated here, in the migrator's transaction.
--
-- Undone by a later migration, never by editing this one (an enum value cannot be dropped, so the type is made again):
--
--   DELETE FROM project_events WHERE kind = 'item_due_moved';
--   ALTER TABLE project_events DROP CONSTRAINT project_events_dates_shape;
--   ALTER TYPE project_event_kind RENAME TO project_event_kind_0021;
--   CREATE TYPE project_event_kind AS ENUM (
--       'health_changed', 'finished', 'reopened', 'due_moved', 'stage_due_moved', 'archived', 'restored'
--   );
--   ALTER TABLE project_events DROP CONSTRAINT project_events_health_shape;
--   ALTER TABLE project_events ALTER COLUMN kind TYPE project_event_kind USING kind::text::project_event_kind;
--   DROP TYPE project_event_kind_0021;
--   ALTER TABLE project_events ADD CONSTRAINT project_events_health_shape CHECK (
--       (kind IN ('health_changed', 'finished', 'reopened')) = (to_health IS NOT NULL));
--   ALTER TABLE project_events ADD CONSTRAINT project_events_dates_shape CHECK (
--       kind NOT IN ('due_moved', 'stage_due_moved') OR from_date IS NOT NULL OR to_date IS NOT NULL);
--
-- The lines of moved task dates go with it; the week then reads as it did before this file.

ALTER TYPE project_event_kind ADD VALUE 'item_due_moved';

ALTER TABLE project_events DROP CONSTRAINT project_events_dates_shape;
ALTER TABLE project_events ADD CONSTRAINT project_events_dates_shape CHECK (
    kind::text NOT IN ('due_moved', 'stage_due_moved', 'item_due_moved') OR from_date IS NOT NULL OR to_date IS NOT NULL
);
