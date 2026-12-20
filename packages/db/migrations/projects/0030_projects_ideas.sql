-- projects/0030_projects_ideas
--
-- Fikirler (D-450): ideas and bugs people capture, the decisions on them, and the work they became. Eight tables made in this release,
-- so nothing is in them yet and their indexes are built here in the migrator's transaction. No existing table is changed.
--
--   * `idea_counters`: one row a workspace, the last `F-n` number given. A number is never given twice, a deleted idea's
--     included. The API takes the next one with one upsert, so two captures never share a number.
--   * `ideas`: one idea or bug. `id` is the client's UUIDv7, so a repeated capture names the same row. What is stored is what a
--     person set (status, score, decision); the stage shown after a Yap (Planlandı, Sürüyor, Yayında, Durdu) is derived from the
--     linked work and never stored. A decision of Sonra or Hayır carries a reason; Sonra carries its day of return. A bug's own
--     fields live only on bugs. `source_message_id` names chat's message with no key across modules: chat owns messages, and a
--     deleted message reads as gone. `author_id`, `scored_by` and `decided_by` outlive an account only as NULL; an erased account
--     is soft-deleted, so they keep naming the anonymised account (D-256).
--   * `idea_votes`, `idea_followers`, `idea_views`: one row a person. `idea_views.seen_at` is what the deciders' rail count reads
--     (an idea returned from Sonra after the view counts again).
--   * `idea_notes`: the notes under an idea, as an item's comments.
--   * `idea_events`: the idea's history, append-only. A merge partner and a work item are kept by id without a key, so history
--     outlives them.
--   * `idea_work_items`: the work an idea became; a work item belongs to at most one idea.
--   * Every row names its idea with the idea's workspace (`(workspace_id, id)` below) and a work item with its own
--     (`(workspace_id, id)` of `0007`), so a row of another workspace is unrepresentable. Every key leads with a column an index
--     leads with (the `0009` rule), so a cascade or a key's check never scans the table: that includes `ideas`' own merge key,
--     read from the side of the idea merged into (`idx_ideas_merged_into`), which a delete of an idea or a workspace's ideas
--     looks up for every row it removes. `projects-migration.integration.test.ts` holds it by counting scans.
--   * A bug's steps are held to the array's size and to each step (1 to 500 characters, never NULL) by one IMMUTABLE function,
--     `idea_steps_are_lines`, since a CHECK cannot read the elements of an array itself.
--
-- Locks: every table is new, so only the keys that point at an existing table touch it: `SHARE ROW EXCLUSIVE` on `workspaces`,
-- `users` and `work_items` until the file commits. A make, change or delete of a workspace, an account or an item waits for the
-- milliseconds it takes, at most `lock_timeout`.
--
-- Undone by a later migration, never by editing this one. Undoing it DELETES EVERY IDEA, decision, vote and note: they go with
-- their tables, and nothing else holds them; the work items made from ideas stay. Take an export first if they are to be kept.
--
--   DROP TABLE IF EXISTS idea_work_items;
--   DROP TABLE IF EXISTS idea_events;
--   DROP TABLE IF EXISTS idea_notes;
--   DROP TABLE IF EXISTS idea_views;
--   DROP TABLE IF EXISTS idea_followers;
--   DROP TABLE IF EXISTS idea_votes;
--   DROP TABLE IF EXISTS ideas;
--   DROP TABLE IF EXISTS idea_counters;
--   DROP FUNCTION IF EXISTS idea_steps_are_lines(TEXT[]);

SET LOCAL lock_timeout = '10s';

-- A CHECK cannot read the elements of an array, so the steps' rule is a function of the array alone: each step is 1 to 500
-- characters, as `IDEA_STEP_MAX` says, and none is NULL. IMMUTABLE, so a constraint may use it.
CREATE FUNCTION idea_steps_are_lines(steps TEXT[]) RETURNS BOOLEAN
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN NOT EXISTS (SELECT 1 FROM unnest(steps) AS step WHERE step IS NULL OR char_length(step) NOT BETWEEN 1 AND 500);

