-- projects/0026_projects_my_work_placements
--
-- A person's own sections of My work (D-386, plan G4, the owner's choice MW1 of 2026-12-08): Do today, Do next week and Do
-- later, as Asana's My tasks has them. A placement says when the person plans to do an item assigned to them; it is a second
-- "when" beside the item's due date, which stays the item's, one for everybody, and which a placement never changes. An item
-- assigned to them with no placement is unplaced (no row). One table made in this release, so nothing is in it yet and its
-- indexes are built here in the migrator's transaction.
--
--   * One placement per person and item (the primary key). Only its person ever reads or writes it (the API's rule); the
--     row names nobody else and nobody else's row is ever read with it.
--   * `section` is one of the three fixed keys; Overdue and Today are never stored, they are the due date read by the
--     workspace's day (D-375).
--   * `rank` orders a section: a rank key of `@purlay/types` (`projects-rank.ts`), compared byte by byte as the items' own
--     `rank` is, so a move writes one row.
--   * The item is named with its workspace, by the unique (workspace_id, id) of `0007`, so a placement across two workspaces is
--     unrepresentable; it goes with its item, its person's account and its workspace. Taking it away when the item is given to
--     somebody else, or the person leaves the workspace, is the API's, in the transaction that does it.
--   * `(workspace_id, user_id, section, rank)` serves the last key of a section, a section's renumber, a departure's delete
--     and the purge; `(work_item_id)` the delete of an item's placements when it is given away, and the cascade.
--
-- Undone by a later migration, never by editing this one. The placements go with the table; nothing else reads them.
--
--   DROP TABLE IF EXISTS my_work_placements;

SET LOCAL lock_timeout = '10s';

CREATE TABLE my_work_placements (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    work_item_id UUID NOT NULL,
    section      TEXT NOT NULL CHECK (section IN ('today', 'next_week', 'later')),
    rank         TEXT COLLATE "C" NOT NULL CHECK (rank ~ '^[0-9A-Za-z]{1,48}$'),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, work_item_id),
    CONSTRAINT my_work_placements_item_fkey
        FOREIGN KEY (workspace_id, work_item_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_my_work_placements_section ON my_work_placements(workspace_id, user_id, section, rank);
CREATE INDEX idx_my_work_placements_item ON my_work_placements(work_item_id);
