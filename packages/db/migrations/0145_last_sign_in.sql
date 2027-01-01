-- purlay: no-transaction
-- 0145_last_sign_in
--
-- When a person last signed in by each way their account has (#2517, D-562). How a session was opened is kept already, in
-- `session_authentication_evidence.method`, and goes with the session; the last time by a way must outlive it.
--
--   * `accounts.last_sign_in_at`: the last sign-in with this row's password or provider. It goes with the row, so a
--     provider removed and linked again starts without one.
--   * `users.email_sign_in_at`: the last sign-in by a letter to the account's address, which has no row of `accounts`.
--
-- NULL is not known: nobody signed in that way since this. No date is made up for the sign-ins before it.
--
-- Rollback: nothing else reads these, and the release before ignores them and goes on signing people in without writing them.
-- `ALTER TABLE accounts DROP COLUMN last_sign_in_at` and `ALTER TABLE users DROP COLUMN email_sign_in_at` in a new migration
-- undo it.
--
-- On tables with rows, outside the migrator's transaction (D-86): a nullable column is a catalogue change, one short lock for
-- each table and never both at once. The step can run again.

SET lock_timeout = '10s';

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS last_sign_in_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_sign_in_at TIMESTAMPTZ;

RESET lock_timeout;
