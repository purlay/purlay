/** Whom a workspace's sign-in policy admits, by the relation a live frame's last statement holds its listeners to. */
import { sql, type Executor } from '@purlay/db';
import { admittedSessions } from '../platform/workspace-content-fence';

/** The ids of the sessions that stand admitted, out of those asked about. */
export const admittedIds = async (
  db: Executor,
  asked: Parameters<typeof admittedSessions>[1],
): Promise<ReadonlySet<string>> => {
  const standing = await admittedSessions(db, asked);
  const { rows } = await sql<{ id: string }>`
    select standing.session_id as id from ${standing} as standing(session_id, user_id)`.execute(db);
  return new Set(rows.map(({ id }) => id));
};
