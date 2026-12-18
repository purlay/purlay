-- purlay: large-table-ok: projects is a few hundred rows a workspace (PROJECTS_PER_WORKSPACE_MAX is 500), so its new key is built in milliseconds
-- projects/0029_projects_labels
--
-- A project's labels and the labels its items wear (D-439, plan PR 11, list-table spec §9.4). Two tables made in this release,
-- so nothing is in them yet and their indexes are built here in the migrator's transaction; and one key on `projects`.
--
--   * `project_labels`: a project's own words for its items, each a name of 1 to 40 characters and a tone of the eight a status
--     has (`STATUS_TONES`), in the project's order (`position`, one label a place, checked at the commit so a reorder may swap
--     two). A name is unique in its project by `name_key`, the one folding the API computes for every language
--     (`savedViewNameKey`: Turkish İ, I and ı fold to i), so the index and the API agree. At most `LABELS_PER_PROJECT_MAX` a
--     project, counted by the API under the project's row. `created_by` outlives an account only as NULL; an erased account is
--     soft-deleted, so it keeps naming the anonymised account (D-256).
--   * `work_item_labels`: the labels an item wears, in its order (`position` 0 to 9, one label a place), so an item wears ten at
--     most and its first label, the one a List groups it under, is one row. A row names its item three ways and its label once:
--     by the item's workspace (`(workspace_id, id)` of `0007`), by the item's project (`(project_id, id)` of `0004`) and by the
--     label's project (`(project_id, id)` below). A label of another project or another workspace is unrepresentable, and an
--     item cannot leave its project wearing that project's labels: a move takes them off first, in its own transaction.
--   * `projects (workspace_id, id)` is unique so a label names its project with the project's workspace, as an item's rows name
--     their item. Built here, not CONCURRENTLY: a plain build holds the projects' writes for the milliseconds a few hundred rows a
--     workspace take, waited for at most `lock_timeout`.
--   * Every key leads with a column an index leads with (the `0009` rule), so a cascade or a key's check never scans the table:
--     the item's project key is written item first, served by the primary key, and the label's key label first, served by
--     `(label_id)`, which also serves the snapshot's read of a project's labels; `(workspace_id)` serves the purge and the
--     workspace key, and the partial `(created_by)` an account's erasure.
--
-- Undone by a later migration, never by editing this one. Undoing it DELETES EVERY LABEL and every item's labels: they go with
-- their tables, and nothing else holds them. Take an export first if they are to be kept.
--
--   DROP TABLE IF EXISTS work_item_labels;
--   DROP TABLE IF EXISTS project_labels;
--   DROP INDEX IF EXISTS uq_projects_workspace_project;

SET LOCAL lock_timeout = '10s';

CREATE UNIQUE INDEX uq_projects_workspace_project ON projects(workspace_id, id);

CREATE TABLE project_labels (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the client: a repeated create names it
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    name_key     TEXT NOT NULL CHECK (char_length(name_key) BETWEEN 1 AND 160),
    tone         TEXT NOT NULL
        CHECK (tone IN ('neutral', 'blue', 'violet', 'teal', 'green', 'amber', 'red', 'pink')),
    position     INTEGER NOT NULL CHECK (position >= 0),
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT project_labels_project_fkey
        FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) ON DELETE CASCADE,
    CONSTRAINT project_labels_name_key UNIQUE (project_id, name_key),
    CONSTRAINT project_labels_project_label UNIQUE (project_id, id),
    CONSTRAINT project_labels_workspace_label UNIQUE (workspace_id, id),
    CONSTRAINT project_labels_position UNIQUE (project_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_project_labels_created_by ON project_labels(created_by) WHERE created_by IS NOT NULL;

CREATE TABLE work_item_labels (
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    work_item_id UUID NOT NULL,
    label_id     UUID NOT NULL,
    position     SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 9),
    PRIMARY KEY (work_item_id, label_id),
    CONSTRAINT work_item_labels_position UNIQUE (work_item_id, position),
    CONSTRAINT work_item_labels_item_fkey
        FOREIGN KEY (workspace_id, work_item_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE,
    CONSTRAINT work_item_labels_item_project_fkey
        FOREIGN KEY (work_item_id, project_id) REFERENCES work_items(id, project_id) ON DELETE CASCADE,
    CONSTRAINT work_item_labels_label_fkey
        FOREIGN KEY (label_id, project_id) REFERENCES project_labels(id, project_id) ON DELETE CASCADE
);
CREATE INDEX idx_work_item_labels_label ON work_item_labels(label_id);
CREATE INDEX idx_work_item_labels_workspace ON work_item_labels(workspace_id);
