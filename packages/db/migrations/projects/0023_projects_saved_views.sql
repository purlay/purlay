-- projects/0023_projects_saved_views
--
-- Saved views and the views a project opens on (D-377, plan G1.V, views spec v1 §6, the owner's approval of 2026-12-04). Two
-- tables made in this release, so nothing is in them yet and their indexes are built here in the migrator's transaction; and two
-- columns on `projects`, added nullable with no default (no rewrite), each check and key added NOT VALID and validated as a
-- statement of its own (`DATA.md` §5). Every new column is NULL, so the validation finds nothing to refuse, and `projects`
-- needs no new index: the key's first column is its primary key's.
--
--   * `project_saved_views`: a base view type (`kind`), a name and a definition (filters, group, sort, visible fields), the
--     versioned JSON the API holds to its contract (`SavedViewDefinition`, at most `SAVED_VIEW_DEFINITION_MAX_BYTES` of compact
--     JSON; the check here is a backstop on jsonb's own text, which spells the same value with spaces). A view is personal
--     (`owner_id` names whose, and nobody else ever reads it) or shared with the project (`owner_id` NULL). `created_by` says
--     who shared it and outlives an account only as NULL; an erased account is soft-deleted, so it keeps naming the anonymised
--     account (D-256). The standard views (List, Board, ...) are fixed and stored nowhere: `kind` lists all five so a stage that
--     ships one needs no migration, and the API takes only those built. `position` orders a part of the bar: the project's
--     shared views in the lead's order, each person's personal views in their own. Names are unique within a part by
--     `name_key`, one folding for every language that the API computes (`savedViewNameKey`), so the index and the API agree.
--   * `project_view_prefs`: a person's own default view on a project, a standard kind or a saved view, at most one.
--   * `projects.default_kind`, `projects.default_view_id`: the project's default, set by its lead or an admin; both NULL is List.
--     A default saved view is held to the same project by a composite key, and a deleted view clears the defaults that named it
--     (`ON DELETE SET NULL (default_view_id)`), so a deleted view never leaves a project or a person opening on nothing.
--
-- Undone by a later migration, never by editing this one. The views and the defaults go with their tables and columns.
--
--   ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_default_view_fkey,
--       DROP CONSTRAINT IF EXISTS projects_one_default, DROP CONSTRAINT IF EXISTS projects_default_kind_known,
--       DROP COLUMN IF EXISTS default_view_id, DROP COLUMN IF EXISTS default_kind;
--   DROP TABLE IF EXISTS project_view_prefs;
--   DROP TABLE IF EXISTS project_saved_views;

SET LOCAL lock_timeout = '10s';

CREATE TABLE project_saved_views (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the client: a repeated create and an undone delete name it
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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
    CONSTRAINT project_saved_views_owner_shape CHECK ((visibility = 'personal') = (owner_id IS NOT NULL)),
    CONSTRAINT project_saved_views_project_view UNIQUE (project_id, id)
);
CREATE INDEX idx_project_saved_views_workspace ON project_saved_views(workspace_id);
CREATE INDEX idx_project_saved_views_shared ON project_saved_views(project_id, position) WHERE visibility = 'shared';
CREATE INDEX idx_project_saved_views_owner ON project_saved_views(owner_id, project_id, position)
    WHERE owner_id IS NOT NULL;
CREATE INDEX idx_project_saved_views_created_by ON project_saved_views(created_by) WHERE created_by IS NOT NULL;
CREATE UNIQUE INDEX uq_project_saved_views_shared_name ON project_saved_views(project_id, name_key)
    WHERE visibility = 'shared';
CREATE UNIQUE INDEX uq_project_saved_views_personal_name ON project_saved_views(project_id, owner_id, name_key)
    WHERE owner_id IS NOT NULL;

CREATE TABLE project_view_prefs (
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    default_kind    TEXT CHECK (default_kind IN ('list', 'board', 'timeline', 'calendar', 'workload')),
    default_view_id UUID,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, user_id),
    CONSTRAINT project_view_prefs_one_default CHECK (default_kind IS NULL OR default_view_id IS NULL),
    CONSTRAINT project_view_prefs_default_view_fkey FOREIGN KEY (project_id, default_view_id)
        REFERENCES project_saved_views(project_id, id) ON DELETE SET NULL (default_view_id)
);
CREATE INDEX idx_project_view_prefs_workspace ON project_view_prefs(workspace_id);
CREATE INDEX idx_project_view_prefs_user ON project_view_prefs(user_id);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS default_kind TEXT, ADD COLUMN IF NOT EXISTS default_view_id UUID;
ALTER TABLE projects
    ADD CONSTRAINT projects_default_kind_known
        CHECK (default_kind IN ('list', 'board', 'timeline', 'calendar', 'workload')) NOT VALID,
    ADD CONSTRAINT projects_one_default CHECK (default_kind IS NULL OR default_view_id IS NULL) NOT VALID,
    ADD CONSTRAINT projects_default_view_fkey FOREIGN KEY (id, default_view_id)
        REFERENCES project_saved_views(project_id, id) ON DELETE SET NULL (default_view_id) NOT VALID;
ALTER TABLE projects VALIDATE CONSTRAINT projects_default_kind_known;
ALTER TABLE projects VALIDATE CONSTRAINT projects_one_default;
ALTER TABLE projects VALIDATE CONSTRAINT projects_default_view_fkey;
