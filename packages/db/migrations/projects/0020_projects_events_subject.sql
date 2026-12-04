-- purlay: large-table-ok: project_events was made in this release (0019) and holds a few lines a project, so the update is brief
-- projects/0020_projects_events_subject
--
-- The item or stage a line of the recorded week names, as it was called when the line was written (D-375, r4 F3). A line keeps
-- standing after its item is deleted (`cause_ref` has no key), and with only `cause_ref` it could no longer say whose date moved:
-- read without its item, a task's moved date passed for the project's own. Each line that names an item now keeps that item's
-- number and title beside it, so a deleted one is still named; the week reads the item's current name while it exists.
--
--   * Both columns are NULL where the line names no item, and on a line written before this file whose item was deleted
--     before it ran: nothing remembers what that one was called, and it is said as a deleted item.
--   * The lines already written are given their item's number and title where the item still exists. The table was made in
--     this release (0019), so it is small, and the update runs in the migrator's transaction.
--   * The title is the item's (1 to 200 characters); the number is NULL for an item in no project, as on `work_items`.
--
-- Undone by a later migration, never by editing this one: `ALTER TABLE project_events DROP COLUMN IF EXISTS subject_number,
-- DROP COLUMN IF EXISTS subject_title`. Nothing else reads them; without them a deleted item's line is unnamed again.

ALTER TABLE project_events
    ADD COLUMN subject_number INTEGER CHECK (subject_number IS NULL OR subject_number > 0),
    ADD COLUMN subject_title  TEXT CHECK (subject_title IS NULL OR char_length(subject_title) BETWEEN 1 AND 200);

UPDATE project_events AS line
   SET subject_number = item.number,
       subject_title  = item.title
  FROM work_items AS item
 WHERE item.id = line.cause_ref
   AND item.workspace_id = line.workspace_id;
