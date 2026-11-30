-- purlay: no-transaction
-- projects/0008_projects_depth_key
--
-- A child's depth is its parent's plus one (D-366, design §6.11): the key from `(project_id, parent_id, parent_depth)` to the
-- parent's `(project_id, id, depth)`, with the checks of `0006` (depth 1 to 3, `parent_depth = depth - 1`), so no row can be at
-- depth 4 and no child can disagree with its parent. Deferred to the commit, so a move that rewrites a branch's depths in one
-- statement is checked when it is whole, not row by row. The service refuses first (`409 DEPTH_LIMIT`); this is the backstop.
-- Added NOT VALID, which takes its lock for an instant, and validated as a statement of its own, which reads the items while
-- writers go on (`DATA.md` §5). The key takes the default action: the parent's own key (`0005`) deletes a branch with it.

SET lock_timeout = '10s';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_parent_depth_fkey'
    ) THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_parent_depth_fkey
            FOREIGN KEY (project_id, parent_id, parent_depth) REFERENCES work_items (project_id, id, depth)
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_parent_depth_fkey;
RESET lock_timeout;
