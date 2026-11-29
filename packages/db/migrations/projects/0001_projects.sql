-- projects/0001_projects
--
-- The projects module's work items (D-364): every issue of the retired `issues` module becomes a work item with no
-- project. Two paths that end in one table, `work_items`, of exactly one shape:
--
--   * **Upgrade** — a database that applied the issues set (`issues/0001_issues`) has `issues` and no `work_items`. The
--     table is renamed in place, not copied, so its ids, rows and history stay and no second table of personal data is
--     left for no hook to erase (D-254 §4): the table, its type (`issue_status` → `work_item_state`), the column
--     `status` → `state`, its indexes and its constraints. A rename is a catalogue change, not a rewrite of the rows.
--   * **Fresh** — `work_items` is made in the shape `issues` had, under the names the rename gives.
--
-- The migrator applies this set wherever the issues set was applied, whatever `MODULES` says (`RETIRED_SETS` in
-- `packages/db/src/migrator.ts`), so a database that once ran issues always ends with `work_items`. Irreversible but by
-- restoring the backup taken before the upgrade (D-86).
--
--   * Keys run from this module to the core and nowhere else (D-250): the workspace, and the two people an item names,
--     who outlive their rows as NULL. The assignee being a member is the service's check, not a key.
--   * Cascades with the workspace; the workspace's purge empties it by name all the same (`features/projects/module.ts`),
--     because a purged workspace keeps its row as a tombstone and the cascade never fires.

DO $$
DECLARE
    old_name TEXT;
BEGIN
    IF to_regclass('issues') IS NOT NULL AND to_regclass('work_items') IS NULL THEN
        ALTER TYPE issue_status RENAME TO work_item_state;
        ALTER TABLE issues RENAME TO work_items;
        ALTER TABLE work_items RENAME COLUMN status TO state;
        -- Every constraint PostgreSQL named for `issues` (the key, the two checks, the three foreign keys and, from
        -- PostgreSQL 18, one per NOT NULL column) takes the name it would have had on `work_items`.
        FOR old_name IN
            SELECT conname FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname LIKE 'issues\_%'
        LOOP
            EXECUTE format('ALTER TABLE work_items RENAME CONSTRAINT %I TO %I', old_name,
                replace(regexp_replace(old_name, '^issues_', 'work_items_'), '_status_', '_state_'));
        END LOOP;
        ALTER INDEX IF EXISTS idx_issues_workspace RENAME TO idx_work_items_workspace;
        ALTER INDEX IF EXISTS idx_issues_assignee RENAME TO idx_work_items_assignee;
        ALTER INDEX IF EXISTS idx_issues_created_by RENAME TO idx_work_items_created_by;
    ELSIF to_regclass('work_items') IS NULL THEN
        CREATE TYPE work_item_state AS ENUM ('open', 'done');
        -- Written flush left so that `scripts/schema-document.test.ts`, which reads the migrations as text, finds it.
CREATE TABLE work_items (
    id           UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title        TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    body         TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 10000),
    state        work_item_state NOT NULL DEFAULT 'open',
    assignee_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
        -- The list: a workspace's items, newest first, by the key a page continues from.
        CREATE INDEX idx_work_items_workspace ON work_items(workspace_id, id DESC);
        CREATE INDEX idx_work_items_assignee ON work_items(assignee_id) WHERE assignee_id IS NOT NULL;
        CREATE INDEX idx_work_items_created_by ON work_items(created_by) WHERE created_by IS NOT NULL;
    END IF;
END
$$;
