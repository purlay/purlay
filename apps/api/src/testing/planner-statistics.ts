/**
 * Statistics that describe the rows a test just built, so the planner plans for them (#1710).
 *
 * The shared integration database never commits a test's rows. Autovacuum, analysing a table while this or another file's rows
 * are in flight, records the table as pages with no row in them; planned on that, a join over thousands of rows estimates one
 * and loops over all of them once a row: a 60 ms read runs past the request's deadline, a delete past the statement timeout.
 * Analysing after the build counts the rows: in the test's own transaction its uncommitted rows too. The column statistics go
 * with its rollback; the table's row and page counts are written in place and stay, as the rows it counted, which errs toward
 * more rows rather than none. A transaction that analyses holds the table's `SHARE UPDATE EXCLUSIVE` lock until it ends: no
 * read or write waits on it, only another analysis of that table, which waits for that test to end. On a clone the rows are
 * committed and nothing else is waiting.
 */
import { sql, type Database, type Executor } from '@purlay/db';

/** Analyses `tables` on `executor`, one after another. */
export const analyzed = async (
  executor: Executor,
  tables: readonly (keyof Database)[],
): Promise<void> => {
  for (const table of tables) await sql`analyze ${sql.table(table)}`.execute(executor);
};

/** How many rows the statistics say `table` holds: what a statement over it is planned on. */
export const rowsKnownOf = async (executor: Executor, table: keyof Database): Promise<number> => {
  const { rows } = await sql<{ rows: number }>`
    select reltuples::int as rows from pg_class where oid = ${table}::regclass`.execute(executor);
  return rows[0]?.rows ?? Number.NaN;
};
