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

/** What the statistics may say of a table that a test built rows in and has not committed. */
export const STATISTICS_STATES = [
  /** As a table that was never analysed. */
  'never analysed',
  /** An `ANALYZE` beside the rows, which sees none of them, on a table that had none before. */
  'no row counted',
  /** The same on a table that was in use: what it knew of the columns stays. */
  'no row counted, the columns known',
  /** The rows counted and nothing known of the columns, as a `VACUUM` of a table never analysed leaves it. */
  'counted, the columns unknown',
  'counted',
] as const;
export type StatisticsState = (typeof STATISTICS_STATES)[number];

const OUTSIDE = ['no row counted, the columns known', 'no row counted'] as const;

/**
 * The states for one transaction that is put through each: those an analysis from outside makes first, and of those the one that
 * touches nothing in the transaction first. Once it has written a table's statistics itself, another connection's analysis of that
 * table waits for it to end.
 */
export const STATES_IN_ONE_TRANSACTION: readonly StatisticsState[] = [
  ...OUTSIDE,
  ...STATISTICS_STATES.filter((state) => !OUTSIDE.some((outside) => outside === state)),
];

/** Keeps autovacuum off `tables` of a clone, so what the statistics say of them is what the test last said and nothing else. */
export const withoutAutovacuum = async (
  clone: Executor,
  tables: readonly (keyof Database)[],
): Promise<void> => {
  for (const table of tables)
    await sql`alter table ${sql.table(table)} set (autovacuum_enabled = false)`.execute(clone);
};

/**
 * Clears `tables` of the rows that tests before this one built and rolled back: they stay in the tables and their indexes, and a
 * plan reads past them, so what a test reads would grow with the tests that ran before it.
 */
export const vacuumed = async (
  clone: Executor,
  tables: readonly (keyof Database)[],
): Promise<void> => {
  for (const table of tables) await sql`vacuum ${sql.table(table)}`.execute(clone);
};

/**
 * Has the statistics of `table` say `state`, for the statements of `transaction`, which built its rows and has not committed them.
 * `outside` is another connection, which sees none of them: its `ANALYZE` is the one that counts no row, the table's indexes with it.
 * The columns are known from an analysis committed before, whose rows are gone.
 */
export const statisticsSay = async (
  transaction: Executor,
  outside: Executor,
  table: keyof Database,
  state: StatisticsState,
): Promise<void> => {
  // Outside first: what the transaction asks after it locks the table against another analysis.
  await analyzed(state.startsWith('no row counted') ? outside : transaction, [table]);
  if (state === 'never analysed')
    await sql`select pg_clear_relation_stats('public', ${table})`.execute(transaction);
  if (state === 'counted' || state === 'no row counted, the columns known') return;
  await sql`
    select pg_clear_attribute_stats('public', ${table}, attname, false) from pg_attribute
    where attrelid = ${table}::regclass and attnum > 0 and not attisdropped`.execute(transaction);
};
