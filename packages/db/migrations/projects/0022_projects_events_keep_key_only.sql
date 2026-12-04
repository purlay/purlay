-- purlay: large-table-ok: project_events was made in this release (0019) and holds a few lines a project, so the delete is brief
-- projects/0022_projects_events_keep_key_only
--
-- A line of the recorded week keeps the key of the item it names, never its title (D-375, review round 5 F4 and PM 1).
--
--   * `subject_title` goes, with every title it holds. 0020 kept the title a line was written with, and nothing updated it: a
--     task renamed to take a person's name out of it, then deleted, came back under its old title in the week, the screen and
--     the workspace export. A line now keeps `subject_number` alone, read with its project's key ("IZM-8 (deleted item)");
--     while the item exists the week reads its current title by the join it already has.
--   * The lines that recorded a first due date as a move ("moved from none", a `*_due_moved` line with no `from_date`) go. A
--     first date is set, not moved, and the writers no longer record it; the lines already written buried the real moves.
--   * Lines now live as long as their project: the thirteen-month sweep of the daily date check is removed with this file
--     (it ran only while the module was granted and running, D-250 rule 5). They hold no free text, only an actor that an
--     account's erasure anonymises.
--   * The table was made in this release and is small; both statements run in the migrator's transaction. The kinds are
--     compared as text, so a database that applies 0021 in the same run reads the new value.
--
-- Undone by a later migration, never by editing this one. The column comes back empty: the titles and the deleted lines are
-- not restorable, which is the point.
--
--   ALTER TABLE project_events
--       ADD COLUMN subject_title TEXT CHECK (subject_title IS NULL OR char_length(subject_title) BETWEEN 1 AND 200);

DELETE FROM project_events
 WHERE kind::text IN ('due_moved', 'stage_due_moved', 'item_due_moved')
   AND from_date IS NULL;

ALTER TABLE project_events DROP COLUMN subject_title;
