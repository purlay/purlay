-- projects/0003_projects_tables
--
-- Projects, the types and statuses each one has, the workspace's own templates, and an item's place in a project
-- (D-364, design §6.2). A project's types and statuses are its own rows, copied from a template and never shared, so a
-- change in one project never reaches another; a template is one document that is copied whole, never referenced.
--
--   * Every table keys to its workspace and goes with it; the workspace's purge empties them by name all the same, as
--     it does `work_items`, because a purged workspace keeps its row as a tombstone. The people a row names (a project's
--     lead, whoever made a project or a template) outlive their rows as NULL. No key leaves the module but to the core.
--   * A type and a status are unique in their project by `(project_id, id)`, which the item's keys (`0005`) name with
--     the project, so an item cannot hold a type, a status or a parent of another project. Their positions are unique
--     in the project at the end of the transaction, not at each row: the list is replaced whole in its new order, and
--     two rows swap their positions on the way.
--   * `work_items` gains its place: a project, a type, a status, a parent, and a due date. Every item made before this
--     file has none of them, so the five columns are added without a default and nothing is rewritten. The shape check
--     (in a project, a type and a status; outside one, none of the four) is added NOT VALID here, which holds new writes
--     from now on, and validated in `0005` outside a transaction, so the scan of the existing items does not hold the
--     lock this file takes.

CREATE TABLE projects (
    id            UUID PRIMARY KEY,                      -- UUIDv7 made by the application: the page's cursor
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    description   TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 10000),
    lead_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    starts_on     DATE,
    due_on        DATE,
    archived_at   TIMESTAMPTZ,
    -- The name of the template it was made from, when it was: words for a person to read, not a key.
    template_name TEXT CHECK (char_length(template_name) <= 120),
    created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT projects_dates_in_order CHECK (starts_on IS NULL OR due_on IS NULL OR due_on >= starts_on)
);
CREATE INDEX idx_projects_workspace ON projects(workspace_id, id DESC);
CREATE INDEX idx_projects_lead ON projects(lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX idx_projects_created_by ON projects(created_by) WHERE created_by IS NOT NULL;

CREATE TABLE project_types (
    id           UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    position     SMALLINT NOT NULL,
    -- The contract's item glyphs (`WORK_ITEM_GLYPHS` in `packages/types/src/projects.ts`).
    glyph        TEXT NOT NULL,
    -- An item of this type may contain others, and so is a gate (design §6.1).
    contains     BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT project_types_glyph_known
        CHECK (glyph IN ('item', 'task', 'bug', 'milestone', 'stage', 'document')),
    UNIQUE (project_id, id),
    UNIQUE (project_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_project_types_workspace ON project_types(workspace_id);

CREATE TABLE project_statuses (
    id           UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    position     SMALLINT NOT NULL,
    -- What every derived rule reads; the name is what a person sees (design §6.1).
    category     work_item_state NOT NULL,
    UNIQUE (project_id, id),
    UNIQUE (project_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_project_statuses_workspace ON project_statuses(workspace_id);

CREATE TABLE project_templates (
    id           UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    -- Validated whole at the boundary by the contract's schema; only ever read whole and copied whole.
    definition   JSONB NOT NULL CHECK (octet_length(definition::text) <= 65536),
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_project_templates_workspace ON project_templates(workspace_id, id DESC);
CREATE INDEX idx_project_templates_created_by ON project_templates(created_by) WHERE created_by IS NOT NULL;

ALTER TABLE work_items
    ADD COLUMN project_id UUID,
    ADD COLUMN type_id UUID,
    ADD COLUMN status_id UUID,
    ADD COLUMN parent_id UUID,
    ADD COLUMN due_on DATE;
ALTER TABLE work_items ADD CONSTRAINT work_items_project_shape
    CHECK ((project_id IS NULL AND type_id IS NULL AND status_id IS NULL AND parent_id IS NULL)
        OR (project_id IS NOT NULL AND type_id IS NOT NULL AND status_id IS NOT NULL)) NOT VALID;
