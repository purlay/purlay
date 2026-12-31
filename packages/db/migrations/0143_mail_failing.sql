-- 0143_mail_failing
--
-- Since when letters have been failing to leave the server, and why, so that the console says it (#3045). Written
-- by whichever process sends, and only as it changes: the first failure of the relay, another reason, and the next
-- letter it takes. No address, subject or reply of the relay's is kept.
--
--   * `server_operational_status.mail_failing_since`: when the first letter failed; NULL while letters go.
--   * `server_operational_status.mail_failure_reason`: the reason as a try says it (`PROBE_REASONS`).
--
-- Rollback: nothing else reads these, and the release before ignores them. `ALTER TABLE server_operational_status
-- DROP COLUMN mail_failing_since, DROP COLUMN mail_failure_reason` in a new migration undoes it.

SET LOCAL lock_timeout = '10s';

ALTER TABLE server_operational_status
    ADD COLUMN mail_failing_since timestamptz,
    ADD COLUMN mail_failure_reason text;
