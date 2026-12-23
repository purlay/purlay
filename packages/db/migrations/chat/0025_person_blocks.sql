-- chat/0025_person_blocks
--
-- Who a person blocks, for the whole server (D-478): the people whose messages they are shown without words, and who
-- cannot write to them. Private to `user_id`. Read as each message is read, so lifting a block brings everything back.
-- A new table, no backfill. Undone by a later migration: DROP TABLE person_blocks.
CREATE TABLE person_blocks (
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, blocked_user_id),
    CONSTRAINT person_blocks_another CHECK (user_id <> blocked_user_id)
);
-- Who blocks this author: asked once for each message sent, of everybody it would tell.
CREATE INDEX idx_person_blocks_blocked ON person_blocks (blocked_user_id, user_id);
