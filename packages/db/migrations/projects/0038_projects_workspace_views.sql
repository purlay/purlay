-- projects/0038_projects_workspace_views
--
-- A workspace's own saved views (D-547, #2386): a filter over the items of all its projects, kept by one person or shared with the
-- workspace. One table made in this release, so nothing is in it yet and its indexes are built here in the migrator's transaction. No
-- existing table is changed and nothing is backfilled.
--
--   * A table of its own rather than `project_saved_views` with an empty project: that table's names, its order and what deletes a view
--     are all by the project, and an older image never looks here, so going back leaves its lists as they were.
--   * The definition is the versioned JSON the API holds to its contract (`WorkspaceViewDefinition`, at most
--     `SAVED_VIEW_DEFINITION_MAX_BYTES` of compact JSON; the check here is a backstop on jsonb's own text). The other columns say what
--     those of `0023` say: `owner_id` whose a personal view is, NULL for a shared one; `created_by` who made it; `name_key` the folded
--     name; `kind` any of the five view types, of which the API takes only the list.
--   * The primary key begins with the workspace: **an id is one workspace's**, so no refusal says that another workspace has it.
--   * Names are unique within a part, the workspace's shared views or one person's own there. A part holds at most fifty, so its key is
--     also what lists it, and the place in the bar (`position`) needs no index. The personal key begins with the person, for the
--     erasure and a departure.
--
-- Locks: `SHARE ROW EXCLUSIVE` on `workspaces` and `users`, for the keys that point at them, each for milliseconds and at most
-- `lock_timeout` in waiting. No table of items or projects is touched.
--
-- Undone by a later migration, never by editing this one. Every workspace view goes with the table; no project's view, project or
-- item changes (docs/runbooks/migrations-0.22.0.md).
--
--   DROP TABLE IF EXISTS workspace_saved_views;

SET LOCAL lock_timeout = '10s';

CREATE TABLE workspace_saved_views (
    id           UUID NOT NULL,                         -- UUIDv7 made by the client: a repeated create names it
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    visibility   TEXT NOT NULL CHECK (visibility IN ('personal', 'shared')),
    owner_id     UUID REFERENCES users(id) ON DELETE CASCADE,
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    name_key     TEXT NOT NULL CHECK (char_length(name_key) BETWEEN 1 AND 240),
    kind         TEXT NOT NULL CHECK (kind IN ('list', 'board', 'timeline', 'calendar', 'workload')),
    definition   JSONB NOT NULL CHECK (jsonb_typeof(definition) = 'object' AND octet_length(definition::text) <= 8192),
    position     INTEGER NOT NULL CHECK (position >= 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (workspace_id, id),
    CONSTRAINT workspace_saved_views_owner_shape CHECK ((visibility = 'personal') = (owner_id IS NOT NULL))
);
CREATE UNIQUE INDEX uq_workspace_saved_views_shared_name ON workspace_saved_views(workspace_id, name_key)
    WHERE visibility = 'shared';
CREATE UNIQUE INDEX uq_workspace_saved_views_personal_name ON workspace_saved_views(owner_id, workspace_id, name_key)
    WHERE owner_id IS NOT NULL;
CREATE INDEX idx_workspace_saved_views_created_by ON workspace_saved_views(created_by) WHERE created_by IS NOT NULL;
