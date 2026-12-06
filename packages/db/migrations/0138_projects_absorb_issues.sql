-- purlay: no-transaction
-- 0138_projects_absorb_issues
-- Projects absorbed issues (D-364): the rows of the core that name the module by its id, or its notice by its kind, now name
-- projects, so a grant, a suspension, a guest's access, a quota override, a queued fact, a notice and a push budget keep
-- meaning what they meant. What is history stays as written: `audit_log` and `server_audit_log`, `outbox_ledger` and
-- `outbox_expired` (what was delivered or given up on), and the outbox rows delivered or skipped. `push_deliveries` names no
-- module or kind (0102). GitHub's own `issues` (a feed's events, an event message's kind) is another word and is not touched.
--
-- Each step runs in batches until no row names issues, and finds nothing to do when run again. A row whose new key is
-- taken already (a database that ran projects before it shipped) is the same thing said twice: the projects row is kept,
-- the issues one goes, except a push budget, which keeps the later of the two.
SET lock_timeout = '10s';

-- A grant: one row a workspace.
DO $$
BEGIN
  LOOP
    DELETE FROM workspace_modules
     WHERE module = 'issues'
       AND workspace_id IN (SELECT old.workspace_id FROM workspace_modules AS old
                              JOIN workspace_modules AS twin ON twin.workspace_id = old.workspace_id AND twin.module = 'projects'
                             WHERE old.module = 'issues' LIMIT 1000);
    -- Only rows with no twin: one the delete above has not reached yet is left for the next round, never collided with.
    UPDATE workspace_modules SET module = 'projects'
     WHERE module = 'issues'
       AND workspace_id IN (SELECT old.workspace_id FROM workspace_modules AS old
                             WHERE old.module = 'issues'
                               AND NOT EXISTS (SELECT 1 FROM workspace_modules AS twin
                                                WHERE twin.workspace_id = old.workspace_id AND twin.module = 'projects')
                             LIMIT 1000);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM workspace_modules WHERE module = 'issues');
    COMMIT;
  END LOOP;
END $$;

-- A suspension: one row a module.
DELETE FROM suspended_modules
 WHERE module IN (SELECT module FROM suspended_modules WHERE module = 'issues' LIMIT 1)
   AND EXISTS (SELECT 1 FROM suspended_modules WHERE module = 'projects');
UPDATE suspended_modules SET module = 'projects'
 WHERE module IN (SELECT module FROM suspended_modules WHERE module = 'issues' LIMIT 1);

-- A guest's access, granted or offered: the id leaves the array, and projects is in it once.
DO $$
BEGIN
  LOOP
    UPDATE workspace_members
       SET guest_modules = CASE WHEN 'projects' = ANY (guest_modules) THEN array_remove(guest_modules, 'issues')
                                ELSE array_replace(guest_modules, 'issues', 'projects') END
     WHERE id IN (SELECT id FROM workspace_members WHERE 'issues' = ANY (guest_modules) LIMIT 1000);
    EXIT WHEN NOT FOUND;
    COMMIT;
  END LOOP;
END $$;

DO $$
BEGIN
  LOOP
    UPDATE workspace_invitations
       SET guest_modules = CASE WHEN 'projects' = ANY (guest_modules) THEN array_remove(guest_modules, 'issues')
                                ELSE array_replace(guest_modules, 'issues', 'projects') END
     WHERE id IN (SELECT id FROM workspace_invitations WHERE 'issues' = ANY (guest_modules) LIMIT 1000);
    EXIT WHEN NOT FOUND;
    COMMIT;
  END LOOP;
END $$;

-- A fact still to deliver: pending, or dead or discarded, which an operator may requeue (`outbox:requeue`) and which would
-- then find no consumer of that name. A delivered or skipped row is never requeued: it is history. One fact's rows are
-- written by one publish of one build, and no build carried both modules, so no fact has a row for each.
DO $$
BEGIN
  LOOP
    UPDATE outbox SET consumer = 'projects'
     WHERE id IN (SELECT id FROM outbox WHERE consumer = 'issues' AND state IN ('pending', 'dead', 'discarded') LIMIT 1000);
    EXIT WHEN NOT FOUND;
    COMMIT;
  END LOOP;
END $$;

-- A notice, its module, kind and subject in one statement, so a stop between batches leaves no row half renamed. Walked by
-- its key, so each batch reads on from where the last one stopped instead of scanning the table again. An unread notice of
-- the same subject already under projects is the same notice: the issues one goes.
DO $$
BEGIN
  LOOP
    DELETE FROM inbox_entries
     WHERE id IN (SELECT old.id FROM inbox_entries AS old
                    JOIN inbox_entries AS twin
                      ON twin.user_id = old.user_id AND twin.workspace_id = old.workspace_id
                     AND twin.subject_id = old.subject_id AND twin.module = 'projects' AND twin.read_at IS NULL
                     AND twin.kind = CASE old.kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE old.kind END
                   WHERE old.module = 'issues' AND old.read_at IS NULL LIMIT 1000);
    EXIT WHEN NOT FOUND;
    COMMIT;
  END LOOP;
