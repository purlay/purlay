-- projects/0032_projects_work_item_github
--
-- A work item's GitHub issue or pull request (D-454), and the record that makes opening an issue recoverable, as chat's `0076`
-- does for a thread. Two tables made in this release, so nothing is in them yet and their indexes are built here in the
-- migrator's transaction. No existing table is changed.
--
--   * `work_item_github_links`: the item's one link, to an issue a decider opened from the item (`created`) or to an issue or
--     pull request that exists (`linked`), with its title and state as GitHub said them at that moment and GitHub's own instant
--     for it. A GitHub item is linked to one work item of a workspace. The repository is held by its number as well as its
--     name, since a name is renamed and a number is not. Only a pull request is merged, and only an issue is opened from an
--     item. The title is GitHub's, cut to 256 characters (`GITHUB_ISSUE_TITLE_MAX`), as chat's links keep it.
--   * `work_item_github_operations`: one attempt to open an issue, keyed by workspace, actor and the client's request id, so a
--     click twice, a retry and a lost answer are one issue. `content_digest` is the SHA-256 of what was asked (the item and the
--     repository, never words); `marker` is the line at the end of the issue's body by which a lost answer is found through
--     GitHub's reads. One operation at a time may be undecided (`pending` or `unknown`) for an item, whoever made it, so two
--     deciders cannot each open one: a second decider's click finds the first's. The rows are swept thirty days after their
--     last change by projects' `sweep:github-operations` worker, as chat's are by its sweep (D-246 §4).
--   * A key names its item as 0031's do, `(work_item_id, workspace_id)` against `work_items`' `(workspace_id, id)` of 0007, so a
--     row of another workspace cannot point at this item; every key leads with a column an index leads with (the 0009 rule).
--
-- Locks: both tables are new, so only the keys that point at an existing table touch it: `SHARE ROW EXCLUSIVE` on `work_items`
-- and `users` until the file commits. A make, change or delete of an item or an account waits for the milliseconds it takes, at
-- most `lock_timeout`.
--
-- Undone by a later migration, never by editing this one. Undoing it forgets which issue or pull request each work item has and
-- every attempt to open one; the issues on GitHub stay.
--
--   DROP TABLE IF EXISTS work_item_github_operations;
--   DROP TABLE IF EXISTS work_item_github_links;

SET LOCAL lock_timeout = '10s';

CREATE TABLE work_item_github_links (
    work_item_id         UUID PRIMARY KEY,
    workspace_id         UUID NOT NULL,
    repository_id        BIGINT NOT NULL CHECK (repository_id > 0),
    repository_full_name TEXT NOT NULL CHECK (char_length(repository_full_name) BETWEEN 3 AND 140),
    kind                 TEXT NOT NULL CHECK (kind IN ('issue', 'pull')),
    number               INTEGER NOT NULL CHECK (number > 0),
    title                TEXT NOT NULL CHECK (char_length(title) <= 256),
    state                TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
    state_at             TIMESTAMPTZ NOT NULL,
    origin               TEXT NOT NULL CHECK (origin IN ('created', 'linked')),
    created_by           UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Only a pull request is merged; only an issue is opened from an item.
    CONSTRAINT work_item_github_links_merged_is_a_pull CHECK (state <> 'merged' OR kind = 'pull'),
    CONSTRAINT work_item_github_links_created_is_an_issue CHECK (origin <> 'created' OR kind = 'issue'),
    CONSTRAINT work_item_github_links_item_fkey
        FOREIGN KEY (work_item_id, workspace_id) REFERENCES work_items(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT work_item_github_links_github_item UNIQUE (workspace_id, repository_id, kind, number)
);
CREATE INDEX idx_work_item_github_links_created_by ON work_item_github_links(created_by) WHERE created_by IS NOT NULL;

CREATE TABLE work_item_github_operations (
    id                   UUID PRIMARY KEY,
    workspace_id         UUID NOT NULL,
    work_item_id         UUID NOT NULL,
    actor_id             UUID REFERENCES users(id) ON DELETE CASCADE,
    client_request_id    UUID NOT NULL,
    content_digest       TEXT COLLATE "C" NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
    repository_id        BIGINT NOT NULL CHECK (repository_id > 0),
    repository_full_name TEXT NOT NULL CHECK (char_length(repository_full_name) BETWEEN 3 AND 140),
    marker               TEXT COLLATE "C" NOT NULL,
    status               TEXT NOT NULL CHECK (status IN ('pending', 'created', 'unknown', 'refused')),
    reason               TEXT CHECK (char_length(reason) BETWEEN 1 AND 32),
    issue_number         INTEGER CHECK (issue_number > 0),
    attempts             INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 20),
    created_at           TIMESTAMPTZ NOT NULL,
    updated_at           TIMESTAMPTZ NOT NULL,
    CONSTRAINT work_item_github_operations_request UNIQUE (workspace_id, actor_id, client_request_id),
    -- A created operation names its issue; a refused one says why; nothing else does either.
    CONSTRAINT work_item_github_operations_created_has_issue CHECK ((status = 'created') = (issue_number IS NOT NULL)),
    CONSTRAINT work_item_github_operations_refused_has_reason CHECK ((status = 'refused') = (reason IS NOT NULL)),
    CONSTRAINT work_item_github_operations_item_fkey
        FOREIGN KEY (work_item_id, workspace_id) REFERENCES work_items(id, workspace_id) ON DELETE CASCADE
);
-- One undecided operation an item, whoever made it: a second decider's click finds the first's.
CREATE UNIQUE INDEX idx_work_item_github_operations_undecided ON work_item_github_operations(work_item_id)
    WHERE status IN ('pending', 'unknown');
CREATE INDEX idx_work_item_github_operations_item ON work_item_github_operations(work_item_id);
CREATE INDEX idx_work_item_github_operations_actor ON work_item_github_operations(actor_id) WHERE actor_id IS NOT NULL;
-- What the sweep deletes by.
CREATE INDEX idx_work_item_github_operations_updated ON work_item_github_operations(updated_at);
