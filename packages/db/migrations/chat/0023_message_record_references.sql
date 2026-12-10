-- chat/0023_message_record_references
--
-- Which messages refer to another module's record (D-391): a chat message that names a work item with `[WEB-12](purlay:item/<id>)`
-- is a row here, so the item's "Mentioned in" is one index lookup and not a read of every message. Chat-owned and derived: the
-- message's body is the source, and the send, the edit and the tombstone keep these rows equal to the body in their own
-- transaction. The roadmap's decision 11 (the owner, 2026-12-10) gave this number to item references; the record conversations of
-- the projects design §6.9 take the next free one when they are built.
--
--   * The reference is opaque, `(module, record_type, record_id)`, with no key to the other module's table (D-291 §3): chat knows
--     nothing of how projects stores an item, and a record that is deleted leaves its rows to answer `unavailable`. No label is
--     kept: a title copied here would outlive the reader's right to see it.
--   * Both keys to the message carry its channel and its workspace, so a row cannot name a message of another place, and it goes
--     with the message when the message is deleted for good; a tombstone deletes its rows itself (D-9).
--   * `(workspace_id, module, record_type, record_id, message_id DESC)` is a record's backlinks newest first; it leads with the
--     workspace for the purge. The primary key leads with the message, for the two foreign keys and the edit's replacement.
--   * No backfill: no message written before this release can hold the address, which nothing would have made.
--
-- Undone by a later migration, never by editing this one. The rows are derived, so nothing is lost but the backlinks:
--
--   DROP TABLE IF EXISTS message_record_references;

SET LOCAL lock_timeout = '10s';

CREATE TABLE message_record_references (
    message_id   UUID NOT NULL,
    workspace_id UUID NOT NULL,
    channel_id   UUID NOT NULL,
    module       TEXT NOT NULL CHECK (module ~ '^[a-z][a-z0-9-]{0,31}$'),
    record_type  TEXT NOT NULL CHECK (record_type ~ '^[a-z][a-z0-9_]{0,31}$'),
    record_id    UUID NOT NULL,
    PRIMARY KEY (message_id, module, record_type, record_id),
    CONSTRAINT message_record_references_channel_fkey FOREIGN KEY (message_id, channel_id)
        REFERENCES messages (id, channel_id) ON DELETE CASCADE,
    CONSTRAINT message_record_references_workspace_fkey FOREIGN KEY (message_id, workspace_id)
        REFERENCES messages (id, workspace_id) ON DELETE CASCADE
);
CREATE INDEX idx_message_record_references_record
    ON message_record_references (workspace_id, module, record_type, record_id, message_id DESC);
