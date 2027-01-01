-- 0146_email_changes
--
-- A change of a person's own address that waits for its letter to be opened (#2517, D-565). One table made in this release, so
-- nothing is in it yet and its indexes are built here in the migrator's transaction. No existing table is changed.
--
--   * One per person, by the primary key: a second request replaces the first, and the first one's link opens nothing.
--   * `session_id`: the session that asked. However that session ends, the change ends with it, by the key's cascade: signed
--     out here or from another device, a password chosen anew, a suspension, an erasure. So it also ends where the release before,
--     which does not know the table, ends the session.
--   * `email`: the address asked for, as `users.email` would hold it. Not unique, and no key to `users`: that the address is
--     somebody else's is never said, so it is asked when the link is used and decided there by `users_email_key`.
--   * `token_digest`: the SHA-256 of the token the letter carries, hex. The token itself is kept nowhere.
--   * An expired row opens nothing and goes with the hourly sweep (`sweep:email-sign-ins`).
--
-- Locks: `SHARE ROW EXCLUSIVE` on `sessions` and `users`, for the keys that point at them, each for milliseconds and at most
-- `lock_timeout` in waiting.
--
-- Rollback: `DROP TABLE email_changes` in a new migration. Changes that wait are given up with it; no address of an account changes.

SET LOCAL lock_timeout = '10s';

CREATE TABLE email_changes (
    user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    email        TEXT NOT NULL,
    token_digest TEXT NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL,
    CONSTRAINT email_changes_email_lower CHECK (email = lower(email COLLATE "C") AND char_length(email) <= 254),
    CONSTRAINT email_changes_token_digest CHECK (token_digest ~ '^[0-9a-f]{64}$'),
    CONSTRAINT email_changes_expiry CHECK (expires_at > requested_at),
    CONSTRAINT email_changes_token_digest_key UNIQUE (token_digest)
);
-- For the cascade from a session that ends, and for the hourly sweep of what has expired.
CREATE INDEX idx_email_changes_session ON email_changes (session_id);
CREATE INDEX idx_email_changes_expiry ON email_changes (expires_at);
