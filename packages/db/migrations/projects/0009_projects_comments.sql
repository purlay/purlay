-- projects/0009_projects_comments
--
-- An item's comments and the people who follow it (D-366, design §6.16, §6.18): two tables made in this release, so nothing
-- is in them yet and their indexes are built here in the migrator's transaction.
--
--   * A comment names its item with the item's workspace, by the unique (workspace_id, id) of `0007`, so a comment of another
--     workspace's item is unrepresentable; it goes with its item. Its kind is a comment a person wrote, or the reason an item
--     was finished over an open blocker (design §6.12), which is never edited or deleted on its own and not counted against
--     an item's comments. Its author outlives it as `NULL`; a person's erasure keeps their words under the anonymised account.
--   * A follower is a person's live wish to be told, keyed by the item and the person: it goes with either.

CREATE TYPE work_item_comment_kind AS ENUM ('comment', 'override_reason');

CREATE TABLE work_item_comments (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the application: the page's cursor
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    item_id      UUID NOT NULL,
    kind         work_item_comment_kind NOT NULL DEFAULT 'comment',
    author_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    body         TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    edited_at    TIMESTAMPTZ,
    CONSTRAINT work_item_comments_item_fkey
        FOREIGN KEY (workspace_id, item_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_work_item_comments_item ON work_item_comments(item_id, id);
CREATE INDEX idx_work_item_comments_workspace ON work_item_comments(workspace_id);
CREATE INDEX idx_work_item_comments_author ON work_item_comments(author_id) WHERE author_id IS NOT NULL;

CREATE TABLE work_item_followers (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    item_id      UUID NOT NULL,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (item_id, user_id),
    CONSTRAINT work_item_followers_item_fkey
        FOREIGN KEY (workspace_id, item_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_work_item_followers_user ON work_item_followers(user_id);
CREATE INDEX idx_work_item_followers_workspace ON work_item_followers(workspace_id);
