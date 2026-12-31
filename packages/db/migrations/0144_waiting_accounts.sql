-- purlay: no-transaction
-- 0144_waiting_accounts
--
-- What the letters about accounts that wait for approval need, and when an account was decided on (#2529, D-559).
--
--   * `users.waiting_letters`: whether a server administrator wants the letter that accounts are waiting; on for
--     everybody, and read for administrators alone.
--   * `users.waiting_letter_at`: when the last such letter was sent to them; NULL is never. It is also the claim by which
--     two nodes never both send one.
--   * `users.admission_decided_at`: when an administrator approved or denied the account; NULL where nobody did, and for
--     everybody decided on before this.
--
-- Rollback: nothing else reads these, and the release before ignores them. `ALTER TABLE users DROP COLUMN waiting_letters,
-- DROP COLUMN waiting_letter_at, DROP COLUMN admission_decided_at` in a new migration undoes it; who turned the letters off
-- is then forgotten.
--
-- On a table with rows, outside the migrator's transaction (D-86): nullable columns, and one with a constant default, are a
-- catalogue change, one short lock for all three. The step can run again.

SET lock_timeout = '10s';

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS waiting_letters BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS waiting_letter_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS admission_decided_at TIMESTAMPTZ;

RESET lock_timeout;