CREATE TABLE idea_counters (
    workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    last_number  INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

CREATE TABLE ideas (
    id                UUID PRIMARY KEY,                      -- UUIDv7 made by the client: a repeated capture names it
    workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    number            INTEGER NOT NULL CHECK (number > 0),
    kind              TEXT NOT NULL CHECK (kind IN ('idea', 'bug')),
    title             TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    note              TEXT CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 10000),
    severity          TEXT CHECK (severity IN ('low', 'medium', 'high', 'critical')),   -- NULL: Belirtilmedi
    environment       TEXT CHECK (environment IS NULL OR char_length(environment) BETWEEN 1 AND 200),
    steps             TEXT[] CHECK (steps IS NULL OR (cardinality(steps) BETWEEN 1 AND 20 AND idea_steps_are_lines(steps))),
    expected          TEXT CHECK (expected IS NULL OR char_length(expected) BETWEEN 1 AND 1000),
    actual            TEXT CHECK (actual IS NULL OR char_length(actual) BETWEEN 1 AND 1000),
    source            TEXT NOT NULL CHECK (source IN ('web', 'phone', 'chat', 'share', 'cli', 'agent')),
    source_message_id UUID,
    status            TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'evaluating', 'decided', 'merged')),
    impact            SMALLINT CHECK (impact BETWEEN 1 AND 3),
    effort            SMALLINT CHECK (effort BETWEEN 1 AND 3),
    confidence        SMALLINT CHECK (confidence BETWEEN 1 AND 3),
    scored_by         UUID REFERENCES users(id) ON DELETE SET NULL,
    scored_at         TIMESTAMPTZ,
    decision          TEXT CHECK (decision IN ('do', 'later', 'no')),
    decision_reason   TEXT CHECK (decision_reason IS NULL OR char_length(decision_reason) BETWEEN 1 AND 500),
    decided_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at        TIMESTAMPTZ,
    revisit_on        DATE,                                  -- the workspace's day Sonra returns on
    returned_at       TIMESTAMPTZ,                           -- when it last came back from Sonra
    merged_into_id    UUID,
    author_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ideas_workspace_number UNIQUE (workspace_id, number),
    CONSTRAINT ideas_workspace_idea UNIQUE (workspace_id, id),
    CONSTRAINT ideas_bug_fields_on_bugs CHECK (kind = 'bug' OR (severity IS NULL AND environment IS NULL
        AND steps IS NULL AND expected IS NULL AND actual IS NULL)),
    CONSTRAINT ideas_source_message CHECK ((source = 'chat') = (source_message_id IS NOT NULL)),
    -- A score is whole or absent.
    CONSTRAINT ideas_score_whole CHECK ((impact IS NULL) = (effort IS NULL) AND (impact IS NULL) = (confidence IS NULL)
        AND (impact IS NULL) = (scored_at IS NULL)),
    CONSTRAINT ideas_decided_has_decision CHECK ((status = 'decided') = (decision IS NOT NULL)),
    CONSTRAINT ideas_decision_dated CHECK ((decision IS NULL) = (decided_at IS NULL)),
    CONSTRAINT ideas_reason_on_later_and_no CHECK (decision IS NULL OR decision = 'do' OR decision_reason IS NOT NULL),
    -- Sonra and only Sonra has a day (IS NOT DISTINCT FROM: no decision means no day either).
    CONSTRAINT ideas_later_has_day CHECK ((decision IS NOT DISTINCT FROM 'later') = (revisit_on IS NOT NULL)),
    CONSTRAINT ideas_merged_has_target CHECK ((status = 'merged') = (merged_into_id IS NOT NULL)),
    CONSTRAINT ideas_not_merged_into_itself CHECK (merged_into_id <> id),
    -- NO ACTION: an idea others were merged into is not deleted; the API refuses first.
    CONSTRAINT ideas_merged_into_fkey FOREIGN KEY (workspace_id, merged_into_id) REFERENCES ideas(workspace_id, id)
);
-- The unique keys lead with workspace_id (the workspace's number, the merge key). The rest of the 0009 rule:
CREATE INDEX idx_ideas_author ON ideas(author_id) WHERE author_id IS NOT NULL;
CREATE INDEX idx_ideas_scored_by ON ideas(scored_by) WHERE scored_by IS NOT NULL;
CREATE INDEX idx_ideas_decided_by ON ideas(decided_by) WHERE decided_by IS NOT NULL;
-- What `return:later` reads every quarter hour, a workspace at a time.
CREATE INDEX idx_ideas_later ON ideas(workspace_id, revisit_on) WHERE decision = 'later';
-- The merge key's own side: deleting an idea, or a workspace's ideas, looks for the ideas merged into it by this index.
CREATE INDEX idx_ideas_merged_into ON ideas(workspace_id, merged_into_id) WHERE merged_into_id IS NOT NULL;
-- One idea a message: a second "Fikre dönüştür" on it finds this one (the API answers 200 with it).
CREATE UNIQUE INDEX uq_ideas_source_message ON ideas(workspace_id, source_message_id) WHERE source_message_id IS NOT NULL;

CREATE TABLE idea_votes (
    workspace_id UUID NOT NULL,
    idea_id      UUID NOT NULL,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (idea_id, user_id),
    CONSTRAINT idea_votes_idea_fkey FOREIGN KEY (workspace_id, idea_id) REFERENCES ideas(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_idea_votes_workspace ON idea_votes(workspace_id);
CREATE INDEX idx_idea_votes_user ON idea_votes(user_id);

CREATE TABLE idea_followers (
    workspace_id UUID NOT NULL,
    idea_id      UUID NOT NULL,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (idea_id, user_id),
    CONSTRAINT idea_followers_idea_fkey FOREIGN KEY (workspace_id, idea_id) REFERENCES ideas(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_idea_followers_workspace ON idea_followers(workspace_id);
CREATE INDEX idx_idea_followers_user ON idea_followers(user_id);

CREATE TABLE idea_views (
    workspace_id UUID NOT NULL,
    idea_id      UUID NOT NULL,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seen_at      TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (idea_id, user_id),
    CONSTRAINT idea_views_idea_fkey FOREIGN KEY (workspace_id, idea_id) REFERENCES ideas(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_idea_views_workspace ON idea_views(workspace_id);
CREATE INDEX idx_idea_views_user ON idea_views(user_id);

CREATE TABLE idea_notes (
    id           UUID PRIMARY KEY,                           -- UUIDv7 made by the client
    workspace_id UUID NOT NULL,
    idea_id      UUID NOT NULL,
    author_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    body         TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    edited_at    TIMESTAMPTZ,
    CONSTRAINT idea_notes_idea_fkey FOREIGN KEY (workspace_id, idea_id) REFERENCES ideas(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_idea_notes_idea ON idea_notes(idea_id, id);
CREATE INDEX idx_idea_notes_workspace ON idea_notes(workspace_id);
CREATE INDEX idx_idea_notes_author ON idea_notes(author_id) WHERE author_id IS NOT NULL;

CREATE TABLE idea_events (
    id            UUID PRIMARY KEY,
    workspace_id  UUID NOT NULL,
    idea_id       UUID NOT NULL,
    occurred_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    kind          TEXT NOT NULL CHECK (kind IN ('captured', 'edited', 'scored', 'decided', 'decision_changed', 'returned',
                      'reconsidered', 'merged_into', 'merged_from', 'converted', 'shipped', 'github_opened', 'undone')),
    actor_id      UUID REFERENCES users(id) ON DELETE SET NULL,  -- NULL for the worker's return
    from_value    TEXT CHECK (from_value IS NULL OR char_length(from_value) <= 40),
    to_value      TEXT CHECK (to_value IS NULL OR char_length(to_value) <= 40),
    reason        TEXT CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500),
    other_idea_id UUID,                                       -- merge partner, kept without a key
    work_item_id  UUID,                                       -- converted / reopened work, kept without a key
    -- What Geri al puts back: the idea's decision columns before this event, and for a merge the votes and followers
    -- it added to the kept idea. Only on decided, decision_changed, reconsidered and merged_from.
    undo_state    JSONB,
    dedupe_key    TEXT UNIQUE,                                -- 'returned:<idea>:<day>', 'shipped:<idea>'
    CONSTRAINT idea_events_undo_state_kinds CHECK (undo_state IS NULL
        OR kind IN ('decided', 'decision_changed', 'reconsidered', 'merged_from')),
    CONSTRAINT idea_events_idea_fkey FOREIGN KEY (workspace_id, idea_id) REFERENCES ideas(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_idea_events_idea ON idea_events(idea_id, occurred_at);
CREATE INDEX idx_idea_events_workspace ON idea_events(workspace_id);
CREATE INDEX idx_idea_events_actor ON idea_events(actor_id) WHERE actor_id IS NOT NULL;

CREATE TABLE idea_work_items (
    workspace_id UUID NOT NULL,
    idea_id      UUID NOT NULL,
    work_item_id UUID NOT NULL,
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (idea_id, work_item_id),
    CONSTRAINT idea_work_items_one_idea UNIQUE (work_item_id),
    CONSTRAINT idea_work_items_idea_fkey
        FOREIGN KEY (workspace_id, idea_id) REFERENCES ideas(workspace_id, id) ON DELETE CASCADE,
    CONSTRAINT idea_work_items_item_fkey
        FOREIGN KEY (workspace_id, work_item_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_idea_work_items_workspace ON idea_work_items(workspace_id);
CREATE INDEX idx_idea_work_items_created_by ON idea_work_items(created_by) WHERE created_by IS NOT NULL;
