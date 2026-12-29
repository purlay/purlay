-- purlay: no-transaction
-- 0142_password_link_notice
--
-- When a password was last chosen for an account through a link a server administrator made, and when the person
-- was last shown that and dismissed it (D-503). The notice stands while the first is later than the second. Who
-- made the link is not kept here: the server's trail says it (`server_audit_log`, by `target_user_id`).
--
--   * `users.password_link_used_at`: when such a link was last used for the account; NULL is never.
--   * `users.password_link_seen_at`: when the person last dismissed the notice; NULL is never.
--
-- Rollback: nothing else reads these, and the release before ignores them. `ALTER TABLE users DROP COLUMN
-- password_link_used_at, DROP COLUMN password_link_seen_at` in a new migration undoes it; a notice nobody has
-- dismissed yet is then not shown.
--
-- On a table with rows, outside the migrator's transaction (D-86): nullable columns without a default are a
-- catalogue change, one short lock for both. The step can run again.

SET lock_timeout = '10s';

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS password_link_used_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS password_link_seen_at TIMESTAMPTZ;

RESET lock_timeout;
