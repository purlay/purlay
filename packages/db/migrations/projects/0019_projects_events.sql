-- projects/0019_projects_events
--
-- What happened to a project, as it happened (dashboard v1.7 §1.2, D-375): a log the Overview's "What changed", the weekly
-- review and the exports read, so a week is told as it was recorded and never rebuilt from today's dates (a project that
-- recovered no longer drops out, a moved date no longer reads as a miss). Two tables made in this release, so nothing is in
-- them yet and their indexes are built here in the migrator's transaction.
--
--   * `project_events` is append-only: a row is never changed. It is written in the transaction of the change it records (an
--     item's status, due date, place, make or delete; a project's due date, archive or restore) or by the daily date check,
--     whose rows have no actor and carry a `dedupe_key` (one a project, kind and day), so a restart writes one row a day.
--     `to_health` is the health recorded after the change; health stays derived on read everywhere else (D-366 §6.4). A row
--     goes with its project; `cause_ref` names the item or stage that caused it and has no key, so a deleted item leaves the
--     line standing. `to_date` of a finish is the project's due date when it was finished, so a late finish keeps its days
--     after the date moves.
--   * `project_events_since` holds one row: when recording began. Nothing is backfilled (a rebuilt history would invent
--     dates, the bug this fixes); a workspace's log starts at the later of this and the workspace's making.
--
-- Undone by a later migration, never by editing this one: `DROP TABLE IF EXISTS project_events, project_events_since; DROP
-- TYPE IF EXISTS project_event_kind, project_event_health, project_event_cause`. Nothing else reads them, so dropping them
-- changes no other answer.

CREATE TYPE project_event_kind AS ENUM (
    'health_changed', 'finished', 'reopened', 'due_moved', 'stage_due_moved', 'archived', 'restored'
);
CREATE TYPE project_event_health AS ENUM ('late', 'at_risk', 'on_track', 'empty', 'done');
CREATE TYPE project_event_cause AS ENUM (
    'item_overdue', 'stage_window', 'stage_overdue', 'project_window', 'project_overdue',
    'stage_closed', 'items_done', 'item_reopened', 'due_moved', 'no_items'
);

CREATE TABLE project_events (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the application: time-ordered, the page's cursor
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    occurred_at  TIMESTAMPTZ NOT NULL,
    kind         project_event_kind NOT NULL,
    from_health  project_event_health,
    to_health    project_event_health,
    cause        project_event_cause,
    cause_ref    UUID,
    from_date    DATE,
    to_date      DATE,
    actor_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    dedupe_key   TEXT UNIQUE CHECK (char_length(dedupe_key) <= 120),
    CONSTRAINT project_events_health_shape CHECK (
        (kind IN ('health_changed', 'finished', 'reopened')) = (to_health IS NOT NULL)
    ),
    CONSTRAINT project_events_dates_shape CHECK (
        kind NOT IN ('due_moved', 'stage_due_moved') OR from_date IS NOT NULL OR to_date IS NOT NULL
    )
);
CREATE INDEX idx_project_events_workspace ON project_events(workspace_id, occurred_at DESC);
CREATE INDEX idx_project_events_project ON project_events(project_id, occurred_at DESC);
CREATE INDEX idx_project_events_actor ON project_events(actor_id) WHERE actor_id IS NOT NULL;

CREATE TABLE project_events_since (
    one            BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one),
    recorded_since TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO project_events_since DEFAULT VALUES ON CONFLICT DO NOTHING;
