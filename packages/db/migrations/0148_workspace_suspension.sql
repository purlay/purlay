-- purlay: no-transaction
-- 0148_workspace_suspension
--
-- A workspace that the server's administrator suspends and lifts again (#2518, D-569).
--
--   * `suspended_at`, `suspended_by`, `suspension_reason`: closed since, by whom, and why in the administrator's own words,
--     which everybody in the workspace reads. `NULL` while it is open. The reason is nowhere else: no trail and no log has it.
--   * `suspension_lifted_at`: when it was last lifted, kept: what fell due while it was suspended is told from what did
--     not, and nothing in it is removed by age for a while after.
--   * `console_deletion_at`, `console_deletion_by`: a deletion that an administrator asked for, and who. It is theirs only
--     while `console_deletion_at = deleted_at`: the release before clears and sets `deleted_at` without knowing these, and a
--     mere flag would then take a later deletion of an owner's for the administrator's.
--
-- Outside the migrator's transaction (D-86), and every statement can run again. All columns are nullable and have no default,
-- and each check and key is made `NOT VALID`, which reads no row; `VALIDATE` is a statement of its own.
--
-- Locks, each waited for at most `lock_timeout` and none together with the next: `ACCESS EXCLUSIVE` on `workspaces` for the
-- columns and the checks; `SHARE ROW EXCLUSIVE` on `workspaces` and `users` for the keys; `SHARE UPDATE EXCLUSIVE` while rows
-- are read and the indexes built, so that reads and writes go on.
--
-- Rollback: drop the six columns in a new migration. That opens every suspended workspace: `docs/runbooks/migrations-0.22.0.md`
-- lists them first. The release before ignores the columns, and serves a suspended workspace.

SET lock_timeout = '10s';

ALTER TABLE workspaces
    ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS suspended_by UUID,
    ADD COLUMN IF NOT EXISTS suspension_reason TEXT,
    ADD COLUMN IF NOT EXISTS suspension_lifted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS console_deletion_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS console_deletion_by UUID,
    DROP CONSTRAINT IF EXISTS workspaces_suspension_has_a_reason,
    ADD CONSTRAINT workspaces_suspension_has_a_reason
        CHECK ((suspended_at IS NULL) = (suspension_reason IS NULL)) NOT VALID,
    DROP CONSTRAINT IF EXISTS workspaces_suspension_reason_bounded,
    ADD CONSTRAINT workspaces_suspension_reason_bounded
        CHECK (char_length(suspension_reason) BETWEEN 1 AND 200 AND suspension_reason = btrim(suspension_reason)) NOT VALID;

-- Asked for by name: dropping a key and making it again would take `ACCESS EXCLUSIVE` on both tables.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'workspaces'::regclass AND conname = 'workspaces_suspended_by_fkey'
    ) THEN
        ALTER TABLE workspaces
            ADD CONSTRAINT workspaces_suspended_by_fkey
                FOREIGN KEY (suspended_by) REFERENCES users (id) ON DELETE SET NULL NOT VALID,
            ADD CONSTRAINT workspaces_console_deletion_by_fkey
                FOREIGN KEY (console_deletion_by) REFERENCES users (id) ON DELETE SET NULL NOT VALID;
    END IF;
END $$;

ALTER TABLE workspaces
    VALIDATE CONSTRAINT workspaces_suspension_has_a_reason,
    VALIDATE CONSTRAINT workspaces_suspension_reason_bounded,
    VALIDATE CONSTRAINT workspaces_suspended_by_fkey,
    VALIDATE CONSTRAINT workspaces_console_deletion_by_fkey;

-- A failed concurrent build can leave an invalid index. Remove it before rebuilding on restart.
DROP INDEX CONCURRENTLY IF EXISTS idx_workspaces_suspended_by;
CREATE INDEX CONCURRENTLY idx_workspaces_suspended_by ON workspaces (suspended_by)
    WHERE suspended_by IS NOT NULL;
DROP INDEX CONCURRENTLY IF EXISTS idx_workspaces_console_deletion_by;
CREATE INDEX CONCURRENTLY idx_workspaces_console_deletion_by ON workspaces (console_deletion_by)
    WHERE console_deletion_by IS NOT NULL;

RESET lock_timeout;
