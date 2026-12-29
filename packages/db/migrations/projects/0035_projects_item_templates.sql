-- projects/0035_projects_item_templates
--
-- A project's item templates (D-516): an item kept under a name, with its words, its settings and what is under it, to make
-- items from. One table made in this release, so nothing is in it yet and its indexes are built here in the migrator's
-- transaction. No existing table is changed and nothing is backfilled.
--
--   * `definition` is the versioned JSON the API holds to its contract (`ItemTemplateDefinition`, at most
--     `ITEM_TEMPLATE_DEFINITION_MAX_BYTES` of compact JSON); the check here is a backstop on jsonb's own text, which spells the
--     same value with spaces, never twice as long. It names types, statuses, labels, fields and people by id with no key to any:
--     one that is gone is left out when the template is used, and said.
--   * Names are unique within the project by `name_key`, one folding for every language that the API computes
--     (`savedViewNameKey`), so the constraint and the API agree.
--   * `position` is the project's order; its constraint waits for the commit, so an order is written in one statement.
--   * `created_by` says who made it and outlives an account only as NULL; an erased account is soft-deleted, so it keeps naming
--     the anonymised account (D-256).
--
-- Locks: `SHARE ROW EXCLUSIVE` on `projects` and `users`, for the keys that point at them, each for milliseconds and at most
-- `lock_timeout` in waiting.
--
-- Undone by a later migration, never by editing this one. Every template goes with the table; no item made from one changes
-- (docs/runbooks/migrations-0.21.0.md).
--
--   DROP TABLE IF EXISTS project_item_templates;

SET LOCAL lock_timeout = '10s';

CREATE TABLE project_item_templates (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the client: a repeated make names it
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    name_key     TEXT NOT NULL CHECK (char_length(name_key) BETWEEN 1 AND 240),
    definition   JSONB NOT NULL CHECK (jsonb_typeof(definition) = 'object' AND octet_length(definition::text) <= 131072),
    position     INTEGER NOT NULL CHECK (position >= 0),
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT project_item_templates_project_fkey
        FOREIGN KEY (project_id, workspace_id) REFERENCES projects(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT project_item_templates_name_key UNIQUE (project_id, name_key),
    CONSTRAINT project_item_templates_position UNIQUE (project_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_project_item_templates_workspace ON project_item_templates(workspace_id);
CREATE INDEX idx_project_item_templates_created_by ON project_item_templates(created_by) WHERE created_by IS NOT NULL;
