-- chat/0026_content_reports
--
-- What a person reported and what was decided (D-479): a message or a person of a workspace, with a reason and a note.
-- `message_content` is the reported words as they stood, so deleting the message does not take the evidence; it goes with
-- the message's own row, is emptied by a content erasure, and the whole row has a limited life (`sweep:reports`).
-- `report_letters` is when each person was last mailed that reports wait for them. New tables, no backfill.
-- Undone by a later migration: DROP TABLE report_letters; DROP TABLE content_reports.
CREATE TABLE content_reports (
    id               UUID PRIMARY KEY,
    workspace_id     UUID NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    -- Null once the person who reported is erased; their note goes with it.
    reporter_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    reported_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- Null for a report of the person themselves.
    message_id       UUID,
    message_content  TEXT,
    reason           TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'hate', 'violence', 'sexual', 'illegal', 'other')),
    note             TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
    created_at       TIMESTAMPTZ NOT NULL,
    closed_at        TIMESTAMPTZ,
    closed_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    outcome          TEXT CHECK (outcome IN ('dismissed', 'message_deleted', 'member_removed', 'account_suspended')),
    CONSTRAINT content_reports_message_workspace_fkey FOREIGN KEY (message_id, workspace_id)
        REFERENCES messages (id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT content_reports_another CHECK (reporter_id IS NULL OR reporter_id <> reported_user_id),
    CONSTRAINT content_reports_closed_with_an_outcome CHECK ((closed_at IS NULL) = (outcome IS NULL)),
    CONSTRAINT content_reports_words_are_a_message CHECK (message_id IS NOT NULL OR message_content IS NULL)
);
-- One open report of one thing by one person: reporting it again is the same report.
CREATE UNIQUE INDEX uq_content_reports_open_message
    ON content_reports (reporter_id, message_id) WHERE closed_at IS NULL AND message_id IS NOT NULL;
CREATE UNIQUE INDEX uq_content_reports_open_person
    ON content_reports (reporter_id, workspace_id, reported_user_id) WHERE closed_at IS NULL AND message_id IS NULL;
-- A workspace's list, newest first, and what is still open anywhere, for the server's list, the letters and the sweep.
CREATE INDEX idx_content_reports_workspace ON content_reports (workspace_id, id DESC);
CREATE INDEX idx_content_reports_open ON content_reports (created_at) WHERE closed_at IS NULL;
CREATE INDEX idx_content_reports_closed ON content_reports (closed_at) WHERE closed_at IS NOT NULL;
CREATE INDEX idx_content_reports_message ON content_reports (message_id, workspace_id) WHERE message_id IS NOT NULL;
CREATE INDEX idx_content_reports_reported ON content_reports (reported_user_id);
CREATE INDEX idx_content_reports_reporter ON content_reports (reporter_id) WHERE reporter_id IS NOT NULL;
CREATE INDEX idx_content_reports_closed_by ON content_reports (closed_by) WHERE closed_by IS NOT NULL;

CREATE TABLE report_letters (
    user_id   UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mailed_at TIMESTAMPTZ NOT NULL
);
