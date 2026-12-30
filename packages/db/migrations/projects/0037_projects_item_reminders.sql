-- projects/0037_projects_item_reminders
--
-- Reminders on an item (D-522): when a person asked to be reminded of a work item, theirs alone. One table made in this release, so
-- nothing is in it yet and its indexes are built here in the migrator's transaction. No existing table is changed and nothing is
-- backfilled.
--
--   * A reminder is one of two kinds: at a moment (`remind_at`), or so many days before the item's due date (`days_before`). What the
--     second comes to is worked out from the due date when it is read, never stored, so nothing here follows a date that moves.
--   * `told_for` is the due date the second kind was told for: the same date is not told twice, and another one is told again.
--   * The primary key begins with the person. **An id is one person's in one workspace**, so the id somebody else's reminder has is
--     free to everybody, and no refusal says that another reminder exists. A person's own are read by it
--     in one workspace, and deleted by it in all of them when they are erased: so the person comes before the workspace, as in `0026`.
--   * A person has one reminder of an item for one moment or one count of days (`NULLS NOT DISTINCT`: one of the two is always NULL).
--     The key begins with the item and the person, as a follower's does (`0009`): an item's reminders go with it by the key, and an
--     item is of one workspace, so the workspace would tell none apart.
--   * The two partial indexes are what the worker reads a workspace by: those of a moment that has come, and those that follow a due
--     date. **Neither can serve a person's own reads**, so where statistics count no row, those still come by the person's key and
--     never go over the workspace's (as #2837 did). The purge deletes a workspace's items first, and their reminders go with them.
--
-- Locks: `SHARE ROW EXCLUSIVE` on `users` and `work_items`, for the keys that point at them, each for milliseconds and at most
-- `lock_timeout` in waiting.
--
-- Undone by a later migration, never by editing this one. Every reminder goes with the table; no item changes
-- (docs/runbooks/migrations-0.21.0.md).
--
--   DROP TABLE IF EXISTS work_item_reminders;

SET LOCAL lock_timeout = '10s';

CREATE TABLE work_item_reminders (
    id           UUID NOT NULL,                         -- UUIDv7 made by the client: a repeated set names it
    workspace_id UUID NOT NULL,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id      UUID NOT NULL,
    remind_at    TIMESTAMPTZ,
    days_before  SMALLINT CHECK (days_before BETWEEN 0 AND 30),
    told_for     DATE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, workspace_id, id),
    CONSTRAINT work_item_reminders_one_kind CHECK (num_nonnulls(remind_at, days_before) = 1),
    CONSTRAINT work_item_reminders_told_for_a_date CHECK (told_for IS NULL OR days_before IS NOT NULL),
    CONSTRAINT work_item_reminders_item_fkey
        FOREIGN KEY (item_id, workspace_id) REFERENCES work_items(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT work_item_reminders_once UNIQUE NULLS NOT DISTINCT (item_id, user_id, days_before, remind_at)
);
CREATE INDEX idx_work_item_reminders_due ON work_item_reminders(workspace_id, remind_at) WHERE remind_at IS NOT NULL;
CREATE INDEX idx_work_item_reminders_before ON work_item_reminders(workspace_id) WHERE days_before IS NOT NULL;
