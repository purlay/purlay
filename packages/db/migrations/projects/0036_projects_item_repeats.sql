-- projects/0036_projects_item_repeats
--
-- Items that repeat (D-521): what a repeat makes and on which days, and the days it was made on. Two tables made in this release,
-- so nothing is in them yet and their indexes are built here in the migrator's transaction. No existing table is changed and
-- nothing is backfilled.
--
--   * `project_item_repeats.definition` is the repeat's own copy of what it makes, in the form an item template has
--     (`ItemTemplateDefinition`, `projects/0035`), with the same backstop on its size. `parent_id` is the item it is made under, with
--     no key: a parent that is gone, done or elsewhere makes the item at the top of its project, and never deletes the repeat.
--   * `rule` is how often, in the shapes the API holds to its contract (`ItemRepeatRule`); the check here is a backstop. `starts_on` is
--     the day it is counted from, `ends_on` the last day it may fall on, `next_on` the next day it is due, NULL once it has ended.
--   * `refused_at` and `refusal` say that the last try was refused, and why, in a word of the API's.
--   * `created_by` says who set it and outlives an account only as NULL; an erased account is soft-deleted, so it keeps naming
--     the anonymised account (D-256).
--   * `project_item_repeat_runs` holds each day a repeat was made on. **Its primary key is what makes a second item of one day
--     impossible**, whatever two processes do. `item_id` becomes NULL when the item is deleted for good; the day stays, so the item
--     is not made again.
--
-- Locks: `SHARE ROW EXCLUSIVE` on `projects`, `users` and `work_items`, for the keys that point at them, each for milliseconds and
-- at most `lock_timeout` in waiting.
--
-- Undone by a later migration, never by editing this one. Every repeat goes with its table; no item made by one changes
-- (docs/runbooks/migrations-0.21.0.md).
--
--   DROP TABLE IF EXISTS project_item_repeat_runs;
--   DROP TABLE IF EXISTS project_item_repeats;

SET LOCAL lock_timeout = '10s';

CREATE TABLE project_item_repeats (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the client: a repeated make names it
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    definition   JSONB NOT NULL CHECK (jsonb_typeof(definition) = 'object' AND octet_length(definition::text) <= 131072),
    parent_id    UUID,
    rule         JSONB NOT NULL CHECK (jsonb_typeof(rule) = 'object' AND octet_length(rule::text) <= 1024),
    starts_on    DATE NOT NULL,
    ends_on      DATE,
    next_on      DATE,
    paused_at    TIMESTAMPTZ,
    refused_at   TIMESTAMPTZ,
    refusal      TEXT CHECK (char_length(refusal) BETWEEN 1 AND 32),
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- It is due on no day before its first or after its last.
    CONSTRAINT project_item_repeats_days CHECK (ends_on >= starts_on AND next_on BETWEEN starts_on AND COALESCE(ends_on, next_on)),
    CONSTRAINT project_item_repeats_refused_with_reason CHECK ((refused_at IS NULL) = (refusal IS NULL)),
    CONSTRAINT project_item_repeats_project_fkey
        FOREIGN KEY (project_id, workspace_id) REFERENCES projects(id, workspace_id) ON DELETE CASCADE,
    -- What a run names its repeat by: the repeat and its workspace.
    CONSTRAINT project_item_repeats_workspace_repeat UNIQUE (id, workspace_id)
);
-- What is due in a workspace, asked every minute; the export, the purge and the workspace's limit read by it too.
CREATE INDEX idx_project_item_repeats_due ON project_item_repeats(workspace_id, next_on, id);
CREATE INDEX idx_project_item_repeats_project ON project_item_repeats(project_id);
CREATE INDEX idx_project_item_repeats_created_by ON project_item_repeats(created_by) WHERE created_by IS NOT NULL;

CREATE TABLE project_item_repeat_runs (
    repeat_id    UUID NOT NULL,
    occurs_on    DATE NOT NULL,
    workspace_id UUID NOT NULL,
    item_id      UUID,
    made_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (repeat_id, occurs_on),
    CONSTRAINT project_item_repeat_runs_repeat_fkey
        FOREIGN KEY (repeat_id, workspace_id) REFERENCES project_item_repeats(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT project_item_repeat_runs_item_fkey
        FOREIGN KEY (item_id, workspace_id) REFERENCES work_items(id, workspace_id) ON DELETE SET NULL (item_id)
);
-- An item belongs to at most one repeat.
CREATE UNIQUE INDEX idx_project_item_repeat_runs_item ON project_item_repeat_runs(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX idx_project_item_repeat_runs_workspace ON project_item_repeat_runs(workspace_id);
