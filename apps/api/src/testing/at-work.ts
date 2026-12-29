/** For a test that calls a service by itself, in a transaction it opens as a request's handler would, or makes one wait. */
import { sql, type Executor, type Transaction } from '@purlay/db';
import { holdWorkspace } from '../modules/auth/person-locks';
import { requireWorkspaceMembership, type WorkspaceContext } from '../platform/tenancy';

/** Goes through the workspace's gate, as `atomicallyIn` does, and answers the member the service is called for. */
export const memberAtWork = async (
  transaction: Transaction,
  userId: string,
  workspaceId: string,
): Promise<WorkspaceContext> => {
  await holdWorkspace(transaction, workspaceId);
  return await requireWorkspaceMembership(transaction, userId, workspaceId);
};

/** Only a test that is broken gets here, and before the test itself is given up on, so that its locks go. */
const GIVE_UP_AFTER_MS = 3_000;

/** Comes back once somebody waits for a lock another connection of this database holds. */
export const somebodyWaits = async (watcher: Executor): Promise<void> => {
  const deadline = performance.now() + GIVE_UP_AFTER_MS;
  for (;;) {
    const { rows } = await sql<{ waiting: boolean }>`
      select exists (select 1 from pg_stat_activity
        where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0) as waiting`.execute(
      watcher,
    );
    if (rows[0]?.waiting === true) return;
    if (performance.now() > deadline) throw new Error('nobody waits');
  }
};