END $$;

DO $$
DECLARE
  last_id UUID := '00000000-0000-0000-0000-000000000000';
BEGIN
  LOOP
    WITH batch AS (
      SELECT id FROM inbox_entries WHERE module = 'issues' AND id > last_id ORDER BY id LIMIT 1000 FOR NO KEY UPDATE
    ), renamed AS (
      UPDATE inbox_entries AS entry
         SET module = 'projects',
             kind = CASE entry.kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE entry.kind END,
             subject_type = CASE entry.subject_type WHEN 'issue' THEN 'work_item' ELSE entry.subject_type END
        FROM batch WHERE entry.id = batch.id
      RETURNING entry.id
    )
    SELECT id INTO last_id FROM renamed ORDER BY id DESC LIMIT 1;
    EXIT WHEN NOT FOUND;
    COMMIT;
  END LOOP;
END $$;

-- A push waiting for its notice: a day at most (0102), so a short table.
DO $$
BEGIN
  LOOP
    UPDATE push_intents
       SET module = 'projects', kind = CASE kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE kind END
     WHERE id IN (SELECT id FROM push_intents WHERE module = 'issues' LIMIT 1000);
    EXIT WHEN NOT FOUND;
    COMMIT;
  END LOOP;
END $$;

-- A push budget: when the person may next be pushed a notice of that kind. Where both names have a row, the later `next_at`
-- is kept with the `updated_at` it was written with (the window check ties the two), so the merge never pushes sooner.
DO $$
BEGIN
  LOOP
    UPDATE push_notice_budgets AS twin
       SET next_at = later.next_at, updated_at = later.updated_at
      FROM (SELECT stale.user_id, stale.kind, stale.next_at, stale.updated_at FROM push_notice_budgets AS stale
              JOIN push_notice_budgets AS earlier
                ON earlier.user_id = stale.user_id AND earlier.module = 'projects'
               AND earlier.kind = CASE stale.kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE stale.kind END
               AND earlier.next_at < stale.next_at
             WHERE stale.module = 'issues' LIMIT 1000) AS later
     WHERE twin.user_id = later.user_id AND twin.module = 'projects'
       AND twin.kind = CASE later.kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE later.kind END;
    DELETE FROM push_notice_budgets AS old
     WHERE (old.user_id, old.module, old.kind) IN (
             SELECT stale.user_id, stale.module, stale.kind FROM push_notice_budgets AS stale
               JOIN push_notice_budgets AS twin
                 ON twin.user_id = stale.user_id AND twin.module = 'projects'
                AND twin.kind = CASE stale.kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE stale.kind END
                AND twin.next_at >= stale.next_at
              WHERE stale.module = 'issues' LIMIT 1000);
    UPDATE push_notice_budgets
       SET module = 'projects', kind = CASE kind WHEN 'issue_assigned' THEN 'work_item_assigned' ELSE kind END
     WHERE module = 'issues'
       AND (user_id, kind) IN (SELECT lone.user_id, lone.kind FROM push_notice_budgets AS lone
                                WHERE lone.module = 'issues'
                                  AND NOT EXISTS (SELECT 1 FROM push_notice_budgets AS twin
                                                   WHERE twin.user_id = lone.user_id AND twin.module = 'projects'
                                                     AND twin.kind = CASE lone.kind WHEN 'issue_assigned'
                                                                     THEN 'work_item_assigned' ELSE lone.kind END)
                                LIMIT 1000);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM push_notice_budgets WHERE module = 'issues');
    COMMIT;
  END LOOP;
END $$;

-- A quota override: issues counted rows, projects counts items (`projects:items`).
DO $$
BEGIN
  LOOP
    DELETE FROM workspace_quotas
     WHERE kind = 'issues:rows'
       AND workspace_id IN (SELECT old.workspace_id FROM workspace_quotas AS old
                              JOIN workspace_quotas AS twin ON twin.workspace_id = old.workspace_id AND twin.kind = 'projects:items'
                             WHERE old.kind = 'issues:rows' LIMIT 1000);
    UPDATE workspace_quotas SET kind = 'projects:items'
     WHERE kind = 'issues:rows'
       AND workspace_id IN (SELECT old.workspace_id FROM workspace_quotas AS old
                             WHERE old.kind = 'issues:rows'
                               AND NOT EXISTS (SELECT 1 FROM workspace_quotas AS twin
                                                WHERE twin.workspace_id = old.workspace_id AND twin.kind = 'projects:items')
                             LIMIT 1000);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM workspace_quotas WHERE kind = 'issues:rows');
    COMMIT;
  END LOOP;
END $$;

RESET lock_timeout;
