/** The words a workspace does not allow (D-480), as the statements that write in its channels read them. */
import { sql, type RawBuilder } from '@purlay/db';
import type { ChatDb } from '../schema';

/**
 * The list of the workspace a row is in, read by the statement that already reads or writes the row: a send asks nothing more
 * of the database. `table` is the name the statement has the row under.
 */
export const forbiddenWordsOf = (table: 'messages' | 'workspace_members'): RawBuilder<string[]> =>
  sql<string[]>`(
    select workspaces.forbidden_words from workspaces
    where workspaces.id = ${sql.ref(`${table}.workspace_id`)}
  )`;

/** The list of a workspace, for a write that reads no row of it first. */
export const forbiddenWordsIn = async (
  executor: ChatDb,
  workspaceId: string,
): Promise<readonly string[]> =>
  (
    await executor
      .selectFrom('workspaces')
      .select('forbidden_words')
      .where('id', '=', workspaceId)
      .executeTakeFirst()
  )?.forbidden_words ?? [];
