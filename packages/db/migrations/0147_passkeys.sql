-- purlay: no-transaction
-- 0147_passkeys
--
-- The keys a person's devices sign in with (#2517, D-566), and `passkey` as a way a session was opened.
--
--   * `passkeys`: one row a key, gone with its person by the key's cascade and by an erasure. Not a row of `accounts`: a
--     provider this server does not know there is a company's own (`sign-in-owner.ts`).
--   * `credential_id`: base64url, the authenticator's name for the key; WebAuthn allows 1023 bytes of it.
--   * `counter`: the authenticator's, 0 where it keeps none. `backup_eligible`: fixed at registration.
--   * `rp_id`: the host the key was made for. A server that moved to another domain signs nobody in with it.
--   * `name`: what the person calls it, `NULL` until they say.
--
-- Then the check on `session_authentication_evidence.method` is widened with `passkey`. It is replaced in one statement as
-- `NOT VALID`, which reads no row and holds `ACCESS EXCLUSIVE` for a catalogue change alone; `VALIDATE` is a statement of its
-- own, so that lock is gone before the rows are read, under `SHARE UPDATE EXCLUSIVE`: reads and writes go on. No row can
-- fail it, the old list being part of the new one.
--
-- Locks: `SHARE ROW EXCLUSIVE` on `users` for the key that points at it, and the two above on
-- `session_authentication_evidence`; each at most `lock_timeout` in waiting. Every statement can run again.
--
-- Rollback: `DROP TABLE passkeys` in a new migration, and leave the check wide, for a session that says `passkey` would break
-- the narrow one. The release before offers no passkeys, ignores the table and reads the method as text.

SET lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS passkeys (
    id              UUID PRIMARY KEY DEFAULT uuidv7(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id   TEXT NOT NULL,
    public_key      BYTEA NOT NULL,
    counter         BIGINT NOT NULL,
    backup_eligible BOOLEAN NOT NULL,
    transports      TEXT[] NOT NULL,
    rp_id           TEXT NOT NULL,
    name            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_sign_in_at TIMESTAMPTZ,
    CONSTRAINT passkeys_credential_id_key UNIQUE (credential_id),
    CONSTRAINT passkeys_credential_id CHECK (credential_id ~ '^[A-Za-z0-9_-]+$' AND char_length(credential_id) <= 1364),
    CONSTRAINT passkeys_public_key CHECK (octet_length(public_key) BETWEEN 1 AND 2048),
    CONSTRAINT passkeys_counter CHECK (counter >= 0),
    CONSTRAINT passkeys_transports CHECK (cardinality(transports) <= 8),
    CONSTRAINT passkeys_rp_id CHECK (char_length(rp_id) BETWEEN 1 AND 253),
    CONSTRAINT passkeys_name CHECK (char_length(name) BETWEEN 1 AND 64 AND name = btrim(name) AND name !~ '[[:cntrl:]]')
);
CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys (user_id);

ALTER TABLE session_authentication_evidence
    DROP CONSTRAINT IF EXISTS session_authentication_evidence_method_check,
    ADD CONSTRAINT session_authentication_evidence_method_check
        CHECK (method IN ('password', 'email_link', 'github', 'server_oidc', 'google', 'company_oidc', 'passkey')) NOT VALID;
ALTER TABLE session_authentication_evidence VALIDATE CONSTRAINT session_authentication_evidence_method_check;

RESET lock_timeout;
